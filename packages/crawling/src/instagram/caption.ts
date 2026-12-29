import type { ManifestPost } from './manifest';
import type { InstaSong, PostKind } from './recentSongPosts';
import type { Edition } from './renderSlide';
import { formatPeriodLabel, formatPeriodTitle } from './schedule';

/**
 * 인스타그램 캡션 최대 길이. Buffer는 UTF-16 코드 단위로 세고 줄바꿈 하나를 2로 센다.
 * https://developers.buffer.com/guides/character-limits.md
 */
export const CAPTION_LIMIT = 2200;
/** 인스타그램은 2025-12부터 게시물당 해시태그를 5개까지만 받는다. */
export const MAX_HASHTAGS = 5;
/** 대체 텍스트는 짧을수록 화면 낭독기가 읽기 좋다. 한 장에 5곡이라 보통 300자 안쪽이다. */
export const ALT_TEXT_LIMIT = 1000;

const HASHTAGS: Record<PostKind, readonly string[]> = {
  general: ['#노래방', '#노래방신곡', '#TJ노래방', '#노래추천', '#싱코드'],
  jpop: ['#노래방', '#TJ노래방', '#JPOP', '#일본노래', '#싱코드'],
};

/**
 * 제목 앞에 붙이는 번호 종류. 곡 줄에 TJ·KY 번호를 둘 다 쓰므로 TJ판은 그냥 "노래방 신곡"이다(2026-12-30 사용자 결정).
 * KY판(지금은 안 올린다)만 앞에 밝혀 둔다 — 두 판의 첫 줄이 같으면 중복 판별이 KY판을 TJ판으로 알고 건너뛴다.
 */
const EDITION_PREFIX: Record<Edition, string> = { TJ: '', KY: '금영(KY) ' };

export interface CaptionInput {
  edition: Edition;
  kind: PostKind;
  period: { from: string; to: string };
  total: number;
  omittedCount: number;
  slides: InstaSong[][];
}

/** Buffer와 같은 방식으로 캡션 길이를 센다 (UTF-16 코드 단위 + 줄바꿈마다 1 추가). */
export const measureCaption = (text: string): number =>
  text.length + (text.match(/\n/g)?.length ?? 0);

/** 캡션 첫 줄. 같은 게시물을 두 번 올리지 않았는지 확인할 때도 이 줄로 비교한다. */
export const buildCaptionHeadline = ({
  edition,
  kind,
  period,
}: Pick<CaptionInput, 'edition' | 'kind' | 'period'>): string => {
  const title = formatPeriodTitle(period.from, period.to);
  const range = formatPeriodLabel(period.from, period.to);
  const subject = kind === 'jpop' ? 'J-POP 신곡' : '신곡';
  // 주차 표기일 때는 실제 날짜 범위를 괄호로 덧붙인다. 범위가 곧 제목이면 한 번만 쓴다.
  const label = title === range ? range : `${title} (${range})`;
  return `🎤 ${EDITION_PREFIX[edition]}노래방 ${subject} | ${label}`;
};

/** 번역 표기가 원어와 다를 때만 괄호로 덧붙인다. "Lemon"처럼 그대로인 번역은 붙이지 않는다. */
const withKorean = (original: string, korean?: string | null): string =>
  korean && korean !== original ? `${original} (${korean})` : original;

/** 캡션 곡 줄에 필요한 값. 신곡(InstaSong)과 인기곡(ChartSong)이 같은 모양으로 쓴다. */
export interface CaptionSong {
  title: string;
  artist: string;
  title_ko?: string | null;
  artist_ko?: string | null;
  num_tj?: number | string | null;
  num_ky?: number | string | null;
}

const trimNumber = (value: CaptionSong['num_tj']): string =>
  value == null ? '' : String(value).trim();

/**
 * 곡 한 줄: "제목 - 가수 · TJ 11111 / KY 22222". 번역된 일본곡은 바뀐 항목 뒤에 한국어 표기를 괄호로 붙인다.
 * 원어를 앞에 두는 이유는 인스타 검색이 캡션 원문을 잡기 때문이다. 두 번호를 함께 써서 어느 노래방이든 이 줄로 찾게 한다.
 * 없는 번호는 "KY -"로 남기지 않고 통째로 뺀다(2026-12-30 사용자 결정, 이미지는 칸이 있어 "-"로 둔다).
 */
export const formatSongLine = (song: CaptionSong): string => {
  const title = withKorean(song.title, song.title_ko);
  const artist = withKorean(song.artist, song.artist_ko);
  const numbers = [
    ['TJ', trimNumber(song.num_tj)],
    ['KY', trimNumber(song.num_ky)],
  ]
    .filter(([, number]) => number)
    .map(([label, number]) => `${label} ${number}`)
    .join(' / ');
  return numbers ? `${title} - ${artist} · ${numbers}` : `${title} - ${artist}`;
};

/**
 * 게시물 캡션을 만든다. 이미지에 실린 곡을 번호와 함께 나열해서, 이미지를 넘기지 않고도
 * 번호를 복사할 수 있게 한다. 길이 제한을 넘으면 뒤쪽 곡부터 줄이고 "외 N곡"으로 표시한다.
 */
export function buildCaption(input: CaptionInput): string {
  const { kind, period, total, omittedCount, slides } = input;
  const songs = slides.flat();
  const subject = kind === 'jpop' ? 'J-POP 신곡' : '신곡';

  const head = [
    buildCaptionHeadline(input),
    '',
    `${formatPeriodLabel(period.from, period.to)} 동안 노래방에 새로 들어온 ${subject} ${total}곡이에요.`,
    '노래방 가기 전에 번호 저장해 두세요!',
    '',
  ];
  const tail = [
    '',
    '번호 검색과 부를 곡 저장은 프로필 링크의 싱코드(singcode.kr)에서 할 수 있어요.',
    '',
    HASHTAGS[kind].slice(0, MAX_HASHTAGS).join(' '),
  ];

  const compose = (shownCount: number): string => {
    const lines = songs.slice(0, shownCount).map(formatSongLine);
    const hidden = omittedCount + (songs.length - shownCount);
    if (hidden > 0) lines.push(`외 ${hidden}곡`);
    return [...head, ...lines, ...tail].join('\n');
  };

  // 곡이 최대 50곡이라 길어도 몇 번 안에 끝난다. 곡을 다 빼도 넘치면 머리말·꼬리말이 잘못된 것이다.
  for (let shown = songs.length; shown >= 0; shown -= 1) {
    const caption = compose(shown);
    if (measureCaption(caption) <= CAPTION_LIMIT) return caption;
  }
  throw new Error(`캡션 머리말·꼬리말만으로 ${CAPTION_LIMIT}자를 넘습니다.`);
}

/** 장마다 붙이는 대체 텍스트. 화면 낭독기 사용자도 그 장의 곡과 번호를 들을 수 있게 한다. */
export function buildAltText(
  input: Pick<CaptionInput, 'edition' | 'kind' | 'period'>,
  songs: InstaSong[],
  pageIndex: number,
  pageCount: number,
): string {
  const label = formatPeriodTitle(input.period.from, input.period.to);
  const subject = input.kind === 'jpop' ? 'J-POP 신곡' : '신곡';
  const prefix = `${EDITION_PREFIX[input.edition]}노래방 ${subject} ${label} (${pageIndex + 1}/${pageCount}): `;
  const body = songs.map(formatSongLine).join(', ');
  const text = prefix + body;
  return text.length <= ALT_TEXT_LIMIT ? text : `${text.slice(0, ALT_TEXT_LIMIT - 1)}…`;
}

/** 매니페스트의 게시물 하나에서 캡션 입력을 만든다. */
export const toCaptionInput = (
  post: ManifestPost,
  period: CaptionInput['period'],
): CaptionInput => ({
  edition: post.edition,
  kind: post.kind,
  period,
  total: post.total,
  omittedCount: post.omittedCount,
  slides: post.slides,
});
