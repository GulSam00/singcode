import { describe, expect, it } from 'vitest';

import { parseTranslationResponse } from './translateJpnToKo';

describe('parseTranslationResponse', () => {
  it('정상 응답은 앞뒤 공백을 지워 돌려준다', () => {
    expect(parseTranslationResponse('{"title_ko":"밤을 달리다","artist_ko":"요아소비"}')).toEqual({
      title_ko: '밤을 달리다',
      artist_ko: '요아소비',
    });
    expect(parseTranslationResponse('{"title_ko":" 아이돌 ","artist_ko":"요아소비\\n"}')).toEqual({
      title_ko: '아이돌',
      artist_ko: '요아소비',
    });
  });

  it('필드가 더 있어도 필요한 두 필드만 쓴다', () => {
    expect(
      parseTranslationResponse('{"title_ko":"레몬","artist_ko":"요네즈 켄시","note":"x"}'),
    ).toEqual({ title_ko: '레몬', artist_ko: '요네즈 켄시' });
  });

  it('빈 응답·JSON 아님·필드 누락·빈 값·타입 틀림은 예외', () => {
    expect(() => parseTranslationResponse(null)).toThrow();
    expect(() => parseTranslationResponse('')).toThrow();
    expect(() => parseTranslationResponse('not json')).toThrow();
    expect(() => parseTranslationResponse('null')).toThrow();
    expect(() => parseTranslationResponse('{"title_ko":"레몬"}')).toThrow();
    expect(() => parseTranslationResponse('{"title_ko":"","artist_ko":"요네즈 켄시"}')).toThrow();
    expect(() => parseTranslationResponse('{"title_ko":"레몬","artist_ko":"  "}')).toThrow();
    expect(() => parseTranslationResponse('{"title_ko":1,"artist_ko":"요네즈 켄시"}')).toThrow();
  });
});
