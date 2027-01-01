'use client';

import ExpandableSongCard from '@/components/songCard/ExpandableSongCard';
import { useSongCardActions } from '@/components/songCard/SongCardActionsProvider';
import { Song } from '@/types/song';

interface RecentSongCardProps {
  song: Song;
  /** 허브 미리보기는 false — 번호만 보여주고 펼치기는 전체 보기에서 한다. */
  expandable?: boolean;
}

export default function RecentSongCard({ song, expandable = true }: RecentSongCardProps) {
  const { getUserState, toggleToSing, toggleLike, openSave } = useSongCardActions();

  // 간격과 구분선은 인기 차트(ChartRankItem)와 같은 row 모양을 쓴다.
  // 행 아래쪽 테두리로 선을 긋고 마지막 행에서만 지워, 리스트 끝에 선이 떠 있지 않게 한다.
  return (
    <ExpandableSongCard
      variant="row"
      song={song}
      expandable={expandable}
      {...getUserState(song.id)}
      onToggleToSing={toggleToSing}
      onToggleLike={toggleLike}
      onClickSave={openSave}
    />
  );
}
