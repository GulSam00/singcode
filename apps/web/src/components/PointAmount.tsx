import { cn } from '@/utils/cn';

import PointIcon from './PointIcon';

interface PointAmountProps {
  value: number;
  /** 동전 지름(px). 글자 크기에 맞춰 호출부가 고른다. */
  iconSize?: number;
  /** 적립(+)·차감(-)을 부호로 보여줄지. 포인트 내역처럼 방향이 의미인 곳에서 켠다. */
  signed?: boolean;
  className?: string;
}

/**
 * 금화 아이콘 + 숫자. 예전에는 자리마다 `{n}P`를 손으로 적어서 표기가 제각각이었다
 * (천 단위 쉼표가 있는 곳/없는 곳, 아이콘이 있는 곳/없는 곳). 표기 규칙을 여기 한 곳에 둔다.
 *
 * 아이콘은 aria-hidden이라 화면 낭독기에는 "30포인트"처럼 단위를 붙여 읽힌다.
 */
export default function PointAmount({
  value,
  iconSize = 16,
  signed = false,
  className,
}: PointAmountProps) {
  const sign = signed && value > 0 ? '+' : '';
  const label = `${sign}${value.toLocaleString('ko-KR')}`;

  return (
    <span className={cn('inline-flex items-center gap-1 align-middle tabular-nums', className)}>
      <PointIcon size={iconSize} />
      <span>{label}</span>
      <span className="sr-only">포인트</span>
    </span>
  );
}
