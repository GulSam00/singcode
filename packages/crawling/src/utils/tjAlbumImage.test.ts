import { describe, expect, it } from 'vitest';

import { categorizeTjThumbnail, classifyTjThumbnail } from './tjAlbumImage';

const BASE = 'https://www.tjmedia.com/SONG_ALBUMIMG';

describe('classifyTjThumbnail', () => {
  it('SONG_MATCH는 곡 표지, 360px URL로 바꾼다', () => {
    expect(classifyTjThumbnail(`${BASE}/SONG_MATCH/071868_thumb.jpg`)).toEqual({
      kind: 'album',
      source: 'tj_song',
      sourceKey: '071868',
      url: `${BASE}/SONG_MATCH/071868.jpg`,
    });
  });

  it('ALBUM은 앨범 표지', () => {
    expect(classifyTjThumbnail(`${BASE}/ALBUM/A008327_thumb.jpg`)).toMatchObject({
      kind: 'album',
      source: 'tj_album',
      sourceKey: 'A008327',
    });
  });

  it('SINGER는 가수 사진', () => {
    expect(classifyTjThumbnail(`${BASE}/SINGER/B986_thumb.jpg`)).toMatchObject({
      kind: 'artist',
      source: 'tj_singer',
      url: `${BASE}/SINGER/B986.jpg`,
    });
  });

  it('_thumb가 없는 URL도 받는다', () => {
    expect(classifyTjThumbnail(`${BASE}/SONG_MATCH/071868.jpg`)?.sourceKey).toBe('071868');
  });

  it('대문자 확장자(.JPG)도 받고 그대로 둔다', () => {
    expect(classifyTjThumbnail(`${BASE}/SINGER/5745_thumb.JPG`)).toMatchObject({
      source: 'tj_singer',
      sourceKey: '5745',
      url: `${BASE}/SINGER/5745.JPG`,
    });
  });

  it('장르 기본 그림·빈 값·모르는 형식은 null', () => {
    expect(classifyTjThumbnail(`${BASE}/GENRE/genre_0108_08_thumb.jpg`)).toBeNull();
    expect(classifyTjThumbnail('')).toBeNull();
    expect(classifyTjThumbnail(undefined)).toBeNull();
    expect(classifyTjThumbnail(`${BASE}/NEW_FOLDER/1_thumb.jpg`)).toBeNull();
    expect(classifyTjThumbnail('https://evil.example/SONG_ALBUMIMG/SONG_MATCH/1.jpg')).toBeNull();
    expect(classifyTjThumbnail(`${BASE}/SONG_MATCH/../x.jpg`)).toBeNull();
  });
});

describe('categorizeTjThumbnail', () => {
  it('후보가 아닌 이유를 구분한다', () => {
    expect(categorizeTjThumbnail(`${BASE}/SONG_MATCH/071868_thumb.jpg`)).toBe('tj_song');
    expect(categorizeTjThumbnail(`${BASE}/GENRE/genre_0101_02_thumb.jpg`)).toBe('genre');
    expect(categorizeTjThumbnail('  ')).toBe('empty');
    expect(categorizeTjThumbnail(`${BASE}/NEW_FOLDER/1_thumb.jpg`)).toBe('unknown');
  });
});
