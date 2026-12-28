import { describe, expect, it } from 'vitest';

import { planSongImages, resolveSongImageSearchYm } from './songImagePlan';

const BASE = 'https://www.tjmedia.com/SONG_ALBUMIMG';

const item = (pro: number, thumbnailImg: string | null) => ({
  pro,
  indexTitle: `곡${pro}`,
  indexSong: '가수',
  publishdate: '2026-12-01',
  thumbnailImg,
});

const ids = (entries: [string, string[]][]) => new Map(entries);

describe('planSongImages', () => {
  it('같은 앨범 이미지는 한 번만 받고 여러 곡에 붙인다', () => {
    const plan = planSongImages({
      items: [
        item(1, `${BASE}/ALBUM/A1_thumb.jpg`),
        item(2, `${BASE}/ALBUM/A1_thumb.jpg`),
        item(3, `${BASE}/SONG_MATCH/000003_thumb.jpg`),
      ],
      songIdsByNumTj: ids([
        ['1', ['s1']],
        ['2', ['s2']],
        ['3', ['s3']],
      ]),
      existingAssets: new Map(),
      linkedSongIds: new Set(),
    });

    expect(plan.assetsToFetch).toHaveLength(2);
    expect(plan.assetsToFetch[0].songIds).toEqual(['s1', 's2']);
    expect(plan.stats).toMatchObject({ uniqueAssets: 2, assetsToFetch: 2, songsToLink: 3 });
  });

  it('장르 그림·빈 값·DB에 없는 번호는 건너뛰고 종류별로 센다', () => {
    const plan = planSongImages({
      items: [
        item(1, `${BASE}/GENRE/genre_0101_02_thumb.jpg`),
        item(2, ''),
        item(4, null), // 이미지 없는 곡은 TJ가 null로 보낸다 — 형식 오류가 아니라 빈 값이다
        item(3, `${BASE}/SINGER/B1_thumb.jpg`),
        { pro: 'bad' },
      ],
      songIdsByNumTj: ids([['1', ['s1']]]),
      existingAssets: new Map(),
      linkedSongIds: new Set(),
    });

    expect(plan.assetsToFetch).toHaveLength(0);
    expect(plan.stats).toMatchObject({ invalidItems: 1, unmatchedNumTj: 1, songsToLink: 0 });
    expect(plan.stats.byCategory).toMatchObject({ genre: 1, empty: 2, tj_singer: 1 });
  });

  it('이어받기: 이미 올린 파일은 받지 않고 곡만 잇고, 이미 붙은 곡은 건너뛴다', () => {
    const plan = planSongImages({
      items: [item(1, `${BASE}/ALBUM/A1_thumb.jpg`), item(2, `${BASE}/ALBUM/A1_thumb.jpg`)],
      songIdsByNumTj: ids([
        ['1', ['s1']],
        ['2', ['s2']],
      ]),
      existingAssets: new Map([['tj_album:A1', 'tj/album/A1-abcd1234.webp']]),
      linkedSongIds: new Set(['s1']),
    });

    expect(plan.assetsToFetch).toHaveLength(0);
    expect(plan.linksToExistingAssets).toEqual([
      { songId: 's2', path: 'tj/album/A1-abcd1234.webp', kind: 'album' },
    ]);
    expect(plan.stats).toMatchObject({ songsAlreadyLinked: 1, uniqueAssets: 1, assetsToFetch: 0 });
  });

  it('같은 곡이 두 번 나와도 한 번만 붙인다', () => {
    const plan = planSongImages({
      items: [
        item(1, `${BASE}/SONG_MATCH/000001_thumb.jpg`),
        item(1, `${BASE}/SONG_MATCH/000001_thumb.jpg`),
      ],
      songIdsByNumTj: ids([['1', ['s1']]]),
      existingAssets: new Map(),
      linkedSongIds: new Set(),
    });
    expect(plan.stats.songsToLink).toBe(1);
  });
});

describe('resolveSongImageSearchYm', () => {
  // 2026-12-27 12:00 KST
  const now = new Date('2026-12-27T03:00:00Z');

  it('비어 있으면 과거 전체(201401)', () => {
    expect(resolveSongImageSearchYm(undefined, now)).toEqual({ ok: true, searchYm: '201401' });
    expect(resolveSongImageSearchYm('  ', now)).toEqual({ ok: true, searchYm: '201401' });
  });

  it('current는 recent-tj 기본 월 (1~3일은 지난달)', () => {
    expect(resolveSongImageSearchYm('current', now)).toEqual({ ok: true, searchYm: '202612' });
    const jan2 = new Date('2027-01-02T03:00:00Z');
    expect(resolveSongImageSearchYm('current', jan2)).toEqual({ ok: true, searchYm: '202612' });
  });

  it('YYYYMM은 검증해서 그대로, 틀린 값은 거부', () => {
    expect(resolveSongImageSearchYm('202611', now)).toEqual({ ok: true, searchYm: '202611' });
    expect(resolveSongImageSearchYm('2026-11', now).ok).toBe(false);
    expect(resolveSongImageSearchYm('202701', now).ok).toBe(false);
  });
});
