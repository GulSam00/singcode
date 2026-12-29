import puppeteer from 'puppeteer';

import { findOwnersInDb, resolveJudge } from '@/crawling/kyFinderDeps';
import { type KyFindOutcome, describeChecks, findKyNumber } from '@/crawling/kyNumberFinder';
import { searchKyYoutube } from '@/crawling/youtubeKySearch';
import { deleteInvalidKYSongDB } from '@/supabase/deleteDB';
import { getKyCrawlTargetsDB } from '@/supabase/getDB';
import { upsertInvalidKYSongDB } from '@/supabase/postDB';
import { updateSongKyNumDB } from '@/supabase/updateDB';
import { KyCrawlTarget } from '@/types';
import {
  createDeadline,
  decideCrawlAction,
  decideSaveAction,
  isWholeRunFailed,
  readPositiveIntEnv,
} from '@/utils/kyBatch';
import { type KyCatalog, fetchKyCatalog } from '@/utils/kyCatalog';
import { normalizeInvisible } from '@/utils/normalizeInvisible';

// num_ky가 빈 곡에 금영 번호를 찾아 채운다. 후보 순서는 2026-12-29 사용자 결정을 따른다.
//   1. manana 금영 전체 목록에서 제목이 겹치는 곡 (실행 시작에 한 번 받는다)
//   2. 없으면 YouTube @KARAOKEKY 채널 검색 결과 영상 여러 개(예전에는 첫 영상 하나만 봤다)
// 어느 쪽이든 kysing.kr 번호 확인 + 규칙/AI 판정을 통과해야 저장한다(crawling/kyNumberFinder.ts).
// 대상 선정·재시도 정책은 DB 함수 get_ky_crawl_targets(apps/web/ky-invalid-retry.sql)에 있다.

// 한 번에 처리할 최대 곡 수와 재시도 정책. 기본값은 이슈 20261217-2141 결정을 따른다.
const LIMIT = readPositiveIntEnv(process.env.KY_CRAWL_LIMIT, 500);
const RECENT_DAYS = readPositiveIntEnv(process.env.KY_RECENT_DAYS, 90);
const RETRY_DAYS = readPositiveIntEnv(process.env.KY_RETRY_DAYS, 7);
const MAX_TRIES = readPositiveIntEnv(process.env.KY_MAX_TRIES, 5);
// YouTube 검색 결과에서 번호를 볼 영상 수. 유명한 옛 곡은 다른 가수 버전이 위에 뜬다(Creep → 로이킴, Let It Go → 효린).
const YOUTUBE_RESULTS = readPositiveIntEnv(process.env.KY_YOUTUBE_RESULTS, 5);
// 실행 시간 예산(분). 워크플로 timeout-minutes(60)보다 짧게 둔다. 남은 곡은 다음 주에 이어서 본다.
const MAX_MINUTES = readPositiveIntEnv(process.env.KY_CRAWL_MAX_MINUTES, 50);

const toMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** 실패 목록 기록 사유 (로그용) */
const failReason = (outcome: KyFindOutcome): string =>
  outcome.status === 'no_candidate' ? '후보 없음 (manana·YouTube)' : '후보 모두 탈락';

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

  // manana 목록을 못 받으면 YouTube만으로 돈다(예전 동작). 목록 장애로 배치 전체를 멈추지 않는다.
  let catalog: KyCatalog | null = null;
  try {
    catalog = await fetchKyCatalog();
  } catch (error) {
    console.warn(`⚠️ manana 목록을 못 받아 YouTube만 본다: ${toMessage(error)}`);
  }
  const emptyCatalog: KyCatalog = { byNumber: new Map(), byTitleKey: new Map() };

  const browser = await puppeteer.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox'], // Actions 우분투 환경 호환
  });

  const counts = { success: 0, manana: 0, youtube: 0, fail: 0, skip: 0, dbError: 0 };
  const judge = resolveJudge();
  const planned = new Map<string, string>();
  const deadline = createDeadline(MAX_MINUTES);
  let processed = 0;

  try {
    const page = await browser.newPage();
    // TJ 제목·가수에 섞인 U+200B·U+FE0F 같은 보이지 않는 문자가 YouTube 검색을 망친다.
    // DB 값은 그대로 두고 검색어만 정리한다. AI 비교 쪽 정리는 checkKYNumber가 한다.
    const youtube = (target: { title: string; artist: string }) =>
      searchKyYoutube(
        page,
        `${normalizeInvisible(target.title)}-${normalizeInvisible(target.artist)}`,
        YOUTUBE_RESULTS,
      );

    for (const [i, target] of targets.entries()) {
      if (deadline.passed()) {
        console.warn(
          `⏱️ ${MAX_MINUTES}분 예산 소진 — 남은 ${targets.length - i}곡은 다음 실행에서 본다`,
        );
        break;
      }
      processed++;
      console.log(`[${i + 1}/${targets.length}] ${target.title} - ${target.artist}`);

      let outcome: KyFindOutcome;
      try {
        outcome = await findKyNumber(target, {
          page,
          judge,
          catalog: catalog ?? emptyCatalog,
          findOwners: findOwnersInDb,
          planned,
          youtube,
        });
      } catch (error) {
        // 번호 주인 조회(DB) 실패. 모르면 저장하지 않는다.
        outcome = { status: 'error', message: `DB 조회 실패: ${toMessage(error)}`, checks: [] };
      }
      const detail = describeChecks(outcome.checks);
      if (detail) console.log(`   후보: ${detail}`);

      const action = decideCrawlAction(outcome);

      if (action === 'skip') {
        console.warn(
          `⏭️ 일시 오류로 건너뜀 (기록 안 함): ${outcome.status === 'error' ? outcome.message : ''}`,
        );
        counts.skip++;
        continue;
      }

      if (action === 'fail' || outcome.status !== 'save') {
        const ok = await upsertInvalidKYSongDB(target);
        if (ok) counts.fail++;
        else counts.dbError++;
        console.log(`❌ ${failReason(outcome)} (시도 ${(target.try_count ?? 0) + 1}회)`);
        continue;
      }

      const saved = await updateSongKyNumDB(target.id, outcome.numKy);
      const saveAction = decideSaveAction(saved);

      if (saveAction === 'fail') {
        // 다른 곡이 이미 가진 번호(23505). 이 곡의 번호가 아니므로 불일치처럼 실패로 기록한다.
        const ok = await upsertInvalidKYSongDB(target);
        if (ok) counts.fail++;
        else counts.dbError++;
        console.log(
          `❌ 번호 중복 — 다른 곡이 이미 가진 번호 ${outcome.numKy} (시도 ${(target.try_count ?? 0) + 1}회)`,
        );
        continue;
      }

      if (saveAction === 'dbError') {
        // 저장 실패면 실패 목록에서 빼지도, 넣지도 않는다. 다음 실행 때 다시 찾는다.
        counts.dbError++;
        continue;
      }

      planned.set(outcome.numKy, target.id);
      // 번호 저장이 성공했을 때만 실패 목록에서 뺀다.
      const cleaned = target.try_count === null || (await deleteInvalidKYSongDB(target.id));
      if (cleaned) {
        counts.success++;
        counts[outcome.source]++;
        console.log(`✅ 업데이트 완료: ${outcome.numKy} (${outcome.source})`);
      } else {
        counts.dbError++;
      }
    }
  } finally {
    await browser.close();
  }

  console.log('------------------------------------------------');
  console.log(
    `🎉 완료 — 성공 ${counts.success} (manana ${counts.manana}, YouTube ${counts.youtube}), ` +
      `실패 기록 ${counts.fail}, 일시 오류 건너뜀 ${counts.skip}, DB 오류 ${counts.dbError}`,
  );

  if (isWholeRunFailed(processed, counts.skip + counts.dbError)) {
    console.error('🔥 모든 곡이 오류로 끝났다. 사이트 차단이나 구조 변경을 확인할 것.');
    process.exitCode = 1;
  }
};

main().catch(error => {
  console.error('🔥 치명적인 에러 발생:', error);
  process.exitCode = 1;
});
