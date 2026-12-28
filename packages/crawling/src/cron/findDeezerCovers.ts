import fs from 'fs';
import path from 'path';

import {
  type CoverlessSong,
  countKyCoversDB,
  getCoverlessKySongsSampleDB,
  getCoverlessSongsSinceDB,
} from '@/supabase/songImagesDB';
import {
  type DeezerCoverResult,
  type DeezerTrack,
  buildDeezerQueries,
  parseDeezerTrack,
  pickDeezerCover,
} from '@/utils/deezerCover';
import { CURRENT_SEARCH_YM, resolveSongImageSearchYm } from '@/utils/songImagePlan';

/**
 * TJ에 표지가 없는 곡의 앨범 표지를 Deezer에서 찾는다 — **지금은 드라이런 전용**이다.
 * 이슈: docs/issues/20261227-2150-song-album-images.md (출처 2순위)
 *
 * 무엇을 세나
 * 1. 금영 번호가 있는 곡 중 표지가 없는 곡 수 (개수만 센다)
 * 2. 신곡(release가 이번 달 1일 이후, 1~3일은 지난달 1일) 중 표지가 없는 곡을 Deezer에서 찾아 본 결과
 * 3. 금영 곡 중 표지 없는 곡 표본(SONG_IMAGE_DEEZER_KY_SAMPLE곡)을 찾아 본 결과 — 과거 곡까지 넓힐지 판단용
 *
 * Storage·DB에 쓰지 않는다. 저장을 붙일 때 "못 찾음" 기록(재시도 간격)용 스키마가 함께 필요하다.
 *
 * 환경변수
 * - SONG_IMAGE_DEEZER_SINCE: 신곡 기준일 YYYY-MM-DD (기본: recent-tj와 같은 기본 월의 1일)
 * - SONG_IMAGE_DEEZER_KY_SAMPLE: 금영 곡 표본 수 (기본 100, 0이면 생략)
 * - SONG_IMAGE_DEEZER_INTERVAL_MS: Deezer 요청 간격 (기본 300ms. Deezer 한도는 IP당 5초 50회)
 */

const LOG_FILE = path.join('src', 'assets', 'deezerCoverLog.txt');
const DEEZER_SEARCH_URL = 'https://api.deezer.com/search';
const SAMPLE_LINES = 30;

const KY_SAMPLE = readInt('SONG_IMAGE_DEEZER_KY_SAMPLE', 100);
const INTERVAL_MS = readInt('SONG_IMAGE_DEEZER_INTERVAL_MS', 300);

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

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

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

type SearchOutcome = { ok: true; tracks: DeezerTrack[] } | { ok: false; message: string };

/**
 * Deezer 트랙 검색. 한도 초과(code 4)는 HTTP 200 + error 본문으로 온다 — 5초 쉬고 한 번만 다시 묻는다.
 * 네트워크 오류·형식 오류는 "못 찾음"과 섞지 않고 오류로 센다.
 */
async function searchTracks(query: string, retried = false): Promise<SearchOutcome> {
  try {
    const url = new URL(DEEZER_SEARCH_URL);
    url.search = new URLSearchParams({ q: query, limit: '10' }).toString();
    const response = await fetch(url, { signal: AbortSignal.timeout(10000) });
    if (!response.ok) return { ok: false, message: `HTTP ${response.status}` };
    const data: unknown = await response.json();
    if (typeof data !== 'object' || data === null)
      return { ok: false, message: '응답이 객체가 아님' };

    const body = data as { data?: unknown; error?: { code?: number; message?: string } };
    if (body.error) {
      if (body.error.code === 4 && !retried) {
        await sleep(5000);
        return searchTracks(query, true);
      }
      return { ok: false, message: `Deezer 오류 ${body.error.code}: ${body.error.message}` };
    }
    if (!Array.isArray(body.data)) return { ok: false, message: 'data가 배열이 아님' };

    return {
      ok: true,
      tracks: body.data
        .map(parseDeezerTrack)
        .filter((track): track is DeezerTrack => track !== null),
    };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) };
  }
}

type FindOutcome = { song: CoverlessSong } & (
  | { kind: 'result'; result: DeezerCoverResult }
  | { kind: 'error'; message: string }
);

/** 검색어를 차례로 시도해 처음 맞은 결과를 쓴다. 다 못 맞추면 마지막 검색어의 실패 사유를 남긴다. */
async function findCover(song: CoverlessSong): Promise<FindOutcome> {
  let last: DeezerCoverResult = { status: 'no_result' };
  for (const query of buildDeezerQueries(song)) {
    const searched = await searchTracks(query);
    await sleep(INTERVAL_MS);
    if (!searched.ok) return { song, kind: 'error', message: searched.message };

    const result = pickDeezerCover(song, searched.tracks);
    if (result.status === 'match') return { song, kind: 'result', result };
    // 제목·가수 중 어느 쪽이라도 맞은 결과가 있으면 그 사유를 남긴다(원인 파악에 더 쓸모 있다).
    if (last.status === 'no_result' || result.status !== 'no_result') last = result;
  }
  return { song, kind: 'result', result: last };
}

const describe = (song: CoverlessSong) => `${song.title} / ${song.artist}`;
const describeTrack = (track: DeezerTrack) => `${track.title} / ${track.artist.name}`;

async function runGroup(label: string, songs: CoverlessSong[]) {
  log(`\n--- ${label}: ${songs.length}곡 ---`);
  if (songs.length === 0) return;

  const outcomes: FindOutcome[] = [];
  for (const song of songs) outcomes.push(await findCover(song));

  const count = (status: DeezerCoverResult['status']) =>
    outcomes.filter(o => o.kind === 'result' && o.result.status === status).length;
  const errors = outcomes.filter(o => o.kind === 'error');
  const matched = count('match');

  log(
    `찾음 ${matched} (${Math.round((matched / songs.length) * 100)}%) / 결과 없음 ${count('no_result')} / ` +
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
  log(`\n=== find-deezer-covers ${new Date().toISOString()} (DRY RUN) ===`);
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
  await runGroup(`신곡 ${since}~`, recent);

  if (KY_SAMPLE > 0) await runGroup(`금영 곡 표본`, await getCoverlessKySongsSampleDB(KY_SAMPLE));

  log('\n드라이런이라 Storage·DB에 쓰지 않았다');
}

main().catch(error => {
  log(
    `예상하지 못한 오류: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`,
  );
  process.exit(1);
});
