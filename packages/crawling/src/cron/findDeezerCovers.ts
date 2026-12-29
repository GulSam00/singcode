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
import {
  buildMusicBrainzQueries,
  parseMusicBrainzRecordings,
  parseRetryAfter,
} from '@/utils/musicBrainzCover';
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

type SearchOutcome = { ok: true; tracks: DeezerTrack[] } | { ok: false; message: string };

interface CoverSource {
  name: 'deezer' | 'caa';
  defaultIntervalMs: number;
  queries: (song: CoverlessSong) => string[];
  search: (query: string) => Promise<SearchOutcome>;
  /** 판정을 통과한 후보의 표지가 실제로 있는지. 없으면 다음 후보로 넘어간다(CAA는 표지 없는 앨범이 많다). */
  hasCover?: (url: string) => Promise<boolean | 'error'>;
}

const SOURCE_NAME = process.env.SONG_IMAGE_COVER_SOURCE?.trim() || 'deezer';
const LOG_FILE = path.join('src', 'assets', `${SOURCE_NAME}CoverLog.txt`);
const SAMPLE_LINES = 30;
// MusicBrainz는 자동 클라이언트에 연락처가 있는 User-Agent를 요구한다(없으면 차단될 수 있다).
const MB_USER_AGENT = 'singcode-crawler/1.0 ( https://github.com/GulSam00/singcode )';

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

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));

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

/**
 * Deezer 트랙 검색. 한도 초과(code 4)는 HTTP 200 + error 본문으로 온다 — 5초 쉬고 한 번만 다시 묻는다.
 * 네트워크 오류·형식 오류는 "못 찾음"과 섞지 않고 오류로 센다.
 */
async function searchDeezer(query: string, retried = false): Promise<SearchOutcome> {
  try {
    const url = new URL('https://api.deezer.com/search');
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
        return searchDeezer(query, true);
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
    return { ok: false, message: errorMessage(error) };
  }
}

/**
 * MusicBrainz 녹음 검색. 한도를 넘으면 503을 준다. GitHub Actions는 공용 IP라 다른 사용자 몫까지 세여
 * 2026-12-29 첫 실행(1.1초 간격, 3·6·12초 재시도)에서 100곡 중 79곡이 503으로 끝났다.
 * 그래서 Retry-After가 오면 그만큼, 없으면 5·15·30·60초를 쉬고 다시 묻는다.
 */
async function searchMusicBrainz(query: string): Promise<SearchOutcome> {
  const url = new URL('https://musicbrainz.org/ws/2/recording');
  url.search = new URLSearchParams({ query, fmt: 'json', limit: '10' }).toString();
  let lastMessage = '';
  let wait = 0;
  for (const backoff of [5_000, 15_000, 30_000, 60_000, null]) {
    if (wait) await sleep(wait);
    try {
      const response = await fetch(url, {
        headers: { 'User-Agent': MB_USER_AGENT, Accept: 'application/json' },
        signal: AbortSignal.timeout(15000),
      });
      if (response.status === 503 || response.status === 429) {
        lastMessage = `HTTP ${response.status}`;
        if (backoff === null) break;
        wait = parseRetryAfter(response.headers.get('retry-after')) ?? backoff;
        continue;
      }
      if (!response.ok) return { ok: false, message: `HTTP ${response.status}` };
      const tracks = parseMusicBrainzRecordings(await response.json());
      if (!tracks) return { ok: false, message: 'recordings가 배열이 아님' };
      return { ok: true, tracks };
    } catch (error) {
      lastMessage = errorMessage(error);
      if (backoff === null) break;
      wait = backoff;
    }
  }
  return { ok: false, message: `재시도 후에도 실패: ${lastMessage}` };
}

/**
 * CAA는 표지가 없으면 404, 있으면 archive.org 파일로 307을 준다. 따라가지 않고 상태만 본다.
 * 5xx·네트워크 오류는 "표지 없음"이 아니라 오류다.
 */
async function caaHasCover(url: string): Promise<boolean | 'error'> {
  try {
    const response = await fetch(url, {
      method: 'HEAD',
      redirect: 'manual',
      headers: { 'User-Agent': MB_USER_AGENT },
      signal: AbortSignal.timeout(15000),
    });
    if (response.status === 404) return false;
    if (response.status >= 200 && response.status < 400) return true;
    return 'error';
  } catch {
    return 'error';
  }
}

const SOURCES: Record<CoverSource['name'], CoverSource> = {
  deezer: {
    name: 'deezer',
    defaultIntervalMs: 300,
    queries: buildDeezerQueries,
    search: query => searchDeezer(query),
  },
  caa: {
    name: 'caa',
    // 한도는 초당 1회지만 공용 IP라 여유를 둔다.
    defaultIntervalMs: 2000,
    queries: buildMusicBrainzQueries,
    search: searchMusicBrainz,
    hasCover: caaHasCover,
  },
};

function resolveSource(): CoverSource {
  if (SOURCE_NAME === 'deezer' || SOURCE_NAME === 'caa') return SOURCES[SOURCE_NAME];
  throw new Error(`SONG_IMAGE_COVER_SOURCE는 deezer 또는 caa: "${SOURCE_NAME}"`);
}

type FindOutcome = { song: CoverlessSong } & (
  | { kind: 'result'; result: DeezerCoverResult }
  | { kind: 'error'; message: string }
);

/**
 * 판정을 통과한 후보의 표지를 확인한다. 표지가 없으면 그 앨범을 빼고 다시 고른다.
 * 맞는 후보가 모두 표지가 없으면 no_cover다.
 */
async function confirmCover(
  source: CoverSource,
  song: CoverlessSong,
  tracks: DeezerTrack[],
): Promise<DeezerCoverResult | { status: 'error'; message: string }> {
  let result = pickDeezerCover(song, tracks);
  if (!source.hasCover) return result;

  let remaining = tracks;
  while (result.status === 'match') {
    const exists = await source.hasCover(result.coverUrl);
    if (exists === 'error')
      return { status: 'error', message: `표지 확인 실패 ${result.coverUrl}` };
    if (exists) return result;

    // 제목·가수는 맞았으니, 이 앨범을 빼고도 맞는 후보가 없으면 "표지 없음"이다.
    const withoutCover = result.track;
    remaining = remaining.filter(track => track.album.id !== withoutCover.album.id);
    result = pickDeezerCover(song, remaining);
    if (result.status !== 'match') return { status: 'no_cover', track: withoutCover };
  }
  return result;
}

/** 검색어를 차례로 시도해 처음 맞은 결과를 쓴다. 다 못 맞추면 가장 원인 파악에 쓸모 있는 실패 사유를 남긴다. */
async function findCover(
  source: CoverSource,
  intervalMs: number,
  song: CoverlessSong,
): Promise<FindOutcome> {
  let last: DeezerCoverResult = { status: 'no_result' };
  for (const query of source.queries(song)) {
    const searched = await source.search(query);
    await sleep(intervalMs);
    if (!searched.ok) return { song, kind: 'error', message: searched.message };

    const result = await confirmCover(source, song, searched.tracks);
    if (result.status === 'error') return { song, kind: 'error', message: result.message };
    if (result.status === 'match') return { song, kind: 'result', result };
    // 제목·가수 중 어느 쪽이라도 맞은 결과가 있으면 그 사유를 남긴다(원인 파악에 더 쓸모 있다).
    if (last.status === 'no_result' || result.status !== 'no_result') last = result;
  }
  return { song, kind: 'result', result: last };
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
