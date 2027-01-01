'use client';

import { useState } from 'react';

import { ArtistWin } from '@/types/artistVote';
import { cn } from '@/utils/cn';

import FacetedStar from './FacetedStar';
import WinDetailDialog, { toFullLabel } from './WinDetailDialog';

/**
 * 낱개로 새길 별의 최대 개수. 넘어가는 만큼은 앞(오래된 쪽)에서 +N으로 접는다.
 * 축구 유니폼이 우승 열 번을 별 하나로 묶는 것과 같은 이유다 — 별이 한 줄을 넘어가기 시작하면
 * 개수를 세는 표식이 아니라 그냥 띠 하나로 읽힌다.
 */
const STAR_LIMIT = 12;

interface StarProps {
  win: ArtistWin;
  onClick: () => void;
}

/**
 * 별 하나 = 우승 한 번.
 *
 * 이모지(⭐) 대신 SVG인 이유는 트로피와 같다 — 폰트마다 모양과 색이 제각각이라
 * 카드에 새긴 표식이 아니라 본문에 끼어든 글자로 보인다.
 * 어두운 금 바닥 별과 그림자를 까는 건 포스터 사진이 밝든 어둡든 별의 윤곽이 살아남게 하기 위함이다.
 */
function Star({ win, onClick }: StarProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="shrink-0 transition-transform hover:scale-115"
      aria-label={`${toFullLabel(win.month)} 우승 상세 보기`}
      title={toFullLabel(win.month)}
    >
      <FacetedStar size={24} />
    </button>
  );
}

interface WinStarsProps {
  artist: string;
  wins: ArtistWin[];
  /** 기본은 가운데 정렬. 포스터처럼 모서리에 붙일 때 정렬을 바꾼다. */
  className?: string;
}

/**
 * 역대 우승을 카드 위쪽에 별로 새긴다. 프로 스포츠가 엠블럼 위에 우승 별을 다는 방식이다.
 *
 * 별 한 줄은 "몇 번"만 남기고 "언제"는 감춘다 — 그건 별을 눌러 다이얼로그로 본다.
 * 카드 한 장에 세로 공간을 거의 쓰지 않으면서 통산 우승을 한눈에 보여주는 게 목적이라,
 * 우승마다 년·월을 지면에 적는 표현으로 되돌리면 이 장점이 사라진다.
 */
export default function WinStars({ artist, wins, className }: WinStarsProps) {
  const [selected, setSelected] = useState<ArtistWin | null>(null);

  if (wins.length === 0) return null;

  // 오래된 순으로 들어오므로 뒤에서 자른다 — 접히는 건 언제나 옛 기록이고, 최근 우승은 남는다.
  const shown = wins.slice(-STAR_LIMIT);
  const folded = wins.length - shown.length;

  return (
    <div className={cn('flex w-full items-center justify-center gap-1', className)}>
      {folded > 0 && (
        <span className="mr-0.5 text-[11px] font-bold text-amber-700 tabular-nums dark:text-amber-500">
          +{folded}
        </span>
      )}

      {shown.map(win => (
        <Star key={win.month} win={win} onClick={() => setSelected(win)} />
      ))}

      <WinDetailDialog
        artist={artist}
        wins={wins}
        selected={selected}
        onClose={() => setSelected(null)}
      />
    </div>
  );
}
