import { describe, expect, it } from 'vitest';

import {
  ALT_TEXT_LIMIT,
  CAPTION_CLOSING,
  CAPTION_LIMIT,
  MAX_HASHTAGS,
  SONG_GROUP_SIZE,
  buildAltText,
  buildCaption,
  buildCaptionHeadline,
  buildStoryHeadline,
  formatSongLine,
  measureCaption,
  stripTieIn,
} from './caption';
import type { CaptionInput } from './caption';
import type { InstaSong } from './recentSongPosts';

const song = (n: number, overrides: Partial<InstaSong> = {}): InstaSong => ({
  id: n,
  title: `노래${n}`,
  artist: `가수${n}`,
  num_tj: 90000 + n,
  num_ky: null,
  ...overrides,
});

const input = (overrides: Partial<CaptionInput> = {}): CaptionInput => ({
  edition: 'TJ',
  kind: 'general',
  period: { from: '2026-12-20', to: '2026-12-26' },
  total: 3,
  omittedCount: 0,
  slides: [[song(1), song(2), song(3)]],
  ...overrides,
});

describe('buildCaptionHeadline', () => {
  it('번호 종류·곡 종류·주차·날짜 범위가 첫 줄에 모두 들어간다 (중복 게시 판별 기준)', () => {
    expect(buildCaptionHeadline(input())).toBe('🎤 노래방 신곡 | 12월 4주차 (12.20–26)');
    expect(buildCaptionHeadline(input({ kind: 'jpop' }))).toBe(
      '🎤 노래방 J-POP 신곡 | 12월 4주차 (12.20–26)',
    );
  });

  it('한 주 단위가 아니면 날짜 범위만 쓴다', () => {
    const period = { from: '2026-12-24', to: '2026-12-26' };
    expect(buildCaptionHeadline(input({ period }))).toBe('🎤 노래방 신곡 | 12.24–26');
  });
});

describe('formatSongLine', () => {
  it('제목 - 가수 · TJ 번호 / KY 번호, 없는 번호는 뺀다', () => {
    expect(formatSongLine(song(1))).toBe('노래1 - 가수1 · TJ 90001');
    expect(formatSongLine(song(2, { num_ky: 45117 }))).toBe('노래2 - 가수2 · TJ 90002 / KY 45117');
    expect(formatSongLine(song(3, { num_tj: ' ', num_ky: '' }))).toBe('노래3 - 가수3');
  });

  it('번역된 일본곡은 바뀐 항목 뒤에만 한국어 표기를 붙인다', () => {
    const jp = song(2, {
      title: 'Lemon',
      artist: '米津玄師',
      title_ko: 'Lemon',
      artist_ko: '요네즈 켄시',
    });
    expect(formatSongLine(jp)).toBe('Lemon - 米津玄師 (요네즈 켄시) · TJ 90002');

    const idol = song(3, { title: 'アイドル', artist: 'YOASOBI', title_ko: '아이돌' });
    expect(formatSongLine(idol)).toBe('アイドル (아이돌) - YOASOBI · TJ 90003');
  });
});

describe('buildCaption', () => {
  it('곡 목록과 해시태그를 담고, 해시태그는 5개를 넘지 않는다', () => {
    const caption = buildCaption(input());
    expect(caption).toContain('노래1 - 가수1 · TJ 90001');
    expect(caption).toContain('노래3 - 가수3 · TJ 90003');
    expect(caption).toContain('신곡 3곡');

    const hashtags = caption.match(/#\S+/g) ?? [];
    expect(hashtags.length).toBeLessThanOrEqual(MAX_HASHTAGS);
    expect(hashtags).toContain('#싱코드');
  });

  it('이미지에 못 넣은 곡은 "외 N곡"으로 적는다', () => {
    const caption = buildCaption(input({ total: 35, omittedCount: 5 }));
    expect(caption).toContain('외 5곡');
  });

  it('길이 제한을 넘으면 뒤쪽 곡을 줄이고 줄인 만큼 "외 N곡"에 더한다', () => {
    const long = (n: number) => song(n, { title: '가'.repeat(80), artist: '나'.repeat(40) });
    const slides = Array.from({ length: 10 }, (_, s) =>
      Array.from({ length: 5 }, (_, i) => long(s * 5 + i)),
    );
    const caption = buildCaption(input({ total: 50, slides }));

    expect(measureCaption(caption)).toBeLessThanOrEqual(CAPTION_LIMIT);
    expect(caption).toMatch(/외 \d+곡/);
  });

  it('줄바꿈은 2자로 센다 (Buffer 방식)', () => {
    expect(measureCaption('a\nb')).toBe(4);
  });
});

describe('buildAltText', () => {
  it('몇 번째 장인지와 그 장의 곡을 읽어 준다', () => {
    const text = buildAltText(input(), [song(1), song(2)], 0, 2);
    expect(text).toBe(
      '노래방 신곡 12월 4주차 (1/2): 노래1 - 가수1 · TJ 90001, 노래2 - 가수2 · TJ 90002',
    );
  });

  it('너무 길면 자른다', () => {
    const songs = Array.from({ length: 5 }, (_, i) => song(i, { title: '가'.repeat(400) }));
    expect(buildAltText(input(), songs, 0, 1).length).toBeLessThanOrEqual(ALT_TEXT_LIMIT);
  });
});

describe('stripTieIn', () => {
  it('드라마·애니·OST 설명 괄호만 뺀다', () => {
    expect(stripTieIn("ベテルギウス(ドラマ'SUPER RICH' OST)")).toBe('ベテルギウス');
    expect(stripTieIn("恋の前ならえ(札幌大学 '私を変える大学 2016' TV CM)")).toBe('恋の前ならえ');
    expect(stripTieIn('サムライハート (Some Like it Hot)(銀魂 ED)')).toBe(
      'サムライハート (Some Like it Hot)',
    );
    expect(stripTieIn('Let It Go(Frozen(겨울왕국) OST)')).toBe('Let It Go');
  });

  it('설명이 아닌 괄호와 괄호가 없는 제목은 그대로 둔다', () => {
    expect(stripTieIn('金時計')).toBe('金時計');
    expect(stripTieIn('TakoyakiKZY(Feat.初音ミク)')).toBe('TakoyakiKZY(Feat.初音ミク)');
    expect(stripTieIn('연애의 조건 (Love Options)')).toBe('연애의 조건 (Love Options)');
  });

  it('다 지워지면 원문, 닫히지 않은 괄호는 그대로', () => {
    expect(stripTieIn('(OST)')).toBe('(OST)');
    expect(stripTieIn('노래(드라마')).toBe('노래(드라마');
  });
});

describe('buildCaption 본문', () => {
  it('한 주 게시물은 "지난주"로 시작하고 맺음말을 붙인다', () => {
    const caption = buildCaption(input());
    expect(caption).toContain('지난주 노래방에 신곡 3곡이 새로 들어왔어요.');
    expect(caption).toContain(CAPTION_CLOSING);
    expect(caption).not.toContain('12.20–26 동안');
  });

  it('J-POP 게시물은 곡 줄에서 삽입곡 설명 괄호를 뺀다', () => {
    const jp = song(1, {
      title: "ベテルギウス(ドラマ'SUPER RICH' OST)",
      title_ko: "베텔기우스(드라마 'SUPER RICH' OST)",
      artist: '優里',
      artist_ko: '유우리',
    });
    const caption = buildCaption(input({ kind: 'jpop', total: 1, slides: [[jp]] }));
    expect(caption).toContain('지난주 노래방에 J-POP 1곡이 새로 들어왔어요.');
    expect(caption).toContain('ベテルギウス (베텔기우스) - 優里 (유우리) · TJ 90001');
    expect(caption).not.toContain('OST');
  });

  it(`곡 ${SONG_GROUP_SIZE}개마다 빈 줄을 넣는다`, () => {
    const songs = Array.from({ length: 12 }, (_, i) => song(i + 1));
    const caption = buildCaption(input({ total: 12, slides: [songs] }));
    const lines = caption.split('\n');
    const at = (n: number) => lines.findIndex(line => line.startsWith(`노래${n} `));
    expect(lines[at(5) + 1]).toBe('');
    expect(lines[at(6) - 1]).toBe('');
    expect(lines[at(2) - 1]).not.toBe('');
    expect(lines[at(10) + 1]).toBe('');
  });
});

describe('buildStoryHeadline', () => {
  const period = { from: '2026-12-20', to: '2026-12-26' };
  it('"노래방 신곡 | 12월 4주차" 양식이고 포스트 첫 줄과 다르다', () => {
    const story = buildStoryHeadline({ edition: 'TJ', kind: 'general', period });
    expect(story).toBe('노래방 신곡 | 12월 4주차');
    expect(story).not.toBe(buildCaptionHeadline({ edition: 'TJ', kind: 'general', period }));
    expect(buildStoryHeadline({ edition: 'TJ', kind: 'jpop', period })).toBe(
      '노래방 J-POP 신곡 | 12월 4주차',
    );
  });
});
