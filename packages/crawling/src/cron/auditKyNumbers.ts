import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { freemem } from 'node:os';
import { join } from 'node:path';
import puppeteer, { Page } from 'puppeteer';

import { KY_MIN_INTERVAL_MS, fetchKySong, judgeKyLookup } from '@/crawling/isValidKYExistNumber';
import { OUTCOME_LABEL, resolveJudge, toTsv } from '@/crawling/kyFinderDeps';
import {
  type KyNumberOwner,
  describeChecks,
  findKyNumber,
  mananaLookup,
} from '@/crawling/kyNumberFinder';
import { deleteInvalidKYSongDB } from '@/supabase/deleteDB';
import { getAllSongsForKyAuditDB } from '@/supabase/getDB';
import { postVerifyKySongsDB } from '@/supabase/postDB';
import { updateSongKyNumDB } from '@/supabase/updateDB';
import {
  type KyAuditKind,
  type KyAuditSong,
  type KyAuditTask,
  NEEDS_CHECK,
  auditTaskKey,
  countByKind,
  estimateCheckMinutes,
  planKyAudit,
} from '@/utils/kyAuditPlan';
import { createDeadline, readPositiveIntEnv } from '@/utils/kyBatch';
import { fetchKyCatalog } from '@/utils/kyCatalog';
import type { AiJudge } from '@/utils/validateSongMatch';

/**
 * songs 전체의 금영 번호를 한 번 점검한다 (2026-12-29 사용자 요청, 일회성).
 *   - 번호가 있으면 맞는지 검증한다.
 *   - 번호가 없으면 금영에 있는지 찾는다.
 *
 * 1단계(약 2~3분): manana 금영 전체 목록과 DB 전체를 받아 로컬에서 비교한다(utils/kyAuditPlan.ts).
 *   규칙으로 일치가 확인된 번호는 여기서 끝나고, 애매한 곡·목록에 없는 번호·새 후보만 2단계로 간다.
 * 2단계(오래 걸림): 그 곡들만 kysing.kr에서 번호를 열어 규칙/AI로 판정한다. 페이지 하나에 약 4초.
 *
 * 기본은 미리보기다. 결과는 out/ky-audit/에 남는다.
 *   plan-summary.json  1단계 집계와 2단계 예상 시간
 *   results.tsv        2단계에서 확인한 곡마다 한 줄 (실행할 때마다 이어 붙임)
 *   done.txt           확인을 끝낸 곡 키 — 다음 실행은 이 곡들을 건너뛴다(이어 하기)
 *
 * KY_AUDIT_APPLY=true  저장한다. 새로 찾은 번호는 songs.num_ky에, kysing에서 맞다고 확인된 기존 번호는 verify_ky_songs에.
 *                      틀린 것으로 보이는 기존 번호는 지우지 않는다(리포트만). 지우기는 사람이 결과를 보고 정한다.
 * KY_AUDIT_PLAN_ONLY=true  1단계만 하고 끝낸다(예상 시간 확인용).
 * KY_AUDIT_KINDS=candidate,suspect,not_in_catalog  2단계에서 볼 종류와 순서
 * KY_AUDIT_MAX_MINUTES=330  2단계 시간 예산. Actions 작업 한도(6시간)보다 짧게 둔다. 남은 곡은 다음 실행이 이어 본다.
 * KY_AUDIT_LIMIT       2단계에서 볼 최대 곡 수 (기본 제한 없음)
 * KY_AUDIT_CONCURRENCY=2  동시에 여는 kysing 페이지 수. 금영 사이트 부담 때문에 낮게 둔다.
 * KY_AUDIT_OUT_DIR=out/ky-audit
 */

const APPLY = process.env.KY_AUDIT_APPLY === 'true';
const PLAN_ONLY = process.env.KY_AUDIT_PLAN_ONLY === 'true';
/**
 * 금영 쪽 제목·가수를 어디서 읽을지. manana(기본): 목록 값으로 규칙/AI 판정, kysing을 열지 않는다.
 * kysing이 분당 몇십 회에서 10분씩 막아 1.5만 곡을 kysing으로 보면 150시간이 넘는다(2026-12-30 사용자 결정).
 * manana 목록에 없는 번호(not_in_catalog)는 어느 쪽이든 kysing으로 본다.
 */
const SOURCE: 'manana' | 'kysing' = process.env.KY_AUDIT_SOURCE === 'kysing' ? 'kysing' : 'manana';
const MAX_MINUTES = readPositiveIntEnv(process.env.KY_AUDIT_MAX_MINUTES, 330);
const LIMIT = readPositiveIntEnv(process.env.KY_AUDIT_LIMIT, Number.MAX_SAFE_INTEGER);
const CONCURRENCY = Math.min(readPositiveIntEnv(process.env.KY_AUDIT_CONCURRENCY, 2), 4);
const OUT_DIR = process.env.KY_AUDIT_OUT_DIR || 'out/ky-audit';
const SECONDS_PER_PAGE = 2; // kysing 문서 하나 (2026-12-30 실측, 그림·스크립트 뺀 뒤)
// 한 탭으로 몇 시간씩 페이지를 열면 Chrome 메모리가 계속 늘어 실행 서버가 통째로 멈출 수 있다.
// 이만큼 볼 때마다 탭을 닫고 새로 연다(쿠키는 브라우저에 남아 kysing 쿠키 검사를 다시 거치지 않는다).
const TASKS_PER_PAGE = readPositiveIntEnv(process.env.KY_AUDIT_TASKS_PER_PAGE, 200);

const DEFAULT_KINDS: KyAuditKind[] = ['candidate', 'suspect', 'not_in_catalog'];

const RESULT_HEADER = [
  '종류',
  '결과',
  '곡 id',
  '제목',
  '가수',
  'DB 금영 번호',
  '금영 표기',
  '새 번호',
  '근거',
  '저장',
];

const toMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));

const resolveKinds = (): KyAuditKind[] => {
  const raw = process.env.KY_AUDIT_KINDS;
  if (!raw) return DEFAULT_KINDS;
  const kinds = raw.split(',').map(value => value.trim()) as KyAuditKind[];
  const unknown = kinds.filter(kind => !NEEDS_CHECK.has(kind));
  if (unknown.length > 0) throw new Error(`KY_AUDIT_KINDS에 모르는 값: ${unknown.join(', ')}`);
  return kinds;
};

const loadDone = (file: string): Set<string> =>
  existsSync(file)
    ? new Set(
        readFileSync(file, 'utf8')
          .split('\n')
          .filter(line => line.length > 0),
      )
    : new Set();

/** 결과 한 줄과, 끝났는지(true면 done에 기록해 다음 실행에서 건너뜀) */
interface TaskResult {
  row: string[];
  done: boolean;
  tally: string;
}

interface AuditContext {
  page: Page;
  judge: AiJudge;
  catalog: Awaited<ReturnType<typeof fetchKyCatalog>>;
  /** 번호 → 가진 곡. 이번 실행에서 저장한 번호도 바로 넣는다 */
  owners: Map<string, KyNumberOwner>;
  planned: Map<string, string>;
}

/** 번호가 있는 곡: kysing에서 그 번호를 열어 같은 곡인지 본다. */
const checkExisting = async (
  task: Extract<KyAuditTask, { kind: 'suspect' | 'not_in_catalog' }>,
  ctx: AuditContext,
): Promise<TaskResult> => {
  const { song } = task;
  const numKy = song.num_ky ?? '';
  const lookup =
    task.kind === 'suspect' && SOURCE === 'manana'
      ? mananaLookup(ctx.catalog, numKy, song)
      : await fetchKySong(ctx.page, numKy);
  const check = await judgeKyLookup(lookup, song.title, song.artist, ctx.judge);
  const kyLabel =
    check.status === 'match' || check.status === 'mismatch'
      ? `${check.foundTitle} / ${check.foundArtist}`
      : '';

  let saveNote = '';
  if (check.status === 'match' && APPLY) {
    const ok = await postVerifyKySongsDB({
      id: song.id,
      title: song.title,
      artist: song.artist,
      num_ky: numKy,
    });
    saveNote = ok ? '검증 목록에 기록' : '검증 목록 기록 실패';
  }

  const label: Record<typeof check.status, string> = {
    match: '맞음',
    mismatch: '틀림 의심',
    not_found: '금영에 없음',
    error: '오류',
  };
  return {
    row: [
      task.kind,
      label[check.status],
      song.id,
      song.title,
      song.artist,
      numKy,
      kyLabel,
      '',
      check.status === 'error' ? check.message : '',
      saveNote,
    ],
    // 오류는 다음 실행에서 다시 본다
    done: check.status !== 'error',
    tally: `existing_${check.status}`,
  };
};

/** 번호가 없는 곡: manana 후보를 kysing으로 확인한다(YouTube는 보지 않는다 — 매주 크롤링 몫). */
const fillMissing = async (
  task: Extract<KyAuditTask, { kind: 'candidate' }>,
  ctx: AuditContext,
): Promise<TaskResult> => {
  const { song } = task;
  let outcome: Awaited<ReturnType<typeof findKyNumber>>;
  try {
    outcome = await findKyNumber(song, {
      page: ctx.page,
      judge: ctx.judge,
      catalog: ctx.catalog,
      findOwners: async numbers =>
        new Map(
          numbers.flatMap(no => (ctx.owners.has(no) ? [[no, ctx.owners.get(no)!] as const] : [])),
        ),
      planned: ctx.planned,
      ...(SOURCE === 'manana'
        ? { lookupKy: async (no: string) => mananaLookup(ctx.catalog, no, song) }
        : {}),
    });
  } catch (error) {
    outcome = { status: 'error', message: toMessage(error), checks: [] };
  }

  let saveNote = '';
  if (outcome.status === 'save') {
    ctx.planned.set(outcome.numKy, song.id);
    if (APPLY) {
      const saved = await updateSongKyNumDB(song.id, outcome.numKy);
      if (saved.status === 'ok') {
        ctx.owners.set(outcome.numKy, { id: song.id, title: song.title, artist: song.artist });
        await deleteInvalidKYSongDB(song.id);
        saveNote = '저장함';
      } else {
        saveNote =
          saved.status === 'duplicate' ? '저장 실패(번호 중복)' : `저장 실패: ${saved.message}`;
      }
    }
  }

  return {
    row: [
      task.kind,
      OUTCOME_LABEL[outcome.status],
      song.id,
      song.title,
      song.artist,
      '',
      outcome.status === 'save' ? `${outcome.kyTitle} / ${outcome.kyArtist}` : '',
      outcome.status === 'save' ? outcome.numKy : '',
      describeChecks(outcome.checks) || (outcome.status === 'error' ? outcome.message : ''),
      saveNote,
    ],
    done: outcome.status !== 'error',
    tally: `fill_${outcome.status}`,
  };
};

const runTask = (task: KyAuditTask, ctx: AuditContext): Promise<TaskResult> => {
  switch (task.kind) {
    case 'suspect':
    case 'not_in_catalog':
      return checkExisting(task, ctx);
    case 'candidate':
      return fillMissing(task, ctx);
    case 'verified_rule':
    case 'filled_rule':
    case 'no_candidate':
      throw new Error(`2단계 대상이 아님: ${task.kind}`);
  }
};

const main = async () => {
  mkdirSync(OUT_DIR, { recursive: true });
  const kinds = resolveKinds();

  // ── 1단계: 로컬 비교 ──────────────────────────────────────────
  const catalog = await fetchKyCatalog();
  const songs: KyAuditSong[] = await getAllSongsForKyAuditDB();
  const tasks = planKyAudit(songs, catalog);
  const counts = countByKind(tasks);
  // 요청 간격(KY_MIN_INTERVAL_MS)이 모든 작업자에 걸리므로, 동시 수로 나눈 페이지 시간과 간격 중 긴 쪽이 실제 속도다
  const estimate = estimateCheckMinutes(
    counts,
    Math.max(SECONDS_PER_PAGE / CONCURRENCY, KY_MIN_INTERVAL_MS / 1000),
    1,
  );

  const summary = {
    generatedAt: new Date().toISOString(),
    catalogSize: catalog.byNumber.size,
    songs: songs.length,
    withKy: songs.filter(song => song.num_ky).length,
    counts,
    estimatedCheckMinutes: estimate,
    concurrency: CONCURRENCY,
  };
  writeFileSync(join(OUT_DIR, 'plan-summary.json'), JSON.stringify(summary, null, 2));
  console.log(`📋 1단계 — 전체 ${songs.length}곡 (번호 있음 ${summary.withKy})`);
  console.log(
    `   번호 있음: 규칙으로 확인 ${counts.verified_rule}, 애매 ${counts.suspect}, 목록에 없는 번호 ${counts.not_in_catalog}`,
  );
  console.log(`   번호 없음: 후보 있음 ${counts.candidate}, 후보 없음 ${counts.no_candidate}`);
  console.log(
    `   2단계 예상: 약 ${Math.round(estimate / 60)}시간 (${estimate}분, 동시 ${CONCURRENCY})`,
  );

  if (PLAN_ONLY) return;

  // ── 2단계: kysing 확인 ────────────────────────────────────────
  const doneFile = join(OUT_DIR, 'done.txt');
  const resultFile = join(OUT_DIR, 'results.tsv');
  const done = loadDone(doneFile);
  if (!existsSync(resultFile)) writeFileSync(resultFile, toTsv([RESULT_HEADER]));

  // 규칙으로 찾은 번호(kysing 안 감)는 여기서 바로 결과에 "저장 예정"으로 남긴다. 저장은 ky-fix fill이 한다.
  const ruleFills = tasks.filter(
    (task): task is Extract<KyAuditTask, { kind: 'filled_rule' }> =>
      task.kind === 'filled_rule' && !done.has(auditTaskKey(task.song)),
  );
  if (ruleFills.length > 0) {
    appendFileSync(
      resultFile,
      toTsv(
        ruleFills.map(task => [
          task.kind,
          OUTCOME_LABEL.save,
          task.song.id,
          task.song.title,
          task.song.artist,
          '',
          `${task.kyTitle} / ${task.kySinger}`,
          task.numKy,
          'manana 규칙 일치(kysing 안 감)',
          '',
        ]),
      ),
    );
    appendFileSync(doneFile, ruleFills.map(task => `${auditTaskKey(task.song)}\n`).join(''));
    for (const task of ruleFills) done.add(auditTaskKey(task.song));
    console.log(`🧩 규칙으로 찾은 번호 ${ruleFills.length}곡을 결과에 남김(저장은 ky-fix fill)`);
  }

  const queue = kinds
    .flatMap(kind => tasks.filter(task => task.kind === kind))
    .filter(task => !done.has(auditTaskKey(task.song)))
    .slice(0, LIMIT);
  console.log(
    `🔎 2단계 — ${queue.length}곡 (이미 끝낸 ${done.size}곡 건너뜀) / ${APPLY ? '저장' : '미리보기'} / 금영 값 ${SOURCE} / 예산 ${MAX_MINUTES}분`,
  );
  if (queue.length === 0) return;

  const owners = new Map<string, KyNumberOwner>(
    songs.flatMap(song =>
      song.num_ky
        ? [[song.num_ky, { id: song.id, title: song.title, artist: song.artist }] as const]
        : [],
    ),
  );
  const planned = new Map<string, string>();
  const judge = resolveJudge();
  const deadline = createDeadline(MAX_MINUTES);
  const tally = new Map<string, number>();
  let next = 0;
  let finished = 0;
  let errors = 0;

  const browser = await puppeteer.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox'],
  });

  // 작업자마다 페이지 하나. 큐에서 하나씩 꺼내 간다(JS는 단일 스레드라 next++가 겹치지 않는다).
  const worker = async () => {
    const ctx: AuditContext = { page: await browser.newPage(), judge, catalog, owners, planned };
    let pageTasks = 0;
    while (next < queue.length && !deadline.passed()) {
      // 탭이 오래됐거나(메모리) 죽었으면(Chrome 탭 충돌) 새 탭으로 바꾼다
      if (pageTasks >= TASKS_PER_PAGE || ctx.page.isClosed()) {
        await ctx.page.close().catch(() => undefined);
        ctx.page = await browser.newPage();
        pageTasks = 0;
      }
      pageTasks++;
      const task = queue[next++]!;
      const result = await runTask(task, ctx).catch(
        (error): TaskResult => ({
          row: [
            task.kind,
            '오류',
            task.song.id,
            task.song.title,
            task.song.artist,
            task.song.num_ky ?? '',
            '',
            '',
            toMessage(error),
            '',
          ],
          done: false,
          tally: 'crash',
        }),
      );
      appendFileSync(resultFile, toTsv([result.row]));
      if (result.done) appendFileSync(doneFile, `${auditTaskKey(task.song)}\n`);
      else errors++;
      tally.set(result.tally, (tally.get(result.tally) ?? 0) + 1);
      finished++;
      if (finished % 100 === 0) {
        console.log(
          `   … ${finished}/${queue.length} (${[...tally].map(([k, v]) => `${k} ${v}`).join(', ')}) 여유 메모리 ${Math.round(freemem() / 1024 / 1024)}MB`,
        );
      }
    }
  };

  try {
    await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  } finally {
    await browser.close();
  }

  const left = queue.length - finished;
  console.log('------------------------------------------------');
  console.log(
    `🎉 2단계 ${finished}곡 확인 — ${[...tally].map(([k, v]) => `${k} ${v}`).join(', ')}`,
  );
  if (left > 0) console.log(`⏱️ 남은 ${left}곡은 다음 실행이 이어서 본다 (done.txt 기준)`);
  console.log(`📄 ${resultFile}`);

  if (finished > 0 && errors === finished) {
    console.error('🔥 확인한 곡이 모두 오류다. kysing 차단이나 구조 변경을 확인할 것.');
    process.exitCode = 1;
  }
};

main().catch(error => {
  console.error('🔥 치명적인 에러 발생:', error);
  process.exitCode = 1;
});
