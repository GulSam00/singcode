import { describe, expect, it } from 'vitest';

import {
  buildArtistAltText,
  buildArtistCaption,
  buildArtistCaptionHeadline,
  displayNames,
  isArtistPostingWindow,
  normalizeMonth,
  resolveArtistPostPlan,
  withCopula,
} from './artistOfMonth';
import type { ArtistOfMonthManifest } from './artistOfMonth';
import { nameFontSize } from './renderArtistSlide';

const manifest = (over: Partial<ArtistOfMonthManifest> = {}): ArtistOfMonthManifest => ({
  month: '2026-12-01',
  postDate: '2027-01-01',
  dueAt: '2027-01-01T09:00:00.000Z',
  artist: 'ASIAN KUNG-FU GENERATION',
  artistKo: '아시안 쿵푸 제너레이션',
  wins: 1,
  hasPhoto: true,
  file: 'artist-2026-12.jpg',
  generatedAt: '2027-01-01T00:00:00.000Z',
  ...over,
});

describe('resolveArtistPostPlan', () => {
  it('기본은 지난달 결과를 이번 달 1일 18:00 KST에 올린다', () => {
    expect(resolveArtistPostPlan('2027-02-01')).toEqual({
      month: '2027-01-01',
      postDate: '2027-02-01',
      dueAt: '2027-02-01T09:00:00.000Z',
    });
  });

  it('1월에는 지난해 12월을 고른다', () => {
    expect(resolveArtistPostPlan('2027-01-02').month).toBe('2026-12-01');
  });

  it('달을 주면 그 달의 다음 달 1일로 잡는다', () => {
    expect(resolveArtistPostPlan('2027-05-20', '2026-12')).toEqual({
      month: '2026-12-01',
      postDate: '2027-01-01',
      dueAt: '2027-01-01T09:00:00.000Z',
    });
  });
});

describe('normalizeMonth', () => {
  it('YYYY-MM과 YYYY-MM-DD를 그달 1일로 맞춘다', () => {
    expect(normalizeMonth('2026-12')).toBe('2026-12-01');
    expect(normalizeMonth(' 2026-12-15 ')).toBe('2026-12-01');
  });

  it('형식이 틀리면 예외', () => {
    expect(() => normalizeMonth('202612')).toThrow();
  });
});

describe('isArtistPostingWindow', () => {
  it('1~3일만 게시 기간이다', () => {
    expect(isArtistPostingWindow('2027-02-01')).toBe(true);
    expect(isArtistPostingWindow('2027-02-03')).toBe(true);
    expect(isArtistPostingWindow('2027-02-04')).toBe(false);
    expect(isArtistPostingWindow('2027-02-28')).toBe(false);
  });
});

describe('displayNames', () => {
  it('한국어 표기가 있으면 먼저, 원어는 둘째 줄', () => {
    expect(displayNames('米津玄師', '요네즈 켄시')).toEqual({
      primary: '요네즈 켄시',
      secondary: '米津玄師',
    });
  });

  it('한국어 표기가 없거나 같으면 한 번만 쓴다', () => {
    expect(displayNames('아이유', null)).toEqual({ primary: '아이유', secondary: null });
    expect(displayNames('아이유', '아이유')).toEqual({ primary: '아이유', secondary: null });
    expect(displayNames('아이유', '  ')).toEqual({ primary: '아이유', secondary: null });
  });
});

describe('buildArtistCaption', () => {
  it('12월분 캡션(2027-01-01 사용자에게 준 문구)과 같다', () => {
    expect(buildArtistCaption(manifest())).toBe(
      [
        '🏆 이달의 아티스트 | 2026년 12월',
        '',
        '12월의 아티스트는 아시안 쿵푸 제너레이션이에요!',
        '투표해 주신 모든 분 감사합니다 🎤',
        '',
        '1월 투표도 지금 진행 중이에요.',
        '좋아하는 가수에게 포인트로 투표하고, 이달의 아티스트를 함께 정해 보세요.',
        '',
        '🔍 구글에서 singcode를 검색하세요',
        '',
        '#이달의아티스트 #아시안쿵푸제너레이션 #ASIANKUNGFUGENERATION #노래방 #싱코드',
      ].join('\n'),
    );
  });

  it('첫 줄이 중복 판별용 headline이다', () => {
    expect(buildArtistCaption(manifest()).split('\n')[0]).toBe(
      buildArtistCaptionHeadline('2026-12-01'),
    );
  });

  it('해시태그는 5개를 넘지 않는다', () => {
    const tags = buildArtistCaption(manifest()).match(/#\S+/g) ?? [];
    expect(tags.length).toBeLessThanOrEqual(5);
  });

  it('해시태그로 못 쓰는 문자가 남는 이름은 태그에서 뺀다', () => {
    const caption = buildArtistCaption(manifest({ artist: 'AC/DC★', artistKo: null }));
    expect(caption).toContain('#이달의아티스트 #노래방 #싱코드');
  });
});

describe('withCopula', () => {
  it('받침에 따라 이에요/예요, 한글이 아니면 입니다', () => {
    expect(withCopula('아시안 쿵푸 제너레이션')).toBe('아시안 쿵푸 제너레이션이에요');
    expect(withCopula('요네즈 켄시')).toBe('요네즈 켄시예요');
    expect(withCopula('YOASOBI')).toBe('YOASOBI입니다');
  });
});

describe('buildArtistAltText', () => {
  it('달·이름·우승 횟수를 담는다', () => {
    expect(buildArtistAltText(manifest({ wins: 2 }))).toBe(
      '2026년 12월 이달의 아티스트 아시안 쿵푸 제너레이션(ASIAN KUNG-FU GENERATION). 우승 2회.',
    );
  });
});

describe('nameFontSize', () => {
  it('이름이 길수록 작게', () => {
    expect(nameFontSize('아이유')).toBe(76);
    expect(nameFontSize('아시안 쿵푸 제너레이션')).toBe(68);
    expect(nameFontSize('A'.repeat(30))).toBe(46);
  });
});
