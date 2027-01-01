import { BufferClient } from './buffer';
import type { BufferChannel, BufferPostSummary, BufferShareMode } from './buffer';

/**
 * 신곡·인기곡 게시 스크립트가 함께 쓰는 Buffer 게시 단계.
 * 게시물 하나 = 캐러셀 하나(여러 장). 어떤 게시물을 만들지(캡션·이미지)는 각 스크립트가 정해서 넘긴다.
 *
 *   preview  Buffer를 부르지 않고 캡션과 올릴 파일만 출력한다.
 *   draft    Buffer 초안으로 넣는다. Buffer에서 보고 직접 예약해야 올라간다.
 *   queue    Buffer 게시 시간표의 다음 빈 칸에 예약한다.
 *   now      바로 게시한다.
 *   check    Buffer를 읽기만 한다. 최근 게시물과 중복 판정 결과를 출력하고 아무것도 만들지 않는다.
 */
export type PublishMode = 'preview' | 'check' | 'draft' | 'queue' | 'now';

export const PUBLISH_MODES: readonly PublishMode[] = ['preview', 'check', 'draft', 'queue', 'now'];

/** Buffer에 실제로 게시물을 만드는 모드 */
type WriteMode = Exclude<PublishMode, 'preview' | 'check'>;

const SHARE_MODE: Record<WriteMode, { mode: BufferShareMode; saveToDraft: boolean }> = {
  draft: { mode: 'addToQueue', saveToDraft: true },
  queue: { mode: 'addToQueue', saveToDraft: false },
  now: { mode: 'shareNow', saveToDraft: false },
};

/** 다시 실행했을 때 같은 게시물을 또 만들지 않도록 최근 며칠 치 게시물을 본다. */
const DUPLICATE_LOOKBACK_DAYS = 4;

export interface PublishImage {
  path: string;
  altText: string;
}

export interface PublishDraft {
  /** 로그·결과에 쓰는 이름. 예: TJ-general */
  label: string;
  /** 캡션 첫 줄. 중복 판별 기준이다. */
  headline: string;
  caption: string;
  images: PublishImage[];
  /**
   * 같은 내용을 스토리로도 올릴 때. 포스트와 같은 시각에 올라가도록 예약한다.
   * 스토리 본문은 인스타에 보이지 않지만 Buffer에는 남으므로 headline 한 줄만 적고, 스토리끼리는 이 줄로 중복을 가린다.
   * 포스트 headline과 달라야 두 게시물이 서로를 중복으로 보지 않는다.
   */
  story?: PublishStory;
  /**
   * 게시 시각을 정해 두는 게시물(ISO 8601). queue 모드에서 Buffer 게시 시간표 대신 이 시각으로 예약한다.
   * 이달의 아티스트처럼 "매달 1일 18시"로 시각이 정해진 게시물에 쓴다. draft·now 모드에서는 쓰지 않는다.
   */
  dueAt?: string;
}

export interface PublishStory {
  headline: string;
  /** 9:16 이미지 */
  images: PublishImage[];
}

export interface PublishResult {
  /** 첫 장 파일명 */
  file: string;
  headline: string;
  /** 기본 post. 스토리 결과에만 story가 붙는다. */
  type?: 'post' | 'story';
  status: 'created' | 'skipped_duplicate' | 'preview' | 'check';
  bufferPostId?: string;
  /** Buffer가 정한 게시 시각. 초안이면 비어 있다. */
  dueAt?: string | null;
}

/**
 * Buffer가 돌려준 본문의 첫 줄. 앞뒤 공백·줄바꿈 형식(\r\n)·유니코드 정규화 차이로
 * 같은 줄이 다르게 비교되지 않도록 다듬어 비교한다.
 */
const normalizeLine = (text: string): string => text.split(/\r?\n/)[0].normalize('NFC').trim();

/** 최근 게시물 중 첫 줄이 headline과 같은 것. 실패한 실행을 다시 돌렸을 때 이미 들어간 게시물을 찾는다. */
export function findDuplicate(
  recent: readonly BufferPostSummary[],
  headline: string,
): BufferPostSummary | undefined {
  const wanted = normalizeLine(headline);
  return recent.find(post => normalizeLine(post.text) === wanted);
}

/**
 * 스토리를 언제 올릴지. 포스트와 같은 시각에 올라가게 한다.
 * - queue: 포스트가 받은 게시 칸(dueAt)으로 직접 예약한다. 스토리도 대기열에 넣으면 다음 빈 칸으로 밀린다.
 *   포스트 시각을 모르면(예약 칸이 없거나 응답에 없음) 대기열 다음 칸에 넣고 경고한다.
 * - draft: 스토리도 초안으로 둔다. Buffer에서 포스트와 같은 시각으로 맞춰 예약한다.
 * - now: 바로 올린다.
 */
export function planStorySchedule(
  mode: WriteMode,
  postDueAt: string | null | undefined,
): { mode: BufferShareMode; saveToDraft: boolean; dueAt?: string; warning?: string } {
  if (mode === 'queue') {
    if (postDueAt) return { mode: 'customScheduled', saveToDraft: false, dueAt: postDueAt };
    return {
      ...SHARE_MODE.queue,
      warning:
        '포스트 게시 시각을 몰라 스토리를 대기열 다음 칸에 넣었습니다. Buffer에서 시각을 맞춰 주세요.',
    };
  }
  return SHARE_MODE[mode];
}

/**
 * 포스트를 언제 올릴지.
 * - dueAt이 없거나 queue가 아니면 모드 기본값(draft=초안, queue=시간표 다음 칸, now=바로).
 * - queue + dueAt이 아직 안 지났으면 그 시각으로 예약한다.
 * - queue + dueAt이 지났으면(예약 실행이 하루 넘게 밀린 경우) 바로 올리고 경고한다. 과거 시각 예약은 Buffer가 거절한다.
 */
export function planPostSchedule(
  mode: WriteMode,
  dueAt: string | undefined,
  now: Date = new Date(),
): { mode: BufferShareMode; saveToDraft: boolean; dueAt?: string; warning?: string } {
  if (mode !== 'queue' || !dueAt) return SHARE_MODE[mode];
  const due = new Date(dueAt);
  if (Number.isNaN(due.getTime())) throw new Error(`게시 시각 형식이 잘못됐습니다: ${dueAt}`);
  if (due.getTime() > now.getTime()) {
    return { mode: 'customScheduled', saveToDraft: false, dueAt: due.toISOString() };
  }
  return {
    ...SHARE_MODE.now,
    warning: `정해 둔 게시 시각(${dueAt})이 지나 바로 게시합니다.`,
  };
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
      if (draft.story?.images.length) {
        console.log(`(스토리 ${draft.story.images.length}장 함께 예약: ${draft.story.headline})`);
      }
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
  // 중복 판별이 무엇을 보고 했는지 남긴다. 같은 게시물이 또 생기면 이 목록부터 본다.
  console.log(`[instagram] 최근 ${DUPLICATE_LOOKBACK_DAYS}일 게시물 ${recent.length}개`);
  for (const item of recent) {
    console.log(
      `  - ${item.status} ${item.dueAt ?? '시각 없음'} ${item.id} ${normalizeLine(item.text)}`,
    );
  }

  if (mode === 'check') {
    for (const draft of drafts) {
      const headlines = [
        draft.headline,
        ...(draft.story?.images.length ? [draft.story.headline] : []),
      ];
      for (const headline of headlines) {
        const found = findDuplicate(recent, headline);
        console.log(
          `[instagram] check: ${headline} → ${found ? `있음 (${found.id})` : '없음, 만들 예정'}`,
        );
        results.push({
          file: fileName(draft.images[0]?.path ?? ''),
          headline,
          status: 'check',
          bufferPostId: found?.id,
        });
      }
    }
    return results;
  }
  const writeMode: WriteMode = mode;

  const upload = async (images: readonly PublishImage[]) => {
    const assets = [];
    for (const image of images) {
      const asset = await client.uploadImage(image.path, channel.organizationId);
      assets.push({ assetId: asset.id, altText: image.altText });
    }
    return assets;
  };

  for (const draft of drafts) {
    const file = fileName(draft.images[0]?.path ?? '');
    // 실패한 실행을 다시 돌렸을 때 이미 들어간 게시물은 건너뛴다. 첫 줄에 기간·게시물 종류가 다 들어 있다.
    let post: BufferPostSummary | undefined = findDuplicate(recent, draft.headline);
    if (post) {
      console.log(
        `[instagram] 이미 있음, 건너뜀: ${draft.headline} (Buffer ${post.id}, ${post.status})`,
      );
      results.push({
        file,
        headline: draft.headline,
        status: 'skipped_duplicate',
        bufferPostId: post.id,
        dueAt: post.dueAt,
      });
    } else {
      const { warning, ...schedule } = planPostSchedule(writeMode, draft.dueAt);
      if (warning) console.warn(`::warning::[instagram] ${draft.headline}: ${warning}`);
      post = await client.createInstagramPost({
        channelId: channel.id,
        text: draft.caption,
        images: await upload(draft.images),
        ...schedule,
      });
      console.log(
        `[instagram] ${mode}: ${draft.headline} → Buffer ${post.id} (${post.status}, ${post.dueAt ?? '시각 없음'})`,
      );
      results.push({
        file,
        headline: draft.headline,
        status: 'created',
        bufferPostId: post.id,
        dueAt: post.dueAt,
      });
    }

    const { story } = draft;
    if (!story?.images.length) continue;

    // 스토리는 포스트가 이미 있던 경우에도 따로 확인한다. 포스트만 들어가고 스토리에서 실패한 실행을 다시 돌리면 스토리만 채운다.
    const storyHeadline = story.headline;
    const storyFile = fileName(story.images[0].path);
    const existingStory = findDuplicate(recent, storyHeadline);
    if (existingStory) {
      console.log(
        `[instagram] 스토리 이미 있음, 건너뜀: ${storyHeadline} (Buffer ${existingStory.id})`,
      );
      results.push({
        file: storyFile,
        headline: storyHeadline,
        type: 'story',
        status: 'skipped_duplicate',
        bufferPostId: existingStory.id,
        dueAt: existingStory.dueAt,
      });
      continue;
    }

    const schedule = planStorySchedule(writeMode, post.dueAt);
    if (schedule.warning) console.log(`::warning::[instagram] ${draft.label}: ${schedule.warning}`);
    const createdStory = await client.createInstagramPost({
      channelId: channel.id,
      text: storyHeadline,
      images: await upload(story.images),
      type: 'story',
      mode: schedule.mode,
      saveToDraft: schedule.saveToDraft,
      dueAt: schedule.dueAt,
    });
    console.log(
      `[instagram] ${mode}: ${storyHeadline} → Buffer ${createdStory.id} (${createdStory.status}, ${createdStory.dueAt ?? '시각 없음'})`,
    );
    results.push({
      file: storyFile,
      headline: storyHeadline,
      type: 'story',
      status: 'created',
      bufferPostId: createdStory.id,
      dueAt: createdStory.dueAt,
    });
  }

  return results;
}
