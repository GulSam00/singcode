import { describe, expect, it } from 'vitest';

import { normalizeInvisible } from './normalizeInvisible';

describe('normalizeInvisible', () => {
  it('U+200B(폭 없는 공백)를 지운다 — 2026-12-18 실행 로그의 곡', () => {
    expect(normalizeInvisible('\u200B우리(IN ANOTHER LIFE)')).toBe('우리(IN ANOTHER LIFE)');
    expect(normalizeInvisible('\u200B도경수(D.O.)')).toBe('도경수(D.O.)');
    // 로그에 찍힌 검색 쿼리 그대로
    expect(normalizeInvisible('​우리(IN ANOTHER LIFE) - ​도경수(D.O.)')).toBe(
      '우리(IN ANOTHER LIFE) - 도경수(D.O.)',
    );
  });

  it('U+FE0F(이체자 선택자-16)를 지운다', () => {
    expect(normalizeInvisible('\uFE0F아마 괜찮을 너에게\uFE0F-\uFE0F루시\uFE0F')).toBe(
      '아마 괜찮을 너에게-루시',
    );
    // 로그에 찍힌 문자열 그대로
    expect(normalizeInvisible('️아마 괜찮을 너에게️-️루시️')).toBe('아마 괜찮을 너에게-루시');
  });

  it('나머지 대상 문자(U+200C, U+200D, U+2060, U+FEFF, U+FE00, U+00AD)도 지운다', () => {
    expect(normalizeInvisible('a\u200Cb\u200Dc\u2060d\uFEFFe\uFE00f\u00ADg')).toBe('abcdefg');
  });

  it('지운 자리에 생긴 연속 공백을 하나로 줄이고 앞뒤를 자른다', () => {
    expect(normalizeInvisible(' \u200B 사랑 \uFE0F  노래 \u200B ')).toBe('사랑 노래');
  });

  it('이모지 글자와 한글·일본어·한자는 남긴다', () => {
    expect(normalizeInvisible('❤\uFE0F 러브')).toBe('❤ 러브');
    expect(normalizeInvisible('🎤 노래방')).toBe('🎤 노래방');
    expect(normalizeInvisible('米津玄師 - Lemon')).toBe('米津玄師 - Lemon');
    expect(normalizeInvisible('アイドル-YOASOBI')).toBe('アイドル-YOASOBI');
    expect(normalizeInvisible('내일의 우리 (Ordinary Days)')).toBe('내일의 우리 (Ordinary Days)');
  });

  it('보이지 않는 문자가 없으면 그대로 둔다', () => {
    expect(normalizeInvisible('Dynamite')).toBe('Dynamite');
  });
});
