import { cn } from '@/utils/cn';

interface PointIconProps {
  /** 동전 지름(px). 글자 크기는 지름에 비례한다. */
  size: number;
  className?: string;
}

/**
 * 포인트를 뜻하는 금화 "P". 별(우승)과 나란히 놓여도 둘이 구분되도록 원형 동전으로 그린다.
 * 숫자와 함께 쓰는 장식이라 스크린리더에서는 숨기고, 숫자 쪽에 단위를 읽어 준다.
 */
export default function PointIcon({ size, className }: PointIconProps) {
  return (
    <span
      aria-hidden
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-amber-100 via-amber-400 to-amber-700 leading-none font-black text-amber-950 shadow-[inset_0_-1px_0_rgb(0_0_0/0.25),0_1px_2px_rgb(0_0_0/0.45)]',
        className,
      )}
      style={{ width: size, height: size, fontSize: Math.round(size * 0.62) }}
    >
      P
    </span>
  );
}
