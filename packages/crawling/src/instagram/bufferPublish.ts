import { BufferClient } from './buffer';
import type { BufferChannel, BufferShareMode } from './buffer';

/**
 * 신곡·인기곡 게시 스크립트가 함께 쓰는 Buffer 게시 단계.
 * 게시물 하나 = 캐러셀 하나(여러 장). 어떤 게시물을 만들지(캡션·이미지)는 각 스크립트가 정해서 넘긴다.
 *
 *   preview  Buffer를 부르지 않고 캡션과 올릴 파일만 출력한다.
 *   draft    Buffer 초안으로 넣는다. Buffer에서 보고 직접 예약해야 올라간다.
 *   queue    Buffer 게시 시간표의 다음 빈 칸에 예약한다.
 *   now      바로 게시한다.
 */
export type PublishMode = 'preview' | 'draft' | 'queue' | 'now';

export const PUBLISH_MODES: readonly PublishMode[] = ['preview', 'draft', 'queue', 'now'];

const SHARE_MODE: Record<
  Exclude<PublishMode, 'preview'>,
  { mode: BufferShareMode; saveToDraft: boolean }
> = {
  draft: { mode: 'addToQueue', saveToDraft: true },
  queue: { mode: 'addToQueue', saveToDraft: false },
  now: { mode: 'shareNow', saveToDraft: false },
};

/** 다시 실행했을 때 같은 게시물을 또 만들지 않도록 최근 며칠 치 게시물을 본다. */
const DUPLICATE_LOOKBACK_DAYS = 4;

export interface PublishDraft {
  /** 로그·결과에 쓰는 이름. 예: TJ-general */
  label: string;
  /** 캡션 첫 줄. 중복 판별 기준이다. */
  headline: string;
  caption: string;
  images: { path: string; altText: string }[];
}

export interface PublishResult {
  /** 첫 장 파일명 */
  file: string;
  headline: string;
  status: 'created' | 'skipped_duplicate' | 'preview';
  bufferPostId?: string;
}

export function parsePublishMode(env: NodeJS.ProcessEnv = process.env): PublishMode {
  const raw = (env.IG_PUBLISH_MODE || 'preview').trim() as PublishMode;
  if (!PUBLISH_MODES.includes(raw)) {
    throw new Error(`IG_PUBLISH_MODE는 ${PUBLISH_MODES.join(' | ')} 중 하나여야 합니다: ${raw}`);
  }
  if (raw !== 'preview' && !env.BUFFER_API_KEY) {
    // 키를 넣기 전에도 예약 실행이 빨간불로 끝나지 않게 미리보기로 돈다. 경고는 Actions 요약에 뜬다.
    console.log(`::warning::BUFFER_API_KEY가 없어 ${raw} 대신 preview로 실행합니다.`);
    return 'preview';
  }
  return raw;
}

/** 자동 게시가 되는 채널 하나를 고른다. 고를 수 없으면 무엇을 고쳐야 하는지 담아 던진다. */
export function pickChannel(channels: BufferChannel[], wanted = process.env.BUFFER_CHANNEL_ID) {
  const candidates = wanted ? channels.filter(channel => channel.id === wanted) : channels;

  if (candidates.length === 0) {
    throw new Error(
      wanted
        ? `BUFFER_CHANNEL_ID(${wanted})에 해당하는 인스타그램 채널이 없습니다.`
        : 'Buffer에 연결된 인스타그램 채널이 없습니다. Buffer에서 인스타 계정을 연결하세요.',
    );
  }
  if (candidates.length > 1) {
    const list = candidates.map(channel => `${channel.id}(${channel.name})`).join(', ');
    throw new Error(
      `인스타그램 채널이 여러 개입니다. BUFFER_CHANNEL_ID로 하나를 고르세요: ${list}`,
    );
  }

  const channel = candidates[0];
  if (channel.isDisconnected)
    throw new Error(`채널 연결이 끊겼습니다. Buffer에서 ${channel.name}을 다시 연결하세요.`);
  if (channel.isLocked)
    throw new Error(`채널이 잠겨 있습니다(요금제 채널 수 초과): ${channel.name}`);
  if (channel.type === 'profile') {
    throw new Error(
      `${channel.name}은 인스타그램 개인 계정이라 자동 게시가 안 됩니다. 프로페셔널 계정으로 바꾼 뒤 Buffer에서 다시 연결하세요.`,
    );
  }
  if (channel.isQueuePaused)
    console.log(`::warning::${channel.name}의 Buffer 대기열이 일시정지 상태입니다.`);
  return channel;
}

const fileName = (path: string): string => path.split(/[\\/]/).pop() ?? path;

/** 게시물들을 Buffer에 올린다. preview면 캡션만 출력한다. */
export async function publishDrafts(
  drafts: readonly PublishDraft[],
  mode: PublishMode,
  apiKey = process.env.BUFFER_API_KEY || '',
): Promise<PublishResult[]> {
  const results: PublishResult[] = [];

  if (mode === 'preview') {
    for (const draft of drafts) {
      console.log(`\n----- ${draft.label} (${draft.images.length}장) -----`);
      console.log(draft.caption);
      results.push({
        file: fileName(draft.images[0]?.path ?? ''),
        headline: draft.headline,
        status: 'preview',
      });
    }
    return results;
  }

  const client = new BufferClient(apiKey);
  const channel = pickChannel(await client.listInstagramChannels());
  console.log(`[instagram] 채널 ${channel.name} (${channel.id})`);

  const since = new Date(Date.now() - DUPLICATE_LOOKBACK_DAYS * 24 * 60 * 60 * 1000);
  const recent = await client.listRecentPosts(channel.organizationId, channel.id, since);

  for (const draft of drafts) {
    const file = fileName(draft.images[0]?.path ?? '');
    // 실패한 실행을 다시 돌렸을 때 이미 들어간 게시물은 건너뛴다. 첫 줄에 기간·게시물 종류가 다 들어 있다.
    const existing = recent.find(post => post.text.split('\n')[0] === draft.headline);
    if (existing) {
      console.log(
        `[instagram] 이미 있음, 건너뜀: ${draft.headline} (Buffer ${existing.id}, ${existing.status})`,
      );
      results.push({
        file,
        headline: draft.headline,
        status: 'skipped_duplicate',
        bufferPostId: existing.id,
      });
      continue;
    }

    const images = [];
    for (const image of draft.images) {
      const asset = await client.uploadImage(image.path, channel.organizationId);
      images.push({ assetId: asset.id, altText: image.altText });
    }

    const created = await client.createInstagramPost({
      channelId: channel.id,
      text: draft.caption,
      images,
      ...SHARE_MODE[mode],
    });
    console.log(
      `[instagram] ${mode}: ${draft.headline} → Buffer ${created.id} (${created.status})`,
    );
    results.push({ file, headline: draft.headline, status: 'created', bufferPostId: created.id });
  }

  return results;
}
