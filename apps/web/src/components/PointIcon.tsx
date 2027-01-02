import { useId } from 'react';

import { cn } from '@/utils/cn';

/**
 * 숫자 옆에 놓을 때 쓰는 정렬 클래스. 부모는 반드시 `items-baseline`이어야 한다.
 *
 * 왜 items-center가 아닌가: items-center는 글자 "줄 상자"의 가운데에 맞춘다. 그런데 숫자 잉크가 줄 상자
 * 안 어디에 놓이는지는 글꼴마다 다르다(Inter는 가운데보다 위, Windows의 Segoe UI·맑은 고딕은 아래).
 * 한 글꼴에 맞춰 px로 보정하면 다른 글꼴에서 반대로 어긋난다(실제로 Windows에서 숫자가 내려가 보였다).
 *
 * 그래서 글꼴과 무관한 기준선(baseline)에 붙인다. flex에서 SVG의 기준선은 아래 가장자리라
 * items-baseline이면 동전 바닥이 숫자 바닥에 닿는다. 거기서 (동전 높이 - 숫자 높이)/2만큼 내리면
 * 동전 가운데가 숫자 가운데에 온다. 숫자 높이(cap height)는 글꼴이 달라도 글자 크기의 약 0.7배로
 * 거의 같아서(Inter 0.73 · Segoe UI 0.70 · 맑은 고딕 0.72) 0.35em으로 둔다.
 * translate의 %는 동전 자신의 높이, em은 물려받은 글자 크기라 크기가 바뀌어도 그대로 맞는다.
 */
export const POINT_ICON_BASELINE_CLASS = 'translate-y-[calc(50%-0.35em)]';

interface PointIconProps {
  /** 동전 지름(px). 기본값 16은 본문(text-sm~base) 숫자 옆에 놓는 크기다. */
  size?: number;
  className?: string;
}

/**
 * 포인트를 뜻하는 금화. 포인트를 적는 모든 자리(내 정보·투표·홍보·내역·명예의 전당)가 이 하나를 쓴다.
 *
 * 글자("P")가 아니라 path로 그린 SVG라 폰트가 달라도 모양이 같고, 크기를 키워도 흐려지지 않는다.
 * 그라데이션 id는 문서 전체에서 유일해야 한다 — 같은 화면에 동전이 수십 개 놓이므로
 * 고정 id를 쓰면 첫 번째 정의만 참조되고, 그 요소가 숨으면 나머지 동전 색이 빠진다. 그래서 useId로 만든다.
 *
 * 숫자와 함께 쓰는 장식이라 스크린리더에서는 숨긴다. 단위는 숫자 쪽(PointAmount의 sr-only)이 읽어 준다.
 */
export default function PointIcon({ size = 16, className }: PointIconProps) {
  const id = useId();
  const faceId = `${id}-face`;
  const rimId = `${id}-rim`;

  return (
    <svg
      aria-hidden
      width={size}
      height={size}
      viewBox="0 0 24 24"
      className={cn('inline-block shrink-0 drop-shadow-[0_1px_1px_rgb(0_0_0/0.35)]', className)}
    >
      <defs>
        <linearGradient id={rimId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#FDE68A" />
          <stop offset="0.5" stopColor="#F59E0B" />
          <stop offset="1" stopColor="#92400E" />
        </linearGradient>
        <linearGradient id={faceId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#FEF3C7" />
          <stop offset="0.45" stopColor="#FBBF24" />
          <stop offset="1" stopColor="#D97706" />
        </linearGradient>
      </defs>

      {/* 테두리(rim) → 안쪽 면(face) → 각인된 P 순으로 겹친다. */}
      <circle cx="12" cy="12" r="11.5" fill={`url(#${rimId})`} />
      <circle cx="12" cy="12" r="9" fill={`url(#${faceId})`} stroke="#B45309" strokeWidth="0.6" />
      {/* 위쪽 반사광: 평면 원이 아니라 동전처럼 보이게 하는 한 줄 */}
      <path
        d="M5.6 9.2A7 7 0 0 1 12 5"
        fill="none"
        stroke="#FFFBEB"
        strokeOpacity="0.85"
        strokeWidth="1.2"
        strokeLinecap="round"
      />
      <path
        fillRule="evenodd"
        fill="#78350F"
        d="M9 6.8h3.9a3.5 3.5 0 0 1 0 7h-1.5v3.4H9Zm2.4 2.2v2.6h1.4a1.3 1.3 0 0 0 0-2.6Z"
      />
    </svg>
  );
}
