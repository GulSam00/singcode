'use client';

import { ArrowRight } from 'lucide-react';
import { useState } from 'react';

import useArtistOfMonth from '@/hooks/useArtistOfMonth';
import { CurrentArtistOfMonth } from '@/types/artistVote';
import { cn } from '@/utils/cn';

interface ArtistOfMonthCardProps {
  /**
   * 카드를 눌렀을 때 할 일. 화면마다 목적지가 달라 호출부가 정한다.
   * 검색 화면은 winner.artist(TJ 표기)로 가수 검색을, 투표 화면은 winner.month로 그달 결과로 이동한다.
   */
  onSelect: (winner: CurrentArtistOfMonth) => void;
  /** 버튼이 하는 일을 읽어 줄 문구. 예: "노래 보러 가기", "결과 보기" */
  actionLabel: string;
  /**
   * default: 검색 화면의 큰 카드(128px). compact: 투표 화면 상단의 절반 높이(64px) 띠.
   * 투표 화면에서는 카드가 입구 역할만 하고, 아래 실시간 현황·투표 패널이 주인공이라 작게 둔다.
   */
  size?: 'default' | 'compact';
  className?: string;
}

/** 크기별 클래스. 높이만 줄이면 글자가 넘치므로 글자·여백·버튼·어둡게 누르는 방향을 함께 바꾼다. */
const SIZE_STYLES = {
  default: {
    root: 'h-32 rounded-2xl',
    // 사진 아래쪽에 글자가 얹히므로 아래에서 위로 어둡게 누른다.
    scrim: 'bg-gradient-to-t from-black/75 via-black/25 to-transparent',
    image: 'object-cover',
    body: 'mt-auto p-4',
    label: 'text-xs',
    name: 'text-2xl',
    button: 'size-10',
    icon: 'size-5',
  },
  compact: {
    root: 'h-16 rounded-xl',
    // 띠가 낮아 글자가 세로 가운데·왼쪽에 놓인다. 왼쪽에서 오른쪽으로 눌러 사진은 오른쪽에 살린다.
    scrim: 'bg-gradient-to-r from-black/80 via-black/40 to-black/10',
    // 높이가 절반이라 가운데를 자르면 얼굴이 잘린다. 인물 사진은 위쪽에 얼굴이 있어 위로 맞춘다.
    image: 'object-cover object-[center_30%]',
    body: 'my-auto px-3 py-2',
    label: 'text-[11px] leading-tight',
    name: 'text-lg leading-tight',
    button: 'size-8',
    icon: 'size-4',
  },
} as const;

/**
 * 가장 최근에 확정된 달(보통 지난달)의 1위 카드. 검색 화면(최근 검색어 위)과 투표 화면(상단)이 같이 쓴다.
 * 아티스트 사진을 카드 전체에 깔고 아래를 어둡게 눌러 글자를 얹는다.
 * 두 화면이 같은 쿼리 키를 공유하므로 둘 사이를 오가도 요청은 한 번이다.
 *
 * 사진은 월간 확정 배치가 시상대(1~3위)에만 채우므로 비어 있거나 깨진 주소일 수 있다.
 * 그때는 같은 자리를 그라데이션이 채워, 사진 유무와 관계없이 카드 높이와 글자 대비가 같다.
 */
export default function ArtistOfMonthCard({
  onSelect,
  actionLabel,
  size = 'default',
  className,
}: ArtistOfMonthCardProps) {
  const styles = SIZE_STYLES[size];
  const { winner, label } = useArtistOfMonth();
  // 깨진 사진 주소를 기억해 두고 그라데이션으로 내려온다. 주소가 바뀌면 다시 시도한다.
  const [failedUrl, setFailedUrl] = useState<string | null>(null);

  if (!winner || !label) return null;

  const displayName = winner.artistKo ?? winner.artist;
  const showImage = !!winner.imageUrl && failedUrl !== winner.imageUrl;

  return (
    <button
      type="button"
      onClick={() => onSelect(winner)}
      aria-label={`${label} ${displayName} ${actionLabel}`}
      className={cn(
        'relative flex w-full shrink-0 overflow-hidden text-left text-white shadow-sm transition-transform active:scale-[0.99]',
        styles.root,
        className,
      )}
    >
      {showImage ? (
        // next/image가 아닌 이유: image_url 도메인이 정해져 있지 않고 remotePatterns가 없다(ArtistPortrait와 같다).
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={winner.imageUrl ?? undefined}
          alt=""
          className={cn('absolute inset-0 h-full w-full', styles.image)}
          onError={() => setFailedUrl(winner.imageUrl)}
        />
      ) : (
        <span
          aria-hidden
          className="absolute inset-0 bg-gradient-to-br from-emerald-900 via-emerald-600 to-lime-200"
        />
      )}

      {/* 사진이 밝아도 흰 글자가 읽히도록 글자 쪽을 어둡게 누른다. */}
      <span aria-hidden className={cn('absolute inset-0', styles.scrim)} />

      <span className={cn('relative flex w-full items-center justify-between gap-3', styles.body)}>
        <span className="flex min-w-0 flex-col">
          <span className={cn('font-bold text-amber-300', styles.label)}>{label}</span>
          <span className={cn('truncate font-extrabold', styles.name)}>{displayName}</span>
        </span>
        <span
          className={cn(
            'flex shrink-0 items-center justify-center rounded-full bg-white/95 text-black',
            styles.button,
          )}
        >
          <ArrowRight className={styles.icon} />
        </span>
      </span>
    </button>
  );
}
