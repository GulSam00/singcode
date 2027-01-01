import { HallOfFameWinner } from '@/types/artistVote';

/** 한국어 표기가 있고 원어와 다르면 한국어로 보여준다. */
export const toDisplayName = ({ artist, artistKo }: { artist: string; artistKo: string | null }) =>
  artistKo && artistKo !== artist ? artistKo : artist;

/** 기록이 있는 해를 오래된 순으로 */
export const getWinnerYears = (winners: HallOfFameWinner[]) =>
  [...new Set(winners.map(winner => Number(winner.month.slice(0, 4))))].sort((a, b) => a - b);
