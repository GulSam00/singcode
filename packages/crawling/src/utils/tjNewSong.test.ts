import { describe, expect, it } from 'vitest';

import {
  describeInvalidResponse,
  getDefaultSearchYm,
  isTjNewSongItem,
  isTjNewSongResponse,
  mapTjNewSongItem,
  resolveSearchYm,
} from './tjNewSong';

// 2026-12 실측 응답 항목 그대로 (제목·가수 앞에 U+FE0F)
const realItem = {
  rownumber: 1,
  thumbnailImg: 'https://www.tjmedia.com/SONG_ALBUMIMG/SINGER/B986_thumb.jpg',
  pro: 91187,
  indexTitle: '\uFE0F말뚝',
  indexSong: '\uFE0F배진아',
  word: '김순곤',
  com: '정의송',
  icongubun: '',
  mv_yn: 'N',
  publishdate: '2026-12-18',
};

describe('isTjNewSongResponse', () => {
  it('resultCode "99" + items 배열이면 통과', () => {
    expect(
      isTjNewSongResponse({
        resultCode: '99',
        resultMsg: '성공',
        resultData: { itemsTotalCount: 1, items: [realItem] },
      }),
    ).toBe(true);
    // 미래 달처럼 0곡이어도 형식은 맞다 (0곡 판정은 호출부 몫)
    expect(isTjNewSongResponse({ resultCode: '99', resultData: { items: [] } })).toBe(true);
  });

  it('형식이 틀린 searchYm 응답(98 + 문자열 resultData)은 거부', () => {
    const bad = { resultCode: '98', resultMsg: '실패', resultData: '' };
    expect(isTjNewSongResponse(bad)).toBe(false);
    expect(describeInvalidResponse(bad)).toContain('resultCode=98');
  });

  it('구조가 바뀐 응답은 거부', () => {
    expect(isTjNewSongResponse(null)).toBe(false);
    expect(isTjNewSongResponse('<html>')).toBe(false);
    expect(isTjNewSongResponse({ resultCode: 99, resultData: { items: [] } })).toBe(false);
    expect(isTjNewSongResponse({ resultCode: '99', resultData: { list: [] } })).toBe(false);
    expect(isTjNewSongResponse({ resultCode: '99', resultData: [] })).toBe(false);
  });
});

describe('isTjNewSongItem', () => {
  it('실측 항목은 통과', () => {
    expect(isTjNewSongItem(realItem)).toBe(true);
  });

  it('선택 필드가 없어도 통과', () => {
    expect(
      isTjNewSongItem({ pro: 1, indexTitle: 'a', indexSong: 'b', publishdate: '2026-01-31' }),
    ).toBe(true);
  });

  it('선택 필드가 null이어도 통과 — TJ는 이미지 없는 곡에 thumbnailImg: null을 보낸다', () => {
    expect(isTjNewSongItem({ ...realItem, thumbnailImg: null })).toBe(true);
    expect(isTjNewSongItem({ ...realItem, word: null, com: null })).toBe(true);
  });

  it('번호·발매일·문자열 필드가 어긋나면 거부', () => {
    expect(isTjNewSongItem({ ...realItem, pro: '91187' })).toBe(false);
    expect(isTjNewSongItem({ ...realItem, pro: 0 })).toBe(false);
    expect(isTjNewSongItem({ ...realItem, pro: 1.5 })).toBe(false);
    expect(isTjNewSongItem({ ...realItem, indexTitle: null })).toBe(false);
    expect(isTjNewSongItem({ ...realItem, publishdate: '20261218' })).toBe(false);
    expect(isTjNewSongItem({ ...realItem, publishdate: '2026-02-30' })).toBe(false);
    expect(isTjNewSongItem({ ...realItem, mv_yn: 1 })).toBe(false);
    expect(isTjNewSongItem({ ...realItem, thumbnailImg: 123 })).toBe(false);
    expect(isTjNewSongItem([realItem])).toBe(false);
  });
});

describe('mapTjNewSongItem', () => {
  it('songs 행으로 바꾸고 U+FE0F를 지운다', () => {
    expect(mapTjNewSongItem(realItem)).toEqual({
      status: 'ok',
      song: {
        title: '말뚝',
        artist: '배진아',
        num_tj: '91187',
        num_ky: null,
        release: '2026-12-18',
      },
    });
  });

  it('U+200B·앞뒤 U+FE0F와 parseText 대상(대괄호 태그, 기호)을 함께 정리한다', () => {
    const result = mapTjNewSongItem({
      ...realItem,
      indexTitle: '\u200B\uFE0FPower Trip(GTA6 OST)\uFE0F [MR] ★',
      indexSong: '제니(JENNIE)\uFE0F',
    });
    expect(result.status).toBe('ok');
    if (result.status !== 'ok') return;
    expect(result.song.title).toBe('Power Trip(GTA6 OST)');
    expect(result.song.artist).toBe('제니(JENNIE)');
  });

  it('보이는 문자(가나·한자·이모지)는 남긴다', () => {
    const result = mapTjNewSongItem({
      ...realItem,
      indexTitle: '島のうた (セイレーンver.)\uFE0F',
      indexSong: '❤\uFE0F아이유',
    });
    expect(result.status === 'ok' && result.song.title).toBe('島のうた (セイレーンver.)');
    expect(result.status === 'ok' && result.song.artist).toBe('❤아이유');
  });

  it('형식이 틀리거나 정리 후 비면 invalid', () => {
    expect(mapTjNewSongItem({ ...realItem, pro: null }).status).toBe('invalid');
    expect(mapTjNewSongItem({ ...realItem, indexTitle: '\uFE0F\u200B' }).status).toBe('invalid');
    expect(mapTjNewSongItem({ ...realItem, indexSong: '[MR]' }).status).toBe('invalid');
  });

  it('thumbnailImg가 null인 곡도 songs 행으로 바뀐다', () => {
    const result = mapTjNewSongItem({ ...realItem, thumbnailImg: null });
    expect(result.status).toBe('ok');
    expect(result.status === 'ok' && result.song.num_tj).toBe('91187');
  });
});

// KST = UTC+9. 아래 시각은 모두 UTC로 적는다.
describe('getDefaultSearchYm', () => {
  it('4일부터는 이번 달', () => {
    expect(getDefaultSearchYm(new Date('2026-12-17T14:00:00Z'))).toBe('202612'); // KST 12-17 23:00
    expect(getDefaultSearchYm(new Date('2026-12-03T15:00:00Z'))).toBe('202612'); // KST 12-04 00:00
  });

  it('1~3일(KST)은 지난달', () => {
    expect(getDefaultSearchYm(new Date('2026-11-30T15:00:00Z'))).toBe('202611'); // KST 12-01 00:00
    expect(getDefaultSearchYm(new Date('2026-12-03T14:59:59Z'))).toBe('202611'); // KST 12-03 23:59
  });

  it('UTC로는 전달 말일이어도 KST로 바뀐 달 기준으로 판단한다', () => {
    // UTC 11-30 20:00 = KST 12-01 05:00 → 1일이므로 지난달(11월)
    expect(getDefaultSearchYm(new Date('2026-11-30T20:00:00Z'))).toBe('202611');
    // UTC 12-31 16:00 = KST 2027-01-01 01:00 → 연도 경계도 지난달(2026-12)
    expect(getDefaultSearchYm(new Date('2026-12-31T16:00:00Z'))).toBe('202612');
    // UTC 2027-01-03 15:00 = KST 01-04 → 이번 달
    expect(getDefaultSearchYm(new Date('2027-01-03T15:00:00Z'))).toBe('202701');
  });
});

describe('resolveSearchYm', () => {
  const now = new Date('2026-12-17T14:00:00Z'); // KST 2026-12-17

  it('비어 있으면 기본값', () => {
    expect(resolveSearchYm(undefined, now)).toEqual({ ok: true, searchYm: '202612' });
    expect(resolveSearchYm('  ', now)).toEqual({ ok: true, searchYm: '202612' });
  });

  it('지난 달·이번 달 지정은 그대로', () => {
    expect(resolveSearchYm('202611', now)).toEqual({ ok: true, searchYm: '202611' });
    expect(resolveSearchYm(' 202612 ', now)).toEqual({ ok: true, searchYm: '202612' });
  });

  it('형식이 틀리거나 미래 달이면 거부', () => {
    expect(resolveSearchYm('2026-11', now).ok).toBe(false);
    expect(resolveSearchYm('202613', now).ok).toBe(false);
    expect(resolveSearchYm('202600', now).ok).toBe(false);
    expect(resolveSearchYm('20261', now).ok).toBe(false);
    expect(resolveSearchYm('202701', now).ok).toBe(false);
  });
});
