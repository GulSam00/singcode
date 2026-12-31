'use client';

import { useEffect, useState } from 'react';

import { cn } from '@/utils/cn';
import { getCurrentMonthFirstDayKST } from '@/utils/kst';

const DAY_MS = 24 * 60 * 60 * 1000;
const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

/** 숫자가 굴러 내려오는 시간. 길면 버튼을 누르려던 사람을 붙잡아 두게 된다. */
const ROLL_DURATION_MS = 900;
/** 굴러 내려오기 시작하는 숫자. 실제 남은 날보다 이만큼 위에서 출발한다. */
const ROLL_START_OFFSET = 20;

/**
 * 투표 마감(다음 달 1일 0시 KST)까지 남은 날. 그달 말일이 0(D-DAY)이다.
 * 1월 1일이면 30, 1월 31일이면 0.
 */
const getDaysLeft = (now: number) => {
  const [year, month] = getCurrentMonthFirstDayKST().split('-').map(Number);
  // Date.UTC의 month는 0부터라 `month`가 곧 다음 달이다. 12월이면 다음 해 1월로 넘어간다.
  const closeAt = Date.UTC(year, month, 1) - KST_OFFSET_MS;
  return Math.max(Math.floor((closeAt - now) / DAY_MS), 0);
};

const formatDday = (days: number) => (days === 0 ? 'D-DAY' : `D-${String(days).padStart(2, '0')}`);

/** 끝으로 갈수록 느려진다. 마지막 몇 칸이 또박또박 보여야 "남은 날"이 읽힌다. */
const easeOutCubic = (t: number) => 1 - (1 - t) ** 3;

interface VoteDdayCounterProps {
  className?: string;
}

/**
 * 투표 버튼 위의 마감 카운트다운. 화면에 들어올 때마다 위에서 굴러 내려와 실제 날짜에 멈춘다.
 * 남은 날은 화면을 연 시점 기준이면 충분해 따로 갱신하지 않는다.
 */
export default function VoteDdayCounter({ className }: VoteDdayCounterProps) {
  // 렌더 중 Date.now()를 직접 부르면 순수성 규칙에 걸린다. 처음 한 번만 읽는다.
  const [target] = useState(() => getDaysLeft(Date.now()));
  const [shown, setShown] = useState(target);
  const [isRolling, setIsRolling] = useState(false);

  useEffect(() => {
    // 움직임 줄이기를 켠 사람에게는 굴리지 않고 바로 보여준다.
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    const from = Math.min(target + ROLL_START_OFFSET, 99);
    let frame = 0;
    let startedAt: number | null = null;

    const tick = (time: number) => {
      startedAt ??= time;
      const progress = Math.min((time - startedAt) / ROLL_DURATION_MS, 1);
      setShown(Math.round(from - (from - target) * easeOutCubic(progress)));
      if (progress < 1) {
        frame = requestAnimationFrame(tick);
      } else {
        setIsRolling(false);
      }
    };

    setIsRolling(true);
    frame = requestAnimationFrame(tick);
    // 굴러가는 중에 탭을 옮기면 언마운트된 컴포넌트에 setState가 쌓이지 않게 끊는다.
    return () => cancelAnimationFrame(frame);
  }, [target]);

  return (
    <div
      className={cn('flex items-baseline justify-center gap-2', className)}
      // 스크린리더에는 굴러가는 중간값 대신 최종값만 한 번 읽힌다.
      aria-label={`투표 마감까지 ${formatDday(target)}`}
      role="timer"
    >
      <span aria-hidden className="text-muted-foreground text-xs font-bold">
        투표 마감까지
      </span>
      <span
        aria-hidden
        className={cn(
          'text-2xl leading-none font-black tabular-nums transition-[color,transform] duration-300',
          isRolling ? 'text-muted-foreground scale-95' : 'scale-100 text-amber-500',
        )}
      >
        {formatDday(shown)}
      </span>
    </div>
  );
}
