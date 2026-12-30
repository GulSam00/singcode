import puppeteer from 'puppeteer';

import { checkKYNumber } from '@/crawling/isValidKYExistNumber';
import { getKyVerifyTargetsDB } from '@/supabase/getDB';
import { postVerifyKySongsDB } from '@/supabase/postDB';
import { updateSongKyNumDB } from '@/supabase/updateDB';
import { KyVerifyTarget } from '@/types';
import { decideVerifyAction, isWholeRunFailed, readPositiveIntEnv } from '@/utils/kyBatch';

// 이미 등록된 금영 번호가 실제 금영 곡과 맞는지 kysing.kr에서 다시 확인한다.
// - 같은 곡     → verify_ky_songs에 기록 (다음부터 대상에서 빠진다)
// - 다른 곡     → num_ky를 지운다. 지운 곡은 invalid_ky_songs에 없으므로 수집 배치의 첫 시도 대상이 된다.
// - 결과 없음   → 지우지 않고 로그만 남긴다. 검증 목록에도 넣지 않아 다음 주에 다시 확인한다.
// - 페이지 오류 → 아무것도 하지 않는다.
// 대상 선정은 DB 함수 get_ky_verify_targets(apps/web/ky-invalid-retry.sql)가 한다.

const LIMIT = readPositiveIntEnv(process.env.KY_VERIFY_LIMIT, 1000);

const main = async () => {
  let targets: KyVerifyTarget[];
  try {
    targets = await getKyVerifyTargetsDB(LIMIT);
  } catch (error) {
    console.error('🔥 대상 조회(get_ky_verify_targets) 실패:', error);
    process.exitCode = 1;
    return;
  }

  console.log(`🎯 검증 대상 ${targets.length}곡 (limit ${LIMIT})`);
  if (targets.length === 0) return;

  const browser = await puppeteer.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox'], // Actions 우분투 환경 호환
  });

  const counts = { verified: 0, cleared: 0, kept: 0, skip: 0, dbError: 0 };

  try {
    const page = await browser.newPage();

    for (const [i, song] of targets.entries()) {
      console.log(`[${i + 1}/${targets.length}] ${song.title} - ${song.artist} : ${song.num_ky}`);

      const check = await checkKYNumber(page, song.num_ky, song.title, song.artist);
      const action = decideVerifyAction(check);

      switch (action) {
        case 'verified': {
          if (await postVerifyKySongsDB(song)) counts.verified++;
          else counts.dbError++;
          break;
        }
        case 'clear': {
          console.log(`🗑️ 다른 곡 확인 → num_ky 삭제 (id ${song.id}, 기존 ${song.num_ky})`);
          // null로 지우는 것이라 unique 위반은 나지 않는다. ok가 아니면 모두 DB 오류다.
          if ((await updateSongKyNumDB(song.id, null)).status === 'ok') counts.cleared++;
          else counts.dbError++;
          break;
        }
        case 'keep': {
          console.warn(`⚠️ KY 검색 결과 없음 → 번호 유지 (id ${song.id}, num_ky ${song.num_ky})`);
          counts.kept++;
          break;
        }
        case 'skip': {
          console.warn(`⏭️ 일시 오류로 건너뜀: ${check.status === 'error' ? check.message : ''}`);
          counts.skip++;
          break;
        }
      }
    }
  } finally {
    await browser.close();
  }

  console.log('------------------------------------------------');
  console.log(
    `🎉 완료 — 검증 ${counts.verified}, 번호 삭제 ${counts.cleared}, 결과 없음(유지) ${counts.kept}, ` +
      `일시 오류 ${counts.skip}, DB 오류 ${counts.dbError}`,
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
