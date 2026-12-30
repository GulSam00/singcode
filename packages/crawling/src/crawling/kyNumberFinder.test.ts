import { describe, expect, it } from 'vitest';

import { buildKyCatalog } from '../utils/kyCatalog';

import { freshYoutubeCandidates, mananaCandidates, mananaLookup } from './kyNumberFinder';

describe('mananaCandidates', () => {
  it('목록에서 고른 후보를 manana 출처로 표시한다', () => {
    const catalog = buildKyCatalog([
      { no: '58822', title: 'Creep', singer: '로이킴,정준영' },
      { no: '8270', title: 'Creep', singer: 'Radiohead' },
    ]);
    expect(mananaCandidates(catalog, { title: 'Creep', artist: 'Radiohead' })).toEqual([
      { no: '8270', source: 'manana', title: 'Creep', singer: 'Radiohead' },
      { no: '58822', source: 'manana', title: 'Creep', singer: '로이킴,정준영' },
    ]);
  });
});

describe('freshYoutubeCandidates', () => {
  it('manana에서 이미 본 번호와 중복을 빼고 순서를 지킨다', () => {
    expect(freshYoutubeCandidates(['58822', '8270', '93081', '58822'], new Set(['8270']))).toEqual([
      { no: '58822', source: 'youtube' },
      { no: '93081', source: 'youtube' },
    ]);
  });
});

describe('mananaLookup', () => {
  const catalog = buildKyCatalog([{ no: '91234', title: '어떤 노래', singer: '이찬' }]);

  it('목록의 제목·가수를 돌려주고, 잘린 가수는 TJ 이름으로 되살린다', () => {
    expect(mananaLookup(catalog, '91234', { title: '어떤 노래', artist: '이찬원' })).toEqual({
      status: 'found',
      title: '어떤 노래',
      artist: '이찬원',
    });
  });

  it('목록에 없는 번호는 not_found', () => {
    expect(mananaLookup(catalog, '1', { title: 'x', artist: 'y' })).toEqual({
      status: 'not_found',
    });
  });
});
