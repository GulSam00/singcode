import type { CoverSearchRecord } from '@/supabase/songImagesDB';

/**
 * 외부 출처에서 표지를 다시 찾을지 정한다 (song_cover_searches 기록 기준).
 * - 기록 없음: 찾는다.
 * - error(503·네트워크): 하루 뒤 다시. 한도에 걸린 것뿐이라 곡 탓이 아니다. 횟수 제한 없음.
 * - not_found: 60일 뒤 다시(그사이 MusicBrainz에 등록될 수 있다). 3번 못 찾으면 그만 찾는다.
 */
export const COVER_RETRY_POLICY = {
  errorRetryDays: 1,
  notFoundRetryDays: 60,
  notFoundMaxTries: 3,
} as const;

const DAY_MS = 24 * 60 * 60 * 1000;

export function shouldSearchCover(
  record: CoverSearchRecord | null,
  now: Date,
  policy = COVER_RETRY_POLICY,
): boolean {
  if (!record) return true;
  const elapsed = now.getTime() - Date.parse(record.last_tried_at);
  if (!Number.isFinite(elapsed)) return true;
  if (record.status === 'error') return elapsed >= policy.errorRetryDays * DAY_MS;
  if (record.try_count >= policy.notFoundMaxTries) return false;
  return elapsed >= policy.notFoundRetryDays * DAY_MS;
}
