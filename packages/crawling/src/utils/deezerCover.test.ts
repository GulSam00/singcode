import { describe, expect, it } from 'vitest';

import {
  type DeezerTrack,
  acceptedArtistNames,
  buildDeezerQueries,
  isPlaceholderCover,
  parseDeezerTrack,
  pickDeezerCover,
} from './deezerCover';

const COVER =
  'https://cdn-images.dzcdn.net/images/cover/88e5edfb2249fd29cdfeefe2c2e07019/1000x1000-000000-80-0-0.jpg';
const PLACEHOLDER = 'https://cdn-images.dzcdn.net/images/cover//1000x1000-000000-80-0-0.jpg';

const track = (title: string, artist: string, cover = COVER, albumId = 1): DeezerTrack => ({
  id: albumId * 10,
  title,
  artist: { id: 1, name: artist },
  album: { id: albumId, title, cover_xl: cover },
});

describe('parseDeezerTrack', () => {
  it('실측 응답 모양은 통과, 필수 필드가 빠지면 null', () => {
    const raw = {
      id: 2633284812,
      title: 'Love wins all',
      title_short: 'Love wins all',
      artist: { id: 2810121, name: 'IU' },
      album: { id: 538912442, title: 'Love wins all', cover_xl: COVER, md5_image: 'x' },
    };
    expect(parseDeezerTrack(raw)?.album.id).toBe(538912442);
    expect(parseDeezerTrack({ ...raw, artist: null })).toBeNull();
    expect(parseDeezerTrack({ ...raw, id: '1' })).toBeNull();
    expect(parseDeezerTrack('x')).toBeNull();
  });
});

describe('isPlaceholderCover', () => {
  it('md5가 빈 기본 그림 경로를 거른다', () => {
    expect(isPlaceholderCover(PLACEHOLDER)).toBe(true);
    expect(isPlaceholderCover(undefined)).toBe(true);
    expect(isPlaceholderCover(COVER)).toBe(false);
  });
});

describe('acceptedArtistNames', () => {
  it('artist_ko와 별칭 사전 묶음을 더한다', () => {
    const names = acceptedArtistNames({ title: 'x', artist: '요아소비' });
    expect(names).toContain('YOASOBI');
    expect(
      acceptedArtistNames({ title: 'x', artist: '米津玄師', artist_ko: '요네즈 켄시' }),
    ).toEqual(expect.arrayContaining(['米津玄師', '요네즈 켄시']));
  });
});

describe('buildDeezerQueries', () => {
  it('괄호·보이지 않는 문자를 지우고 원어 → 한국어 순서', () => {
    expect(
      buildDeezerQueries({
        title: '\uFE0F夜に駆ける',
        artist: 'YOASOBI',
        title_ko: '밤을 달리다',
        artist_ko: '요아소비',
      }),
    ).toEqual(['YOASOBI 夜に駆ける', '요아소비 밤을 달리다']);
    expect(buildDeezerQueries({ title: 'Song (Feat. X)', artist: 'A' })).toEqual(['A Song']);
  });

  it('가수 괄호 속 별칭으로도 한 번 더 찾는다', () => {
    expect(buildDeezerQueries({ title: 'Bam Yang Gang', artist: '비비(BIBI)' })).toEqual([
      '비비 Bam Yang Gang',
      'BIBI Bam Yang Gang',
    ]);
  });
});

describe('pickDeezerCover', () => {
  it('제목·가수가 맞는 첫 트랙의 표지', () => {
    const result = pickDeezerCover({ title: 'Love wins all', artist: '아이유(IU)' }, [
      track('Love wins all', 'IU', COVER, 538912442),
    ]);
    expect(result).toMatchObject({ status: 'match', albumId: '538912442', coverUrl: COVER });
  });

  it('단어만 겹치는 다른 곡(partial)은 받지 않는다', () => {
    const result = pickDeezerCover({ title: '우리', artist: '도경수' }, [
      track('내일의 우리', '도경수'),
    ]);
    expect(result.status).toBe('title_mismatch');
  });

  it('제목이 같아도 가수가 다르면 받지 않는다', () => {
    const result = pickDeezerCover({ title: 'Lemon', artist: '米津玄師' }, [
      track('Lemon', 'Some Cover Band'),
    ]);
    expect(result.status).toBe('artist_mismatch');
  });

  it('한글 가수명이 Deezer의 로마자 이름으로 읽히면 같은 가수', () => {
    expect(
      pickDeezerCover({ title: 'Miss Flower', artist: '스탠딩에그' }, [
        track('Miss Flower', 'Standing Egg'),
      ]).status,
    ).toBe('match');
    // 같은 제목의 노래방 음원 업로더는 로마자 규칙으로도 통과하지 못한다
    expect(
      pickDeezerCover({ title: 'Lovely Day', artist: '유진' }, [
        track('Lovely Day', 'Bill Withers'),
      ]).status,
    ).toBe('artist_mismatch');
  });

  it('곡 제목에 없는 MR·리믹스 표기가 트랙에 있으면 다른 음원으로 보고 원곡 트랙을 고른다', () => {
    const song = { title: '부산여자', artist: '동미' };
    expect(pickDeezerCover(song, [track('부산여자 (MR)', '동미')]).status).toBe('other_version');
    expect(
      pickDeezerCover(song, [
        track('부산여자 (MR)', '동미', COVER, 1),
        track('부산여자', '동미', COVER, 2),
      ]),
    ).toMatchObject({ status: 'match', albumId: '2' });
    // 곡 자체가 리믹스면 리믹스 트랙을 받는다
    expect(
      pickDeezerCover({ title: '척하면 척 (Remix)', artist: '강혜연' }, [
        track('척하면 척 (Remix Version)', '강혜연'),
      ]).status,
    ).toBe('match');
  });

  it('표지가 기본 그림뿐이면 no_cover, 다른 정상 트랙이 있으면 그쪽', () => {
    const song = { title: 'Song', artist: 'A' };
    expect(pickDeezerCover(song, [track('Song', 'A', PLACEHOLDER)]).status).toBe('no_cover');
    expect(
      pickDeezerCover(song, [track('Song', 'A', PLACEHOLDER, 1), track('Song', 'A', COVER, 2)]),
    ).toMatchObject({ status: 'match', albumId: '2' });
  });

  it('결과가 없으면 no_result', () => {
    expect(pickDeezerCover({ title: 'x', artist: 'y' }, []).status).toBe('no_result');
  });
});
