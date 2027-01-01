import {
  Flag,
  ListPlus,
  ListRestart,
  LucideIcon,
  Megaphone,
  MinusCircle,
  PlusCircle,
  Star,
} from 'lucide-react';

import { cn } from '@/utils/cn';

interface SongActionButtonsProps {
  isToSing: boolean;
  isLike: boolean;
  isSave: boolean;

  /**
   * 없으면 부를 곡 버튼을 숨긴다. 부를 곡 화면의 카드는 이미 부를 곡이라
   * "부를곡 취소"가 카드의 삭제 버튼과 같은 일을 하게 되므로 이 버튼을 빼고 삭제만 남긴다.
   */
  onToggleToSing?: () => void;
  onToggleLike: () => void;
  onClickSave: () => void;
  onClickPromotion: () => void;
  onClickReport: () => void;
}

interface SegmentItem {
  key: string;
  icon: LucideIcon;
  label: string;
  ariaLabel: string;
  isActive: boolean;
  /** 켜졌을 때의 색. 즐겨찾기만 별 색(노랑)이고 나머지는 브랜드 네온 초록이다. */
  activeClassName: string;
  /** 켜졌을 때 아이콘 내부를 채울지(별). */
  fillWhenActive?: boolean;
  onClick: () => void;
  tour: string;
}

// 네온 초록(accent)은 밝은 배경에서 글자로 쓰면 대비가 낮아, 라이트 모드에서는 한 단계 진한 초록을 쓴다.
const ACCENT_ACTIVE = 'text-green-600 bg-green-500/10 dark:text-accent dark:bg-accent/10';
const LIKE_ACTIVE = 'text-yellow-500';

/**
 * 곡 카드를 펼쳤을 때 나오는 기능 영역.
 *
 * 자주 쓰는 기능(부를곡·즐겨찾기·재생목록)은 테두리로 묶은 세그먼트 바 한 덩어리로 보여줘
 * 어디까지가 펼친 영역인지 경계를 분명히 하고, 드물게 쓰는 홍보·수정 요청은 아래 작은 글자로 내린다.
 */
export default function SongActionButtons({
  isToSing,
  isLike,
  isSave,

  onToggleToSing,
  onToggleLike,
  onClickSave,
  onClickPromotion,
  onClickReport,
}: SongActionButtonsProps) {
  // 부를 곡 화면에서는 부를곡 칸이 빠져 두 칸이 된다. 칸 너비는 flex-1이라 자동으로 나눠진다.
  const segments: SegmentItem[] = [
    ...(onToggleToSing
      ? [
          {
            key: 'tosing',
            icon: isToSing ? MinusCircle : PlusCircle,
            label: isToSing ? '부를곡 취소' : '부를곡 추가',
            ariaLabel: isToSing ? '내 노래 목록에서 제거' : '내 노래 목록에 추가',
            isActive: isToSing,
            activeClassName: ACCENT_ACTIVE,
            onClick: onToggleToSing,
            tour: 'card-tosing-button',
          },
        ]
      : []),
    {
      key: 'like',
      icon: Star,
      label: isLike ? '즐겨찾기 취소' : '즐겨찾기',
      ariaLabel: isLike ? '즐겨찾기 취소' : '즐겨찾기',
      isActive: isLike,
      activeClassName: LIKE_ACTIVE,
      fillWhenActive: true,
      onClick: onToggleLike,
      tour: 'card-like-button',
    },
    {
      key: 'save',
      icon: isSave ? ListRestart : ListPlus,
      label: isSave ? '재생목록 수정' : '재생목록 추가',
      ariaLabel: isSave ? '재생목록 수정' : '재생목록에 추가',
      isActive: isSave,
      activeClassName: ACCENT_ACTIVE,
      onClick: onClickSave,
      tour: 'card-save-button',
    },
  ];

  return (
    <div className="flex flex-col gap-2 pt-2">
      <div className="bg-card flex w-full divide-x overflow-hidden rounded-xl border">
        {segments.map(
          ({
            key,
            icon: Icon,
            label,
            ariaLabel,
            isActive,
            activeClassName,
            fillWhenActive,
            onClick,
            tour,
          }) => (
            <button
              key={key}
              type="button"
              className={cn(
                'hover:bg-muted/60 active:bg-muted focus-visible:ring-ring flex h-14 flex-1 flex-col items-center justify-center gap-1 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-inset',
                isActive && activeClassName,
              )}
              aria-label={ariaLabel}
              aria-pressed={isActive}
              onClick={onClick}
              data-tour={tour}
            >
              <Icon className={cn('h-5 w-5', isActive && fillWhenActive && 'fill-current')} />
              <span className="text-xs">{label}</span>
            </button>
          ),
        )}
      </div>

      {/* 보조 기능 — 자주 쓰지 않아 세그먼트 바보다 한 단계 약하게 보여준다 */}
      <div className="flex justify-center gap-2">
        <button
          type="button"
          className="text-muted-foreground hover:text-foreground focus-visible:ring-ring flex h-9 items-center gap-1.5 rounded-md px-3 text-xs transition-colors outline-none focus-visible:ring-2"
          aria-label="홍보하기"
          onClick={onClickPromotion}
          data-tour="card-promotion-button"
        >
          <Megaphone className="h-3.5 w-3.5" />
          홍보하기
        </button>
        <button
          type="button"
          className="text-muted-foreground hover:text-foreground focus-visible:ring-ring flex h-9 items-center gap-1.5 rounded-md px-3 text-xs transition-colors outline-none focus-visible:ring-2"
          aria-label="수정 요청"
          onClick={onClickReport}
          data-tour="card-report-button"
        >
          <Flag className="h-3.5 w-3.5" />
          수정 요청
        </button>
      </div>
    </div>
  );
}
