export type SearchType = 'all' | 'title' | 'artist' | 'number';

// TJ는 한 곡에 반주를 여러 버전으로 등록한다. 차트에도 버전별로 따로 오르고
// 검색 결과에도 나란히 나오므로, 무엇이 다른지 알려면 이 뱃지가 필요하다.
//
// 'MV'(뮤직비디오 유무)는 어느 버전을 부를지 고르는 데 도움이 안 되므로 노출하지 않는다.
// '60'은 구형 반주기에서 재생되지 않는다는 뜻이라 실사용에 중요하다.
export const VERSION_BADGES = ['MR', 'LV', '60'] as const;

export const BADGE_LABEL: Record<string, string> = {
  MR: 'MR',
  LV: 'LIVE',
  '60': '60↑',
};

// '60↑'은 TJ 반주기 기종을 가리키는 값이라, 카드에 금영 번호가 함께 있으면
// 금영 기기 얘기로 읽힐 수 있다. 이런 뱃지에만 브랜드를 함께 표시한다.
// MR·LIVE는 녹음물의 성격이라 브랜드와 무관하게 뜻이 통하므로 붙이지 않는다.
export const BRAND_SCOPED_BADGES = ['60'];

export const BADGE_DESCRIPTION: Record<string, string> = {
  MR: '가이드 보컬이 없는 MR 버전',
  LV: '라이브 버전',
  '60': 'TJ 60 이상 반주기에서만 재생되는 곡',
};

/** 화면에 표시할 버전 뱃지만 걸러낸다. */
export function toVisibleBadges(badges: string[] | null | undefined) {
  if (!badges) return [];
  return VERSION_BADGES.filter(badge => badges.includes(badge));
}

export interface Song {
  id: string;
  title: string;
  artist: string;
  title_ko?: string;
  artist_ko?: string;

  num_tj: string;
  num_ky: string;

  // TJ 반주 버전 뱃지. null이면 아직 수집 전, 빈 배열이면 수집했으나 뱃지 없음.
  // 값: 'MV' | 'MR' | 'LV' | '60' (packages/crawling 과 의도적으로 중복 정의)
  badges?: string[] | null;

  // 앨범 표지(없으면 가수 사진) 공개 URL. API 라우트가 song_images에서 만들어 준다. null이면 이미지 없음.
  image_url?: string | null;

  release?: string;
  created_at?: string;
}

export interface ToSingSong {
  order_weight: number;
  songs: Song;
}

// 즐겨찾기 곡과 최근 곡에서 공통으로 사용하는 타입
export interface PersonalSong extends Song {
  user_id: string;
  song_id: string;
  created_at: string;
  isInToSingList: boolean;
}

export interface SaveSong extends Song {
  user_id: string;
  song_id: string;
  folder_id: string;
  created_at: string;
  isInToSingList: boolean;
  folder_name: string;
  updated_at: Date;
}

export interface SaveActivity {
  id: string;
  user_id: string;
  song_id: string;
  folder_id: string;

  created_at: string;
  updated_at: string;
}

export interface SaveSongFolder {
  folder_id: string;
  folder_name: string;
  songList: SaveSong[];
}

export interface SaveSongFolderList {
  id: string;
  user_id: string;
  folder_name: string;
  songItem: SaveActivity[];

  created_at: string;
  updated_at: string;
}

export interface SearchSong extends Song {
  isToSing: boolean;
  isLike: boolean;
  isSave: boolean;
}

export interface AddListModalSong extends Song {
  isInToSingList: boolean;
  id: string;
  song_id: string;
  user_id: string;
}

// 로그인 사용자가 곡을 담아 둔 상태(부를 곡·즐겨찾기·재생목록)를 id 목록으로 받는다.
// 검색 결과(SearchSong)처럼 곡마다 계산해 주지 않는 화면(차트·최신곡·부를 곡)에서 쓴다.
export interface SongUserStateIds {
  toSingIds: string[];
  likeIds: string[];
  saveIds: string[];
}
