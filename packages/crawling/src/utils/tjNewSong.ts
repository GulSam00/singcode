import { toKSTDateString } from '@repo/constants';

import type { Song } from '../types';

import { normalizeInvisible } from './normalizeInvisible';
import { parseText } from './parseString';

/**
 * TJ 월별 신곡 API (`POST legacy/api/newSongOfMonth`, 폼 인자 `searchYm=YYYYMM`).
 * 최신곡 페이지(`/song/recent_song`)가 내부적으로 부르는 비공식 API라 예고 없이 바뀔 수 있다.
 * 그래서 응답을 손으로 검증하고, 형태가 어긋나면 조용히 0곡으로 넘기지 않고 실패로 돌려준다.
 *
 * 인자로 준 달의 1일부터 **오늘까지**의 신곡을 돌려준다(2026-12 실측: 202611 → 11-01~12-18, 386곡).
 * 성공은 resultCode "99"다. 형식이 틀린 searchYm에는 "98"과 문자열 resultData가 온다.
 */
export const TJ_NEW_SONG_URL = 'https://www.tjmedia.com/legacy/api/newSongOfMonth';

const SUCCESS_CODE = '99';
const REQUEST_TIMEOUT = 15000;
const MAX_RETRY = 3;
// 기본 fetch UA로는 막힐 수 있어 브라우저처럼 보낸다.
const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

/** 매달 1~3일(KST)에는 지난달부터 조회한다. 월말 늦게 올라온 곡을 월이 바뀐 직후에도 놓치지 않기 위해서다. */
export const PREV_MONTH_GRACE_DAYS = 3;

export interface TjNewSongItem {
  pro: number; // TJ 번호
  indexTitle: string;
  indexSong: string; // 가수
  publishdate: string; // YYYY-MM-DD
  mv_yn?: string | null;
  icongubun?: string | null; // 실측상 늘 빈 문자열이다. 뱃지는 tj-badges가 채운다.
  word?: string | null;
  com?: string | null;
  /** 이미지가 없는 곡은 null로 온다(2014-01 이후 32,521곡 중 65곡, 2026-12 실측). */
  thumbnailImg?: string | null;
}

/** 응답 껍데기. 항목은 하나씩 따로 검증하므로 여기서는 unknown으로 둔다. */
export interface TjNewSongResponse {
  resultCode: string;
  resultMsg?: string;
  resultData: { itemsTotalCount?: number; items: unknown[] };
}

export type FetchTjNewSongResult =
  | { status: 'ok'; items: unknown[] }
  | { status: 'error'; message: string };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * 선택 필드는 없거나(undefined) null이거나 문자열이다.
 * TJ는 값이 없을 때 키를 빼지 않고 null을 보낸다. null을 거부하면 곡 자체가 '형식 오류'로 빠진다.
 */
const isOptionalString = (value: unknown) =>
  value === undefined || value === null || typeof value === 'string';

const isValidDate = (value: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
};

/** 성공 응답(resultCode "99")이고 resultData.items가 배열인지. */
export function isTjNewSongResponse(value: unknown): value is TjNewSongResponse {
  if (!isRecord(value)) return false;
  if (value.resultCode !== SUCCESS_CODE) return false;
  if (!isRecord(value.resultData)) return false;
  return Array.isArray(value.resultData.items);
}

/** 곡 한 건의 필수 필드(번호·제목·가수·발매일)와 선택 필드 타입을 확인한다. 선택 필드가 비어도 곡은 살린다. */
export function isTjNewSongItem(value: unknown): value is TjNewSongItem {
  if (!isRecord(value)) return false;

  const { pro, indexTitle, indexSong, publishdate } = value;
  if (typeof pro !== 'number' || !Number.isInteger(pro) || pro <= 0) return false;
  if (typeof indexTitle !== 'string' || typeof indexSong !== 'string') return false;
  if (typeof publishdate !== 'string' || !isValidDate(publishdate)) return false;

  return ['mv_yn', 'icongubun', 'word', 'com', 'thumbnailImg'].every(key =>
    isOptionalString(value[key]),
  );
}

/** 응답이 어떻게 어긋났는지 로그에 남길 짧은 설명 */
export function describeInvalidResponse(value: unknown): string {
  if (!isRecord(value)) return `응답이 객체가 아님 (${typeof value})`;
  if (value.resultCode !== SUCCESS_CODE) {
    return `resultCode=${String(value.resultCode)} resultMsg=${String(value.resultMsg)}`;
  }
  if (!isRecord(value.resultData)) return 'resultData가 객체가 아님';
  return 'resultData.items가 배열이 아님';
}

export type MapItemResult = { status: 'ok'; song: Song } | { status: 'invalid'; reason: string };

/**
 * API 항목 → songs 행.
 * 제목·가수는 기존 크롤러와 같은 parseText(괄호 태그·기호 제거)를 거친 뒤 보이지 않는 문자를 지운다.
 * TJ가 제목·가수 앞뒤에 U+FE0F를 붙여 보내는 일이 잦다(2026-12 실측: 386곡 중 365곡).
 */
export function mapTjNewSongItem(value: unknown): MapItemResult {
  if (!isTjNewSongItem(value)) {
    return { status: 'invalid', reason: `필드 형식 불일치: ${safeJson(value)}` };
  }

  const title = normalizeInvisible(parseText(value.indexTitle));
  const artist = normalizeInvisible(parseText(value.indexSong));
  if (!title || !artist) {
    return { status: 'invalid', reason: `제목 또는 가수가 비었음: pro=${value.pro}` };
  }

  return {
    status: 'ok',
    song: {
      title,
      artist,
      num_tj: String(value.pro),
      num_ky: null,
      release: value.publishdate,
    },
  };
}

const safeJson = (value: unknown) => {
  try {
    return JSON.stringify(value).slice(0, 200);
  } catch {
    return String(value);
  }
};

const SEARCH_YM_PATTERN = /^(\d{4})(0[1-9]|1[0-2])$/;

/** 'YYYY-MM-DD'의 달에서 delta개월 이동한 'YYYYMM' */
const shiftMonth = (year: number, month: number, delta: number) => {
  const index = year * 12 + (month - 1) + delta;
  const y = Math.floor(index / 12);
  const m = (index % 12) + 1;
  return `${y}${String(m).padStart(2, '0')}`;
};

/**
 * 기본 조회 시작 월(YYYYMM). KST 기준 이번 달이고, 1~3일에는 지난달이다.
 * API가 시작 월부터 오늘까지를 주므로 지난달을 줘도 이번 달 곡이 함께 온다.
 */
export function getDefaultSearchYm(now: Date = new Date()): string {
  const [year, month, day] = toKSTDateString(now).split('-').map(Number);
  return shiftMonth(year, month, day <= PREV_MONTH_GRACE_DAYS ? -1 : 0);
}

export type ResolveSearchYmResult = { ok: true; searchYm: string } | { ok: false; reason: string };

/**
 * `RECENT_TJ_SEARCH_YM` 값을 검증한다. 비어 있으면 기본값을 쓴다.
 * 형식이 틀렸거나 KST 이번 달보다 뒤면 거부한다 — 미래 달은 API가 0곡을 돌려줘 실패와 구분이 안 된다.
 */
export function resolveSearchYm(
  raw: string | undefined,
  now: Date = new Date(),
): ResolveSearchYmResult {
  const value = raw?.trim();
  if (!value) return { ok: true, searchYm: getDefaultSearchYm(now) };

  if (!SEARCH_YM_PATTERN.test(value)) {
    return { ok: false, reason: `RECENT_TJ_SEARCH_YM은 YYYYMM 형식이어야 한다: "${value}"` };
  }

  const [year, month] = toKSTDateString(now).split('-').map(Number);
  const currentYm = shiftMonth(year, month, 0);
  if (value > currentYm) {
    return { ok: false, reason: `RECENT_TJ_SEARCH_YM이 이번 달(${currentYm})보다 뒤다: ${value}` };
  }

  return { ok: true, searchYm: value };
}

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/**
 * API를 호출해 검증된 응답의 항목 배열을 돌려준다.
 * 네트워크·HTTP 오류는 지수 백오프로 3회까지 재시도하고, 응답 형태가 어긋나면 재시도 없이 실패로 돌려준다.
 */
export async function fetchTjNewSongs(searchYm: string): Promise<FetchTjNewSongResult> {
  for (let attempt = 1; attempt <= MAX_RETRY; attempt++) {
    let body: unknown;
    try {
      const response = await fetch(TJ_NEW_SONG_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
          'User-Agent': USER_AGENT,
        },
        body: new URLSearchParams({ searchYm }).toString(),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      body = await response.json();
    } catch (error) {
      if (attempt === MAX_RETRY) return { status: 'error', message: (error as Error).message };
      await sleep(1000 * 2 ** (attempt - 1)); // 1s → 2s
      continue;
    }

    if (!isTjNewSongResponse(body)) {
      return { status: 'error', message: `응답 형식 불일치: ${describeInvalidResponse(body)}` };
    }
    return { status: 'ok', items: body.resultData.items };
  }

  return { status: 'error', message: 'unreachable' };
}
