import { HALL_OF_FAME_SIZE } from '@/constants/hallOfFame';
import { HallOfFameItem, HallOfFameWinner } from '@/types/artistVote';

export interface HallOfFameSourceRow {
  vote_month: string;
  rank: number;
  artist: string;
  total_votes: number;
  artists: { name_ko: string | null; image_url: string | null } | null;
}

interface Aggregate {
  artist: string;
  artistKo: string | null;
  imageUrl: string | null;
  wins: number;
  totalVotes: number;
  /** 가장 최근에 1위를 한 달. 별·포인트가 모두 같을 때 최근 우승자를 앞에 둔다. */
  lastWinMonth: string;
}

/**
 * 확정된 월간 순위 전체를 아티스트별로 합쳐 명예의 전당 순위를 만든다.
 *
 * 정렬 기준(사용자 결정): ① 우승 횟수(별) ② 누적 포인트 ③ 최근 우승 ④ 이름.
 * ③·④는 같은 값끼리 순서가 요청마다 흔들리지 않게 하려는 안전장치다.
 *
 * 누적 포인트는 monthly_artist_rankings에 남은 값의 합이다. 확정 배치가 달마다 상위 30명만
 * 저장하므로, 어떤 달에 31위 밖이었던 표는 합산에 들어가지 않는다.
 */
export function rankHallOfFame(rows: HallOfFameSourceRow[]): {
  items: HallOfFameItem[];
  winners: HallOfFameWinner[];
} {
  const byArtist = new Map<string, Aggregate>();
  const winners: HallOfFameWinner[] = [];

  for (const row of rows) {
    const artistKo = row.artists?.name_ko ?? null;
    const imageUrl = row.artists?.image_url ?? null;
    const isWin = row.rank === 1;

    const current = byArtist.get(row.artist) ?? {
      artist: row.artist,
      artistKo,
      imageUrl,
      wins: 0,
      totalVotes: 0,
      lastWinMonth: '',
    };
    current.totalVotes += row.total_votes;
    if (isWin) {
      current.wins += 1;
      if (row.vote_month > current.lastWinMonth) current.lastWinMonth = row.vote_month;
      winners.push({ month: row.vote_month, artist: row.artist, artistKo, imageUrl });
    }
    byArtist.set(row.artist, current);
  }

  const items = [...byArtist.values()]
    .sort(
      (a, b) =>
        b.wins - a.wins ||
        b.totalVotes - a.totalVotes ||
        b.lastWinMonth.localeCompare(a.lastWinMonth) ||
        a.artist.localeCompare(b.artist),
    )
    .slice(0, HALL_OF_FAME_SIZE)
    .map((item, index) => ({
      rank: index + 1,
      artist: item.artist,
      artistKo: item.artistKo,
      imageUrl: item.imageUrl,
      wins: item.wins,
      totalVotes: item.totalVotes,
    }));

  winners.sort((a, b) => a.month.localeCompare(b.month));

  return { items, winners };
}
