import * as cheerio from 'cheerio';
import { Page } from 'puppeteer';

import { KyNumberCheckResult } from '@/types';

import { normalizeInvisible } from '../utils/normalizeInvisible';
import { validateSongMatch } from '../utils/validateSongMatch';

const KY_SEARCH_URL = 'https://kysing.kr/search/?category=1&keyword=';

// 페이지 하나를 기다리는 최대 시간. 예전에는 timeout: 0이라 사이트가 응답하지 않으면 배치가 무한 대기했다.
export const PAGE_TIMEOUT_MS = 30_000;

const toMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));

/**
 * kysing.kr에서 금영 번호를 검색해 (제목, 아티스트)와 같은 곡인지 확인한다.
 *
 * - error: 페이지를 못 받음(타임아웃·네트워크·HTTP 오류) 또는 AI 판정 실패. 호출부는 DB를 건드리지 않는다.
 * - not_found: 페이지는 정상인데 그 번호의 검색 결과가 비어 있음.
 * - mismatch: 결과가 있고 AI가 다른 곡이라고 판정함.
 * - match: 같은 곡.
 */
export const checkKYNumber = async (
  page: Page,
  number: string,
  title: string,
  artist: string,
): Promise<KyNumberCheckResult> => {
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
  const foundTitle = $('.search_chart_tit').find('.tit').eq(0).text().trim();
  const foundArtist = $('.search_chart_tit').find('.tit').eq(1).text().trim();

  if (!foundTitle || !foundArtist) {
    return { status: 'not_found' };
  }

  // 보이지 않는 문자(U+200B·U+FE0F 등)는 양쪽 모두 지우고 비교한다. 완전 일치면 AI 호출도 생략된다.
  const inputTitle = normalizeInvisible(title);
  const inputArtist = normalizeInvisible(artist);
  const kyTitle = normalizeInvisible(foundTitle);
  const kyArtist = normalizeInvisible(foundArtist);

  console.log(`(TJ 기준) 검색 쿼리 : ${inputTitle} - ${inputArtist}`);
  console.log(`(KY 노래방) 검색 결과 : ${kyTitle} - ${kyArtist}`);

  try {
    const isMatch = await validateSongMatch(inputTitle, inputArtist, kyTitle, kyArtist);
    console.log(`AI 검증 결과 : ${isMatch ? '✅ 일치' : '❌ 불일치'}`);
    return { status: isMatch ? 'match' : 'mismatch', foundTitle, foundArtist };
  } catch (error) {
    return { status: 'error', message: `AI 판정 실패: ${toMessage(error)}` };
  }
};
