import { describe, expect, it } from 'vitest';

import {
  decideCrawlAction,
  decideSaveAction,
  decideVerifyAction,
  isWholeRunFailed,
  readPositiveIntEnv,
} from './kyBatch';

const found = { status: 'found', kyNum: '12345' } as const;
const match = { status: 'match', foundTitle: 'a', foundArtist: 'b' } as const;
const mismatch = { status: 'mismatch', foundTitle: 'x', foundArtist: 'y' } as const;
const notFound = { status: 'not_found' } as const;
const error = { status: 'error', message: 'timeout' } as const;

describe('decideCrawlAction', () => {
  it('YouTube 페이지를 못 받으면 아무것도 기록하지 않는다', () => {
    expect(decideCrawlAction(error)).toBe('skip');
  });

  it('YouTube 검색 결과가 없으면 실패로 기록한다', () => {
    expect(decideCrawlAction(notFound)).toBe('fail');
  });

  it('금영 페이지를 못 받거나 AI 판정이 실패하면 건너뛴다', () => {
    expect(decideCrawlAction(found, error)).toBe('skip');
    expect(decideCrawlAction(found)).toBe('skip');
  });

  it('금영에서 같은 곡이 확인되면 성공, 결과 없음·불일치는 실패', () => {
    expect(decideCrawlAction(found, match)).toBe('success');
    expect(decideCrawlAction(found, mismatch)).toBe('fail');
    expect(decideCrawlAction(found, notFound)).toBe('fail');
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
