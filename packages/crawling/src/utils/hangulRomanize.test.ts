import { describe, expect, it } from 'vitest';

import { latinKey, matchesRomanizedName, romanizedNamePattern } from './hangulRomanize';

describe('matchesRomanizedName', () => {
  // 2026-12-28 Deezer 드라이런에서 "가수 불일치"로 떨어졌던 실제 짝
  it.each([
    ['스탠딩에그', 'Standing Egg'],
    ['진동민', 'Jin Dong Min'],
    ['정국', 'Jung Kook'],
    ['서주경', 'Seo Joo Kyung'],
    ['박원', 'Park Won'],
    ['조관우', 'Jo Kwan Woo'],
    ['규현', 'Kyuhyun'],
    ['박지헌', 'Park Ji Heon'],
    ['슈퍼주니어', 'SUPER JUNIOR'],
    ['릴보이', 'lIlBOI'],
    ['수퍼비', 'SUPERBEE'],
    ['장근석', 'Jang Keun Suk'],
    ['김수희', 'Kim Soo Hee'],
    ['박준희', 'Park Jun Hee'],
    ['김사랑', 'Kim Sarang'],
    ['홍창우', 'Hong Chang Woo'],
    ['소찬휘', 'So Chan-Whee'],
  ])('%s ↔ %s', (korean, latin) => {
    expect(matchesRomanizedName(korean, latin)).toBe(true);
  });

  // 같은 제목의 다른 가수·노래방 음원 업로더는 걸러야 한다
  it.each([
    ['유진', 'Bill Withers'],
    ['동요', 'Five Sense'],
    ['홍창우', 'Groove Edition'],
    ['스탠딩에그', 'ZZang KARAOKE'],
    ['박원', 'Park Won Bin'],
    ['정국', 'Jin'],
  ])('%s ↮ %s', (korean, latin) => {
    expect(matchesRomanizedName(korean, latin)).toBe(false);
  });

  it('한글 음절만으로 된 이름만 다룬다', () => {
    expect(romanizedNamePattern('K2 김성면')).toBeNull();
    expect(romanizedNamePattern('싸이,이재훈')).toBeNull();
    expect(romanizedNamePattern('비')).toBeNull(); // 한 글자는 너무 느슨하다
    expect(romanizedNamePattern('김 사랑')).not.toBeNull();
  });

  it('latinKey는 라틴 글자만 남기고 겹친 글자를 줄인다', () => {
    expect(latinKey('So Chan-Whee')).toBe('sochanwhe');
    expect(latinKey('Beyoncé')).toBe('beyonce');
  });
});
