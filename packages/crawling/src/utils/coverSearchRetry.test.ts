import { describe, expect, it } from 'vitest';

import type { CoverSearchRecord } from '@/supabase/songImagesDB';

import { shouldSearchCover } from './coverSearchRetry';

const now = new Date('2026-12-30T00:00:00Z');
const record = (
  status: CoverSearchRecord['status'],
  daysAgo: number,
  tries = 1,
): CoverSearchRecord => ({
  status,
  reason: null,
  try_count: tries,
  last_tried_at: new Date(now.getTime() - daysAgo * 86_400_000).toISOString(),
});

describe('shouldSearchCover', () => {
  it('기록이 없으면 찾는다', () => {
    expect(shouldSearchCover(null, now)).toBe(true);
  });

  it('오류(503 등)는 하루 뒤 다시, 횟수 제한 없음', () => {
    expect(shouldSearchCover(record('error', 0.5), now)).toBe(false);
    expect(shouldSearchCover(record('error', 1), now)).toBe(true);
    expect(shouldSearchCover(record('error', 2, 10), now)).toBe(true);
  });

  it('못 찾음은 60일 뒤 다시, 3번이면 그만', () => {
    expect(shouldSearchCover(record('not_found', 30), now)).toBe(false);
    expect(shouldSearchCover(record('not_found', 60), now)).toBe(true);
    expect(shouldSearchCover(record('not_found', 90, 3), now)).toBe(false);
  });
});
