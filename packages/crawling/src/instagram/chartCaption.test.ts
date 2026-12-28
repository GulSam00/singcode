import { describe, expect, it } from 'vitest';

import { StrType } from '../types';

import { ALT_TEXT_LIMIT, CAPTION_LIMIT, MAX_HASHTAGS, measureCaption } from './caption';
import {
  buildChartAltText,
  buildChartCaption,
  buildChartCaptionHeadline,
  formatChartSongLine,
} from './chartCaption';
import type { ChartManifestPost } from './chartManifest';
import type { ChartSong } from './chartPosts';

const period = { from: '2026-12-20', to: '2026-12-26' };

const song = (rank: number, overrides: Partial<ChartSong> = {}): ChartSong => ({
  rank,
  songId: `id-${rank}`,
  title: `노래${rank}`,
  artist: `가수${rank}`,
  title_ko: null,
  artist_ko: null,
  num_tj: String(50000 + rank),
  num_ky: String(40000 + rank),
  coverUrl: null,
  ...overrides,
});

const post = (genre: StrType, songs: ChartSong[]): ChartManifestPost => ({
  genre,
  file: `chart-${genre}.jpg`,
  songs,
  missingCoverRanks: [],
});

const top10 = (overrides: Partial<ChartSong> = {}) =>
  Array.from({ length: 10 }, (_, i) => song(i + 1, overrides));

describe('buildChartCaptionHeadline', () => {
  it('주차와 실제 날짜 범위를 함께 쓴다', () => {
    expect(buildChartCaptionHeadline(period)).toBe('🏆 TJ 노래방 인기곡 | 12월 4주차 (12.20–26)');
  });
});

describe('formatChartSongLine', () => {
  it('순위·원어(한국어)·TJ·KY 번호를 한 줄에 쓴다', () => {
    const line = formatChartSongLine(
      song(1, {
        title: '晩餐歌',
        artist: 'tuki.',
        title_ko: '만찬가',
        artist_ko: '츠키',
        num_tj: '52788',
        num_ky: '57828',
      }),
    );
    expect(line).toBe('1. 晩餐歌 (만찬가) - tuki. (츠키) · TJ 52788 / KY 57828');
  });

  it('번역이 원문과 같으면 괄호를 붙이지 않고, KY가 없으면 "-"', () => {
    const line = formatChartSongLine(song(2, { title: 'Lemon', title_ko: 'Lemon', num_ky: null }));
    expect(line).toBe('2. Lemon - 가수2 · TJ 50002 / KY -');
  });
});

describe('buildChartCaption', () => {
  it('장르 순서대로 1~10위를 모두 싣는다', () => {
    const caption = buildChartCaption({
      period,
      posts: [post(StrType.All, top10()), post(StrType.Jpop, top10())],
    });
    expect(caption.split('\n')[0]).toBe(buildChartCaptionHeadline(period));
    expect(caption.indexOf('[종합]')).toBeLessThan(caption.indexOf('[JPOP]'));
    expect(caption).toContain('10. 노래10 - 가수10 · TJ 50010 / KY 40010');
    expect(caption).not.toContain('외 ');
  });

  it('해시태그는 5개까지', () => {
    const caption = buildChartCaption({ period, posts: [post(StrType.All, top10())] });
    const tags = caption.split('\n').at(-1)?.split(' ') ?? [];
    expect(tags.length).toBeLessThanOrEqual(MAX_HASHTAGS);
    expect(tags.every(tag => tag.startsWith('#'))).toBe(true);
  });

  it('길면 모든 장르에서 같은 수만큼 아래 순위부터 줄인다', () => {
    const long = top10({ title: '아주 긴 제목'.repeat(8), artist: '아주 긴 가수'.repeat(4) });
    const caption = buildChartCaption({
      period,
      posts: [post(StrType.All, long), post(StrType.Ballad, long), post(StrType.Pop, long)],
    });
    expect(measureCaption(caption)).toBeLessThanOrEqual(CAPTION_LIMIT);
    const hiddenNotes = caption.split('\n').filter(line => line.startsWith('외 '));
    expect(hiddenNotes).toHaveLength(3);
    expect(new Set(hiddenNotes).size).toBe(1);
  });
});

describe('buildChartAltText', () => {
  it('장르와 주차, 순위 목록을 담고 길이 제한을 지킨다', () => {
    const text = buildChartAltText(
      post(StrType.Pop, top10({ title: '긴 제목'.repeat(30) })),
      period,
    );
    expect(text.startsWith('TJ 노래방 POP 인기곡 12월 4주차: ')).toBe(true);
    expect(text.length).toBeLessThanOrEqual(ALT_TEXT_LIMIT);
  });
});
