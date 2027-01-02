import { useId } from 'react';

import { cn } from '@/utils/cn';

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
