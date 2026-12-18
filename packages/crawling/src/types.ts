export interface ArgList {
  url: string;
  artist: string;
  titleIndex: number;
  tjIndex: number;
  kyIndex: number;
}

export interface Song {
  id?: string;
  title: string;
  artist: string;
  num_tj: string | null;
  num_ky: string | null;
  release?: string | null;
  // TJ 반주 버전 뱃지. null이면 아직 수집 전, 빈 배열이면 수집했으나 뱃지 없음.
  badges?: string[] | null;
}

export interface TransSong extends Song {
  isTitleJp: boolean;
  isArtistJp: boolean;
  type?: 'title' | 'artist';
}

export interface LogData<T> {
  success: T[];
  failed: { item: T; error: any }[];
}

// TJ 공식 차트(topAndHot100) 장르 구분값 (DB 저장용, 영어)
// 참고: https://www.tjmedia.com/chart/top100
export enum StrType {
  All = 'all',
  Kpop = 'kpop',
  Pop = 'pop',
  Jpop = 'jpop',
  Ballad = 'ballad',
  Dance = 'dance',
  Trot = 'trot',
  Folk = 'folk',
  Ost = 'ost',
  RockMetal = 'rock_metal',
  RapHiphop = 'rap_hiphop',
  RnbUrban = 'rnb_urban',
}

export const STR_TYPE_LABEL: Record<StrType, string> = {
  [StrType.All]: '종합',
  [StrType.Kpop]: '가요',
  [StrType.Pop]: 'POP',
  [StrType.Jpop]: 'JPOP',
  [StrType.Ballad]: '발라드',
  [StrType.Dance]: '댄스',
  [StrType.Trot]: '트로트',
  [StrType.Folk]: '포크',
  [StrType.Ost]: 'OST',
  [StrType.RockMetal]: '락/메탈',
  [StrType.RapHiphop]: '랩/힙합',
  [StrType.RnbUrban]: 'R&B/어반',
};

// TJ topAndHot100 API가 요구하는 strType 파라미터 값 (숫자 문자열)
export const STR_TYPE_API_PARAM: Record<StrType, string> = {
  [StrType.All]: '',
  [StrType.Kpop]: '1',
  [StrType.Pop]: '2',
  [StrType.Jpop]: '3',
  [StrType.Ballad]: '4',
  [StrType.Dance]: '5',
  [StrType.Trot]: '6',
  [StrType.Folk]: '7',
  [StrType.Ost]: '8',
  [StrType.RockMetal]: '9',
  [StrType.RapHiphop]: '10',
  [StrType.RnbUrban]: '11',
};

export interface TjChartItem {
  rank: string;
  pro: number;
  indexTitle: string;
  indexSong: string;
  word: string;
  com: string;
  mv_yn: string;
  imgthumb_path: string;
  icongubun: string;
}

export interface TjChartApiResponse {
  resultCode: string;
  resultMsg: string;
  resultData: {
    itemsTotalCount: number;
    items: TjChartItem[];
  };
}

export interface TjChartRankingInsert {
  chart_month: string;
  type: StrType;
  rank: number;
  song_id: string;
}

export interface ArtistBackfillSongRow {
  artist: string;
  artist_ko: string | null;
}

/** 사진을 아직 못 채운 아티스트. 이미지 백필의 대상이다. */
export interface ArtistImageTarget {
  name: string;
  name_ko: string | null;
}

export interface ArtistUpsert {
  name: string;
  name_ko: string | null;
}

/** 일본어 번역 후보 곡. title_ko가 비어 있고 제목이나 아티스트에 가나·한자가 섞인 곡이다. */
export interface JpopTranslationTarget {
  id: string;
  title: string;
  artist: string;
  title_ko: string | null;
  artist_ko: string | null;
}

/**
 * 금영 번호 수집 대상 (`get_ky_crawl_targets` RPC 결과).
 * try_count가 null이면 처음 시도하는 곡, 숫자면 invalid_ky_songs에 이미 있는 재시도 곡이다.
 */
export interface KyCrawlTarget {
  id: string;
  title: string;
  artist: string;
  num_tj: string | null;
  try_count: number | null;
}

/** 금영 번호 검증 대상 (`get_ky_verify_targets` RPC 결과). 번호가 있고 아직 검증 목록에 없는 곡. */
export interface KyVerifyTarget {
  id: string;
  title: string;
  artist: string;
  num_ky: string;
}

/**
 * 외부 페이지 조회 결과.
 * error(페이지를 못 받음·타임아웃·차단)와 not_found(페이지는 떴는데 결과가 없음)를 구분해야
 * 일시 장애를 영구 실패로 기록하거나 맞는 번호를 지우는 일을 막을 수 있다.
 */
export type ScrapeError = { status: 'error'; message: string };

/** YouTube @KARAOKEKY 채널 검색 결과 */
export type KyYoutubeSearchResult =
  | { status: 'found'; kyNum: string }
  | { status: 'not_found' }
  | ScrapeError;

/** kysing.kr 번호 검색 + AI 일치 판정 결과 */
export type KyNumberCheckResult =
  | { status: 'match'; foundTitle: string; foundArtist: string }
  | { status: 'mismatch'; foundTitle: string; foundArtist: string }
  | { status: 'not_found' }
  | ScrapeError;

/**
 * 금영 번호 저장 결과.
 * duplicate는 `songs_num_ky_key` unique 위반(23505) — 그 번호를 다른 곡이 이미 가지고 있다는 뜻이라
 * 일시 오류가 아니라 "이 곡의 번호가 아님"으로 봐야 한다.
 */
export type KySaveResult =
  | { status: 'ok' }
  | { status: 'duplicate' }
  | { status: 'error'; message: string };
