import type { KyNumberCheckResult, KyYoutubeSearchResult } from '@/types';

/**
 * 금영 번호 배치(ky-youtube, ky-verify)가 조회 결과마다 DB에 무엇을 할지 정한다.
 * 원칙: 페이지를 못 받았거나 판정을 못 했으면(error) DB를 건드리지 않는다.
 */

/** 수집 배치: success = 번호 저장 + 실패 목록에서 삭제, fail = 실패 기록(upsert), skip = 아무것도 안 함 */
export type KyCrawlAction = 'success' | 'fail' | 'skip';

export const decideCrawlAction = (
  search: KyYoutubeSearchResult,
  check?: KyNumberCheckResult,
): KyCrawlAction => {
  if (search.status === 'error') return 'skip';
  if (search.status === 'not_found') return 'fail';
  if (!check || check.status === 'error') return 'skip';
  // 수집 배치에서는 금영에 결과가 없거나 다른 곡이면 그 번호를 쓰지 않을 뿐이라, 둘 다 실패로 기록해
  // 재시도 정책(최근 곡만, 7일 간격, 최대 5회)에 맡긴다.
  return check.status === 'match' ? 'success' : 'fail';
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
