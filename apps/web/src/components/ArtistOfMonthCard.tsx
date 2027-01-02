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
  className?: string;
}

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
  className,
}: ArtistOfMonthCardProps) {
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
        'relative flex h-32 w-full shrink-0 overflow-hidden rounded-2xl text-left text-white shadow-sm transition-transform active:scale-[0.99]',
        className,
      )}
    >
      {showImage ? (
        // next/image가 아닌 이유: image_url 도메인이 정해져 있지 않고 remotePatterns가 없다(ArtistPortrait와 같다).
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={winner.imageUrl ?? undefined}
          alt=""
          className="absolute inset-0 h-full w-full object-cover"
          onError={() => setFailedUrl(winner.imageUrl)}
        />
      ) : (
        <span
          aria-hidden
          className="absolute inset-0 bg-gradient-to-br from-emerald-900 via-emerald-600 to-lime-200"
        />
      )}

      {/* 사진이 밝아도 흰 글자가 읽히도록 아래쪽만 어둡게 누른다. */}
      <span
        aria-hidden
        className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/25 to-transparent"
      />

      <span className="relative mt-auto flex w-full items-center justify-between gap-3 p-4">
        <span className="flex min-w-0 flex-col">
          <span className="text-xs font-bold text-amber-300">{label}</span>
          <span className="truncate text-2xl font-extrabold">{displayName}</span>
        </span>
        <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-white/95 text-black">
          <ArrowRight className="size-5" />
        </span>
      </span>
    </button>
  );
}
