import { describe, expect, it } from 'vitest';

import { StrType } from '../types';
import type { TjChartItem } from '../types';

import {
  CHART_TOP_N,
  DEFAULT_CHART_GENRES,
  buildChartSongs,
  parseChartGenres,
  toFullCoverUrl,
} from './chartPosts';
import type { ChartDbSong } from './chartPosts';

const item = (rank: number, overrides: Partial<TjChartItem> = {}): TjChartItem => ({
  rank: String(rank),
  pro: 50000 + rank,
  indexTitle: `\u200b제목${rank}`,
  indexSong: `\u200b가수${rank}\u200b`,
  word: '',
  com: '',
  mv_yn: 'N',
  imgthumb_path: `https://www.tjmedia.com/SONG_ALBUMIMG/SONG_MATCH/0${50000 + rank}_thumb.jpg`,
  icongubun: '',
  ...overrides,
});

const dbSong = (numTj: string, overrides: Partial<ChartDbSong> = {}): ChartDbSong => ({
  id: `id-${numTj}`,
  title: `DB제목${numTj}`,
  artist: `DB가수${numTj}`,
  title_ko: null,
  artist_ko: null,
  num_tj: numTj,
  num_ky: null,
  ...overrides,
});

describe('buildChartSongs', () => {
  it('1~10위만 순위 순서대로 남긴다', () => {
    const items = Array.from({ length: 15 }, (_, i) => item(15 - i));
    const songs = buildChartSongs(items, new Map());
    expect(songs.map(song => song.rank)).toEqual(
      Array.from({ length: CHART_TOP_N }, (_, i) => i + 1),
    );
  });

  it('순위가 숫자가 아닌 항목은 버린다', () => {
    const songs = buildChartSongs(
      [item(1), item(2, { rank: '' }), item(3, { rank: 'NEW' })],
      new Map(),
    );
    expect(songs.map(song => song.rank)).toEqual([1]);
  });

  it('DB에 있는 곡은 DB 제목·한국어 표기·금영 번호를 쓴다', () => {
    const db = dbSong('50001', {
      title: '晩餐歌',
      artist: 'tuki.',
      title_ko: '만찬가',
      artist_ko: '츠키',
      num_ky: ' 57828 ',
    });
    const [song] = buildChartSongs([item(1)], new Map([['50001', db]]));
    expect(song).toMatchObject({
      songId: 'id-50001',
      title: '晩餐歌',
      artist: 'tuki.',
      title_ko: '만찬가',
      artist_ko: '츠키',
      num_tj: '50001',
      num_ky: '57828',
    });
  });

  it('DB에 없는 곡은 보이지 않는 문자를 지운 차트 값으로 그리고 금영 번호는 비운다', () => {
    const [song] = buildChartSongs([item(1)], new Map());
    expect(song).toMatchObject({
      songId: null,
      title: '제목1',
      artist: '가수1',
      title_ko: null,
      num_ky: null,
    });
  });

  it('금영 번호가 빈 문자열이면 없는 것으로 본다', () => {
    const [song] = buildChartSongs(
      [item(1)],
      new Map([['50001', dbSong('50001', { num_ky: '  ' })]]),
    );
    expect(song.num_ky).toBeNull();
  });
});

describe('toFullCoverUrl', () => {
  it('_thumb 접미사를 빼서 360px 원본 주소로 바꾼다', () => {
    expect(toFullCoverUrl('https://x/SONG_MATCH/052788_thumb.jpg')).toBe(
      'https://x/SONG_MATCH/052788.jpg',
    );
    expect(toFullCoverUrl('https://x/SONG_MATCH/052788_thumb.JPG')).toBe(
      'https://x/SONG_MATCH/052788.JPG',
    );
  });

  it('주소가 비면 null', () => {
    expect(toFullCoverUrl('')).toBeNull();
    expect(toFullCoverUrl(null)).toBeNull();
  });
});

describe('parseChartGenres', () => {
  it('비어 있으면 기본 장르', () => {
    expect(parseChartGenres(undefined)).toEqual([...DEFAULT_CHART_GENRES]);
    expect(parseChartGenres(' , ')).toEqual([...DEFAULT_CHART_GENRES]);
  });

  it('모르는 값은 버리고 입력 순서대로 중복 없이 돌려준다', () => {
    expect(parseChartGenres('jpop, kpop,unknown,jpop')).toEqual([StrType.Jpop, StrType.Kpop]);
  });

  it('모두 모르는 값이면 기본 장르', () => {
    expect(parseChartGenres('foo,bar')).toEqual([...DEFAULT_CHART_GENRES]);
  });
});
