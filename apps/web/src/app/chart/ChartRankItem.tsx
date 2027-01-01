'use client';

import ExpandableSongCard from '@/components/songCard/ExpandableSongCard';
import { useSongCardActions } from '@/components/songCard/SongCardActionsProvider';
import { TjChartRankingSong } from '@/types/tjChart';
import { cn } from '@/utils/cn';

const getRankStyle = (rank: number) => {
  switch (rank) {
    case 1:
      return 'bg-amber-500 text-white font-bold';
    case 2:
      return 'bg-gray-300 text-white font-bold';
    case 3:
      return 'bg-amber-700 text-white font-bold';
    default:
      return 'bg-muted text-muted-foreground';
  }
};

interface ChartRankItemProps {
  item: TjChartRankingSong;
  /** 허브 미리보기는 false — 번호만 보여주고 펼치기는 전체 보기에서 한다. */
  expandable?: boolean;
}

// 허브 미리보기와 전체 보기가 같은 행 모양을 쓴다.
export default function ChartRankItem({ item, expandable = true }: ChartRankItemProps) {
  const { getUserState, toggleToSing, toggleLike, openSave } = useSongCardActions();

  return (
    <ExpandableSongCard
      variant="row"
      song={item}
      expandable={expandable}
      {...getUserState(item.id)}
      onToggleToSing={toggleToSing}
      onToggleLike={toggleLike}
      onClickSave={openSave}
      leading={
        <div
          className={cn(
            'flex h-8 w-8 shrink-0 items-center justify-center rounded-full',
            getRankStyle(item.rank),
          )}
        >
          {item.rank}
        </div>
      }
    />
  );
}
