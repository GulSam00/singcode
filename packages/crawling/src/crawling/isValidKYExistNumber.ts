import * as cheerio from 'cheerio';
import { Page } from 'puppeteer';

import { KyNumberCheckResult } from '@/types';

import { normalizeInvisible } from '../utils/normalizeInvisible';
import { type AiJudge, askOpenAI, validateSongMatch } from '../utils/validateSongMatch';

const KY_SEARCH_URL = 'https://kysing.kr/search/?category=1&keyword=';

// 페이지 하나를 기다리는 최대 시간. 예전에는 timeout: 0이라 사이트가 응답하지 않으면 배치가 무한 대기했다.
export const PAGE_TIMEOUT_MS = 30_000;

const toMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** kysing.kr 번호 검색 결과. 판정 없이 금영 쪽 제목·가수만 돌려준다. */
export type KySongLookup =
  | { status: 'found'; title: string; artist: string }
  | { status: 'not_found' }
  | { status: 'error'; message: string };

/**
 * kysing.kr에서 금영 번호 하나를 찾아 제목·가수를 읽는다.
 * kysing.kr은 JS로 쿠키를 굽는 검사 페이지를 먼저 보내서 axios로는 못 받고 브라우저(page)가 필요하다.
 */
const loadKySongPage = async (page: Page, number: string): Promise<KySongLookup> => {
  let html: string;
  try {
    const response = await page.goto(KY_SEARCH_URL + encodeURIComponent(number), {
      waitUntil: 'networkidle2',
      timeout: PAGE_TIMEOUT_MS,
    });
    if (!response || !response.ok()) {
      return {
        status: 'error',
        message: `KY 페이지 응답 이상 (HTTP ${response?.status() ?? '없음'})`,
      };
    }
    html = await page.content();
  } catch (error) {
    return { status: 'error', message: `KY 페이지 로드 실패: ${toMessage(error)}` };
  }

  const $ = cheerio.load(html);
  const title = $('.search_chart_tit').find('.tit').eq(0).text().trim();
  const artist = $('.search_chart_tit').find('.tit').eq(1).text().trim();

  return title && artist ? { status: 'found', title, artist } : { status: 'not_found' };
};

/**
 * kysing.kr에서 금영 번호 하나를 찾아 제목·가수를 읽는다.
 * kysing.kr은 JS로 쿠키(CUPID)를 굽는 검사 페이지를 먼저 보내서 axios로는 못 받고 브라우저(page)가 필요하다.
 * 쿠키가 없거나 만료된 첫 요청은 그 검사 페이지 응답(HTTP 403)이 잡히므로, 오류면 쿠키가 구워진 뒤 한 번 더 연다.
 */
export const fetchKySong = async (page: Page, number: string): Promise<KySongLookup> => {
  const first = await loadKySongPage(page, number);
  return first.status === 'error' ? loadKySongPage(page, number) : first;
};

/**
 * kysing.kr에서 금영 번호를 검색해 (제목, 아티스트)와 같은 곡인지 확인한다.
 *
 * - error: 페이지를 못 받음(타임아웃·네트워크·HTTP 오류) 또는 AI 판정 실패. 호출부는 DB를 건드리지 않는다.
 * - not_found: 페이지는 정상인데 그 번호의 검색 결과가 비어 있음.
 * - mismatch: 결과가 있고 다른 곡으로 판정함(불일치는 AI만 낸다 — 규칙 판정은 일치만 확정한다).
 * - match: 같은 곡.
 *
 * judge는 AI 판정 함수다. 기본은 OpenAI이고, 키 없는 미리보기에서는 다른 함수를 끼운다.
 */
export const checkKYNumber = async (
  page: Page,
  number: string,
  title: string,
  artist: string,
  judge: AiJudge = askOpenAI,
): Promise<KyNumberCheckResult> => {
  const lookup = await fetchKySong(page, number);
  if (lookup.status !== 'found') return lookup;
  const { title: foundTitle, artist: foundArtist } = lookup;

  // 보이지 않는 문자(U+200B·U+FE0F 등)는 양쪽 모두 지우고 비교한다. 규칙 판정으로 일치가 확정되면 AI 호출은 생략된다.
  const inputTitle = normalizeInvisible(title);
  const inputArtist = normalizeInvisible(artist);
  const kyTitle = normalizeInvisible(foundTitle);
  const kyArtist = normalizeInvisible(foundArtist);

  console.log(`(TJ 기준) 검색 쿼리 : ${inputTitle} - ${inputArtist}`);
  console.log(`(KY 노래방) 검색 결과 : ${kyTitle} - ${kyArtist}`);

  try {
    const decision = await validateSongMatch(
      { title: inputTitle, artist: inputArtist },
      { title: kyTitle, artist: kyArtist },
      judge,
    );
    // 판정 경로와 근거를 남긴다. 오판정이 나오면 이 줄로 어느 단계가 왜 그렇게 봤는지 추적한다.
    console.log(
      `곡 일치 판정 : ${decision.same ? '✅ 일치' : '❌ 불일치'} ` +
        `[${decision.path === 'ai' ? 'AI' : '규칙'} | 제목 ${decision.titleRelation}, 가수 ${decision.artistRelation}] ` +
        decision.reason,
    );
    return { status: decision.same ? 'match' : 'mismatch', foundTitle, foundArtist };
  } catch (error) {
    return { status: 'error', message: `AI 판정 실패: ${toMessage(error)}` };
  }
};
