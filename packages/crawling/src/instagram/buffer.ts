import { readFileSync, statSync } from 'node:fs';
import { basename } from 'node:path';

/**
 * Buffer API 클라이언트. 인스타그램 게시를 Buffer에 맡긴다.
 * Meta 앱·토큰을 직접 관리하지 않고, Buffer에 연결한 인스타 계정으로 올린다.
 *
 * - GraphQL: https://api.buffer.com (Authorization: Bearer <API 키>)
 * - 이미지 업로드: https://uploads.buffer.com/uploads (tus 한 번 요청 업로드, 100MB까지)
 * - 문서: https://developers.buffer.com/guides/hosting-media.md, guides/posts-and-scheduling.md
 *
 * API 키는 업로드 권한(assets:write, assets:read)과 게시 권한(posts:write, posts:read)이 있어야 한다.
 * 2026-12-03 이전에 만든 키에는 assets 권한이 없다.
 */
const GRAPHQL_URL = 'https://api.buffer.com';
const UPLOAD_URL = 'https://uploads.buffer.com/uploads';
const REQUEST_TIMEOUT_MS = 60_000;
const MAX_RETRIES = 3;
const MAX_RETRY_WAIT_MS = 60_000;

export class BufferApiError extends Error {
  constructor(
    message: string,
    /** HTTP 상태 코드. GraphQL 오류나 MutationError면 비어 있다. */
    readonly status?: number,
  ) {
    super(message);
    this.name = 'BufferApiError';
  }
}

export interface BufferChannel {
  id: string;
  name: string;
  service: string;
  /** 인스타그램 개인 계정은 'profile'이다. 이 경우 자동 게시가 안 되고 알림 게시만 된다. */
  type: string;
  organizationId: string;
  isDisconnected: boolean;
  isLocked: boolean;
  isQueuePaused: boolean;
}

export type BufferAssetStatus = 'ready' | 'processing' | 'failed';

export interface BufferAsset {
  id: string;
  status: BufferAssetStatus;
  mimeType?: string;
}

/** saveToDraft는 Buffer 초안으로만 넣는다. 사람이 Buffer에서 확인하고 예약해야 올라간다. */
export type BufferShareMode = 'addToQueue' | 'shareNow' | 'customScheduled';

/** 인스타그램 게시 형식. 캐러셀도 post다(아래 createInstagramPost 주석). */
export type InstagramPostType = 'post' | 'story';

export interface CreateInstagramPostInput {
  channelId: string;
  text: string;
  images: { assetId: string; altText: string }[];
  mode: BufferShareMode;
  saveToDraft: boolean;
  /** 기본 post. story는 피드에 남지 않고 24시간 뒤 사라진다. */
  type?: InstagramPostType;
  /** mode가 customScheduled일 때 게시 시각(ISO 8601, UTC) */
  dueAt?: string;
}

export interface BufferPostSummary {
  id: string;
  text: string;
  status: string;
  dueAt: string | null;
}

interface GraphQLResponse<T> {
  data?: T;
  errors?: { message: string }[];
}

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/** Retry-After(초)를 밀리초로. 없거나 이상하면 attempt에 따라 늘린다. */
const retryDelayMs = (header: string | null, attempt: number): number => {
  const seconds = Number(header);
  const ms = Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : 2 ** attempt * 1000;
  return Math.min(ms, MAX_RETRY_WAIT_MS);
};

/** 429(요청 한도)와 5xx만 다시 시도한다. 4xx는 입력·권한 문제라 다시 보내도 같다. */
const isRetryable = (status: number) => status === 429 || status >= 500;

const readBody = async (response: Response): Promise<string> => {
  try {
    return (await response.text()).slice(0, 500);
  } catch {
    return '';
  }
};

const describeUploadError = (status: number, body: string): string => {
  const reason: Record<number, string> = {
    400: '필수 값(filename·organizationId·Upload-Length)이 빠졌거나 잘못됐습니다',
    401: 'API 키가 없거나 만료됐습니다',
    403: 'API 키에 assets:write 권한이 없거나 이 조직에 올릴 수 없습니다. 권한을 골라 키를 다시 만드세요',
    413: '파일이 너무 큽니다',
    415: '지원하지 않는 파일 형식입니다',
    422: 'Buffer가 파일을 읽지 못했습니다',
  };
  return `이미지 업로드 실패 (${status}): ${reason[status] ?? '알 수 없는 오류'} ${body}`.trim();
};

export class BufferClient {
  constructor(private readonly apiKey: string) {
    if (!apiKey) throw new BufferApiError('BUFFER_API_KEY가 비어 있습니다.');
  }

  private async fetchWithRetry(url: string, init: RequestInit): Promise<Response> {
    for (let attempt = 0; ; attempt += 1) {
      const response = await fetch(url, {
        ...init,
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (response.ok || !isRetryable(response.status) || attempt >= MAX_RETRIES) return response;

      const wait = retryDelayMs(response.headers.get('Retry-After'), attempt);
      console.warn(
        `[buffer] ${response.status} 응답, ${Math.round(wait / 1000)}초 뒤 다시 시도 (${attempt + 1}/${MAX_RETRIES})`,
      );
      await sleep(wait);
    }
  }

  async graphql<T>(query: string, variables: Record<string, unknown> = {}): Promise<T> {
    const response = await this.fetchWithRetry(GRAPHQL_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query, variables }),
    });

    if (!response.ok) {
      const hint = response.status === 401 ? ' (API 키가 없거나 만료됐습니다)' : '';
      throw new BufferApiError(
        `Buffer API ${response.status}${hint}: ${await readBody(response)}`,
        response.status,
      );
    }

    const json = (await response.json()) as GraphQLResponse<T>;
    if (json.errors?.length) {
      throw new BufferApiError(
        `Buffer GraphQL 오류: ${json.errors.map(e => e.message).join(' / ')}`,
      );
    }
    if (!json.data) throw new BufferApiError('Buffer 응답에 data가 없습니다.');
    return json.data;
  }

  /** 계정에 연결된 인스타그램 채널. 여러 조직에 걸쳐 찾는다. */
  async listInstagramChannels(): Promise<BufferChannel[]> {
    const { account } = await this.graphql<{ account: { organizations: { id: string }[] } }>(
      `query GetOrganizations { account { organizations { id } } }`,
    );

    const channels: BufferChannel[] = [];
    for (const { id: organizationId } of account.organizations) {
      const data = await this.graphql<{ channels: BufferChannel[] }>(
        `query GetChannels($organizationId: OrganizationId!) {
          channels(input: { organizationId: $organizationId }) {
            id name service type organizationId isDisconnected isLocked isQueuePaused
          }
        }`,
        { organizationId },
      );
      channels.push(...data.channels.filter(channel => channel.service === 'instagram'));
    }
    return channels;
  }

  /** JPEG 한 장을 Buffer에 올리고 자산 ID를 돌려준다. 7일 안에 게시물에 붙이지 않으면 Buffer가 지운다. */
  async uploadImage(filePath: string, organizationId: string): Promise<BufferAsset> {
    const bytes = readFileSync(filePath);
    const encode = (value: string) => Buffer.from(value, 'utf-8').toString('base64');

    const response = await this.fetchWithRetry(UPLOAD_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        'Tus-Resumable': '1.0.0',
        'Content-Type': 'application/offset+octet-stream',
        'Upload-Length': String(statSync(filePath).size),
        'Upload-Metadata': `filename ${encode(basename(filePath))},organizationId ${encode(organizationId)}`,
      },
      body: bytes,
    });

    if (response.status !== 201 && response.status !== 200) {
      throw new BufferApiError(
        describeUploadError(response.status, await readBody(response)),
        response.status,
      );
    }

    const asset = (await response.json()) as BufferAsset;
    if (asset.status === 'ready') return asset;
    if (asset.status === 'failed') throw new BufferApiError(`이미지 처리 실패: ${filePath}`);
    return this.waitForAsset(asset.id, organizationId);
  }

  /** 처리 중인 자산을 기다린다. 문서 권장대로 5초부터 두 배씩, 최대 60초 간격으로 묻는다. */
  private async waitForAsset(assetId: string, organizationId: string): Promise<BufferAsset> {
    const deadline = Date.now() + 5 * 60_000;
    for (let wait = 5_000; Date.now() < deadline; wait = Math.min(wait * 2, 60_000)) {
      await sleep(wait);
      const { assets } = await this.graphql<{ assets: { edges: { node: BufferAsset }[] } }>(
        `query GetAssets($organizationId: OrganizationId!, $ids: [AssetId!]!) {
          assets(input: { organizationId: $organizationId, ids: $ids }) { edges { node { id status } } }
        }`,
        { organizationId, ids: [assetId] },
      );
      const node = assets.edges.find(edge => edge.node.id === assetId)?.node;
      if (!node) throw new BufferApiError(`업로드한 자산을 찾을 수 없습니다: ${assetId}`);
      if (node.status === 'ready') return node;
      if (node.status === 'failed') throw new BufferApiError(`이미지 처리 실패: ${assetId}`);
    }
    throw new BufferApiError(`이미지 처리가 5분 안에 끝나지 않았습니다: ${assetId}`);
  }

  /**
   * 채널의 최근 게시물(초안·예약·발행 포함). 같은 게시물을 두 번 올리지 않으려고 본다.
   *
   * 서버 쪽 status·startDate 필터를 쓰지 않는다. 2026-12-30 실측에서 그 필터로는 방금 만든 초안 4개가
   * 하나도 돌아오지 않아 중복 판별이 매번 "없음"이 됐다. 채널만 걸러 최근 생성순으로 받고 날짜는 여기서 거른다.
   */
  async listRecentPosts(
    organizationId: string,
    channelId: string,
    since: Date,
  ): Promise<BufferPostSummary[]> {
    const { posts } = await this.graphql<{
      posts: { edges: { node: BufferPostSummary & { createdAt?: string | null } }[] };
    }>(
      `query GetRecentPosts($input: PostsInput!) {
        posts(first: 50, input: $input) { edges { node { id text status dueAt createdAt } } }
      }`,
      {
        input: {
          organizationId,
          filter: { channelIds: [channelId] },
          sort: [{ field: 'createdAt', direction: 'desc' }],
        },
      },
    );
    return posts.edges
      .map(edge => edge.node)
      .filter(post => {
        // 만든 시각이 없으면(외부에서 올린 게시물 등) 판별에서 빼지 않는다. 같은 첫 줄일 때만 걸리므로 넣어도 안전하다.
        const created = post.createdAt ? Date.parse(post.createdAt) : NaN;
        return Number.isNaN(created) || created >= since.getTime();
      })
      .map(({ id, text, status, dueAt }) => ({ id, text, status, dueAt }));
  }

  /**
   * 여러 장이면 캐러셀이 된다. 인스타그램 type은 post·story·reel만 받으므로 'carousel'이 아니라
   * 'post'에 이미지를 여러 장 붙인다(Buffer가 carousel 값을 거절한다).
   */
  async createInstagramPost(input: CreateInstagramPostInput): Promise<BufferPostSummary> {
    const data = await this.graphql<{
      createPost:
        | { __typename: 'PostActionSuccess'; post: BufferPostSummary }
        | { __typename: string; message: string };
    }>(
      `mutation CreateInstagramPost($input: CreatePostInput!) {
        createPost(input: $input) {
          __typename
          ... on PostActionSuccess { post { id text status dueAt } }
          ... on MutationError { message }
        }
      }`,
      {
        input: {
          channelId: input.channelId,
          text: input.text,
          schedulingType: 'automatic',
          mode: input.mode,
          ...(input.dueAt ? { dueAt: input.dueAt } : {}),
          saveToDraft: input.saveToDraft,
          assets: input.images.map(image => ({
            image: { id: image.assetId, metadata: { altText: image.altText } },
          })),
          // 스토리는 피드에 공유하지 않는다. 같은 장이 피드에는 캐러셀로 따로 올라간다.
          metadata: {
            instagram: { type: input.type ?? 'post', shouldShareToFeed: input.type !== 'story' },
          },
        },
      },
    );

    const result = data.createPost;
    if ('post' in result) return result.post;
    throw new BufferApiError(`게시물 생성 실패 (${result.__typename}): ${result.message}`);
  }
}
