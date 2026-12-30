import { describe, expect, it } from 'vitest';

import { pickDeezerCover } from './deezerCover';
import {
  buildMusicBrainzQueries,
  coverArtUrl,
  parseMusicBrainzRecordings,
  parseRetryAfter,
} from './musicBrainzCover';

// 2026-12-29 실제 응답(recording:"꽃바람" AND artist:"박상철")을 줄인 것
const RESPONSE = {
  count: 2,
  recordings: [
    {
      id: 'rec-1',
      title: '꽃바람',
      'artist-credit': [{ name: '박상철', artist: { id: 'artist-1' } }],
      releases: [
        { title: 'Bang Bang', 'release-group': { id: 'rg-1', title: 'Bang Bang' } },
        { title: 'Bang Bang (재발매)', 'release-group': { id: 'rg-1', title: 'Bang Bang' } },
        { title: '오리지날 베스트', 'release-group': { id: 'rg-2', title: '오리지날 베스트' } },
      ],
    },
    {
      id: 'rec-2',
      title: '꽃바람 (MR)',
      'artist-credit': [{ name: '박상철', artist: { id: 'artist-1' } }],
      releases: [{ title: 'Bang Bang', 'release-group': { id: 'rg-1', title: 'Bang Bang' } }],
    },
    { id: 'rec-3', title: '가수 없음', releases: [] },
  ],
};

describe('parseMusicBrainzRecordings', () => {
  it('녹음마다 서로 다른 release-group당 후보 하나, 표지 주소는 CAA', () => {
    const tracks = parseMusicBrainzRecordings(RESPONSE);
    expect(tracks?.map(t => [t.title, t.album.id])).toEqual([
      ['꽃바람', 'rg-1'],
      ['꽃바람', 'rg-2'],
      ['꽃바람 (MR)', 'rg-1'],
    ]);
    expect(tracks?.[0].album.cover_xl).toBe(coverArtUrl('rg-1'));
    expect(tracks?.[0].artist.name).toBe('박상철');
  });

  it('형식이 틀리면 null, 빈 결과는 빈 배열', () => {
    expect(parseMusicBrainzRecordings({ error: 'busy' })).toBeNull();
    expect(parseMusicBrainzRecordings({ recordings: [] })).toEqual([]);
  });

  it('Deezer와 같은 판정을 거쳐 원곡 앨범 표지를 고른다', () => {
    const tracks = parseMusicBrainzRecordings(RESPONSE) ?? [];
    expect(pickDeezerCover({ title: '꽃바람', artist: '박상철' }, tracks)).toMatchObject({
      status: 'match',
      albumId: 'rg-1',
    });
  });
});

describe('buildMusicBrainzQueries', () => {
  it('Lucene 구문으로 조립하고 역슬래시·큰따옴표를 막는다. 마지막은 제목만', () => {
    expect(buildMusicBrainzQueries({ title: '밤양갱', artist: '비비(BIBI)' })).toEqual([
      'recording:"밤양갱" AND artist:"비비"',
      'recording:"밤양갱" AND artist:"BIBI"',
      'recording:"밤양갱"',
    ]);
    expect(buildMusicBrainzQueries({ title: 'Say \\Hi', artist: 'A' })).toEqual([
      'recording:"Say \\\\Hi" AND artist:"A"',
      'recording:"Say \\\\Hi"',
    ]);
  });
});

describe('parseRetryAfter', () => {
  const now = Date.parse('2026-12-29T17:00:00Z');
  it('초 또는 HTTP 날짜를 ms로, 2분에서 자른다', () => {
    expect(parseRetryAfter('7', now)).toBe(7000);
    expect(parseRetryAfter('Tue, 29 Dec 2026 17:00:30 GMT', now)).toBe(30_000);
    expect(parseRetryAfter('3600', now)).toBe(120_000);
  });
  it('없거나 이상하면 null', () => {
    expect(parseRetryAfter(null, now)).toBeNull();
    expect(parseRetryAfter('soon', now)).toBeNull();
    expect(parseRetryAfter('-5', now)).toBeNull();
  });
});
