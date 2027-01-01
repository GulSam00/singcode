import { cn } from '@/utils/cn';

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

interface FacetedStarProps {
  /** 한 변의 픽셀 크기 */
  size: number;
  className?: string;
}

/**
 * 우승 한 번을 뜻하는 패싯 금별. 결과 화면 포스터(WinStars)와 명예의 전당이 같은 별을 써야
 * "별 = 우승"이라는 약속이 화면을 건너도 유지된다. 모양은 꾸밈이라 스크린리더에서는 숨긴다.
 */
export default function FacetedStar({ size, className }: FacetedStarProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      aria-hidden
      className={cn('shrink-0 drop-shadow-[0_1px_1.5px_rgb(0_0_0/0.55)]', className)}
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
  );
}
