import type { KyFindOutcome } from '@/crawling/kyNumberFinder';
import type { KyNumberCheckResult, KySaveResult } from '@/types';

/**
 * 금영 번호 배치(ky-youtube, ky-verify)가 조회 결과마다 DB에 무엇을 할지 정한다.
 * 원칙: 페이지를 못 받았거나 판정을 못 했으면(error) DB를 건드리지 않는다.
 */

/**
 * 수집 배치: success = 번호 저장 + 실패 목록에서 삭제, fail = 실패 기록(upsert), skip = 아무것도 안 함.
 * 후보 찾기 결과(findKyNumber)로 정한다.
 */
export type KyCrawlAction = 'success' | 'fail' | 'skip';

export const decideCrawlAction = (outcome: Pick<KyFindOutcome, 'status'>): KyCrawlAction => {
  switch (outcome.status) {
    case 'save':
      return 'success';
    // 후보가 없거나 모두 탈락이면 실패로 기록해 재시도 정책(최근 곡만, 7일 간격, 최대 5회)에 맡긴다.
    case 'no_candidate':
    case 'rejected':
      return 'fail';
    // 페이지를 못 받았거나 AI 판정이 실패했고 통과한 후보도 없다. 일시 장애일 수 있어 기록하지 않는다.
    case 'error':
      return 'skip';
  }
};

/**
 * 수집 배치에서 success 판정 후 번호 저장 결과를 어떻게 처리할지 정한다.
 * saved = 실패 목록에서 삭제, fail = 실패 기록(upsert), dbError = 아무것도 기록하지 않음.
 *
 * duplicate(23505)는 그 번호를 다른 곡이 이미 가졌다는 뜻이다. 이 곡의 번호가 아니므로(대개 AI 오판정)
 * 불일치와 똑같이 fail로 기록해 재시도 정책에 맡긴다. dbError로 두면 실패 목록에 안 들어가 매일 다시 돈다.
 */
export type KySaveAction = 'saved' | 'fail' | 'dbError';

export const decideSaveAction = (save: KySaveResult): KySaveAction => {
  switch (save.status) {
    case 'ok':
      return 'saved';
    case 'duplicate':
      return 'fail';
    case 'error':
      return 'dbError';
  }
};

/**
 * 검증 배치: verified = 검증 목록에 기록, clear = num_ky 지움, keep = 번호 유지(로그만), skip = 아무것도 안 함.
 *
 * 번호를 지우는 건 "금영 페이지가 떴고 그 번호에 다른 곡이 있다"가 확인된 mismatch뿐이다.
 * not_found(결과가 비어 있음)는 사이트 개편·부분 렌더링·차단 페이지와 구분할 수 없어 지우지 않는다.
 * 검증 목록에도 넣지 않으므로 다음 검증 때 다시 확인한다.
 */
export type KyVerifyAction = 'verified' | 'clear' | 'keep' | 'skip';

export const decideVerifyAction = (check: KyNumberCheckResult): KyVerifyAction => {
  switch (check.status) {
    case 'match':
      return 'verified';
    case 'mismatch':
      return 'clear';
    case 'not_found':
      return 'keep';
    case 'error':
      return 'skip';
  }
};

/** 양의 정수 환경변수. 비었거나 잘못된 값이면 기본값. */
export const readPositiveIntEnv = (value: string | undefined, fallback: number): number => {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
};

/**
 * 처리한 곡이 있는데 모두 오류였다면 배치를 실패로 끝내 Actions에 빨간불이 들어오게 한다.
 * 사이트 차단·셀렉터 변경처럼 전체가 깨진 상황을 "성공 0건"으로 조용히 넘기지 않기 위함이다.
 */
export const isWholeRunFailed = (processed: number, errors: number): boolean =>
  processed > 0 && errors === processed;

/**
 * 실행 시간 예산. 곡마다 kysing 페이지를 여러 번 열 수 있어(후보당 약 4초) 대상이 많으면 Actions 제한 시간을 넘는다.
 * 예산이 다 되면 남은 곡은 손대지 않고 끝낸다 — 기록이 없으니 다음 실행이 이어서 본다.
 */
export const createDeadline = (minutes: number, now: () => number = Date.now) => {
  const endsAt = now() + minutes * 60_000;
  return { passed: () => now() >= endsAt };
};

/** "20422:8008,23396:12345" → TJ 번호 → 허용 KY 번호. 형식이 틀린 항목이 있으면 예외(잘못 저장하느니 멈춘다). */
export const parseOnlyPairs = (raw: string | undefined): Map<string, string> | null => {
  if (!raw || raw.trim() === '') return null;
  const pairs = new Map<string, string>();
  for (const item of raw
    .split(',')
    .map(value => value.trim())
    .filter(Boolean)) {
    const match = /^(\d+):(\d+)$/.exec(item);
    if (!match) throw new Error(`KY_MANANA_ONLY 형식 오류: "${item}" (TJ:KY)`);
    pairs.set(match[1]!, match[2]!);
  }
  return pairs;
};
