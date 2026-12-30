/**
 * TJ 최신곡 수집 (pnpm recent-tj).
 *
 * TJ 월별 신곡 API(`utils/tjNewSong.ts`)로 searchYm부터 오늘까지의 신곡을 받아 songs에 넣는다.
 * 이미 있는 곡(num_tj 기준)은 건너뛴다. release는 TJ 발매일(publishdate)이다.
 *
 * 환경변수
 * - RECENT_TJ_SEARCH_YM: 조회 시작 월(YYYYMM). 기본은 KST 이번 달, 매달 1~3일은 지난달.
 *   놓친 기간을 메울 때 지난달을 넣는다(예: 202611).
 * - RECENT_TJ_DRY_RUN=true: DB에 쓰지 않고 넣을 곡만 출력한다(Supabase 환경변수 불필요).
 *
 * API 오류·응답 형식 불일치·0곡·insert 전부 실패면 exit code 1(Actions 빨간불). 이미 있는 곡은 실패가 아니다.
 */
import dotenv from 'dotenv';

import { postSongsDB } from '@/supabase/postDB';
import { Song } from '@/types';
import { fetchTjNewSongs, mapTjNewSongItem, resolveSearchYm } from '@/utils/tjNewSong';

dotenv.config();

const DRY_RUN = process.env.RECENT_TJ_DRY_RUN === 'true';

async function main() {
  const resolved = resolveSearchYm(process.env.RECENT_TJ_SEARCH_YM);
  if (!resolved.ok) {
    console.error(`❌ ${resolved.reason}`);
    process.exitCode = 1;
    return;
  }
  const { searchYm } = resolved;
  console.log(`📅 searchYm=${searchYm}${DRY_RUN ? ' (DRY RUN)' : ''}`);

  const fetched = await fetchTjNewSongs(searchYm);
  if (fetched.status === 'error') {
    console.error(`❌ TJ 신곡 API 실패: ${fetched.message}`);
    process.exitCode = 1;
    return;
  }

  const songs: Song[] = [];
  let invalidCount = 0;
  for (const item of fetched.items) {
    const mapped = mapTjNewSongItem(item);
    if (mapped.status === 'ok') {
      songs.push(mapped.song);
    } else {
      invalidCount++;
      console.warn(`⚠️ 건너뜀 — ${mapped.reason}`);
    }
  }

  const releases = songs.map(song => song.release ?? '').sort();
  console.log(
    `🎵 API 항목 ${fetched.items.length}개 → 유효 ${songs.length}곡, 형식 오류 ${invalidCount}개` +
      (songs.length ? ` (발매일 ${releases[0]} ~ ${releases[releases.length - 1]})` : ''),
  );

  // TJ 구조가 바뀌어 아무것도 못 읽었을 때 조용히 초록불로 끝나지 않게 한다.
  if (songs.length === 0) {
    console.error(
      `❌ ${searchYm}부터 오늘까지 유효한 신곡이 0곡이다. API 응답이 바뀌었는지 확인한다.`,
    );
    process.exitCode = 1;
    return;
  }

  if (DRY_RUN) {
    songs.forEach(song =>
      console.log(`  ${song.num_tj}\t${song.release}\t${song.title} - ${song.artist}`),
    );
    console.log(`🧪 DRY RUN — DB에 쓰지 않았다 (${songs.length}곡)`);
    return;
  }

  const result = await postSongsDB(songs);

  console.log('추가된 곡 : ', result.success);
  if (result.failed.length) console.error('실패한 곡 : ', result.failed);

  // 넣으려 한 곡이 있는데 모두 진짜 실패했으면 DB 쪽 장애로 본다. 중복은 실패가 아니다.
  const attempted = result.success.length + result.failed.length;
  if (attempted > 0 && result.success.length === 0) {
    console.error(`❌ insert ${attempted}건이 모두 실패했다.`);
    process.exitCode = 1;
  }
}

await main();
