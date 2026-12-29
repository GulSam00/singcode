import axios from 'axios';

import { type MananaKySong, parseMananaResponse } from './kyMananaCandidates';
import { titleKeys } from './songMatchPrecheck';

/**
 * manana(api.manana.kr)의 금영 곡 전체 목록을 한 번에 받아 메모리에 색인한다.
 *
 * 곡마다 제목 검색 API를 부르면 8만 곡에 8만 번 요청이다. 대신 번호 부분 검색(/no/{문자열})이
 * "그 문자열을 포함한 번호"를 모두 돌려준다는 점을 쓴다. 금영 번호는 세 자리 이상(101~99999, 2026-12 실측)이라
 * 두 자리 문자열 00~99 100번이면 모든 번호가 적어도 한 번 나온다. 실측 57,035곡, 약 40초.
 *
 * manana는 금영 신곡 반영이 두 달 정도 늦다(2026-12-29 기준 최신 발매일 2026-11-01).
 * 그래서 신곡은 이 목록에 없을 수 있고, 매주 크롤링은 여기서 못 찾으면 YouTube 금영 채널로 넘어간다.
 */

const MANANA_NO_URL = 'https://api.manana.kr/karaoke/no';
const REQUEST_TIMEOUT_MS = 60_000;
const CONCURRENCY = 4;
const MAX_RETRY = 3;

/** 금영 번호 최소 자릿수. 이보다 짧은 번호가 생기면 두 자리 검색으로는 빠질 수 있다(한 자리 검색은 HTTP 412). */
const MIN_KY_DIGITS = 3;

export interface KyCatalog {
  /** 번호 → 곡 */
  byNumber: ReadonlyMap<string, MananaKySong>;
  /** 제목 키(titleKeys) → 번호들 */
  byTitleKey: ReadonlyMap<string, readonly string[]>;
}

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/** 받은 행들로 색인을 만든다. 같은 번호는 마지막 행이 이긴다(내용은 같다). 순수 함수. */
export const buildKyCatalog = (songs: readonly MananaKySong[]): KyCatalog => {
  const byNumber = new Map<string, MananaKySong>();
  for (const song of songs) {
    const no = song.no.trim();
    byNumber.set(no, { ...song, no });
  }

  const byTitleKey = new Map<string, string[]>();
  for (const [no, song] of byNumber) {
    for (const key of titleKeys(song.title)) {
      const list = byTitleKey.get(key);
      if (list) list.push(no);
      else byTitleKey.set(key, [no]);
    }
  }
  return { byNumber, byTitleKey };
};

/**
 * 이 제목과 키를 하나라도 공유하는 금영 곡. 가수는 보지 않는다(후보 고르기는 pickKyCandidates가 한다).
 * 번역 제목처럼 키가 겹치지 않는 곡은 못 찾는다 — 그건 YouTube 단계 몫이다.
 */
export const lookupKyByTitle = (catalog: KyCatalog, title: string): MananaKySong[] => {
  const numbers = new Set<string>();
  for (const key of titleKeys(title)) {
    for (const no of catalog.byTitleKey.get(key) ?? []) numbers.add(no);
  }
  return [...numbers].flatMap(no => {
    const song = catalog.byNumber.get(no);
    return song ? [song] : [];
  });
};

const fetchByNumberFragment = async (fragment: string): Promise<MananaKySong[]> => {
  let lastError: unknown;
  for (let attempt = 1; attempt <= MAX_RETRY; attempt++) {
    try {
      const { data } = await axios.get<unknown>(`${MANANA_NO_URL}/${fragment}/kumyoung.json`, {
        timeout: REQUEST_TIMEOUT_MS,
      });
      const parsed = parseMananaResponse(data);
      if (parsed.status === 'error') throw new Error(parsed.message);
      return parsed.status === 'found' ? parsed.songs : [];
    } catch (error) {
      lastError = error;
      await sleep(1000 * 2 ** (attempt - 1));
    }
  }
  throw new Error(
    `manana /no/${fragment} 조회 실패: ${lastError instanceof Error ? lastError.message : String(lastError)}`,
  );
};

/**
 * 금영 전체 목록을 받는다. 조각 하나라도 끝내 실패하면 예외 — 목록이 빠진 채로 돌면
 * 있는 번호를 "목록에 없음"으로 잘못 분류하기 때문이다.
 */
export const fetchKyCatalog = async (): Promise<KyCatalog> => {
  const fragments = Array.from({ length: 100 }, (_, i) => String(i).padStart(2, '0'));
  const songs: MananaKySong[] = [];

  for (let i = 0; i < fragments.length; i += CONCURRENCY) {
    const chunk = fragments.slice(i, i + CONCURRENCY);
    const results = await Promise.all(chunk.map(fetchByNumberFragment));
    for (const rows of results) songs.push(...rows);
  }

  const catalog = buildKyCatalog(songs);
  const short = [...catalog.byNumber.keys()].filter(no => no.length < MIN_KY_DIGITS);
  if (short.length > 0) {
    console.warn(
      `⚠️ ${MIN_KY_DIGITS}자리보다 짧은 금영 번호 ${short.length}개 — 목록이 빠졌을 수 있다: ${short.slice(0, 5).join(', ')}`,
    );
  }
  console.log(`📚 금영 전체 목록 ${catalog.byNumber.size}곡 (manana)`);
  return catalog;
};
