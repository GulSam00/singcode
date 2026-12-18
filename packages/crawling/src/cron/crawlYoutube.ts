import * as cheerio from 'cheerio';
import puppeteer, { Page } from 'puppeteer';

import { PAGE_TIMEOUT_MS, checkKYNumber } from '@/crawling/isValidKYExistNumber';
import { deleteInvalidKYSongDB } from '@/supabase/deleteDB';
import { getKyCrawlTargetsDB } from '@/supabase/getDB';
import { upsertInvalidKYSongDB } from '@/supabase/postDB';
import { updateSongKyNumDB } from '@/supabase/updateDB';
import { KyCrawlTarget, KyNumberCheckResult, KyYoutubeSearchResult } from '@/types';
import {
  decideCrawlAction,
  decideSaveAction,
  isWholeRunFailed,
  readPositiveIntEnv,
} from '@/utils/kyBatch';
import { normalizeInvisible } from '@/utils/normalizeInvisible';

// num_ky가 빈 곡에 YouTube @KARAOKEKY 채널 검색으로 금영 번호를 찾아 채운다.
// 대상 선정·재시도 정책은 DB 함수 get_ky_crawl_targets(apps/web/ky-invalid-retry.sql)에 있다.

const BASE_YOUTUBE_SEARCH_URL = 'https://www.youtube.com/@KARAOKEKY/search';

// 한 번에 처리할 최대 곡 수와 재시도 정책. 기본값은 이슈 20261217-2141 결정을 따른다.
const LIMIT = readPositiveIntEnv(process.env.KY_CRAWL_LIMIT, 500);
const RECENT_DAYS = readPositiveIntEnv(process.env.KY_RECENT_DAYS, 90);
const RETRY_DAYS = readPositiveIntEnv(process.env.KY_RETRY_DAYS, 7);
const MAX_TRIES = readPositiveIntEnv(process.env.KY_MAX_TRIES, 5);

const toMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** 영상 제목에서 금영 번호를 뽑는다. 예: "... (KY.12345)" */
const extractKaraokeNumber = (title: string): string | null => {
  const matchResult = title.match(/KY\.\s*(\d{2,5})\)/);
  return matchResult ? matchResult[1] : null;
};

/**
 * 채널 검색 첫 영상 제목에서 금영 번호를 찾는다.
 * 페이지를 못 받았거나(타임아웃·HTTP 오류) YouTube 화면 자체가 아닌 경우(동의·차단 페이지)는 error다.
 */
const searchYoutube = async (page: Page, query: string): Promise<KyYoutubeSearchResult> => {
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

  const firstItem = $('ytd-video-renderer').first();
  if (firstItem.length === 0) return { status: 'not_found' };

  const title = firstItem.find('yt-formatted-string').first().text().trim();
  const kyNum = extractKaraokeNumber(title);

  return kyNum ? { status: 'found', kyNum } : { status: 'not_found' };
};

const main = async () => {
  let targets: KyCrawlTarget[];
  try {
    targets = await getKyCrawlTargetsDB({
      limit: LIMIT,
      recentDays: RECENT_DAYS,
      retryDays: RETRY_DAYS,
      maxTries: MAX_TRIES,
    });
  } catch (error) {
    console.error('🔥 대상 조회(get_ky_crawl_targets) 실패:', error);
    process.exitCode = 1;
    return;
  }

  const retryCount = targets.filter(t => t.try_count !== null).length;
  console.log(
    `🎯 대상 ${targets.length}곡 (첫 시도 ${targets.length - retryCount}, 재시도 ${retryCount}) — ` +
      `limit ${LIMIT}, 최근 ${RECENT_DAYS}일, ${RETRY_DAYS}일 간격, 최대 ${MAX_TRIES}회`,
  );

  if (targets.length === 0) return;

  const browser = await puppeteer.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox'], // Actions 우분투 환경 호환
  });

  const counts = { success: 0, fail: 0, skip: 0, dbError: 0 };

  try {
    const page = await browser.newPage();

    for (const [i, target] of targets.entries()) {
      // TJ 제목·가수에 섞인 U+200B·U+FE0F 같은 보이지 않는 문자가 YouTube 검색을 망친다.
      // DB 값은 그대로 두고 검색어만 정리한다. AI 비교 쪽 정리는 checkKYNumber가 한다.
      const query = `${normalizeInvisible(target.title)}-${normalizeInvisible(target.artist)}`;
      console.log(`[${i + 1}/${targets.length}] 검색 중: ${query}`);

      const search = await searchYoutube(page, query);
      let check: KyNumberCheckResult | undefined;
      if (search.status === 'found') {
        check = await checkKYNumber(page, search.kyNum, target.title, target.artist);
      }

      const action = decideCrawlAction(search, check);

      if (action === 'skip') {
        const message =
          search.status === 'error'
            ? search.message
            : check?.status === 'error'
              ? check.message
              : '';
        console.warn(`⏭️ 일시 오류로 건너뜀 (기록 안 함): ${message}`);
        counts.skip++;
        continue;
      }

      if (action === 'fail') {
        const reason =
          search.status === 'not_found' ? '검색 결과 없음' : `KY 확인 ${check?.status}`;
        const ok = await upsertInvalidKYSongDB(target);
        if (ok) counts.fail++;
        else counts.dbError++;
        console.log(`❌ ${reason} (시도 ${(target.try_count ?? 0) + 1}회)`);
        continue;
      }

      // success: search.status === 'found'이 보장된다
      if (search.status !== 'found') continue;
      const saved = await updateSongKyNumDB(target.id, search.kyNum);
      const saveAction = decideSaveAction(saved);

      if (saveAction === 'fail') {
        // 다른 곡이 이미 가진 번호(23505). 이 곡의 번호가 아니므로 불일치처럼 실패로 기록한다.
        const ok = await upsertInvalidKYSongDB(target);
        if (ok) counts.fail++;
        else counts.dbError++;
        console.log(
          `❌ 번호 중복 — 다른 곡이 이미 가진 번호 ${search.kyNum} (시도 ${(target.try_count ?? 0) + 1}회)`,
        );
        continue;
      }

      if (saveAction === 'dbError') {
        // 저장 실패면 실패 목록에서 빼지도, 넣지도 않는다. 다음 실행 때 다시 찾는다.
        counts.dbError++;
        continue;
      }

      // 번호 저장이 성공했을 때만 실패 목록에서 뺀다.
      const cleaned = target.try_count === null || (await deleteInvalidKYSongDB(target.id));
      if (cleaned) {
        counts.success++;
        console.log(`✅ 업데이트 완료: ${search.kyNum}`);
      } else {
        counts.dbError++;
      }
    }
  } finally {
    await browser.close();
  }

  console.log('------------------------------------------------');
  console.log(
    `🎉 완료 — 성공 ${counts.success}, 실패 기록 ${counts.fail}, 일시 오류 건너뜀 ${counts.skip}, DB 오류 ${counts.dbError}`,
  );

  if (isWholeRunFailed(targets.length, counts.skip + counts.dbError)) {
    console.error('🔥 모든 곡이 오류로 끝났다. 사이트 차단이나 구조 변경을 확인할 것.');
    process.exitCode = 1;
  }
};

main().catch(error => {
  console.error('🔥 치명적인 에러 발생:', error);
  process.exitCode = 1;
});
