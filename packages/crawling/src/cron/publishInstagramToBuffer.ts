import dotenv from 'dotenv';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { BufferClient } from '../instagram/buffer';
import type { BufferChannel, BufferShareMode } from '../instagram/buffer';
import {
  buildAltText,
  buildCaption,
  buildCaptionHeadline,
  toCaptionInput,
} from '../instagram/caption';
import { Manifest, manifestFileName } from '../instagram/manifest';
import { resolvePostDate } from '../instagram/schedule';

dotenv.config();

/**
 * ig-recent-images가 만든 이미지 묶음을 Buffer를 거쳐 인스타그램에 올린다.
 * 게시물 하나 = manifest.posts 한 항목 = 캐러셀 하나(여러 장).
 *
 * IG_PUBLISH_MODE  preview(기본·키 없을 때) | draft | queue | now
 *   preview  Buffer를 부르지 않고 캡션과 올릴 파일만 출력한다.
 *   draft    Buffer 초안으로 넣는다. Buffer에서 보고 직접 예약해야 올라간다. 첫 운영은 이걸로 한다.
 *   queue    Buffer 게시 시간표의 다음 빈 칸에 예약한다.
 *   now      바로 게시한다.
 * IG_POST_DATE     게시일 (기본: 오늘 KST 기준 가장 최근 일요일, ig-recent-images와 같다). out/instagram/<게시일>/manifest.json을 읽는다.
 * IG_MANIFEST      매니페스트 경로를 직접 지정한다 (IG_POST_DATE보다 우선).
 * IG_OUT_DIR       이미지 폴더 (기본 out/instagram).
 * BUFFER_API_KEY   Buffer API 키 (assets:read·assets:write·posts:read·posts:write).
 * BUFFER_CHANNEL_ID 인스타 채널이 여러 개일 때만 지정한다.
 *
 * 결과는 매니페스트 옆 publish.json에 남는다.
 */
type PublishMode = 'preview' | 'draft' | 'queue' | 'now';

const PUBLISH_MODES: readonly PublishMode[] = ['preview', 'draft', 'queue', 'now'];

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

interface PublishResult {
  file: string;
  headline: string;
  status: 'created' | 'skipped_duplicate' | 'preview';
  bufferPostId?: string;
}

const parseMode = (): PublishMode => {
  const raw = (process.env.IG_PUBLISH_MODE || 'preview').trim() as PublishMode;
  if (!PUBLISH_MODES.includes(raw)) {
    throw new Error(`IG_PUBLISH_MODE는 ${PUBLISH_MODES.join(' | ')} 중 하나여야 합니다: ${raw}`);
  }
  if (raw !== 'preview' && !process.env.BUFFER_API_KEY) {
    // 키를 넣기 전에도 예약 실행이 빨간불로 끝나지 않게 미리보기로 돈다. 경고는 Actions 요약에 뜬다.
    console.log(`::warning::BUFFER_API_KEY가 없어 ${raw} 대신 preview로 실행합니다.`);
    return 'preview';
  }
  return raw;
};

const resolveManifestPath = (): string =>
  process.env.IG_MANIFEST ||
  join(process.env.IG_OUT_DIR || 'out/instagram', resolvePostDate(), manifestFileName);

/** 자동 게시가 되는 채널 하나를 고른다. 고를 수 없으면 무엇을 고쳐야 하는지 담아 던진다. */
function pickChannel(channels: BufferChannel[]): BufferChannel {
  const wanted = process.env.BUFFER_CHANNEL_ID;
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

async function main() {
  const mode = parseMode();
  const manifestPath = resolveManifestPath();

  if (!existsSync(manifestPath)) {
    // 게시일이 아니거나 신곡이 없어 이미지를 만들지 않은 날이다. 정상 종료.
    console.log(`[instagram] 매니페스트가 없어 게시할 것이 없습니다: ${manifestPath}`);
    return;
  }

  const manifest = JSON.parse(readFileSync(manifestPath, 'utf-8')) as Manifest;
  const dir = dirname(manifestPath);
  console.log(
    `[instagram] 게시일 ${manifest.postDate} / 게시물 ${manifest.posts.length}개 / 모드 ${mode}`,
  );

  const drafts = manifest.posts.map(post => {
    const captionInput = toCaptionInput(post, manifest.period);
    return {
      post,
      headline: buildCaptionHeadline(captionInput),
      caption: buildCaption(captionInput),
      images: post.files.map((file, index) => ({
        path: join(dir, file),
        altText: buildAltText(captionInput, post.slides[index] ?? [], index, post.files.length),
      })),
    };
  });

  const results: PublishResult[] = [];

  if (mode === 'preview') {
    for (const draft of drafts) {
      console.log(
        `\n----- ${draft.post.edition}-${draft.post.kind} (${draft.images.length}장) -----`,
      );
      console.log(draft.caption);
      results.push({ file: draft.post.files[0], headline: draft.headline, status: 'preview' });
    }
  } else {
    const client = new BufferClient(process.env.BUFFER_API_KEY || '');
    const channel = pickChannel(await client.listInstagramChannels());
    console.log(`[instagram] 채널 ${channel.name} (${channel.id})`);

    const since = new Date(Date.now() - DUPLICATE_LOOKBACK_DAYS * 24 * 60 * 60 * 1000);
    const recent = await client.listRecentPosts(channel.organizationId, channel.id, since);

    for (const draft of drafts) {
      // 실패한 실행을 다시 돌렸을 때 이미 들어간 게시물은 건너뛴다. 첫 줄에 기간·번호 종류·곡 종류가 다 들어 있다.
      const existing = recent.find(post => post.text.split('\n')[0] === draft.headline);
      if (existing) {
        console.log(
          `[instagram] 이미 있음, 건너뜀: ${draft.headline} (Buffer ${existing.id}, ${existing.status})`,
        );
        results.push({
          file: draft.post.files[0],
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
      results.push({
        file: draft.post.files[0],
        headline: draft.headline,
        status: 'created',
        bufferPostId: created.id,
      });
    }
  }

  writeFileSync(
    join(dir, 'publish.json'),
    JSON.stringify({ mode, publishedAt: new Date().toISOString(), results }, null, 2) + '\n',
  );
}

main().catch(error => {
  console.error('[instagram] 게시 실패:', error instanceof Error ? error.message : error);
  process.exit(1);
});
