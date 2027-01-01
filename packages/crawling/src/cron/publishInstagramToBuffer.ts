import dotenv from 'dotenv';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { parsePublishMode, publishDrafts } from '../instagram/bufferPublish';
import type { PublishDraft } from '../instagram/bufferPublish';
import {
  buildAltText,
  buildCaption,
  buildCaptionHeadline,
  buildStoryHeadline,
  toCaptionInput,
} from '../instagram/caption';
import { Manifest, manifestFileName } from '../instagram/manifest';
import { resolvePostDate } from '../instagram/schedule';

dotenv.config();

/**
 * ig-recent-images가 만든 이미지 묶음을 Buffer를 거쳐 인스타그램에 올린다.
 * 게시물 하나 = manifest.posts 한 항목 = 캐러셀 하나(여러 장). 스토리 이미지가 있으면 같은 장을 스토리로도
 * 올리고, queue 모드에서는 포스트가 받은 게시 칸과 같은 시각으로 예약한다.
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
 * 결과는 매니페스트 옆 publish.json에 남는다. Buffer 호출 단계는 instagram/bufferPublish.ts(인기곡 게시와 공유).
 */
const resolveManifestPath = (): string =>
  process.env.IG_MANIFEST ||
  join(process.env.IG_OUT_DIR || 'out/instagram', resolvePostDate(), manifestFileName);

async function main() {
  const mode = parsePublishMode();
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

  const drafts: PublishDraft[] = manifest.posts.map(post => {
    const captionInput = toCaptionInput(post, manifest.period);
    const altText = (index: number) =>
      buildAltText(captionInput, post.slides[index] ?? [], index, post.files.length);
    return {
      label: `${post.edition}-${post.kind}`,
      headline: buildCaptionHeadline(captionInput),
      caption: buildCaption(captionInput),
      images: post.files.map((file, index) => ({ path: join(dir, file), altText: altText(index) })),
      // 스토리 이미지를 만든 실행이면 같은 장을 스토리로도 올린다(포스트와 같은 시각).
      ...(post.storyFiles?.length
        ? {
            story: {
              headline: buildStoryHeadline(captionInput),
              images: post.storyFiles.map((file, index) => ({
                path: join(dir, file),
                altText: altText(index),
              })),
            },
          }
        : {}),
    };
  });

  const results = await publishDrafts(drafts, mode);

  writeFileSync(
    join(dir, 'publish.json'),
    JSON.stringify({ mode, publishedAt: new Date().toISOString(), results }, null, 2) + '\n',
  );
}

main().catch(error => {
  console.error('[instagram] 게시 실패:', error instanceof Error ? error.message : error);
  process.exit(1);
});
