'use client';

import { useState } from 'react';

import { ArtistWin } from '@/types/artistVote';
import { cn } from '@/utils/cn';

import WinDetailDialog, { toFullLabel } from './WinDetailDialog';

/**
 * 낱개로 새길 별의 최대 개수. 넘어가는 만큼은 앞(오래된 쪽)에서 +N으로 접는다.
 * 축구 유니폼이 우승 열 번을 별 하나로 묶는 것과 같은 이유다 — 별이 한 줄을 넘어가기 시작하면
 * 개수를 세는 표식이 아니라 그냥 띠 하나로 읽힌다.
 */
const STAR_LIMIT = 12;

/** 별 좌표계. viewBox 100×100에서 가운데를 살짝 아래로 내려 그림자 자리를 남긴다. */
const CENTER = { x: 50, y: 53 };
const OUTER_RADIUS = 44;
const INNER_RADIUS = 18;
/** 빛이 오는 방향(라디안). 왼쪽 위에서 비춘다. */
const LIGHT_ANGLE = -2.3;

type Point = readonly [number, number];

/** 바깥·안쪽 꼭짓점을 번갈아 10개. 맨 위 꼭짓점에서 시작해 시계 방향으로 돈다. */
const getStarPoints = (outer: number, inner: number): Point[] =>
  Array.from({ length: 10 }, (_, index) => {
    const angle = -Math.PI / 2 + (index * Math.PI) / 5;
    const radius = index % 2 === 0 ? outer : inner;
    return [CENTER.x + radius * Math.cos(angle), CENTER.y + radius * Math.sin(angle)] as const;
  });

const toPolygon = (points: Point[]) =>
  points.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join(' ');

/** '#rrggbb' 두 색 사이를 t(0~1)만큼 섞는다. */
const mixHex = (from: string, to: string, t: number) => {
  const channels = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
  const [a, b] = [channels(from), channels(to)];
  return `#${a
    .map((value, i) =>
      Math.round(value + (b[i] - value) * t)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;
};

const STAR_POINTS = getStarPoints(OUTER_RADIUS, INNER_RADIUS);

/**
 * 별을 가운데에서 꼭짓점으로 10조각 깎은 면. 면이 바라보는 방향과 빛의 각도로 밝기를 정한다.
 * 빛을 받는 면은 밝은 금 → 흰빛, 등진 면은 금 → 짙은 갈색으로 가, 평면 도형이 아니라
 * 훈장에 박힌 금속 별처럼 읽힌다. 모든 별이 같은 모양이라 모듈이 뜰 때 한 번만 계산한다.
 */
const STAR_FACETS = STAR_POINTS.map((point, index) => {
  const next = STAR_POINTS[(index + 1) % STAR_POINTS.length];
  const midX = (point[0] + next[0]) / 2 - CENTER.x;
  const midY = (point[1] + next[1]) / 2 - CENTER.y;
  const lit = Math.cos(Math.atan2(midY, midX) - LIGHT_ANGLE);
  return {
    points: toPolygon([[CENTER.x, CENTER.y], point, next]),
    fill: lit > 0 ? mixHex('#e9b93c', '#fff4c8', lit) : mixHex('#c9951f', '#6e4c0c', -lit),
  };
});

/** 깎인 면 아래에 깔아 가장자리를 어둡게 두르는 한 단계 큰 별 */
const STAR_BASE = toPolygon(getStarPoints(OUTER_RADIUS + 4, INNER_RADIUS + 2));
const STAR_EDGE = toPolygon(STAR_POINTS);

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
      <svg
        width="24"
        height="24"
        viewBox="0 0 100 100"
        aria-hidden
        className="drop-shadow-[0_1px_1.5px_rgb(0_0_0/0.55)]"
      >
        <polygon points={STAR_BASE} fill="#7a5512" />
        {STAR_FACETS.map(facet => (
          <polygon key={facet.points} points={facet.points} fill={facet.fill} />
        ))}
        <polygon
          points={STAR_EDGE}
          fill="none"
          stroke="#fff2c0"
          strokeOpacity="0.5"
          strokeWidth="1"
          strokeLinejoin="round"
        />
      </svg>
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
