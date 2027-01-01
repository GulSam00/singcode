/** 투표 저장 요청 단위. 서버로 보내는 값은 항상 이 두 개뿐이다. */
export interface ArtistVoteInput {
  artist: string;
  amount: number;
}

export interface MyArtistVote extends ArtistVoteInput {
  /** 아티스트 한국어 표기. 없거나 원어 표기와 같으면 화면에 따로 그리지 않는다. */
  artistKo: string | null;
}

/** 이달의 아티스트로 뽑힌 한 번의 기록. 트로피 하나에 대응한다. */
export interface ArtistWin {
  /** 'YYYY-MM-DD'(매월 1일) */
  month: string;
  totalVotes: number;
}

export interface ArtistRankingItem {
  rank: number;
  artist: string;
  artistKo: string | null;
  /** 아티스트 사진 URL. 없으면 이니셜 액자로 대체한다. */
  artistImage: string | null;
  totalVotes: number;
  topVoterNickname: string | null;
  topVoterAmount: number | null;
  /**
   * 1위 기록(오래된 순). 시상대(1~3위)만 채워진다.
   * 조회 중인 달까지로 잘라 담기므로, 지난 달을 보면 그 시점의 기록만 들어 있다.
   */
  wins: ArtistWin[];
}

export interface ArtistRankingResponse {
  month: string;
  availableMonths: string[];
  items: ArtistRankingItem[];
}

export interface ArtistVoter {
  nickname: string;
  amount: number;
}

export interface CurrentArtistOfMonth {
  /** artists.name(TJ 표기). 곡 카드의 songs.artist와 그대로 비교한다. */
  artist: string;
  /** 한국어 표기. 없거나 원어 표기와 같으면 null로 두고 화면은 artist를 쓴다. */
  artistKo: string | null;
  /** 배경에 깔 아티스트 사진. 확정 배치가 시상대만 채우므로 비어 있을 수 있다. */
  imageUrl: string | null;
  /** 선정된 달. 'YYYY-MM-DD'(매월 1일)로 내려온다. */
  month: string;
}

/** 진행 중인 달 실시간 현황의 한 칸(1~3위). */
export interface ArtistVoteLiveItem {
  rank: number;
  artist: string;
  /** 한국어 표기. 원어 표기와 같을 수 있으므로 화면에서 한 번 더 거른다. */
  artistKo: string | null;
  /** 타일 배경 사진. 하루 한 번 배치가 채우므로 새로 순위에 든 날은 비어 있을 수 있다. */
  imageUrl: string | null;
  totalVotes: number;
}

/** get_artist_vote_live() 응답. 그달 마지막 7일에는 공개 마감 직전 현황에서 멈춘다. */
export interface ArtistVoteLive {
  /** 'YYYY-MM-DD'(매월 1일) */
  month: string;
  /** 공개 마감 시각(ISO). 이 시각부터 isFrozen이 true다. */
  cutoffAt: string;
  isFrozen: boolean;
  /** 현황이 마지막으로 계산된 시각(ISO). 아직 표가 한 번도 없으면 null. */
  capturedAt: string | null;
  totalVotes: number;
  voterCount: number;
  items: ArtistVoteLiveItem[];
}

/** 명예의 전당 순위 한 줄. 우승 횟수(별)가 먼저, 같으면 누적 포인트로 줄 세운다. */
export interface HallOfFameItem {
  rank: number;
  artist: string;
  artistKo: string | null;
  imageUrl: string | null;
  /** 월간 1위 횟수 */
  wins: number;
  /** 확정된 달마다 저장된 득표(total_votes)의 합 */
  totalVotes: number;
}

/** 연간 달력 한 칸. 확정된 달의 1위. */
export interface HallOfFameWinner {
  /** 'YYYY-MM-DD'(매월 1일) */
  month: string;
  artist: string;
  artistKo: string | null;
  imageUrl: string | null;
}

export interface HallOfFameResponse {
  items: HallOfFameItem[];
  /** 오래된 달부터 */
  winners: HallOfFameWinner[];
}
