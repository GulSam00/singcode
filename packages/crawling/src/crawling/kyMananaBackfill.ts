import axios from 'axios';
import { Page } from 'puppeteer';

import type { KyNumberCheckResult } from '@/types';
import {
  type KyCandidate,
  type MananaSearchResult,
  buildMananaQuery,
  featCreditsDiffer,
  parseMananaResponse,
  pickKyCandidates,
} from '@/utils/kyMananaCandidates';
import type { AiJudge } from '@/utils/validateSongMatch';

import { checkKYNumber } from './isValidKYExistNumber';

/**
 * manana 후보 → kysing.kr 확인으로 빈 금영 번호 하나를 찾는다. DB에는 쓰지 않는다(저장은 호출부가 한다).
 *
 * 순서
 *   1. manana 금영 제목 검색(검색어는 괄호 앞 제목)
 *   2. pickKyCandidates로 확인할 후보를 최대 3개 고름(규칙 일치 → 제목 같음 → 가수 같음 순)
 *   3. 그 번호를 이미 다른 곡이 가졌으면 건너뜀(저장하면 23505)
 *   4. checkKYNumber: kysing.kr에서 번호를 열어 TJ 곡과 같은지 규칙/AI로 판정 — ky-youtube와 같은 기준
 *   5. 일치여도 feat. 참여 가수가 다르면 다른 반주 버전이라 뺀다(featCreditsDiffer)
 *   6. 처음으로 남은 match 번호를 고른다
 *
 * manana는 비공식 서비스라 근거로 쓰지 않는다. 금영 공식 사이트(kysing.kr) 확인을 통과한 번호만 저장 후보가 된다.
 */

const MANANA_BASE_URL = 'https://api.manana.kr/karaoke/song';
const MANANA_TIMEOUT_MS = 15_000;

export interface KyBackfillTarget {
  id: string;
  title: string;
  artist: string;
  num_tj: string | null;
}

/** 이미 그 금영 번호를 가진 곡 */
export interface KyNumberOwner {
  id: string;
  title: string;
  artist: string;
}

/** 후보 하나를 확인한 기록. 리포트에 그대로 남겨 어디서 걸렸는지 본다. */
export type KyCandidateCheck =
  | { candidate: KyCandidate; status: 'owned'; owner: KyNumberOwner }
  | { candidate: KyCandidate; status: 'planned_elsewhere'; targetId: string }
  /** kysing 판정은 일치지만 feat. 참여 가수가 달라 다른 반주 버전으로 보고 뺐다 */
  | { candidate: KyCandidate; status: 'feat_mismatch'; kyTitle: string; kyArtist: string }
  | { candidate: KyCandidate; check: KyNumberCheckResult; status: KyNumberCheckResult['status'] };

export type KyBackfillOutcome =
  /** kysing 확인을 통과한 번호. 저장 대상 */
  | { status: 'save'; numKy: string; kyTitle: string; kyArtist: string; checks: KyCandidateCheck[] }
  /** manana에 후보가 없음(금영에 없거나 제목 표기가 많이 다름) */
  | { status: 'no_candidate'; checks: KyCandidateCheck[] }
  /** 후보는 있었지만 모두 불일치·없는 번호·이미 다른 곡이 가진 번호 */
  | { status: 'rejected'; checks: KyCandidateCheck[] }
  /** 확인 중 오류(manana·kysing 요청 실패, AI 판정 실패)가 있었고 통과한 후보는 없음. 다음에 다시 보면 된다 */
  | { status: 'error'; message: string; checks: KyCandidateCheck[] };

const toMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));

export const searchMananaKy = async (title: string): Promise<MananaSearchResult> => {
  const query = buildMananaQuery(title);
  try {
    const { data } = await axios.get<unknown>(
      `${MANANA_BASE_URL}/${encodeURIComponent(query)}/kumyoung.json`,
      { timeout: MANANA_TIMEOUT_MS },
    );
    return parseMananaResponse(data);
  } catch (error) {
    return { status: 'error', message: `manana 요청 실패: ${toMessage(error)}` };
  }
};

export interface FindKyDeps {
  page: Page;
  judge: AiJudge;
  /** 번호 → 이미 가진 곡. 조회 실패는 예외로 던진다(모르면 저장하지 않는다). */
  findOwners: (numKys: readonly string[]) => Promise<Map<string, KyNumberOwner>>;
  /** 이번 실행에서 이미 다른 곡에 배정한 번호 → 그 곡 id. 같은 TJ 곡이 두 행(옛 번호·새 번호)에 있을 때 둘 다 같은 번호를 받지 않게 한다. */
  planned: ReadonlyMap<string, string>;
  search?: (title: string) => Promise<MananaSearchResult>;
}

export const findKyNumberByManana = async (
  target: KyBackfillTarget,
  deps: FindKyDeps,
): Promise<KyBackfillOutcome> => {
  const search = await (deps.search ?? searchMananaKy)(target.title);
  if (search.status === 'error') return { status: 'error', message: search.message, checks: [] };
  if (search.status === 'not_found') return { status: 'no_candidate', checks: [] };

  const candidates = pickKyCandidates(target, search.songs);
  if (candidates.length === 0) return { status: 'no_candidate', checks: [] };

  const owners = await deps.findOwners(candidates.map(c => c.no));
  const checks: KyCandidateCheck[] = [];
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

    const check = await checkKYNumber(
      deps.page,
      candidate.no,
      target.title,
      target.artist,
      deps.judge,
    );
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
        numKy: candidate.no,
        kyTitle: check.foundTitle,
        kyArtist: check.foundArtist,
        checks,
      };
    }
    if (check.status === 'error') lastError = check.message;
  }

  return lastError
    ? { status: 'error', message: lastError, checks }
    : { status: 'rejected', checks };
};

/** 리포트 한 칸용 요약. "8270 일치 | 58822 불일치" 식. */
export const describeChecks = (checks: readonly KyCandidateCheck[]): string =>
  checks
    .map(entry => {
      const label = `${entry.candidate.no}(${entry.candidate.title} / ${entry.candidate.singer})`;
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
