import { addDays, format, parseISO } from 'date-fns';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import puppeteer from 'puppeteer';

import { getTodayKST } from '@repo/constants';

import { OUTCOME_LABEL, findOwnersInDb, resolveJudge, toTsv } from '@/crawling/kyFinderDeps';
import {
  type KyFindOutcome,
  type KyFinderTarget,
  describeChecks,
  findKyNumber,
} from '@/crawling/kyNumberFinder';
import { deleteInvalidKYSongDB } from '@/supabase/deleteDB';
import { getSongsByNumTjDB } from '@/supabase/getDB';
import { updateSongKyNumDB } from '@/supabase/updateDB';
import { STR_TYPE_LABEL, StrType } from '@/types';
import { parseOnlyPairs, readPositiveIntEnv } from '@/utils/kyBatch';
import { fetchKyCatalog } from '@/utils/kyCatalog';
import { fetchTjChart } from '@/utils/tjChart';

/**
 * TJ 인기곡 차트에 오른 곡 중 금영 번호가 빈 곡을 manana 후보 + kysing.kr 확인으로 채운다.
 *
 * 왜 따로 있나: 예전 ky-youtube는 YouTube 금영 채널 검색의 첫 영상만 봤다. 유명한 옛 곡은 다른 가수 버전이 먼저 나와
 * (Creep → 로이킴, Let It Go → 효린) 실패로 남고, 실패곡은 생성 90일 이내만 재시도해 영영 다시 돌지 않는다.
 * 2026-12-20~26 차트 POP·JPOP 1~10위의 빈 번호 11곡 중 10곡이 manana에 정답 후보로 있었다.
 *
 * 기본은 미리보기다. 저장할 번호를 out/ky-manana/에 TSV로 남기고 DB에는 쓰지 않는다.
 *
 * KY_MANANA_APPLY=true        실제 저장 (service_role 키 필요)
 * KY_MANANA_ONLY=TJ:KY,TJ:KY  이 TJ 번호 곡만 보고, kysing 확인 결과가 적힌 KY 번호와 같을 때만 저장한다.
 *                             미리보기에서 사람이 확인한 목록만 저장하려는 용도(다른 곡·다른 번호는 AI가 일치라 해도 저장 안 함).
 * KY_MANANA_FROM, KY_MANANA_TO 차트 기간 YYYY-MM-DD (기본: 어제까지 28일)
 * KY_MANANA_GENRES=pop,jpop   차트 장르(StrType 값, 쉼표 구분). 기본 전체 12종
 * KY_MANANA_TOP=100           장르마다 몇 위까지 볼지
 * KY_MANANA_LIMIT=300         한 번에 확인할 최대 곡 수 (kysing 페이지가 곡당 수 초)
 *
 * OPENAI_API_KEY가 없으면 규칙 판정으로 확정되지 않는 후보는 "오류(AI 판정 필요)"로 남고 저장하지 않는다.
 */

const DATE_FORMAT = 'yyyy-MM-dd';
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const APPLY = process.env.KY_MANANA_APPLY === 'true';

const ONLY = parseOnlyPairs(process.env.KY_MANANA_ONLY);
const TOP = readPositiveIntEnv(process.env.KY_MANANA_TOP, 100);
const LIMIT = readPositiveIntEnv(process.env.KY_MANANA_LIMIT, 300);

const resolvePeriod = (): { from: string; to: string } => {
  const yesterday = addDays(parseISO(getTodayKST()), -1);
  const from = process.env.KY_MANANA_FROM || format(addDays(yesterday, -27), DATE_FORMAT);
  const to = process.env.KY_MANANA_TO || format(yesterday, DATE_FORMAT);
  if (!DATE_PATTERN.test(from) || !DATE_PATTERN.test(to) || from > to) {
    throw new Error(`KY_MANANA_FROM/TO 형식 오류: ${from} ~ ${to}`);
  }
  return { from, to };
};

const resolveGenres = (): StrType[] => {
  const raw = process.env.KY_MANANA_GENRES;
  if (!raw) return Object.values(StrType);
  const valid = new Set<string>(Object.values(StrType));
  const genres = raw.split(',').map(value => value.trim());
  const unknown = genres.filter(genre => !valid.has(genre));
  if (unknown.length > 0) throw new Error(`KY_MANANA_GENRES에 모르는 장르: ${unknown.join(', ')}`);
  return genres as StrType[];
};

/** 차트에 오른 TJ 번호 → 가장 높은 순위(정렬·리포트용). 장르 하나가 실패해도 나머지는 쓴다. */
const collectChartNumbers = async (
  genres: readonly StrType[],
  period: { from: string; to: string },
) => {
  const bestRank = new Map<string, { rank: number; genre: StrType }>();
  const failedGenres: StrType[] = [];

  for (const genre of genres) {
    try {
      const items = await fetchTjChart(genre, period.from, period.to);
      for (const item of items) {
        const rank = Number(item.rank);
        if (!Number.isInteger(rank) || rank < 1 || rank > TOP) continue;
        const numTj = String(item.pro);
        const prev = bestRank.get(numTj);
        if (!prev || rank < prev.rank) bestRank.set(numTj, { rank, genre });
      }
    } catch (error) {
      failedGenres.push(genre);
      console.warn(`⚠️ ${STR_TYPE_LABEL[genre]} 차트 조회 실패: ${(error as Error).message}`);
    }
  }
  return { bestRank, failedGenres };
};

const main = async () => {
  const period = resolvePeriod();
  const genres = resolveGenres();
  console.log(
    `[ky-manana] ${APPLY ? '저장' : '미리보기'} / 차트 ${period.from} ~ ${period.to} / ` +
      `${genres.length}개 장르 ${TOP}위까지` +
      (ONLY ? ` / 허용 목록 ${ONLY.size}곡만` : ''),
  );

  // 허용 목록이 있으면 차트를 다시 받지 않고 그 TJ 번호만 본다(순위 0 = 허용 목록).
  const { bestRank, failedGenres } = ONLY
    ? {
        bestRank: new Map(
          [...ONLY.keys()].map(numTj => [numTj, { rank: 0, genre: genres[0]! }] as const),
        ),
        failedGenres: [] as StrType[],
      }
    : await collectChartNumbers(genres, period);
  if (bestRank.size === 0) {
    console.error('🔥 차트에서 곡을 하나도 못 받았다.');
    process.exitCode = 1;
    return;
  }

  const dbSongs = await getSongsByNumTjDB([...bestRank.keys()]);
  const targets: (KyFinderTarget & { num_tj: string | null; rank: number; genre: StrType })[] =
    dbSongs
      .filter(song => song.num_tj && !song.num_ky)
      .filter(song => !ONLY || ONLY.has(String(song.num_tj)))
      .map(song => ({ ...song, ...bestRank.get(String(song.num_tj))! }))
      .sort((a, b) => a.rank - b.rank)
      .slice(0, LIMIT);

  console.log(
    `🎯 차트 곡 ${bestRank.size}곡 중 DB에 있는 곡 ${dbSongs.length}, 금영 번호 빈 곡 ${targets.length}` +
      (targets.length === LIMIT ? ` (상한 ${LIMIT})` : ''),
  );

  const judge = resolveJudge();
  const catalog = await fetchKyCatalog();
  const planned = new Map<string, string>();
  const rows: string[][] = [];
  const counts: Record<KyFindOutcome['status'] | 'saved' | 'saveFailed', number> = {
    save: 0,
    no_candidate: 0,
    rejected: 0,
    error: 0,
    saved: 0,
    saveFailed: 0,
  };

  const browser = await puppeteer.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox'],
  });

  try {
    const page = await browser.newPage();

    for (const [i, target] of targets.entries()) {
      console.log(
        `[${i + 1}/${targets.length}] ${target.rank === 0 ? '허용 목록' : `${STR_TYPE_LABEL[target.genre]} ${target.rank}위`} ` +
          `${target.title} - ${target.artist} (TJ ${target.num_tj})`,
      );

      let outcome: KyFindOutcome;
      try {
        outcome = await findKyNumber(target, {
          page,
          judge,
          catalog,
          findOwners: findOwnersInDb,
          planned,
        });
      } catch (error) {
        // findOwners(DB 조회) 실패. 번호 주인을 모르면 저장하지 않는다.
        outcome = {
          status: 'error',
          message: `DB 조회 실패: ${(error as Error).message}`,
          checks: [],
        };
      }
      counts[outcome.status]++;

      let saveNote = '';
      const allowedKy = ONLY?.get(String(target.num_tj));
      if (outcome.status === 'save' && ONLY && outcome.numKy !== allowedKy) {
        saveNote = `허용 목록의 번호(${allowedKy ?? '없음'})와 달라 저장 안 함`;
      } else if (outcome.status === 'save') {
        planned.set(outcome.numKy, target.id);
        if (APPLY) {
          const saved = await updateSongKyNumDB(target.id, outcome.numKy);
          if (saved.status === 'ok') {
            // 실패 목록에 있던 곡이면 뺀다. 없던 곡이면 아무 행도 지워지지 않는다.
            await deleteInvalidKYSongDB(target.id);
            counts.saved++;
            saveNote = '저장함';
          } else {
            counts.saveFailed++;
            saveNote =
              saved.status === 'duplicate' ? '저장 실패(번호 중복)' : `저장 실패: ${saved.message}`;
          }
        }
      }

      console.log(
        `   → ${OUTCOME_LABEL[outcome.status]}` +
          (outcome.status === 'save' ? ` KY ${outcome.numKy}` : '') +
          (outcome.status === 'error' ? ` (${outcome.message})` : '') +
          (saveNote ? ` / ${saveNote}` : ''),
      );

      rows.push([
        OUTCOME_LABEL[outcome.status],
        target.rank === 0 ? '허용 목록' : STR_TYPE_LABEL[target.genre],
        String(target.rank),
        target.num_tj ?? '',
        target.title,
        target.artist,
        outcome.status === 'save' ? outcome.numKy : '',
        outcome.status === 'save' ? `${outcome.kyTitle} / ${outcome.kyArtist}` : '',
        describeChecks(outcome.checks) || (outcome.status === 'error' ? outcome.message : ''),
        saveNote,
      ]);
    }
  } finally {
    await browser.close();
  }

  const dir = join(process.env.KY_MANANA_OUT_DIR || 'out/ky-manana');
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${period.from}_${period.to}.tsv`);
  const header = [
    '결과',
    '장르',
    '순위',
    'TJ',
    '제목',
    '가수',
    'KY',
    '금영 표기',
    '후보 확인',
    '저장',
  ];
  writeFileSync(file, toTsv([header, ...rows]));

  console.log('------------------------------------------------');
  console.log(
    `🎉 완료 — 저장 예정 ${counts.save}, 후보 없음 ${counts.no_candidate}, 탈락 ${counts.rejected}, 오류 ${counts.error}` +
      (APPLY ? ` / 저장 ${counts.saved}, 저장 실패 ${counts.saveFailed}` : ' (미리보기, DB 안 씀)'),
  );
  console.log(`📄 ${file}`);

  if (failedGenres.length > 0 || (targets.length > 0 && counts.error === targets.length)) {
    process.exitCode = 1;
  }
};

main().catch(error => {
  console.error('🔥 치명적인 에러 발생:', error);
  process.exitCode = 1;
});
