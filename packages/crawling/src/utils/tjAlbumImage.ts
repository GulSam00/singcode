/**
 * TJ 신곡 API(`newSongOfMonth`) 항목의 `thumbnailImg`를 곡 이미지 후보로 분류한다.
 *
 * URL의 폴더가 이미지 종류를 말한다(2026-12 실측, 직접 열어 확인).
 * - `SONG_MATCH/071868_thumb.jpg` — 곡 앨범 표지. 파일명이 6자리 TJ 번호다.
 * - `ALBUM/A008327_thumb.jpg`     — 앨범 표지. TJ 앨범 ID.
 * - `SINGER/B986_thumb.jpg`       — 가수 사진. 표지가 없을 때 대신 쓴다.
 * - `GENRE/genre_0108_08_thumb.jpg` — 여러 곡이 함께 쓰는 장르 기본 그림. 표지가 아니므로 버린다.
 *
 * `_thumb`는 72px이고 빼면 360px이라 큰 쪽을 저장한다.
 * 오래된 몇 장은 확장자가 대문자(`.JPG`)다(2014년 이후 32,521곡 중 7곡). 받아 온 그대로 둔다.
 * 주의: TJ는 없는 파일에도 HTTP 200 + HTML을 돌려준다. 그래서 번호로 URL을 지어내지 않고
 * 응답에 실린 URL만 믿는다. 실제로 내려받는 쪽은 content-type이 image/*인지 확인해야 한다.
 */

export type SongImageKind = 'album' | 'artist';

/** image_assets.source 값 중 TJ 출처 */
export type TjImageSource = 'tj_song' | 'tj_album' | 'tj_singer';

/**
 * image_assets.source 전체. caa = Cover Art Archive의 release-group 표지(source_key는 release-group MBID).
 * 늘릴 때 apps/web의 스키마 SQL check 제약도 함께 바꾼다(song-cover-search-schema.sql).
 */
export type SongImageSource = TjImageSource | 'deezer' | 'caa';

export interface TjImageCandidate {
  kind: SongImageKind;
  source: TjImageSource;
  /** 출처 안에서의 식별자 (071868, A008327, B986) */
  sourceKey: string;
  /** 360px 원본 URL */
  url: string;
}

const TJ_IMAGE_PATTERN =
  /^https:\/\/www\.tjmedia\.com\/SONG_ALBUMIMG\/(SONG_MATCH|ALBUM|SINGER|GENRE)\/([A-Za-z0-9_]+?)(?:_thumb)?\.(jpg|JPG)$/;

const FOLDER_MAP: Record<string, { kind: SongImageKind; source: TjImageSource } | null> = {
  SONG_MATCH: { kind: 'album', source: 'tj_song' },
  ALBUM: { kind: 'album', source: 'tj_album' },
  SINGER: { kind: 'artist', source: 'tj_singer' },
  GENRE: null,
};

/**
 * 쓸 수 있는 이미지면 후보를, 장르 기본 그림·빈 값·모르는 형식이면 null을 돌려준다.
 * 모르는 형식을 null로 두는 이유: TJ가 경로를 바꿨을 때 엉뚱한 URL을 표지로 저장하지 않기 위해서다.
 * 형식이 바뀐 건 드라이런 집계의 `unknown` 수로 드러난다.
 */
export function classifyTjThumbnail(raw: string | undefined | null): TjImageCandidate | null {
  const url = raw?.trim();
  if (!url) return null;

  const match = TJ_IMAGE_PATTERN.exec(url);
  if (!match) return null;

  const [, folder, sourceKey, extension] = match;
  const mapped = FOLDER_MAP[folder];
  if (!mapped) return null;

  return {
    ...mapped,
    sourceKey,
    url: `https://www.tjmedia.com/SONG_ALBUMIMG/${folder}/${sourceKey}.${extension}`,
  };
}

export type TjThumbnailCategory = TjImageSource | 'genre' | 'empty' | 'unknown';

/** 드라이런 집계용: 후보가 아닌 경우도 왜 아닌지 구분한다. */
export function categorizeTjThumbnail(raw: string | undefined | null): TjThumbnailCategory {
  const url = raw?.trim();
  if (!url) return 'empty';
  const candidate = classifyTjThumbnail(url);
  if (candidate) return candidate.source;
  return TJ_IMAGE_PATTERN.exec(url)?.[1] === 'GENRE' ? 'genre' : 'unknown';
}
