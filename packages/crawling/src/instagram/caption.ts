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

/**
 * 스토리의 Buffer 본문. 인스타 화면에는 안 보이지만 Buffer 목록에서 이 줄로 스토리를 알아본다.
 * 사용자가 정한 양식(2026-12-31): "노래방 신곡 | 12월 4주차". 이모지와 날짜 범위가 없어 포스트 첫 줄과 겹치지 않는다.
 */
export const buildStoryHeadline = ({
  edition,
  kind,
  period,
}: Pick<CaptionInput, 'edition' | 'kind' | 'period'>): string => {
  const subject = kind === 'jpop' ? 'J-POP 신곡' : '신곡';
  return `${EDITION_PREFIX[edition]}노래방 ${subject} | ${formatPeriodTitle(period.from, period.to)}`;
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

/** 신곡·인기곡 캡션이 함께 쓰는 맺음말. */
export const CAPTION_CLOSING =
  '다른 곡 번호가 궁금하면 프로필 링크의 싱코드에서 찾아보세요. 부를 곡도 저장해 둘 수 있어요.';

/** 곡 목록을 이 수만큼 끊어 빈 줄을 넣는다. 40곡 넘게 쉼 없이 이어지면 읽다가 위치를 잃는다. */
export const SONG_GROUP_SIZE = 5;

/** 드라마·애니·광고 삽입곡 설명으로 보는 괄호 내용. 곡을 찾는 데 필요 없고 일본곡 줄을 길고 어지럽게 만든다. */
const TIE_IN_PATTERN =
  /OST|O\.S\.T|\b(?:OP|ED|CM)\b|드라마|애니|영화|극장판|ドラマ|アニメ|映画|劇場版|主題歌|挿入歌/i;

/**
 * 최상위 괄호 묶음 중 삽입곡 설명(TIE_IN_PATTERN)인 것만 뺀다. 괄호 안에 괄호가 있어도("(Frozen(겨울왕국) OST)") 통째로 본다.
 * "(Feat. …)"처럼 설명이 아닌 괄호와 괄호 밖 글자는 그대로 둔다. 다 지워져 비면 원문을 돌려준다.
 */
export function stripTieIn(text: string): string {
  let result = '';
  let depth = 0;
  let group = '';
  for (const char of text) {
    if (char === '(' || char === '（') {
      if (depth === 0) group = '';
      depth += 1;
      group += char;
      continue;
    }
    if (depth > 0) {
      group += char;
      if (char === ')' || char === '）') {
        depth -= 1;
        if (depth === 0 && !TIE_IN_PATTERN.test(group)) result += group;
      }
      continue;
    }
    result += char;
  }
  // 닫히지 않은 괄호는 설명인지 알 수 없으니 그대로 붙인다.
  if (depth > 0) result += group;
  const cleaned = result.replace(/\s{2,}/g, ' ').trim();
  return cleaned || text;
}

export interface SongLineOptions {
  /** 제목의 드라마·애니 삽입곡 설명 괄호를 뺀다(일본 신곡 본문). 원어 제목은 인스타 검색에 걸리도록 남는다. */
  stripTieIn?: boolean;
}

const trimNumber = (value: CaptionSong['num_tj']): string =>
  value == null ? '' : String(value).trim();

/**
 * 곡 한 줄: "제목 - 가수 · TJ 11111 / KY 22222". 번역된 일본곡은 바뀐 항목 뒤에 한국어 표기를 괄호로 붙인다.
 * 원어를 앞에 두는 이유는 인스타 검색이 캡션 원문을 잡기 때문이다. 두 번호를 함께 써서 어느 노래방이든 이 줄로 찾게 한다.
 * 없는 번호는 "KY -"로 남기지 않고 통째로 뺀다(2026-12-30 사용자 결정, 이미지는 칸이 있어 "-"로 둔다).
 */
export const formatSongLine = (song: CaptionSong, options: SongLineOptions = {}): string => {
  const clean = (text: string) => (options.stripTieIn ? stripTieIn(text) : text);
  const title = withKorean(clean(song.title), song.title_ko ? clean(song.title_ko) : song.title_ko);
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
  const range = formatPeriodLabel(period.from, period.to);
  // 제목에 날짜가 이미 있으니 본문은 "지난주"로 받는다. 한 주 단위가 아닌 기간(제목이 날짜 범위)일 때만 날짜를 쓴다.
  const when = formatPeriodTitle(period.from, period.to) === range ? `${range} 동안` : '지난주';
  const what = kind === 'jpop' ? `J-POP ${total}곡이` : `신곡 ${total}곡이`;
  const head = [
    buildCaptionHeadline(input),
    '',
    `${when} 노래방에 ${what} 새로 들어왔어요.`,
    '부르고 싶은 곡이 있다면 저장해 뒀다가 노래방에서 꺼내 보세요!',
    '',
  ];
  const tail = ['', CAPTION_CLOSING, '', HASHTAGS[kind].slice(0, MAX_HASHTAGS).join(' ')];
  const lineOptions: SongLineOptions = { stripTieIn: kind === 'jpop' };

  const compose = (shownCount: number): string => {
    const lines = songs
      .slice(0, shownCount)
      .flatMap((song, index) => [
        ...(index > 0 && index % SONG_GROUP_SIZE === 0 ? [''] : []),
        formatSongLine(song, lineOptions),
      ]);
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
  const body = songs.map(song => formatSongLine(song)).join(', ');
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
