import { artistAlias } from '@repo/constants';

import { matchesRomanizedName } from './hangulRomanize';
import { normalizeInvisible } from './normalizeInvisible';
import { compareArtists, compareTitles } from './songMatchPrecheck';

/**
 * TJ에 표지가 없는 곡의 앨범 표지를 Deezer 트랙 검색으로 찾는다(이슈 20261227-2150, 출처 2순위).
 *
 * 원칙은 아티스트 사진 백필(backfillArtistImages.ts)과 같다 — "가장 비슷한 것"을 고르지 않는다.
 * 검색 API는 무엇을 넣든 뭔가를 돌려주므로, 제목과 가수가 규칙으로 같다고 확정될 때만 받는다.
 * 틀린 표지는 음표 아이콘보다 나쁘다.
 *
 * 제목·가수 비교는 금영 번호 검증과 같은 규칙(songMatchPrecheck)을 쓴다.
 * - 제목: equal(핵심 같음) 또는 alt(괄호 속 부제가 같음)만 인정. partial("우리" ↔ "내일의 우리")은 다른 곡이다.
 * - 가수: compareArtists가 equal이거나, artist_ko·artistAlias 별칭 중 하나와 equal.
 *   로마자 표기("방탄소년단" ↔ "BTS")는 별칭 사전에 없으면 못 맞춘다 — 드라이런의 "가수 불일치" 수로 규모를 본다.
 */

/**
 * 후보 트랙. Deezer 응답 모양이지만 다른 출처(MusicBrainz + Cover Art Archive)도 이 모양으로 바꿔
 * 같은 판정(pickDeezerCover)을 거친다. MusicBrainz는 id가 문자열(MBID)이다.
 */
export interface DeezerTrack {
  id: number | string;
  title: string;
  title_short?: string;
  artist: { id: number | string; name: string };
  album: {
    id: number | string;
    title: string;
    cover_xl?: string;
    cover_big?: string;
    md5_image?: string;
  };
}

export interface CoverTargetSong {
  title: string;
  artist: string;
  title_ko?: string | null;
  artist_ko?: string | null;
}

export type DeezerCoverResult =
  | { status: 'match'; track: DeezerTrack; coverUrl: string; albumId: string }
  | { status: 'no_result' }
  | { status: 'title_mismatch'; closest: DeezerTrack }
  /** 제목은 맞지만 MR·리믹스·노래방 음원뿐이었다 */
  | { status: 'other_version'; closest: DeezerTrack }
  | { status: 'artist_mismatch'; closest: DeezerTrack }
  | { status: 'no_cover'; track: DeezerTrack };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** 검색 응답의 트랙 하나를 손으로 검증한다. 형식이 어긋난 항목은 버린다. */
export function parseDeezerTrack(value: unknown): DeezerTrack | null {
  if (!isRecord(value) || !isRecord(value.artist) || !isRecord(value.album)) return null;
  const { id, title, title_short, artist, album } = value;
  if (typeof id !== 'number' || typeof title !== 'string') return null;
  if (typeof artist.id !== 'number' || typeof artist.name !== 'string') return null;
  if (typeof album.id !== 'number' || typeof album.title !== 'string') return null;
  const optionalString = (v: unknown) => (typeof v === 'string' ? v : undefined);
  return {
    id,
    title,
    title_short: optionalString(title_short),
    artist: { id: artist.id, name: artist.name },
    album: {
      id: album.id,
      title: album.title,
      cover_xl: optionalString(album.cover_xl),
      cover_big: optionalString(album.cover_big),
      md5_image: optionalString(album.md5_image),
    },
  };
}

/**
 * 표지가 없는 앨범은 md5 자리가 비어 경로에 슬래시가 겹친다(.../images/cover//1000x1000-...).
 * 그대로 받으면 회색 기본 그림이 표지로 저장된다.
 */
export const isPlaceholderCover = (url: string | undefined) =>
  !url || url.includes('/images/cover//');

// artistAlias는 공식 표기 → 한국어 별칭 목록이다. 양방향으로 찾을 수 있게 정규화 키로 한 번 편다.
const aliasGroups: string[][] = Object.entries(
  artistAlias as Record<string, readonly string[]>,
).map(([official, aliases]) => [official, ...aliases]);

const looseKey = (name: string) => name.normalize('NFKC').toLowerCase().replace(/\s+/g, '');

/** 이 곡의 가수로 인정할 이름들: DB 표기, 한국어 표기, 별칭 사전의 같은 묶음 */
export function acceptedArtistNames(song: CoverTargetSong): string[] {
  const base = [song.artist, song.artist_ko].filter((name): name is string => !!name?.trim());
  const names = new Set(base.map(normalizeInvisible));
  for (const name of base) {
    const key = looseKey(name);
    for (const group of aliasGroups) {
      if (group.some(alias => looseKey(alias) === key)) group.forEach(alias => names.add(alias));
    }
  }
  return [...names];
}

/**
 * 검색어 후보. 원어 표기 → 가수 괄호 속 별칭(`비비(BIBI)` → `BIBI`) → 한국어 표기 순.
 *
 * Deezer 고급 문법(`artist:"A" track:"T"`)은 2026-12 실측에서 믿을 수 없었다 —
 * `artist:"BTS"`가 BTS와 무관한 곡을 돌려주고 `artist:"YOASOBI" track:"夜に駆ける"`가 0건이다.
 * 같은 곡이 "YOASOBI 夜に駆ける" 자유 검색으로는 1위로 나와 자유 검색어를 쓰고, 맞는지는 pickDeezerCover가 가린다.
 */
export function buildDeezerQueries(song: CoverTargetSong): string[] {
  return buildSearchPairs(song).map(([artist, title]) => `${artist} ${title}`);
}

/**
 * (가수, 제목) 검색 짝. 괄호 속(feat·부제)과 따옴표를 뺀 값이다. 출처마다 검색어 문법만 다르게 조립한다.
 * 원어 표기 → 가수 괄호 속 별칭 → 한국어 표기 순이고 같은 짝은 한 번만 낸다.
 */
export function buildSearchPairs(song: CoverTargetSong): [string, string][] {
  const clean = (text: string) =>
    normalizeInvisible(text)
      .replace(/[([{].*?[)\]}]/g, ' ')
      .replace(/["]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  const bracketInner = (text: string) =>
    normalizeInvisible(text)
      .match(/[([]([^)\]]+)[)\]]/)?.[1]
      ?.trim();

  const pairs: [string, string][] = [[song.artist, song.title]];
  const inner = bracketInner(song.artist);
  if (inner) pairs.push([inner, song.title]);
  if (song.artist_ko || song.title_ko) {
    pairs.push([song.artist_ko || song.artist, song.title_ko || song.title]);
  }

  const seen = new Set<string>();
  const result: [string, string][] = [];
  for (const [artist, title] of pairs) {
    const a = clean(artist) || artist.trim();
    const t = clean(title);
    const key = `${a}\u0000${t}`;
    if (a && t && !seen.has(key)) {
      seen.add(key);
      result.push([a, t]);
    }
  }
  return result;
}

const titleMatches = (song: CoverTargetSong, track: DeezerTrack) => {
  const trackTitles = [track.title, track.title_short].filter((t): t is string => !!t);
  const songTitles = [song.title, song.title_ko].filter((t): t is string => !!t);
  return songTitles.some(a =>
    trackTitles.some(b => {
      const relation = compareTitles(a, b);
      return relation === 'equal' || relation === 'alt';
    }),
  );
};

/**
 * 가수 확인. 표기가 같거나(별칭 포함) 한글 이름이 Deezer의 로마자 이름으로 읽히면 같은 가수로 본다
 * (스탠딩에그 ↔ Standing Egg). 로마자 비교는 느슨해서 제목이 이미 맞은 트랙에만 쓴다.
 */
const artistMatches = (accepted: string[], track: DeezerTrack) =>
  accepted.some(
    name =>
      compareArtists(name, track.artist.name) === 'equal' ||
      matchesRomanizedName(stripBrackets(name), track.artist.name),
  );

const stripBrackets = (text: string) =>
  normalizeInvisible(text)
    .replace(/[([{].*?[)\]}]/g, ' ')
    .trim();

// 괄호 속 버전 표기. 원곡 표지 대신 MR·리믹스·노래방 음원 표지를 받지 않으려고 본다.
const VERSION_MARKER =
  /\b(mr|inst\.?|instrumental|karaoke|remix|live|acoustic|sped up|slowed|ver\.?|version|in the style of)\b|반주|노래방|라이브|리믹스|버전/i;

const versionMarkers = (title: string) =>
  [...normalizeInvisible(title).matchAll(/[([{]([^)\]}]*)[)\]}]/g)]
    .map(m => m[1])
    .filter(inner => VERSION_MARKER.test(inner));

/** 트랙 제목·앨범명에 버전 표기가 있는데 곡 제목에는 없으면 다른 음원이다 */
const isOtherVersion = (song: CoverTargetSong, track: DeezerTrack) => {
  if (versionMarkers(song.title).length > 0) return false;
  return versionMarkers(track.title).length > 0 || versionMarkers(track.album.title).length > 0;
};

/**
 * 후보 트랙 중 제목·가수가 모두 맞는 첫 트랙의 표지를 고른다(검색 결과는 인기순이라 정품이 앞에 온다).
 * 맞는 트랙이 없으면 왜 없는지(제목/가수 중 무엇이 어긋났는지)를 돌려줘 드라이런에서 원인별로 센다.
 */
export function pickDeezerCover(song: CoverTargetSong, tracks: DeezerTrack[]): DeezerCoverResult {
  if (tracks.length === 0) return { status: 'no_result' };

  const accepted = acceptedArtistNames(song);
  const sameTitle = tracks.filter(track => titleMatches(song, track));
  if (sameTitle.length === 0) return { status: 'title_mismatch', closest: tracks[0] };

  const titleOk = sameTitle.filter(track => !isOtherVersion(song, track));
  if (titleOk.length === 0) return { status: 'other_version', closest: sameTitle[0] };

  const both = titleOk.filter(track => artistMatches(accepted, track));
  if (both.length === 0) return { status: 'artist_mismatch', closest: titleOk[0] };

  const withCover = both.find(
    track => !isPlaceholderCover(track.album.cover_xl ?? track.album.cover_big),
  );
  if (!withCover) return { status: 'no_cover', track: both[0] };

  return {
    status: 'match',
    track: withCover,
    coverUrl: (withCover.album.cover_xl ?? withCover.album.cover_big) as string,
    albumId: String(withCover.album.id),
  };
}
