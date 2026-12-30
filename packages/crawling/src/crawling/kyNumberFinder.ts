import { Page } from 'puppeteer';

import type { KyNumberCheckResult } from '../types';
import { type KyCatalog, lookupKyByTitle } from '../utils/kyCatalog';
import {
  featCreditsDiffer,
  pickKyCandidates,
  untruncateMananaSong,
} from '../utils/kyMananaCandidates';
import type { AiJudge } from '../utils/validateSongMatch';

import { type KySongLookup, fetchKySong, judgeKyLookup } from './isValidKYExistNumber';

/**
 * 빈 금영 번호 하나를 찾는다. DB에는 쓰지 않는다(저장은 호출부가 한다).
 *
 * 후보는 두 곳에서 차례로 받는다 (2026-12-29 사용자 결정: manana → YouTube, 금영 사이트 제목 검색은 쓰지 않음)
 *   1. manana 금영 전체 목록(kyCatalog)에서 제목 키가 겹치는 곡 → pickKyCandidates로 최대 3개
 *   2. 1에서 못 찾으면 YouTube 금영 채널 검색 결과 영상 여러 개의 번호(호출부가 넘긴 youtube 함수)
 *
 * 후보마다
 *   - 이미 다른 곡이 가진 번호, 이번 실행에서 다른 곡에 배정한 번호는 건너뜀(저장하면 23505)
 *   - checkKYNumber: kysing.kr 번호 페이지의 금영 제목·가수가 TJ 곡과 같은지 규칙/AI로 판정
 *   - 일치여도 feat. 참여 가수가 다르면 다른 반주 버전이라 뺌(featCreditsDiffer)
 * 처음 남은 match 번호를 고른다. manana·YouTube는 후보 출처일 뿐이고, 저장 근거는 kysing 확인이다.
 */

export type KyCandidateSource = 'manana' | 'youtube';

export interface KyFinderCandidate {
  no: string;
  source: KyCandidateSource;
  /** manana 후보만 있다. YouTube 후보는 영상 제목에서 번호만 뽑는다 */
  title?: string;
  singer?: string;
}

export interface KyFinderTarget {
  id: string;
  title: string;
  artist: string;
}

/** 이미 그 금영 번호를 가진 곡 */
export interface KyNumberOwner {
  id: string;
  title: string;
  artist: string;
}

/** YouTube 검색 결과. 번호 목록은 결과 순서를 지키고 중복이 없다. */
export type KyYoutubeCandidates =
  | { status: 'found'; numbers: string[] }
  | { status: 'not_found' }
  | { status: 'error'; message: string };

/** 후보 하나를 확인한 기록. 리포트에 그대로 남겨 어디서 걸렸는지 본다. */
export type KyCandidateCheck =
  | { candidate: KyFinderCandidate; status: 'owned'; owner: KyNumberOwner }
  | { candidate: KyFinderCandidate; status: 'planned_elsewhere'; targetId: string }
  | { candidate: KyFinderCandidate; status: 'feat_mismatch'; kyTitle: string; kyArtist: string }
  | {
      candidate: KyFinderCandidate;
      check: KyNumberCheckResult;
      status: KyNumberCheckResult['status'];
    };

export type KyFindOutcome =
  /** kysing 확인을 통과한 번호. 저장 대상 */
  | {
      status: 'save';
      numKy: string;
      source: KyCandidateSource;
      kyTitle: string;
      kyArtist: string;
      checks: KyCandidateCheck[];
    }
  /** 어느 출처에도 후보가 없음 */
  | { status: 'no_candidate'; checks: KyCandidateCheck[] }
  /** 후보는 있었지만 모두 불일치·없는 번호·이미 다른 곡이 가진 번호·다른 버전 */
  | { status: 'rejected'; checks: KyCandidateCheck[] }
  /** 확인 중 오류(YouTube·kysing 요청 실패, AI 판정 실패)가 있었고 통과한 후보는 없음. 다음에 다시 보면 된다 */
  | { status: 'error'; message: string; checks: KyCandidateCheck[] };

export interface FindKyDeps {
  page: Page;
  judge: AiJudge;
  catalog: KyCatalog;
  /** 번호 → 이미 가진 곡. 조회 실패는 예외로 던진다(모르면 저장하지 않는다). */
  findOwners: (numKys: readonly string[]) => Promise<ReadonlyMap<string, KyNumberOwner>>;
  /** 이번 실행에서 이미 다른 곡에 배정한 번호 → 그 곡 id. 같은 곡이 두 행에 있을 때 둘 다 같은 번호를 받지 않게 한다. */
  planned: ReadonlyMap<string, string>;
  /** 2단계 후보. 없으면 manana만 본다(차트 백필·전체 점검). */
  youtube?: (target: KyFinderTarget) => Promise<KyYoutubeCandidates>;
  /**
   * 번호 → 금영 쪽 제목·가수. 없으면 kysing 번호 페이지를 연다(매주 크롤링 기본).
   * 전체 점검은 kysing 차단 때문에 manana 목록 값을 넘긴다(2026-12-30 사용자 결정).
   */
  lookupKy?: (numKy: string, target: KyFinderTarget) => Promise<KySongLookup>;
  /** 후보에서 아예 뺄 번호. 틀린 것으로 확인된 이 곡의 옛 번호를 다시 고르지 않게 한다(ky-fix). */
  exclude?: ReadonlySet<string>;
}

type CheckRun =
  | { status: 'save'; outcome: Extract<KyFindOutcome, { status: 'save' }> }
  | { status: 'none'; lastError: string | null };

/** 후보를 순서대로 확인한다. checks에 기록을 쌓고, 처음 남은 match가 나오면 멈춘다. */
const checkCandidates = async (
  target: KyFinderTarget,
  candidates: readonly KyFinderCandidate[],
  deps: FindKyDeps,
  checks: KyCandidateCheck[],
): Promise<CheckRun> => {
  if (candidates.length === 0) return { status: 'none', lastError: null };

  const owners = await deps.findOwners(candidates.map(c => c.no));
  let lastError: string | null = null;

  for (const candidate of candidates) {
    const owner = owners.get(candidate.no);
    if (owner && owner.id !== target.id) {
      checks.push({ candidate, status: 'owned', owner });
      continue;
    }
    const plannedFor = deps.planned.get(candidate.no);
    if (plannedFor && plannedFor !== target.id) {
      checks.push({ candidate, status: 'planned_elsewhere', targetId: plannedFor });
      continue;
    }

    const lookup = deps.lookupKy
      ? await deps.lookupKy(candidate.no, target)
      : await fetchKySong(deps.page, candidate.no);
    const check = await judgeKyLookup(lookup, target.title, target.artist, deps.judge);

    if (
      check.status === 'match' &&
      featCreditsDiffer(target, { title: check.foundTitle, artist: check.foundArtist })
    ) {
      checks.push({
        candidate,
        status: 'feat_mismatch',
        kyTitle: check.foundTitle,
        kyArtist: check.foundArtist,
      });
      continue;
    }
    checks.push({ candidate, check, status: check.status });

    if (check.status === 'match') {
      return {
        status: 'save',
        outcome: {
          status: 'save',
          numKy: candidate.no,
          source: candidate.source,
          kyTitle: check.foundTitle,
          kyArtist: check.foundArtist,
          checks,
        },
      };
    }
    if (check.status === 'error') lastError = check.message;
  }
  return { status: 'none', lastError };
};

/** manana 전체 목록에서 확인할 후보를 고른다. 네트워크 없음. */
export const mananaCandidates = (
  catalog: KyCatalog,
  target: Pick<KyFinderTarget, 'title' | 'artist'>,
): KyFinderCandidate[] =>
  pickKyCandidates(target, lookupKyByTitle(catalog, target.title)).map(c => ({
    no: c.no,
    source: 'manana',
    title: c.title,
    singer: c.singer,
  }));

/** YouTube 후보 중 manana 단계에서 이미 확인한 번호를 뺀다. 순서는 유지한다. 순수 함수. */
export const freshYoutubeCandidates = (
  numbers: readonly string[],
  alreadyChecked: ReadonlySet<string>,
): KyFinderCandidate[] =>
  [...new Set(numbers)]
    .filter(no => !alreadyChecked.has(no))
    .map(no => ({ no, source: 'youtube' as const }));

export const findKyNumber = async (
  target: KyFinderTarget,
  deps: FindKyDeps,
): Promise<KyFindOutcome> => {
  const checks: KyCandidateCheck[] = [];

  const excluded = (no: string) => deps.exclude?.has(no) ?? false;
  const fromManana = mananaCandidates(deps.catalog, target).filter(c => !excluded(c.no));
  const mananaRun = await checkCandidates(target, fromManana, deps, checks);
  if (mananaRun.status === 'save') return mananaRun.outcome;

  let lastError = mananaRun.lastError;
  let sawCandidate = fromManana.length > 0;

  if (deps.youtube) {
    const youtube = await deps.youtube(target);
    if (youtube.status === 'error') {
      lastError = youtube.message;
    } else if (youtube.status === 'found') {
      const fromYoutube = freshYoutubeCandidates(
        youtube.numbers,
        new Set(fromManana.map(c => c.no)),
      ).filter(c => !excluded(c.no));
      sawCandidate ||= fromYoutube.length > 0;
      const youtubeRun = await checkCandidates(target, fromYoutube, deps, checks);
      if (youtubeRun.status === 'save') return youtubeRun.outcome;
      lastError = youtubeRun.lastError ?? lastError;
    }
  }

  if (lastError) return { status: 'error', message: lastError, checks };
  return sawCandidate ? { status: 'rejected', checks } : { status: 'no_candidate', checks };
};

/** 리포트 한 칸용 요약. "8270(manana Creep / Radiohead) 일치 | 58822(youtube) 불일치" 식. */
export const describeChecks = (checks: readonly KyCandidateCheck[]): string =>
  checks
    .map(entry => {
      const { no, source, title, singer } = entry.candidate;
      const label = title ? `${no}(${source} ${title} / ${singer})` : `${no}(${source})`;
      switch (entry.status) {
        case 'owned':
          return `${label} 이미 다른 곡: ${entry.owner.title} / ${entry.owner.artist}`;
        case 'planned_elsewhere':
          return `${label} 이번 실행에서 다른 행에 배정`;
        case 'feat_mismatch':
          return `${label} feat. 가수가 달라 제외: ${entry.kyTitle} / ${entry.kyArtist}`;
        case 'match':
          return `${label} 일치`;
        case 'mismatch':
          return `${label} 불일치`;
        case 'not_found':
          return `${label} 금영에 없음`;
        case 'error':
          return `${label} 오류: ${entry.check.status === 'error' ? entry.check.message : ''}`;
      }
    })
    .join(' | ');

/**
 * manana 목록에서 번호의 금영 제목·가수를 읽는다(kysing 대신). 목록에 없으면 not_found.
 * manana는 가수를 잘라 보내므로 TJ 이름으로 시작하면 TJ 이름으로 되살린다(untruncateMananaSong). 순수 함수.
 */
export const mananaLookup = (
  catalog: KyCatalog,
  numKy: string,
  target: Pick<KyFinderTarget, 'title' | 'artist'>,
): KySongLookup => {
  const entry = catalog.byNumber.get(numKy);
  if (!entry) return { status: 'not_found' };
  const ky = untruncateMananaSong(target, entry);
  return { status: 'found', title: ky.title, artist: ky.singer };
};
