import dotenv from 'dotenv';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { getTodayKST } from '@repo/constants';

import {
  DEFAULT_ARTIST_OUT_DIR,
  artistManifestFileName,
  buildArtistAltText,
  buildArtistCaption,
  buildArtistCaptionHeadline,
  resolveArtistPostPlan,
} from '../instagram/artistOfMonth';
import type { ArtistOfMonthManifest } from '../instagram/artistOfMonth';
import { parsePublishMode, publishDrafts } from '../instagram/bufferPublish';
import type { PublishDraft } from '../instagram/bufferPublish';

dotenv.config();

/**
 * ig-artist-images가 만든 이달의 아티스트 이미지를 Buffer로 올린다.
 * queue 모드면 매니페스트의 dueAt(게시 달 1일 18:00 KST)으로 예약하고, 그 시각이 지났으면 바로 올린다.
 *
 * IG_PUBLISH_MODE   preview(기본·키 없을 때) | check | draft | queue | now
 * IG_ARTIST_MONTH   결과 달 YYYY-MM (기본: 지난달, ig-artist-images와 같다)
 * IG_OUT_DIR        이미지 폴더 (기본 out/instagram-artist)
 * BUFFER_API_KEY / BUFFER_CHANNEL_ID  신곡 게시와 같다.
 */
async function main() {
  const mode = parsePublishMode();
  const plan = resolveArtistPostPlan(getTodayKST(), process.env.IG_ARTIST_MONTH);
  const manifestPath = join(
    process.env.IG_OUT_DIR || DEFAULT_ARTIST_OUT_DIR,
    plan.month.slice(0, 7),
    artistManifestFileName,
  );

  if (!existsSync(manifestPath)) {
    console.log(`[instagram-artist] 매니페스트가 없어 게시할 것이 없습니다: ${manifestPath}`);
    return;
  }

  const manifest = JSON.parse(readFileSync(manifestPath, 'utf-8')) as ArtistOfMonthManifest;
  const dir = dirname(manifestPath);
  console.log(
    `[instagram-artist] ${manifest.month} ${manifest.artist} / 게시 ${manifest.dueAt} / 모드 ${mode}`,
  );

  const draft: PublishDraft = {
    label: `artist-${manifest.month.slice(0, 7)}`,
    headline: buildArtistCaptionHeadline(manifest.month),
    caption: buildArtistCaption(manifest),
    images: [{ path: join(dir, manifest.file), altText: buildArtistAltText(manifest) }],
    dueAt: manifest.dueAt,
  };

  const results = await publishDrafts([draft], mode);

  writeFileSync(
    join(dir, 'publish.json'),
    JSON.stringify({ mode, publishedAt: new Date().toISOString(), results }, null, 2) + '\n',
  );
}

main().catch(error => {
  console.error('[instagram-artist] 게시 실패:', error instanceof Error ? error.message : error);
  process.exit(1);
});
