import dotenv from 'dotenv';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { parsePublishMode, publishDrafts } from '../instagram/bufferPublish';
import type { PublishDraft } from '../instagram/bufferPublish';
import {
  buildChartAltText,
  buildChartCaption,
  buildChartCaptionHeadline,
} from '../instagram/chartCaption';
import { DEFAULT_CHART_OUT_DIR, chartManifestFileName } from '../instagram/chartManifest';
import type { ChartManifest } from '../instagram/chartManifest';
import { resolveChartPostDate } from '../instagram/schedule';

dotenv.config();

/**
 * ig-chart-images가 만든 장르별 인기곡 이미지를 Buffer를 거쳐 인스타그램 캐러셀 하나로 올린다(장르 하나 = 한 장).
 *
 * IG_PUBLISH_MODE  preview(기본·키 없을 때) | draft | queue | now (instagram/bufferPublish.ts)
 * IG_POST_DATE     게시일 (기본: 오늘 KST 기준 가장 최근 수요일, ig-chart-images와 같다).
 * IG_MANIFEST      매니페스트 경로를 직접 지정한다 (IG_POST_DATE보다 우선).
 * IG_OUT_DIR       이미지 폴더 (기본 out/instagram-chart).
 * BUFFER_API_KEY / BUFFER_CHANNEL_ID  신곡 게시와 같다.
 *
 * 결과는 매니페스트 옆 publish.json에 남는다.
 */
const resolveManifestPath = (): string =>
  process.env.IG_MANIFEST ||
  join(
    process.env.IG_OUT_DIR || DEFAULT_CHART_OUT_DIR,
    resolveChartPostDate(),
    chartManifestFileName,
  );

async function main() {
  const mode = parsePublishMode();
  const manifestPath = resolveManifestPath();

  if (!existsSync(manifestPath)) {
    // 게시일이 아니라 이미지를 만들지 않은 날이다. 정상 종료.
    console.log(`[instagram-chart] 매니페스트가 없어 게시할 것이 없습니다: ${manifestPath}`);
    return;
  }

  const manifest = JSON.parse(readFileSync(manifestPath, 'utf-8')) as ChartManifest;
  if (manifest.posts.length === 0) {
    console.log('[instagram-chart] 매니페스트에 이미지가 없어 게시할 것이 없습니다.');
    return;
  }

  const dir = dirname(manifestPath);
  console.log(
    `[instagram-chart] 게시일 ${manifest.postDate} / ${manifest.periodLabel} / ${manifest.posts.length}장 / 모드 ${mode}`,
  );

  const draft: PublishDraft = {
    label: `chart-${manifest.postDate}`,
    headline: buildChartCaptionHeadline(manifest.period),
    caption: buildChartCaption(manifest),
    images: manifest.posts.map(post => ({
      path: join(dir, post.file),
      altText: buildChartAltText(post, manifest.period),
    })),
  };

  const results = await publishDrafts([draft], mode);

  writeFileSync(
    join(dir, 'publish.json'),
    JSON.stringify({ mode, publishedAt: new Date().toISOString(), results }, null, 2) + '\n',
  );
}

main().catch(error => {
  console.error('[instagram-chart] 게시 실패:', error instanceof Error ? error.message : error);
  process.exit(1);
});
