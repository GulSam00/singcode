import { describe, expect, it } from 'vitest';

import { extractPrimaryArtist, getPrimaryArtistName } from './extractPrimaryArtist';

describe('extractPrimaryArtist — 보이지 않는 문자', () => {
  it('앞에 붙은 U+200B를 지워 같은 아티스트로 접는다 (운영에서 YOASOBI가 둘로 갈라진 사례)', () => {
    expect(extractPrimaryArtist('\u200BYOASOBI')).toBe('YOASOBI');
    expect(extractPrimaryArtist('YOASOBI\uFE0F')).toBe('YOASOBI');
  });

  it('괄호 앞 자르기는 그대로 한다', () => {
    expect(extractPrimaryArtist('\u200B도경수(D.O.)')).toBe('도경수');
  });

  it('이름 안의 공백은 건드리지 않는다 — artists.name 키가 바뀌면 중복 행이 생긴다', () => {
    expect(extractPrimaryArtist('\u200BASIAN KUNG-FU  GENERATION')).toBe(
      'ASIAN KUNG-FU  GENERATION',
    );
  });

  it('배지 매칭(getPrimaryArtistName)도 같은 이름을 돌려준다', () => {
    expect(getPrimaryArtistName('\u200BYOASOBI')).toBe('YOASOBI');
  });
});
