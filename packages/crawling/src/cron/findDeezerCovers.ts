import fs from 'fs';
import path from 'path';

import {
  COVER_SOURCES,
  type CoverSource,
  type FindOutcome,
  findCover,
} from '@/crawling/coverSources';
import {
  type CoverlessSong,
  countKyCoversDB,
  getCoverlessKySongsSampleDB,
  getCoverlessSongsSinceDB,
} from '@/supabase/songImagesDB';
import type { DeezerCoverResult, DeezerTrack } from '@/utils/deezerCover';
import { CURRENT_SEARCH_YM, resolveSongImageSearchYm } from '@/utils/songImagePlan';

/**
 * TJ에 표지가 없는 곡의 앨범 표지를 외부 출처에서 찾아 본다 — **드라이런 전용**이다.
 * 이슈: docs/issues/20261227-2150-song-album-images.md
 *
 * 출처 (SONG_IMAGE_COVER_SOURCE)
 * - deezer: Deezer 트랙 검색. **약관상 저장할 수 없다**(API 약관 III-4 로컬 사본·별도 DB 금지). 매칭률 비교용으로만 남긴다.
 * - caa: MusicBrainz 녹음 검색 → Cover Art Archive 표지. 저장 후보 출처다.
 *
 * 무엇을 세나
 * 1. 금영 번호가 있는 곡 중 표지가 없는 곡 수 (개수만 센다)
 * 2. 신곡(release가 이번 달 1일 이후, 1~3일은 지난달 1일) 중 표지가 없는 곡을 찾아 본 결과
 * 3. 금영 곡 중 표지 없는 곡 표본(id 순 앞에서 SONG_IMAGE_DEEZER_KY_SAMPLE곡)을 찾아 본 결과 — 출처끼리 같은 곡으로 비교된다
 *
 * Storage·DB에 쓰지 않는다. 저장을 붙일 때 "못 찾음" 기록(재시도 간격)용 스키마가 함께 필요하다.
 *
 * 환경변수
 * - SONG_IMAGE_COVER_SOURCE: deezer(기본) | caa
 * - SONG_IMAGE_DEEZER_SINCE: 신곡 기준일 YYYY-MM-DD (기본: recent-tj와 같은 기본 월의 1일)
 * - SONG_IMAGE_DEEZER_KY_SAMPLE: 금영 곡 표본 수 (기본 100, 0이면 생략)
 * - SONG_IMAGE_DEEZER_INTERVAL_MS: 요청 간격 (기본 deezer 300ms — 한도 IP당 5초 50회, caa 2000ms — MusicBrainz 한도 초당 1회 + 공용 IP 여유)
 * - SONG_IMAGE_COVER_MAX_MINUTES: 찾기에 쓸 시간 (기본 75분. 워크플로 90분 제한 안쪽에서 남은 곡은 "시간 초과"로 센다)
 */

const SOURCE_NAME = process.env.SONG_IMAGE_COVER_SOURCE?.trim() || 'deezer';
const LOG_FILE = path.join('src', 'assets', `${SOURCE_NAME}CoverLog.txt`);
const SAMPLE_LINES = 30;

const KY_SAMPLE = readInt('SONG_IMAGE_DEEZER_KY_SAMPLE', 100);
const DEADLINE = Date.now() + readInt('SONG_IMAGE_COVER_MAX_MINUTES', 75) * 60_000;

function readInt(name: string, fallback: number): number {
  const raw = process.env[name]?.trim();
  if (!raw) return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 0)
    throw new Error(`${name}는 0 이상의 정수여야 한다: "${raw}"`);
  return value;
}

function log(message: string) {
  console.log(message);
  fs.appendFileSync(LOG_FILE, message + '\n', 'utf-8');
}

function resolveSince(): string {
  const raw = process.env.SONG_IMAGE_DEEZER_SINCE?.trim();
  if (raw) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(raw))
      throw new Error(`SONG_IMAGE_DEEZER_SINCE는 YYYY-MM-DD: "${raw}"`);
    return raw;
  }
  const resolved = resolveSongImageSearchYm(CURRENT_SEARCH_YM);
  if (!resolved.ok) throw new Error(resolved.reason);
  return `${resolved.searchYm.slice(0, 4)}-${resolved.searchYm.slice(4)}-01`;
}

function resolveSource(): CoverSource {
  if (SOURCE_NAME === 'deezer' || SOURCE_NAME === 'caa') return COVER_SOURCES[SOURCE_NAME];
  throw new Error(`SONG_IMAGE_COVER_SOURCE는 deezer 또는 caa: "${SOURCE_NAME}"`);
}

const describe = (song: CoverlessSong) => `${song.title} / ${song.artist}`;
const describeTrack = (track: DeezerTrack) => `${track.title} / ${track.artist.name}`;

async function runGroup(
  source: CoverSource,
  intervalMs: number,
  label: string,
  songs: CoverlessSong[],
) {
  log(`\n--- ${label}: ${songs.length}곡 ---`);
  if (songs.length === 0) return;

  const outcomes: FindOutcome[] = [];
  let skipped = 0;
  for (const song of songs) {
    if (Date.now() > DEADLINE) {
      skipped++;
      continue;
    }
    outcomes.push(await findCover(source, intervalMs, song));
  }
  if (skipped)
    log(`시간 초과로 ${skipped}곡은 찾지 않았다 (아래 비율은 찾아 본 ${outcomes.length}곡 기준)`);

  const count = (status: DeezerCoverResult['status']) =>
    outcomes.filter(o => o.kind === 'result' && o.result.status === status).length;
  const errors = outcomes.filter(o => o.kind === 'error');
  const matched = count('match');

  const tried = outcomes.length || 1;
  log(
    `찾음 ${matched} (${Math.round((matched / tried) * 100)}%) / 결과 없음 ${count('no_result')} / ` +
      `제목 불일치 ${count('title_mismatch')} / 가수 불일치 ${count('artist_mismatch')} / ` +
      `다른 음원(MR 등) ${count('other_version')} / 표지 없음 ${count('no_cover')} / 오류 ${errors.length}`,
  );

  const lines = (status: DeezerCoverResult['status']) =>
    outcomes.flatMap(o => {
      if (o.kind !== 'result' || o.result.status !== status) return [];
      const r = o.result;
      const found =
        r.status === 'match' || r.status === 'no_cover'
          ? r.track
          : 'closest' in r
            ? r.closest
            : null;
      return [`  ${describe(o.song)}  ⇄  ${found ? describeTrack(found) : '-'}`];
    });

  log('[찾음 — 눈으로 확인용]');
  lines('match').slice(0, SAMPLE_LINES).forEach(log);
  log('[가수 불일치 — 별칭 사전이 필요한지 보는 용]');
  lines('artist_mismatch').slice(0, SAMPLE_LINES).forEach(log);
  log('[다른 음원 — MR·리믹스라 뺀 것]');
  lines('other_version').slice(0, 10).forEach(log);
  for (const o of errors.slice(0, 10))
    if (o.kind === 'error') log(`  [ERROR] ${describe(o.song)}: ${o.message}`);
}

async function main() {
  const source = resolveSource();
  const intervalMs = readInt('SONG_IMAGE_DEEZER_INTERVAL_MS', source.defaultIntervalMs);
  log(`\n=== find-covers source=${source.name} ${new Date().toISOString()} (DRY RUN) ===`);
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_KEY) {
    log('SUPABASE_URL·SUPABASE_KEY가 필요하다');
    process.exit(1);
  }

  const counts = await countKyCoversDB();
  log(
    `금영 번호가 있는 곡 ${counts.kySongs}곡 중 표지 없음 ${counts.kySongsWithoutCover}곡 ` +
      `(${counts.kySongs ? Math.round((counts.kySongsWithoutCover / counts.kySongs) * 100) : 0}%)`,
  );

  const since = resolveSince();
  const recent = await getCoverlessSongsSinceDB(since);
  log(
    `신곡(${since} 이후) 중 표지 없음 ${recent.length}곡, 그중 금영 번호 있음 ${recent.filter(s => s.num_ky).length}곡`,
  );
  await runGroup(source, intervalMs, `신곡 ${since}~`, recent);

  if (KY_SAMPLE > 0)
    await runGroup(
      source,
      intervalMs,
      `금영 곡 표본`,
      await getCoverlessKySongsSampleDB(KY_SAMPLE),
    );

  log('\n드라이런이라 Storage·DB에 쓰지 않았다');
}

main().catch(error => {
  log(
    `예상하지 못한 오류: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`,
  );
  process.exit(1);
});
