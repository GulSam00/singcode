import { StrType } from '../types';
import type { TjChartItem } from '../types';
import { normalizeInvisible } from '../utils/normalizeInvisible';

/** 한 장에 담는 순위 수. 1~10위를 한 장에 넣는다. */
export const CHART_TOP_N = 10;

/**
 * 기본 장르(이 순서가 캐러셀 장 순서). 종합과 가요는 상위 10곡이 같아(2026-12 실측 1~10위 완전 일치) 가요는 뺐다.
 * 락/메탈·랩/힙합은 2026-12-30 사용자 요청으로 더했다(12/20~26 기준 락/메탈은 종합과 4곡·JPOP과 1곡, 랩/힙합은 어느 장르와도 0곡 겹침).
 * 바꾸려면 IG_CHART_GENRES=all,ballad,jpop,pop 처럼 StrType 값을 쉼표로 준다.
 */
export const DEFAULT_CHART_GENRES: readonly StrType[] = [
  StrType.All,
  StrType.Ballad,
  StrType.Jpop,
  StrType.Pop,
  StrType.RockMetal,
  StrType.RapHiphop,
];

/** songs 표에서 읽어 오는 값. 일본곡 한국어 표기와 금영 번호는 차트 API에 없어 DB에서 붙인다. */
export interface ChartDbSong {
  id: string;
  title: string;
  artist: string;
  title_ko: string | null;
  artist_ko: string | null;
  num_tj: string | null;
  num_ky: string | null;
}

/** 이미지 한 줄에 그리는 곡. */
export interface ChartSong {
  rank: number;
  /** songs.id. songs에 없는 곡(차트 크롤링 전 신곡 등)은 null */
  songId: string | null;
  title: string;
  artist: string;
  title_ko: string | null;
  artist_ko: string | null;
  num_tj: string;
  num_ky: string | null;
  /** TJ 차트가 주는 표지 주소(360px). 없으면 null */
  coverUrl: string | null;
}

/**
 * 차트 API의 표지는 `_thumb`(72px)로 온다. 접미사를 빼면 360px 원본이다.
 * 이미지가 없는 곡도 주소는 오고, 그 주소는 HTML을 돌려준다 — 받는 쪽에서 content-type을 확인한다.
 */
export const toFullCoverUrl = (thumbPath: string | null | undefined): string | null => {
  const path = thumbPath?.trim();
  if (!path) return null;
  return path.replace(/_thumb(\.[a-z]+)$/i, '$1');
};

/**
 * 차트 순위에 DB 곡 정보를 붙인다. 제목·가수는 DB 값을 우선한다 — 한국어 표기가 DB 원문을 기준으로 번역돼 있어서다.
 * DB에 없는 곡은 차트 API 값(앞뒤 U+200B 같은 보이지 않는 문자를 지운 값)으로 그리고, 금영 번호는 비워 둔다("-"로 표시).
 */
export function buildChartSongs(
  items: readonly TjChartItem[],
  dbByNumTj: ReadonlyMap<string, ChartDbSong>,
  topN = CHART_TOP_N,
): ChartSong[] {
  return [...items]
    .map(item => ({ item, rank: Number(item.rank) }))
    .filter(({ rank }) => Number.isInteger(rank) && rank >= 1 && rank <= topN)
    .sort((a, b) => a.rank - b.rank)
    .map(({ item, rank }) => {
      const numTj = String(item.pro);
      const db = dbByNumTj.get(numTj);
      return {
        rank,
        songId: db?.id ?? null,
        title: db?.title ?? normalizeInvisible(item.indexTitle),
        artist: db?.artist ?? normalizeInvisible(item.indexSong),
        title_ko: db?.title_ko ?? null,
        artist_ko: db?.artist_ko ?? null,
        num_tj: numTj,
        num_ky: db?.num_ky?.trim() || null,
        coverUrl: toFullCoverUrl(item.imgthumb_path),
      };
    });
}

/** IG_CHART_GENRES를 읽는다. 모르는 값은 버리고, 순서와 중복 제거는 입력 순서를 따른다. 비면 기본 장르. */
export function parseChartGenres(raw: string | undefined): StrType[] {
  const known = new Set<string>(Object.values(StrType));
  const parsed = (raw ?? '')
    .split(',')
    .map(value => value.trim())
    .filter((value): value is StrType => known.has(value));
  const unique = [...new Set(parsed)];
  return unique.length > 0 ? unique : [...DEFAULT_CHART_GENRES];
}
