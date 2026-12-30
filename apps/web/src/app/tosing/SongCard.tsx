'use client';

import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { ChevronsDown, ChevronsUp, GripVertical, Trash } from 'lucide-react';

import ExpandableSongCard from '@/components/songCard/ExpandableSongCard';
import { useSongCardActions } from '@/components/songCard/SongCardActionsProvider';
import { Button } from '@/components/ui/button';
import { Song } from '@/types/song';

interface SongCardProps {
  song: Song;
  onDelete: () => void;
  onMoveToTop: () => void;
  onMoveToBottom: () => void;
}

export default function SongCard({ song, onDelete, onMoveToTop, onMoveToBottom }: SongCardProps) {
  const { attributes, listeners, setNodeRef, transform, transition } = useSortable({
    id: song.id,
  });
  const { getUserState, toggleLike, openSave } = useSongCardActions();

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  return (
    <div ref={setNodeRef} style={style} className="relative">
      {/* 이 화면의 곡은 이미 부를 곡이므로 부를 곡 토글(onToggleToSing)은 넘기지 않는다 —
          취소는 아래 삭제 버튼이 맡는다. 드래그 핸들(우측 48px)과 겹치지 않게 오른쪽 여백을 둔다. */}
      <ExpandableSongCard
        song={song}
        {...getUserState(song.id)}
        isToSing
        onToggleLike={toggleLike}
        onClickSave={openSave}
        className="pr-12"
        footer={
          <div className="flex w-full space-x-1">
            <Button
              variant="ghost"
              size="icon"
              className="h-13 flex-1 flex-col items-center justify-center"
              aria-label="최상위로 이동"
              onClick={onMoveToTop}
            >
              <ChevronsUp className="h-5 w-5" />
              <span className="text-xs">최상위 순서</span>
            </Button>

            <Button
              variant="ghost"
              size="icon"
              className="h-13 flex-1 flex-col items-center justify-center"
              aria-label="삭제"
              onClick={onDelete}
            >
              <Trash className="text-destructive h-5 w-5" />
              <span className="text-xs">삭제</span>
            </Button>

            <Button
              variant="ghost"
              size="icon"
              className="h-13 flex-1 flex-col items-center justify-center"
              aria-label="최하위로 이동"
              onClick={onMoveToBottom}
            >
              <ChevronsDown className="h-5 w-5" />
              <span className="text-xs">최하위 순서</span>
            </Button>
          </div>
        }
      />

      {/* 드래그 핸들 — 리스너를 여기에만 걸어 카드 본문의 복사·펼치기 클릭과 충돌하지 않는다 */}
      <div
        {...attributes}
        {...listeners}
        className="absolute inset-y-0 right-0 flex w-12 cursor-grab touch-none items-center justify-center active:cursor-grabbing"
        aria-label="드래그하여 순서 변경"
      >
        <GripVertical className="text-muted-foreground h-5 w-5" />
      </div>
    </div>
  );
}
