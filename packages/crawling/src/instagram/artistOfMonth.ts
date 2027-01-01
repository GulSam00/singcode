import { addMonths, format, parseISO } from 'date-fns';

import { ALT_TEXT_LIMIT } from './caption';

/**
 * 이달의 아티스트 결과 게시물(매달 1일 18:00 KST, 지난달 1위).
 *
 * 확정 배치(finalize-artist)가 1일 새벽에 지난달 순위를 쓰고, 이 게시물은 그 결과를 읽어
 * 같은 날 저녁 18시로 Buffer에 예약한다. GitHub 예약 실행이 6~7시간씩 늦게 시작하므로
 * 워크플로가 18시에 맞춰 도는 대신 "시각을 지정한 예약"으로 시간을 맞춘다.
 */

/** 게시 시각(KST). 사용자 결정 2027-01-01: 매달 1일 오후 6시. */
export const ARTIST_POST_HOUR_KST = 18;

/**
 * 1일에 놓친 실행을 며칠까지 따라잡을지. 예약 실행이 하루를 넘겨 밀려도 2일·3일에 한 번 더 시도한다.
 * 중복 판별(Buffer 최근 4일)이 이미 올린 달을 건너뛰므로 여러 번 돌아도 한 번만 올라간다.
 */
export const ARTIST_POST_CATCH_UP_DAYS = 3;

export const DEFAULT_ARTIST_OUT_DIR = 'out/instagram-artist';
export const artistManifestFileName = 'artist-manifest.json';

export interface ArtistOfMonthManifest {
  /** 결과를 보여 주는 달(투표한 달) 'YYYY-MM-01' */
  month: string;
  /** 게시하는 날 'YYYY-MM-01' (month의 다음 달 1일) */
  postDate: string;
  /** 예약 시각(ISO 8601, UTC). postDate 18:00 KST */
  dueAt: string;
  artist: string;
  /** 한국어 표기. 없거나 원어와 같으면 null */
  artistKo: string | null;
  /** 이 달까지의 누적 우승 횟수(이 달 포함) */
  wins: number;
  /** 배경 사진을 넣었는지. 없으면 그래픽 티켓으로 그린다. */
  hasPhoto: boolean;
  file: string;
  generatedAt: string;
}

export interface ArtistPostPlan {
  month: string;
  postDate: string;
  dueAt: string;
}

/** 'YYYY-MM-DD' KST 날짜와 시(時)를 UTC ISO 문자열로 바꾼다. */
export const kstDateTimeToIso = (date: string, hour: number): string =>
  new Date(`${date}T${String(hour).padStart(2, '0')}:00:00+09:00`).toISOString();

/**
 * 오늘(KST) 기준으로 무엇을 언제 올릴지 정한다.
 * - month를 주면(수동 실행) 그 달 결과를, 다음 달 1일 18시 게시로 잡는다.
 * - 없으면 이번 달 1일에 지난달 결과를 올린다.
 */
export function resolveArtistPostPlan(todayKst: string, month?: string): ArtistPostPlan {
  const target = month?.trim()
    ? normalizeMonth(month)
    : format(addMonths(parseISO(`${todayKst.slice(0, 7)}-01`), -1), 'yyyy-MM-dd');
  const postDate = format(addMonths(parseISO(target), 1), 'yyyy-MM-dd');
  return { month: target, postDate, dueAt: kstDateTimeToIso(postDate, ARTIST_POST_HOUR_KST) };
}

/** 'YYYY-MM' 또는 'YYYY-MM-DD'를 그달 1일로 맞춘다. */
export function normalizeMonth(value: string): string {
  const match = /^(\d{4})-(\d{2})(?:-\d{2})?$/.exec(value.trim());
  if (!match) throw new Error(`월 형식은 YYYY-MM 또는 YYYY-MM-DD여야 합니다: ${value}`);
  return `${match[1]}-${match[2]}-01`;
}

/** 예약 실행이 게시할 날인지. 1일부터 ARTIST_POST_CATCH_UP_DAYS일까지만 true다. */
export const isArtistPostingWindow = (todayKst: string): boolean =>
  Number(todayKst.slice(8, 10)) <= ARTIST_POST_CATCH_UP_DAYS;

/** "2026년 12월" */
export const formatYearMonth = (month: string): string => {
  const [year, mm] = month.split('-').map(Number);
  return `${year}년 ${mm}월`;
};

/** 한국어 표기가 원어와 같으면 같은 이름을 두 번 쓰지 않는다. */
export const displayNames = (
  artist: string,
  artistKo: string | null,
): { primary: string; secondary: string | null } =>
  artistKo && artistKo.trim() && artistKo !== artist
    ? { primary: artistKo, secondary: artist }
    : { primary: artist, secondary: null };

/** 캡션 첫 줄. Buffer 중복 판별 기준이라 달마다 달라야 하고, 신곡·인기곡 첫 줄과 겹치면 안 된다. */
export const buildArtistCaptionHeadline = (month: string): string =>
  `🏆 이달의 아티스트 | ${formatYearMonth(month)}`;

/** 해시태그는 공백을 뺀 이름으로 만든다. 한 글자라도 해시태그가 깨지는 문자가 있으면 뺀다. */
const toHashtag = (name: string): string | null => {
  const tag = name.replace(/[\s·.,'’"!?()[\]&/\\-]/g, '');
  return tag && /^[\p{L}\p{N}_]+$/u.test(tag) ? `#${tag}` : null;
};

/**
 * "○○이에요/○○예요". 한글로 끝나면 받침으로 고르고, 영문·기호로 끝나 받침을 알 수 없으면 "입니다"로 피한다.
 * 원어 병기는 캡션에 넣지 않는다 — 괄호 뒤에 조사가 붙으면 어색하고, 원어는 이미지와 해시태그에 있다.
 */
export const withCopula = (name: string): string => {
  const last = name.trim().at(-1) ?? '';
  const code = last.charCodeAt(0) - 0xac00;
  if (code < 0 || code > 11171) return `${name.trim()}입니다`;
  return `${name.trim()}${code % 28 === 0 ? '예요' : '이에요'}`;
};

export const ARTIST_CAPTION_CLOSING = '🔍 구글에서 singcode를 검색하세요';

export function buildArtistCaption(manifest: ArtistOfMonthManifest): string {
  const { primary, secondary } = displayNames(manifest.artist, manifest.artistKo);
  const monthNumber = Number(manifest.month.slice(5, 7));
  const nextMonthNumber = Number(manifest.postDate.slice(5, 7));

  const hashtags = [
    '#이달의아티스트',
    toHashtag(primary),
    secondary ? toHashtag(secondary) : null,
    '#노래방',
    '#싱코드',
  ].filter((tag): tag is string => !!tag);

  return [
    buildArtistCaptionHeadline(manifest.month),
    '',
    `${monthNumber}월의 아티스트는 ${withCopula(primary)}!`,
    '투표해 주신 모든 분 감사합니다 🎤',
    '',
    `${nextMonthNumber}월 투표도 지금 진행 중이에요.`,
    '좋아하는 가수에게 포인트로 투표하고, 이달의 아티스트를 함께 정해 보세요.',
    '',
    // 신곡·인기곡의 맺음말(CAPTION_CLOSING)이 아니라 이미지 하단과 같은 문구를 쓴다(2027-01-01 12월분 캡션).
    ARTIST_CAPTION_CLOSING,
    '',
    [...new Set(hashtags)].join(' '),
  ].join('\n');
}

export function buildArtistAltText(manifest: ArtistOfMonthManifest): string {
  const { primary, secondary } = displayNames(manifest.artist, manifest.artistKo);
  const text = `${formatYearMonth(manifest.month)} 이달의 아티스트 ${primary}${
    secondary ? `(${secondary})` : ''
  }. 우승 ${manifest.wins}회.`;
  return text.slice(0, ALT_TEXT_LIMIT);
}
