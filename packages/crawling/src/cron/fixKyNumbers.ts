import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import puppeteer from 'puppeteer';

import { fetchKySong } from '@/crawling/isValidKYExistNumber';
import { OUTCOME_LABEL, resolveJudge, toTsv } from '@/crawling/kyFinderDeps';
import {
  type KyFindOutcome,
  type KyNumberOwner,
  describeChecks,
  findKyNumber,
  mananaLookup,
} from '@/crawling/kyNumberFinder';
import { searchKyYoutube } from '@/crawling/youtubeKySearch';
import { deleteInvalidKYSongDB, deleteVerifyKySongDB } from '@/supabase/deleteDB';
import { getSongsByNumKyChunkedDB, getSongsKyByIdsDB } from '@/supabase/getDB';
import { postVerifyKySongsDB, upsertInvalidKYSongDB } from '@/supabase/postDB';
import { updateSongKyNumDB } from '@/supabase/updateDB';
import { createDeadline, readPositiveIntEnv } from '@/utils/kyBatch';
import { fetchKyCatalog } from '@/utils/kyCatalog';
import {
  FIX_LABEL,
  FIX_LOG_HEADER,
  FIX_PLAN_HEADER,
  type KyAuditMismatch,
  type KyFixFinding,
  isSameTitleMismatch,
  parseFixLogRows,
  parseFixPlanRows,
  parseTsvBody,
  pickAuditFills,
  pickAuditMismatches,
  planKyFill,
  planKyFix,
  planKyRevert,
} from '@/utils/kyFixPlan';
import { normalizeInvisible } from '@/utils/normalizeInvisible';

/**
 * 전체 점검(ky-audit)에서 "틀림 의심"으로 나온 기존 금영 번호를 고친다 (pnpm ky-fix, 수동 전용).
 * 점검은 틀린 번호를 리포트만 한다. 고치기는 이 스크립트를 따로, 직접 켜야만 한다.
 *
 * KY_FIX_STEP=plan (기본, DB에 쓰지 않음)
 *   점검 결과(out/ky-audit/results.tsv)의 "틀림 의심" 곡마다 맞는 번호를 다시 찾는다.
 *   manana → YouTube 영상 여러 개 → kysing 확인(매주 크롤링과 같은 findKyNumber). 틀린 옛 번호는 후보에서 뺀다.
 *     찾음      → 교체
 *     후보 없음·모두 탈락 → 비움
 *     조회 실패·AI 판정 실패 → 보류 (다음 plan 실행이 다시 본다)
 *   결과는 out/ky-fix/fix-plan.tsv. 사람이 이 파일을 보고 apply를 정한다.
 *
 * KY_FIX_STEP=apply (DB 수정)
 *   fix-plan.tsv대로 고친다. 고치기 직전에 DB 값을 다시 읽어 점검 때 번호와 다르면 건드리지 않는다.
 *   num_ky unique 제약 때문에 바꿀 곡의 옛 번호를 모두 먼저 비우고 새 번호를 넣는다(서로 뒤바뀐 번호 대응).
 *   새 번호를 계획 밖의 곡이 가지고 있으면 보류한다. DB 작업 하나마다 fix-log.tsv에 바꾸기 전·후 번호를 남긴다.
 *   비운 곡은 invalid_ky_songs에 기록하고 verify_ky_songs에서 뺀다(아래 "다시 넣지 않게" 참고).
 *   KY_FIX_SKIP_SAME_TITLE=true  금영 제목이 TJ 제목과 같은 틀림 의심은 plan에서 뺀다(manana 가수 잘림 오탐, isSameTitleMismatch)
 *   번호의 금영 제목·가수는 manana 목록에 있으면 그 값으로, 없으면(YouTube 후보 등) kysing으로 본다(점검과 같은 manana 판정, 2026-12-30 sham 결정).
 *   KY_FIX_SKIP_IDS=id1,id2  계획에서 빼고 싶은 곡(사람이 보고 동의하지 않는 줄)
 *
 * KY_FIX_STEP=revert (DB 수정)
 *   fix-log.tsv의 옛 번호로 되돌린다. 지금 값이 수정 때 넣은 값과 같은 곡만 되돌린다.
 *   기록은 out/ky-fix/revert-log.tsv.
 *
 * 비운 곡에 매주 크롤링이 틀린 번호를 다시 넣지 않게
 *   - 매주 크롤링도 kysing에서 같은 곡으로 확인된 번호만 저장한다. 비운 이유가 바로 그 확인에서 "다른 곡"이 나온 것이다.
 *   - 비운 곡은 invalid_ky_songs에 넣는다. get_ky_crawl_targets는 실패 목록의 곡을 생성 90일 이내일 때만
 *     다시 보므로, 오래된 곡은 매주 크롤링 대상에서 빠진다(이 스크립트가 이미 manana·YouTube를 다 본 뒤라 다시 볼 이유도 없다).
 *   - 틀린 번호의 진짜 주인 곡이 있으면 그 번호는 이제 비어 있어 그 곡이 가져갈 수 있다.
 *
 * KY_FIX_STEP=fill (DB 수정, 빈 번호만)
 *   점검 결과에서 번호 없던 곡에 찾은 번호("저장 예정")를 저장한다. kysing 확인은 점검 때 끝났으므로 다시 열지 않는다.
 *   저장 직전 DB를 다시 읽어 그 사이 채워진 곡·남이 가진 번호는 건너뛴다(planKyFill). 기록은 out/ky-fix/fill-log.tsv.
 *   2026-12-30 sham 결정: 빈 번호는 점검이 끝나면 자동 저장, 틀린 번호 수정(apply)은 목록을 보여 준 뒤.
 * KY_FIX_STEP=fill-revert  fill-log.tsv의 곡 중 지금 값이 그때 넣은 번호인 곡만 다시 비운다.
 *
 * KY_FIX_AUDIT_DIR=out/ky-audit  점검 결과 폴더
 * KY_FIX_OUT_DIR=out/ky-fix
 * KY_FIX_MAX_MINUTES=120  plan 시간 예산
 * KY_YOUTUBE_RESULTS=5    plan에서 볼 YouTube 영상 수(매주 크롤링과 같은 값)
 */

type FixStep = 'plan' | 'apply' | 'revert' | 'fill' | 'fill-revert';

const STEP = (process.env.KY_FIX_STEP || 'plan') as FixStep;
const AUDIT_DIR = process.env.KY_FIX_AUDIT_DIR || 'out/ky-audit';
const OUT_DIR = process.env.KY_FIX_OUT_DIR || 'out/ky-fix';
const SKIP_SAME_TITLE = process.env.KY_FIX_SKIP_SAME_TITLE === 'true';
const MAX_MINUTES = readPositiveIntEnv(process.env.KY_FIX_MAX_MINUTES, 120);
const YOUTUBE_RESULTS = readPositiveIntEnv(process.env.KY_YOUTUBE_RESULTS, 5);
const SKIP_IDS = new Set(
  (process.env.KY_FIX_SKIP_IDS ?? '')
    .split(',')
    .map(id => id.trim())
    .filter(Boolean),
);

const PLAN_FILE = join(OUT_DIR, 'fix-plan.tsv');
const PLAN_DONE_FILE = join(OUT_DIR, 'fix-plan-done.txt');
const LOG_FILE = join(OUT_DIR, 'fix-log.tsv');
const REVERT_LOG_FILE = join(OUT_DIR, 'revert-log.tsv');
const FILL_LOG_FILE = join(OUT_DIR, 'fill-log.tsv');

const toMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));
const now = () => new Date().toISOString();

const readTsvRows = (file: string): string[][] => {
  if (!existsSync(file)) throw new Error(`${file} 없음`);
  return parseTsvBody(readFileSync(file, 'utf8'));
};

const ensureHeader = (file: string, header: readonly string[]) => {
  if (!existsSync(file)) writeFileSync(file, toTsv([header]));
};

const findingOf = (outcome: KyFindOutcome): KyFixFinding => {
  switch (outcome.status) {
    case 'save':
      return { kind: 'replace', newNo: outcome.numKy };
    case 'no_candidate':
    case 'rejected':
      return { kind: 'clear' };
    case 'error':
      return { kind: 'keep', reason: `확인 실패: ${outcome.message}` };
  }
};

// ── plan ─────────────────────────────────────────────────────────

const runPlan = async () => {
  const allMismatches = pickAuditMismatches(readTsvRows(join(AUDIT_DIR, 'results.tsv')));
  const mismatches = SKIP_SAME_TITLE
    ? allMismatches.filter(m => !isSameTitleMismatch(m))
    : allMismatches;
  if (SKIP_SAME_TITLE) {
    console.log(
      `✂️ 제목이 같은 틀림 의심 ${allMismatches.length - mismatches.length}곡은 뺀다(가수 잘림 오탐)`,
    );
  }
  const done = existsSync(PLAN_DONE_FILE)
    ? new Set(readFileSync(PLAN_DONE_FILE, 'utf8').split('\n').filter(Boolean))
    : new Set<string>();
  const doneKey = (m: KyAuditMismatch) => `${m.songId}:${m.oldNo}`;

  // 점검 뒤 DB 값이 바뀐 곡(누가 이미 고친 곡)은 볼 필요가 없다.
  const current = new Map(
    (await getSongsKyByIdsDB(mismatches.map(m => m.songId))).map(row => [row.id, row.num_ky]),
  );
  const queue = mismatches.filter(m => !done.has(doneKey(m)) && current.get(m.songId) === m.oldNo);
  console.log(
    `🔎 틀림 의심 ${mismatches.length}곡 중 이번에 볼 곡 ${queue.length} (끝낸 곡 ${done.size}, 그 사이 바뀐 곡 제외) / 예산 ${MAX_MINUTES}분`,
  );
  if (queue.length === 0) return;

  ensureHeader(PLAN_FILE, FIX_PLAN_HEADER);

  // 틀림 의심 곡이 가진 번호는 이번 수정에서 풀릴 수 있다(서로 뒤바뀐 번호). 주인으로 보지 않고 후보로 확인한다.
  // 정말 풀리는지는 apply의 planKyFix가 정한다(주인이 보류로 남으면 이 곡도 보류).
  const releasable = new Map(mismatches.map(m => [m.oldNo, m.songId]));
  const findOwners = async (numbers: readonly string[]): Promise<Map<string, KyNumberOwner>> => {
    const rows = await getSongsByNumKyChunkedDB(numbers);
    return new Map(
      rows
        .filter(row => row.num_ky && releasable.get(String(row.num_ky)) !== row.id)
        .map(row => [String(row.num_ky), { id: row.id, title: row.title, artist: row.artist }]),
    );
  };

  const catalog = await fetchKyCatalog();
  const judge = resolveJudge();
  const planned = new Map<string, string>();
  const deadline = createDeadline(MAX_MINUTES);
  const tally = { replace: 0, clear: 0, keep: 0 };

  const browser = await puppeteer.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox'],
  });
  try {
    const page = await browser.newPage();
    for (const [i, m] of queue.entries()) {
      if (deadline.passed()) {
        console.warn(`⏱️ 예산 소진 — 남은 ${queue.length - i}곡은 다음 plan 실행이 이어 본다`);
        break;
      }
      const target = { id: m.songId, title: m.title, artist: m.artist };
      let outcome: KyFindOutcome;
      try {
        outcome = await findKyNumber(target, {
          page,
          judge,
          catalog,
          findOwners,
          planned,
          exclude: new Set([m.oldNo]),
          lookupKy: async no =>
            catalog.byNumber.has(no) ? mananaLookup(catalog, no, target) : fetchKySong(page, no),
          youtube: t =>
            searchKyYoutube(
              page,
              `${normalizeInvisible(t.title)}-${normalizeInvisible(t.artist)}`,
              YOUTUBE_RESULTS,
            ),
        });
      } catch (error) {
        outcome = { status: 'error', message: toMessage(error), checks: [] };
      }

      const finding = findingOf(outcome);
      if (finding.kind === 'replace') planned.set(finding.newNo, m.songId);
      tally[finding.kind]++;

      appendFileSync(
        PLAN_FILE,
        toTsv([
          [
            m.songId,
            m.title,
            m.artist,
            m.oldNo,
            m.kyLabel,
            FIX_LABEL[finding.kind],
            finding.kind === 'replace' ? finding.newNo : '',
            outcome.status === 'save' ? `${outcome.kyTitle} / ${outcome.kyArtist}` : '',
            describeChecks(outcome.checks) ||
              (finding.kind === 'keep' ? finding.reason : OUTCOME_LABEL[outcome.status]),
          ],
        ]),
      );
      // 보류(확인 실패)는 다음 실행에서 다시 본다
      if (finding.kind !== 'keep') appendFileSync(PLAN_DONE_FILE, `${doneKey(m)}\n`);
      console.log(
        `[${i + 1}/${queue.length}] ${m.title} - ${m.artist} ${m.oldNo} → ${FIX_LABEL[finding.kind]}${finding.kind === 'replace' ? ` ${finding.newNo}` : ''}`,
      );
    }
  } finally {
    await browser.close();
  }

  console.log(`🎉 교체 ${tally.replace}, 비움 ${tally.clear}, 보류 ${tally.keep} — ${PLAN_FILE}`);
  console.log('   DB는 바뀌지 않았다. 목록을 확인한 뒤 KY_FIX_STEP=apply로 고친다.');
};

// ── apply / revert 공통 ──────────────────────────────────────────

const loadCurrent = async (songIds: readonly string[], numbers: readonly string[]) => {
  const songs = await getSongsKyByIdsDB(songIds);
  const owners = await getSongsByNumKyChunkedDB(numbers);
  return {
    songs: new Map(songs.map(row => [row.id, row])),
    currentBySong: new Map(songs.map(row => [row.id, row.num_ky ? String(row.num_ky) : null])),
    ownerByNumber: new Map(
      owners.filter(row => row.num_ky).map(row => [String(row.num_ky), row.id]),
    ),
  };
};

// ── apply ────────────────────────────────────────────────────────

const runApply = async () => {
  const inputs = parseFixPlanRows(readTsvRows(PLAN_FILE)).filter(row => !SKIP_IDS.has(row.songId));
  const newNumbers = inputs.flatMap(row =>
    row.finding.kind === 'replace' ? [row.finding.newNo] : [],
  );
  const { songs, currentBySong, ownerByNumber } = await loadCurrent(
    inputs.map(row => row.songId),
    newNumbers,
  );
  const plan = planKyFix(inputs, currentBySong, ownerByNumber);

  const kept = plan.decisions.filter(d => d.action === 'keep');
  console.log(
    `🛠️ 계획 ${inputs.length}곡 (제외 ${SKIP_IDS.size}) — 비우기 ${plan.clearIds.length}, 새 번호 넣기 ${plan.assigns.length}, 보류 ${kept.length}`,
  );
  for (const d of kept)
    console.log(`   보류 ${d.songId} ${d.oldNo}: ${d.action === 'keep' ? d.reason : ''}`);
  if (plan.clearIds.length === 0) return;

  mkdirSync(OUT_DIR, { recursive: true });
  ensureHeader(LOG_FILE, FIX_LOG_HEADER);
  const oldNoOf = new Map(plan.decisions.map(d => [d.songId, d.oldNo]));
  const failures: string[] = [];

  // 1단계: 옛 번호를 모두 비운다. 비운 곡만 2단계로 간다.
  const cleared = new Set<string>();
  for (const songId of plan.clearIds) {
    const result = await updateSongKyNumDB(songId, null);
    if (result.status !== 'ok') {
      failures.push(
        `${songId} 비우기 실패: ${result.status === 'error' ? result.message : result.status}`,
      );
      continue;
    }
    // DB가 바뀐 직후 기록한다. 중간에 멈춰도 여기까지는 되돌릴 수 있다.
    appendFileSync(LOG_FILE, toTsv([[now(), songId, oldNoOf.get(songId) ?? '', '', 'clear']]));
    cleared.add(songId);
  }

  // 2단계: 새 번호를 넣는다
  const assigned = new Set<string>();
  for (const { songId, newNo } of plan.assigns) {
    if (!cleared.has(songId)) continue;
    const result = await updateSongKyNumDB(songId, newNo);
    if (result.status !== 'ok') {
      failures.push(
        `${songId} ${newNo} 넣기 실패(비운 채로 남음): ${result.status === 'error' ? result.message : '번호 중복'}`,
      );
      continue;
    }
    appendFileSync(LOG_FILE, toTsv([[now(), songId, oldNoOf.get(songId) ?? '', newNo, 'assign']]));
    assigned.add(songId);
  }

  // 3단계: 검증·실패 목록 정리. 실패해도 번호 수정은 이미 끝났으니 경고만 남긴다.
  for (const songId of cleared) {
    const song = songs.get(songId);
    if (!song) continue;
    if (assigned.has(songId)) {
      // 새 번호는 kysing에서 같은 곡으로 확인된 번호다
      const newNo = plan.assigns.find(a => a.songId === songId)?.newNo ?? '';
      const ok = await postVerifyKySongsDB({
        id: song.id,
        title: song.title,
        artist: song.artist,
        num_ky: newNo,
      });
      if (!ok) failures.push(`${songId} 검증 목록 기록 실패`);
    } else {
      const ok =
        (await upsertInvalidKYSongDB({
          id: song.id,
          title: song.title,
          artist: song.artist,
          num_tj: null,
          try_count: null,
        })) && (await deleteVerifyKySongDB(song.id));
      if (!ok) failures.push(`${songId} 실패 목록·검증 목록 정리 실패`);
    }
  }

  console.log('------------------------------------------------');
  console.log(`🎉 교체 ${assigned.size}, 비움 ${cleared.size - assigned.size} — 기록 ${LOG_FILE}`);
  for (const line of failures) console.error(`   ❌ ${line}`);
  if (failures.length > 0) process.exitCode = 1;
};

// ── revert ───────────────────────────────────────────────────────

const runRevert = async () => {
  const entries = parseFixLogRows(readTsvRows(LOG_FILE));
  const { currentBySong, ownerByNumber } = await loadCurrent(
    entries.map(e => e.songId),
    entries.map(e => e.oldNo),
  );
  const plan = planKyRevert(entries, currentBySong, ownerByNumber);
  console.log(
    `↩️ 기록 ${entries.length}곡 — 되돌리기 ${plan.assigns.length}, 건너뜀 ${plan.skipped.length}`,
  );
  for (const s of plan.skipped) console.log(`   건너뜀 ${s.songId}: ${s.reason}`);

  ensureHeader(REVERT_LOG_FILE, ['시각', '곡 id', '되돌린 번호', '동작']);
  const failures: string[] = [];
  const cleared = new Set<string>();
  for (const songId of plan.clearIds) {
    const result = await updateSongKyNumDB(songId, null);
    if (result.status === 'ok') {
      cleared.add(songId);
      appendFileSync(REVERT_LOG_FILE, toTsv([[now(), songId, '', 'clear']]));
    } else failures.push(`${songId} 비우기 실패`);
  }
  for (const { songId, newNo } of plan.assigns) {
    // 비워야 하는 곡(수정 때 번호를 넣은 곡)은 비우기에 성공한 경우만
    if (plan.clearIds.includes(songId) && !cleared.has(songId)) continue;
    const result = await updateSongKyNumDB(songId, newNo);
    if (result.status === 'ok') {
      appendFileSync(REVERT_LOG_FILE, toTsv([[now(), songId, newNo, 'restore']]));
    } else {
      failures.push(
        `${songId} ${newNo} 되돌리기 실패: ${result.status === 'error' ? result.message : '번호 중복'}`,
      );
    }
  }
  console.log(`🎉 되돌림 끝 — 기록 ${REVERT_LOG_FILE}`);
  for (const line of failures) console.error(`   ❌ ${line}`);
  if (failures.length > 0) process.exitCode = 1;
};

// ── fill / fill-revert ───────────────────────────────────────────

const runFill = async () => {
  const fills = pickAuditFills(readTsvRows(join(AUDIT_DIR, 'results.tsv')));
  const { currentBySong, ownerByNumber } = await loadCurrent(
    fills.map(f => f.songId),
    fills.map(f => f.newNo),
  );
  const { saves, skipped } = planKyFill(fills, currentBySong, ownerByNumber);
  console.log(`🧩 저장 예정 ${fills.length}곡 — 저장 ${saves.length}, 건너뜀 ${skipped.length}`);
  for (const s of skipped) console.log(`   건너뜀 ${s.songId}: ${s.reason}`);

  ensureHeader(FILL_LOG_FILE, ['시각', '곡 id', '넣은 번호']);
  let saved = 0;
  const failures: string[] = [];
  for (const { songId, newNo } of saves) {
    const result = await updateSongKyNumDB(songId, newNo);
    if (result.status !== 'ok') {
      failures.push(
        `${songId} ${newNo}: ${result.status === 'error' ? result.message : '번호 중복'}`,
      );
      continue;
    }
    appendFileSync(FILL_LOG_FILE, toTsv([[now(), songId, newNo]]));
    await deleteInvalidKYSongDB(songId);
    saved++;
  }
  console.log(`🎉 저장 ${saved}곡 — 기록 ${FILL_LOG_FILE}`);
  for (const line of failures) console.error(`   ❌ ${line}`);
  if (failures.length > 0) process.exitCode = 1;
};

const runFillRevert = async () => {
  const entries = parseTsvBody(readFileSync(FILL_LOG_FILE, 'utf8')).flatMap(([, songId, no]) =>
    songId && no ? [{ songId, no }] : [],
  );
  const { currentBySong } = await loadCurrent(
    entries.map(e => e.songId),
    [],
  );
  let cleared = 0;
  for (const { songId, no } of entries) {
    if (currentBySong.get(songId) !== no) {
      console.log(`   건너뜀 ${songId}: 지금 번호가 ${currentBySong.get(songId) ?? '없음'}`);
      continue;
    }
    const result = await updateSongKyNumDB(songId, null);
    if (result.status === 'ok') cleared++;
    else console.error(`   ❌ ${songId} 비우기 실패`);
  }
  console.log(`↩️ 비움 ${cleared}/${entries.length}`);
};

const main = async () => {
  mkdirSync(OUT_DIR, { recursive: true });
  switch (STEP) {
    case 'plan':
      return runPlan();
    case 'apply':
      return runApply();
    case 'revert':
      return runRevert();
    case 'fill':
      return runFill();
    case 'fill-revert':
      return runFillRevert();
    default:
      throw new Error(
        `KY_FIX_STEP은 plan / apply / revert / fill / fill-revert 중 하나: ${String(STEP)}`,
      );
  }
};

main().catch(error => {
  console.error('🔥 치명적인 에러 발생:', error);
  process.exitCode = 1;
});
