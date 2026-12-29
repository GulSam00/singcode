import { describe, expect, it } from 'vitest';

import { buildKyCatalog, lookupKyByTitle } from './kyCatalog';

const catalog = buildKyCatalog([
  { no: '8270', title: 'Creep', singer: 'Radiohead' },
  { no: '58822', title: 'Creep', singer: '로이킴,정준영' },
  { no: '79325', title: 'Let It Go (영화"겨울 왕국")', singer: 'Idina Menzel' },
  { no: '44253', title: 'Lemon (ドラマ"アンナチュラル")', singer: '米津玄師' },
  { no: '92163', title: 'Blue Lemonade', singer: '레드벨벳' },
  { no: ' 931 ', title: 'LAST CHRISTMAS', singer: 'Wham' },
]);

describe('buildKyCatalog', () => {
  it('번호 앞뒤 공백을 지우고 번호로 찾는다', () => {
    expect(catalog.byNumber.get('931')?.title).toBe('LAST CHRISTMAS');
  });
});

describe('lookupKyByTitle', () => {
  it('핵심 제목이 같은 곡을 가수와 상관없이 모두 돌려준다', () => {
    expect(
      lookupKyByTitle(catalog, 'Creep')
        .map(song => song.no)
        .sort(),
    ).toEqual(['58822', '8270']);
  });

  it('괄호 속 OST 표기가 달라도 핵심 제목으로 찾는다', () => {
    expect(lookupKyByTitle(catalog, "Lemon(ドラマ'アンナチュラル' OST)").map(s => s.no)).toEqual([
      '44253',
    ]);
  });

  it('대소문자·띄어쓰기는 무시하고, 단어만 겹치는 제목은 찾지 않는다', () => {
    expect(lookupKyByTitle(catalog, 'Last Christmas').map(s => s.no)).toEqual(['931']);
    expect(lookupKyByTitle(catalog, 'Lemon').map(s => s.no)).toEqual(['44253']);
  });

  it('없으면 빈 배열', () => {
    expect(lookupKyByTitle(catalog, '없는 노래')).toEqual([]);
  });
});
