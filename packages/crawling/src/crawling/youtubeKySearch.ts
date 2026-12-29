import * as cheerio from 'cheerio';
import { Page } from 'puppeteer';

import { PAGE_TIMEOUT_MS } from './isValidKYExistNumber';
import type { KyYoutubeCandidates } from './kyNumberFinder';

/** YouTube @KARAOKEKY(금영 공식) 채널 검색. 영상 제목 끝의 "(KY.12345)"에서 번호를 뽑는다. */
const BASE_YOUTUBE_SEARCH_URL = 'https://www.youtube.com/@KARAOKEKY/search';

const toMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** 영상 제목에서 금영 번호를 뽑는다. 예: "... (KY.12345)" */
export const extractKaraokeNumber = (title: string): string | null => {
  const matchResult = title.match(/KY\.\s*(\d{2,5})\)/);
  return matchResult ? matchResult[1] : null;
};

/**
 * 채널 검색 결과 위에서부터 영상 limit개의 제목에서 금영 번호를 모은다(순서 유지, 중복 제거).
 * 페이지를 못 받았거나(타임아웃·HTTP 오류) YouTube 화면 자체가 아닌 경우(동의·차단 페이지)는 error다.
 */
export const searchKyYoutube = async (
  page: Page,
  query: string,
  limit: number,
): Promise<KyYoutubeCandidates> => {
  const searchUrl = `${BASE_YOUTUBE_SEARCH_URL}?query=${encodeURIComponent(query)}`;

  let html: string;
  try {
    const response = await page.goto(searchUrl, {
      waitUntil: 'networkidle2',
      timeout: PAGE_TIMEOUT_MS,
    });
    if (!response || !response.ok()) {
      return {
        status: 'error',
        message: `YouTube 응답 이상 (HTTP ${response?.status() ?? '없음'})`,
      };
    }
    html = await page.content();
  } catch (error) {
    return { status: 'error', message: `YouTube 페이지 로드 실패: ${toMessage(error)}` };
  }

  const $ = cheerio.load(html);

  if ($('ytd-app').length === 0) {
    return { status: 'error', message: 'YouTube 앱 화면이 아님 (동의·차단 페이지 가능성)' };
  }

  const numbers = $('ytd-video-renderer')
    .slice(0, limit)
    .toArray()
    .map(item => extractKaraokeNumber($(item).find('yt-formatted-string').first().text().trim()))
    .filter((no): no is string => no !== null);

  const unique = [...new Set(numbers)];
  return unique.length > 0 ? { status: 'found', numbers: unique } : { status: 'not_found' };
};
