import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { fetchCoverDataUri } from '../instagram/chartCover';
import { DEFAULT_CHART_OUT_DIR, chartManifestFileName } from '../instagram/chartManifest';
import type { ChartManifest, ChartManifestPost } from '../instagram/chartManifest';
import { buildChartSongs, parseChartGenres } from '../instagram/chartPosts';
import type { ChartDbSong, ChartSong } from '../instagram/chartPosts';
import { renderChartSlideJpeg } from '../instagram/renderChartSlide';
import {
  CHART_CYCLE_ANCHOR,
  formatPeriodTitle,
  getChartPeriod,
  isPostingDay,
  resolveChartPostDate,
} from '../instagram/schedule';
import { getSongsByNumTjDB } from '../supabase/getDB';
import { STR_TYPE_LABEL } from '../types';
import type { StrType } from '../types';
import { fetchTjChart } from '../utils/tjChart';

/**
 * 지난 한 주(일~토) TJ 인기곡 순위로 장르마다 1~10위 이미지 한 장씩 만든다.
 * - 순위는 TJ 공식 차트 API(topAndHot100)에 그 주 날짜를 넣어 받는다. chart_rankings(월 단위로 매달 1일 저장)는 쓰지 않는다.
 * - 일본곡 한국어 표기와 금영 번호는 차트 API에 없어 songs 표에서 TJ 번호로 붙인다. songs에 없는 곡은 KY를 "-"로 둔다.
 * - 표지는 차트 응답의 TJ 표지 주소(360px)를 그대로 받는다. 못 받으면 제목 첫 글자 타일.
 * - 매주 수요일에 올린다. 순위 기간은 게시일 직전의 일~토 한 주이고 제목은 "12월 4주차".
 * - 결과는 out/instagram-chart/<게시일>/chart-<장르>.jpg 와 chart-manifest.json. 게시는 ig-chart-publish가 한다.
 *
 * IG_POST_DATE=YYYY-MM-DD   게시일 (기본: 오늘 KST 기준 가장 최근 수요일).
 * IG_ENFORCE_CYCLE=true     게시일(수요일)이 아니면 아무것도 하지 않는다. 주 1회 cron이 날짜를 넘겨 밀렸을 때를 막는다.
 * IG_CHART_GENRES=all,...   만들 장르(StrType 값, 쉼표 구분). 기본 all,ballad,jpop,pop,rock_metal,rap_hiphop. 이 순서가 캐러셀 장 순서다.
 * IG_OUT_DIR=out/instagram-chart  출력 폴더.
 */

async function loadChartCovers(songs: readonly ChartSong[]): Promise<Map<number, string>> {
  const entries = await Promise.all(
    songs.map(async song => {
      const uri = song.coverUrl ? await fetchCoverDataUri(song.coverUrl) : null;
      return uri ? ([song.rank, uri] as const) : null;
    }),
  );
  return new Map(entries.filter(entry => entry !== null));
}

async function buildGenre(genre: StrType, period: ChartManifest['period']) {
  const items = await fetchTjChart(genre, period.from, period.to);
  // 순위 범위(1~10위) 고르기는 buildChartSongs 한 곳에서만 한다. 먼저 DB 없이 골라 그 번호만 묻는다.
  const numTjs = buildChartSongs(items, new Map()).map(song => song.num_tj);
  const dbSongs = await getSongsByNumTjDB(numTjs);
  const dbByNumTj = new Map<string, ChartDbSong>(
    dbSongs.filter(song => song.num_tj).map(song => [String(song.num_tj), song]),
  );
  return buildChartSongs(items, dbByNumTj);
}

async function main() {
  const postDate = resolveChartPostDate();
  if (process.env.IG_ENFORCE_CYCLE === 'true' && !isPostingDay(postDate, CHART_CYCLE_ANCHOR)) {
    console.log(`[instagram-chart] ${postDate}은 게시일(수요일)이 아니어서 건너뜁니다.`);
    return;
  }

  const period = getChartPeriod(postDate);
  const periodLabel = formatPeriodTitle(period.from, period.to);
  const genres = parseChartGenres(process.env.IG_CHART_GENRES);
  const dir = join(process.env.IG_OUT_DIR || DEFAULT_CHART_OUT_DIR, postDate);
  const posts: ChartManifestPost[] = [];
  const failedGenres: StrType[] = [];

  console.log(
    `[instagram-chart] 게시일 ${postDate} / 순위 기간 ${period.from} ~ ${period.to} / ${periodLabel}`,
  );

  for (const genre of genres) {
    const label = STR_TYPE_LABEL[genre];
    try {
      const songs = await buildGenre(genre, period);
      if (songs.length === 0) {
        console.log(`[instagram-chart] ${label} 순위가 비어 건너뜁니다.`);
        continue;
      }

      const covers = await loadChartCovers(songs);
      const file = `chart-${genre}.jpg`;
      mkdirSync(dir, { recursive: true });
      writeFileSync(
        join(dir, file),
        await renderChartSlideJpeg(songs, { genre, periodLabel, covers }),
      );

      const missingCoverRanks = songs.map(song => song.rank).filter(rank => !covers.has(rank));
      const missingDb = songs.filter(song => !song.songId).length;
      const missingKy = songs.filter(song => !song.num_ky).length;
      posts.push({ genre, file, songs, missingCoverRanks });
      console.log(
        `[instagram-chart] ${label} ${songs.length}곡 → ${file} ` +
          `(표지 없음 ${missingCoverRanks.length}, songs 미매칭 ${missingDb}, KY 없음 ${missingKy})`,
      );
    } catch (error) {
      // 한 장르가 실패해도 나머지 장르는 만든다. 다만 하나라도 실패하면 exit code 1로 알린다.
      failedGenres.push(genre);
      console.error(`[instagram-chart] ${label} 실패:`, error);
    }
  }

  if (posts.length > 0) {
    const manifest: ChartManifest = {
      postDate,
      period,
      periodLabel,
      generatedAt: new Date().toISOString(),
      posts,
    };
    writeFileSync(join(dir, chartManifestFileName), JSON.stringify(manifest, null, 2) + '\n');
    console.log(`[instagram-chart] 데이터 기록: ${join(dir, chartManifestFileName)}`);
  } else {
    console.log('[instagram-chart] 만들 이미지가 없습니다.');
  }

  if (failedGenres.length > 0) {
    throw new Error(`장르 ${failedGenres.join(', ')} 이미지를 만들지 못했습니다.`);
  }
}

main().catch(error => {
  console.error('[instagram-chart] 이미지 생성 실패:', error);
  process.exit(1);
});
