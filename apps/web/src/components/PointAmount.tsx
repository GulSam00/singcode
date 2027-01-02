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
 * 숫자 + 금화 아이콘(단위처럼 숫자 뒤에 붙인다. "1,240P"를 읽는 순서와 같다). 예전에는 자리마다 `{n}P`를 손으로 적어서 표기가 제각각이었다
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
      <span>{label}</span>
      {/* items-center는 글자 줄 상자의 가운데에 맞춘다. 그런데 숫자는 아래로 내려가는 획(descender)이 없어
          잉크가 줄 상자 가운데보다 약 0.07em 위에 있다(text-sm에서 실측 1~1.5px). 그만큼 동전을 올려
          눈에 보이는 숫자 가운데와 맞춘다. em 단위라 글자 크기가 바뀌어도 비율이 유지된다. */}
      <PointIcon size={iconSize} className="-translate-y-[0.07em]" />
      <span className="sr-only">포인트</span>
    </span>
  );
}
