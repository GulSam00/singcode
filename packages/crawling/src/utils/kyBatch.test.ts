import { describe, expect, it } from 'vitest';

import {
  createDeadline,
  decideCrawlAction,
  decideSaveAction,
  decideVerifyAction,
  isWholeRunFailed,
  parseOnlyPairs,
  readPositiveIntEnv,
} from './kyBatch';

const match = { status: 'match', foundTitle: 'a', foundArtist: 'b' } as const;
const mismatch = { status: 'mismatch', foundTitle: 'x', foundArtist: 'y' } as const;
const notFound = { status: 'not_found' } as const;
const error = { status: 'error', message: 'timeout' } as const;

describe('decideCrawlAction', () => {
  it('kysing 확인을 통과한 번호가 있으면 성공', () => {
    expect(decideCrawlAction({ status: 'save' })).toBe('success');
  });

  it('후보가 없거나 모두 탈락하면 실패로 기록한다', () => {
    expect(decideCrawlAction({ status: 'no_candidate' })).toBe('fail');
    expect(decideCrawlAction({ status: 'rejected' })).toBe('fail');
  });

  it('페이지를 못 받거나 AI 판정이 실패하면 건너뛴다', () => {
    expect(decideCrawlAction({ status: 'error' })).toBe('skip');
  });
});

describe('decideSaveAction', () => {
  it('저장되면 saved', () => {
    expect(decideSaveAction({ status: 'ok' })).toBe('saved');
  });

  it('다른 곡이 이미 가진 번호(23505)면 실패로 기록해 매일 재시도되지 않게 한다', () => {
    expect(decideSaveAction({ status: 'duplicate' })).toBe('fail');
  });

  it('그 밖의 DB 오류는 기록하지 않는다', () => {
    expect(decideSaveAction({ status: 'error', message: 'network' })).toBe('dbError');
  });
});

describe('decideVerifyAction', () => {
  it('번호는 다른 곡이 확인됐을 때만 지운다', () => {
    expect(decideVerifyAction(mismatch)).toBe('clear');
    expect(decideVerifyAction(notFound)).toBe('keep');
    expect(decideVerifyAction(error)).toBe('skip');
    expect(decideVerifyAction(match)).toBe('verified');
  });
});

describe('readPositiveIntEnv', () => {
  it('양의 정수만 받고 나머지는 기본값', () => {
    expect(readPositiveIntEnv('300', 10)).toBe(300);
    expect(readPositiveIntEnv(undefined, 10)).toBe(10);
    expect(readPositiveIntEnv('', 10)).toBe(10);
    expect(readPositiveIntEnv('0', 10)).toBe(10);
    expect(readPositiveIntEnv('-1', 10)).toBe(10);
    expect(readPositiveIntEnv('abc', 10)).toBe(10);
    expect(readPositiveIntEnv('1.5', 10)).toBe(10);
  });
});

describe('isWholeRunFailed', () => {
  it('처리한 곡이 모두 오류일 때만 실패', () => {
    expect(isWholeRunFailed(0, 0)).toBe(false);
    expect(isWholeRunFailed(5, 4)).toBe(false);
    expect(isWholeRunFailed(5, 5)).toBe(true);
  });
});

describe('createDeadline', () => {
  it('정한 분이 지나면 passed가 true', () => {
    let clock = 0;
    const deadline = createDeadline(1, () => clock);
    expect(deadline.passed()).toBe(false);
    clock = 59_999;
    expect(deadline.passed()).toBe(false);
    clock = 60_000;
    expect(deadline.passed()).toBe(true);
  });
});

describe('parseOnlyPairs', () => {
  it('비어 있으면 null(제한 없음)', () => {
    expect(parseOnlyPairs(undefined)).toBeNull();
    expect(parseOnlyPairs('  ')).toBeNull();
  });

  it('TJ:KY 쉼표 목록을 읽는다', () => {
    expect(parseOnlyPairs('20422:8008, 36180:47944')).toEqual(
      new Map([
        ['20422', '8008'],
        ['36180', '47944'],
      ]),
    );
  });

  it('형식이 틀린 항목이 있으면 멈춘다', () => {
    expect(() => parseOnlyPairs('20422:8008,abc')).toThrow('KY_MANANA_ONLY 형식 오류');
  });
});
