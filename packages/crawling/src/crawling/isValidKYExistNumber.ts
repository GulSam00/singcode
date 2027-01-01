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

// ── 사이트 부담 줄이기 ──────────────────────────────────────────
// 2026-12-29 전체 점검 1회차에서 9,369곡 중 8,792곡이 HTTP 429(요청 과다)로 실패했다.
// 원인: 번호 페이지 하나를 열 때 그림·글꼴·스크립트까지 kysing.kr에 약 90번 요청했다.
// 결과 표는 서버가 그린 HTML에 있으므로, 쿠키(CUPID)를 받은 뒤에는 문서 하나만 받으면 된다(요청 90 → 1).
// 쿠키 검사 페이지(/cupid.js를 부르는 짧은 문서)가 오면 그때만 스크립트를 허용해 쿠키를 굽고 다시 연다.

/** 어느 때든 받지 않는 자원 */
const ALWAYS_BLOCKED = new Set(['image', 'stylesheet', 'font', 'media']);

interface KyPageState {
  /** kysing 번호 페이지를 여는 중일 때만 거른다. 같은 탭으로 YouTube 검색도 하므로 그때는 전부 통과 */
  active: boolean;
  /** 쿠키 검사를 통과하려고 스크립트를 허용하는 중 */
  allowScripts: boolean;
}

const pageStates = new WeakMap<Page, KyPageState>();

const prepareKyPage = async (page: Page): Promise<KyPageState> => {
  const existing = pageStates.get(page);
  if (existing) return existing;
  const state: KyPageState = { active: false, allowScripts: false };
  pageStates.set(page, state);
  await page.setRequestInterception(true);
  page.on('request', request => {
    if (request.isInterceptResolutionHandled()) return;
    const type = request.resourceType();
    const blocked =
      state.active && (ALWAYS_BLOCKED.has(type) || (!state.allowScripts && type !== 'document'));
    void (blocked ? request.abort() : request.continue()).catch(() => undefined);
  });
  return state;
};

const isCookieChallenge = (html: string) => html.includes('/cupid.js');

// 모든 탭이 함께 지키는 요청 간격. 동시 작업자가 여럿이어도 kysing에는 이 간격 이상으로만 요청한다.
// 2026-12-30 실측: 1초 간격(분당 60회)이면 30~40번째 요청에서 HTTP 429 + Retry-After 600초로 막혔다. 분당 약 30회가 한도로 보여
// 2.5초(분당 24회)로 둔다. 동시 작업자 수와 상관없이 이 간격이 전체 속도를 정한다.
export const KY_MIN_INTERVAL_MS = Number(process.env.KY_MIN_INTERVAL_MS) || 2500;
const MIN_INTERVAL_MS = KY_MIN_INTERVAL_MS;
let nextSlot = 0;
const waitForSlot = async () => {
  const now = Date.now();
  const at = Math.max(now, nextSlot);
  nextSlot = at + MIN_INTERVAL_MS;
  if (at > now) await sleep(at - now);
};

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/** HTTP 429를 받으면 이만큼 기다렸다 다시 연다(Retry-After가 있으면 그 값). */
const TOO_MANY_BACKOFF_MS = [30_000, 60_000, 120_000];

type PageLoad =
  | { status: 'ok'; html: string }
  | { status: 'too_many'; retryAfterMs: number | null }
  | { status: 'error'; message: string };

const gotoKy = async (page: Page, state: KyPageState, url: string): Promise<PageLoad> => {
  await waitForSlot();
  try {
    const response = await page.goto(url, {
      waitUntil: state.allowScripts ? 'networkidle2' : 'domcontentloaded',
      timeout: PAGE_TIMEOUT_MS,
    });
    if (response?.status() === 429) {
      const retryAfter = Number(response.headers()['retry-after']);
      return {
        status: 'too_many',
        retryAfterMs: Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : null,
      };
    }
    if (!response || !response.ok()) {
      return {
        status: 'error',
        message: `KY 페이지 응답 이상 (HTTP ${response?.status() ?? '없음'})`,
      };
    }
    return { status: 'ok', html: await page.content() };
  } catch (error) {
    return { status: 'error', message: `KY 페이지 로드 실패: ${toMessage(error)}` };
  }
};

/** 쿠키 검사면 스크립트를 허용해 한 번 통과시킨 뒤 다시 연다. 429면 기다렸다 다시 연다. */
const loadKyHtml = async (page: Page, url: string): Promise<PageLoad> => {
  const state = await prepareKyPage(page);
  state.active = true;
  try {
    for (let attempt = 0; ; attempt++) {
      state.allowScripts = false;
      let load = await gotoKy(page, state, url);
      if (load.status === 'ok' && isCookieChallenge(load.html)) {
        state.allowScripts = true;
        load = await gotoKy(page, state, url);
        state.allowScripts = false;
      }
      if (load.status !== 'too_many') return load;
      const backoff = TOO_MANY_BACKOFF_MS[attempt];
      if (backoff === undefined) {
        return {
          status: 'error',
          message: 'KY 페이지 응답 이상 (HTTP 429, 재시도 후에도 요청 과다)',
        };
      }
      const waitMs = load.retryAfterMs ?? backoff;
      console.warn(`⏳ kysing 요청 과다(429) — ${Math.round(waitMs / 1000)}초 쉬고 다시 연다`);
      // 다른 작업자도 이 시간 동안 요청하지 않게 공용 슬롯을 미룬다
      nextSlot = Math.max(nextSlot, Date.now() + waitMs);
      await sleep(waitMs);
    }
  } finally {
    state.active = false;
    state.allowScripts = false;
  }
};

/**
 * kysing.kr에서 금영 번호 하나를 찾아 제목·가수를 읽는다.
 * kysing.kr은 JS로 쿠키를 굽는 검사 페이지를 먼저 보내서 axios로는 못 받고 브라우저(page)가 필요하다.
 */
const loadKySongPage = async (page: Page, number: string): Promise<KySongLookup> => {
  const load = await loadKyHtml(page, KY_SEARCH_URL + encodeURIComponent(number));
  if (load.status === 'error') return load;
  if (load.status === 'too_many') {
    return { status: 'error', message: 'KY 페이지 응답 이상 (HTTP 429)' };
  }
  if (isCookieChallenge(load.html)) {
    return { status: 'error', message: 'KY 쿠키 검사를 통과하지 못함' };
  }

  const $ = cheerio.load(load.html);
  const title = $('.search_chart_tit').find('.tit').eq(0).text().trim();
  const artist = $('.search_chart_tit').find('.tit').eq(1).text().trim();

  return title && artist ? { status: 'found', title, artist } : { status: 'not_found' };
};

/**
 * kysing.kr에서 금영 번호 하나를 찾아 제목·가수를 읽는다.
 * 쿠키 만료 등으로 오류가 나면 한 번 더 연다(ky-youtube·ky-verify·ky-audit·ky-fix가 함께 쓴다).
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
): Promise<KyNumberCheckResult> =>
  judgeKyLookup(await fetchKySong(page, number), title, artist, judge);

/**
 * 금영 쪽 제목·가수(lookup)가 TJ 곡과 같은지 판정한다. lookup은 kysing 페이지에서 읽었든 manana 목록에서 왔든 같다.
 * 전체 점검은 kysing이 분당 몇십 회에서 막아(2026-12-30) manana 값으로 판정한다(ky-audit KY_AUDIT_SOURCE=manana).
 */
export const judgeKyLookup = async (
  lookup: KySongLookup,
  title: string,
  artist: string,
  judge: AiJudge = askOpenAI,
): Promise<KyNumberCheckResult> => {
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
