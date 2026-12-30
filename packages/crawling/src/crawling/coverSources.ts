import type { CoverlessSong } from '@/supabase/songImagesDB';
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

/**
 * 외부 출처 표지 검색 (네트워크). 드라이런(findDeezerCovers)과 저장(backfillCaaCovers)이 같이 쓴다.
 * 판정 규칙은 utils/deezerCover.ts의 pickDeezerCover 하나다 — 출처마다 응답을 후보 모양으로 바꿔 넣는다.
 */

export type SearchOutcome = { ok: true; tracks: DeezerTrack[] } | { ok: false; message: string };

export interface CoverSource {
  name: 'deezer' | 'caa';
  defaultIntervalMs: number;
  queries: (song: CoverlessSong) => string[];
  search: (query: string) => Promise<SearchOutcome>;
  /** 판정을 통과한 후보의 표지가 실제로 있는지. 없으면 다음 후보로 넘어간다(CAA는 표지 없는 앨범이 많다). */
  hasCover?: (url: string) => Promise<boolean | 'error'>;
}

// MusicBrainz는 자동 클라이언트에 연락처가 있는 User-Agent를 요구한다(없으면 차단될 수 있다).
export const MB_USER_AGENT = 'singcode-crawler/1.0 ( https://github.com/GulSam00/singcode )';

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));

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

export const COVER_SOURCES: Record<CoverSource['name'], CoverSource> = {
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

export type FindOutcome = { song: CoverlessSong } & (
  | { kind: 'result'; result: DeezerCoverResult }
  | { kind: 'error'; message: string }
);

/**
 * 판정을 통과한 후보의 표지를 확인한다. 표지가 없으면 그 앨범을 빼고 다시 고른다.
 * 맞는 후보가 모두 표지가 없으면 no_cover다.
 */
export async function confirmCover(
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
export async function findCover(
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
