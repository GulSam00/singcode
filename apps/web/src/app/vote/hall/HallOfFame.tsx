'use client';

import { ArrowLeft, ChevronLeft, ChevronRight, TriangleAlert } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';

import PointIcon, { POINT_ICON_BASELINE_CLASS } from '@/components/PointIcon';
import StaticLoading from '@/components/StaticLoading';
import { Button } from '@/components/ui/button';
import { HALL_OF_FAME_SIZE } from '@/constants/hallOfFame';
import { useArtistHallOfFameQuery } from '@/queries/artistVoteQuery';
import { HallOfFameItem, HallOfFameWinner } from '@/types/artistVote';
import { cn } from '@/utils/cn';

import FacetedStar from '../FacetedStar';

import { getWinnerYears, toDisplayName } from './hallOfFame';

/**
 * 순위 타일 색. 2위 은·3위 동은 금속 그라데이션, 4위부터는 차분한 회색 타일.
 * 1위는 큰 카드가 따로 있어 여기 없다.
 */
const RANK_TILE: Record<number, string> = {
  2: 'bg-gradient-to-br from-slate-100 via-slate-300 to-slate-500 text-slate-900',
  3: 'bg-gradient-to-br from-orange-200 via-orange-400 to-orange-800 text-orange-950',
};
const DEFAULT_RANK_TILE = 'bg-muted text-muted-foreground';

interface ArtistPhotoProps {
  name: string;
  imageUrl: string | null;
  className?: string;
  /** 사진이 없을 때 이니셜 글자 크기 */
  fallbackClassName?: string;
}

/**
 * 정사각형 사진. 가수 사진(Deezer)이 정사각형이라 object-cover여도 잘리는 곳이 없다.
 * 사진이 아직 없거나 깨지면 이니셜로 대신한다(배치가 다음 날 채운다).
 */
function ArtistPhoto({ name, imageUrl, className, fallbackClassName }: ArtistPhotoProps) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const showImage = !!imageUrl && failedUrl !== imageUrl;

  return (
    <span className={cn('relative block aspect-square overflow-hidden', className)}>
      {showImage ? (
        // next/image가 아닌 이유: image_url 도메인이 정해져 있지 않고 remotePatterns가 없다(ArtistPortrait와 같다).
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={imageUrl}
          alt={name}
          className="h-full w-full object-cover"
          onError={() => setFailedUrl(imageUrl)}
        />
      ) : (
        <span
          aria-hidden
          className={cn(
            'bg-muted text-muted-foreground/60 flex h-full w-full items-center justify-center font-black',
            fallbackClassName,
          )}
        >
          {name.slice(0, 1)}
        </span>
      )}
    </span>
  );
}

/**
 * 별·포인트 칸의 폭. 1위 카드와 아래 순위 줄이 같은 폭을 써야 숫자가 세로로 한 줄에 선다.
 * 칸을 내용에 맞게 좁게 잡아 별과 포인트가 붙어 보이게 한다. 포인트는 두 자리 기준이고,
 * 더 길어지면 min-w라 칸이 늘어난다(그때는 그 줄만 살짝 어긋난다).
 */
const STAT_ICON_SIZE = 15;
const WINS_COLUMN = 'w-8';
const POINTS_COLUMN = 'min-w-11';

/**
 * 줄 안쪽 좌우 여백. 1위 카드는 1px 테두리 안에 p-3이 들어가 내용이 13px 안쪽에서 시작한다.
 * 목록 줄도 같은 13px을 써야 1위의 별·포인트가 아래 줄과 같은 세로선에 맞는다.
 */
const ROW_PADDING_X = 'px-[13px]';

interface StatProps {
  wins: number;
  totalVotes: number;
}

/** "★ 2  70 P" — 별과 포인트를 숫자 하나씩으로 적는다. 개수만큼 별을 늘어놓지 않는다. */
function Stat({ wins, totalVotes }: StatProps) {
  return (
    <span className="flex shrink-0 items-center gap-1.5 text-sm font-black tabular-nums">
      <span className={cn('flex items-center gap-1', WINS_COLUMN)} aria-label={`우승 ${wins}회`}>
        <FacetedStar size={STAT_ICON_SIZE + 4} />
        <span>{wins}</span>
      </span>
      <span
        className={cn('flex items-baseline justify-end gap-1', POINTS_COLUMN)}
        aria-label={`누적 ${totalVotes}포인트`}
      >
        <span>{totalVotes}</span>
        {/* 동전은 숫자 기준선에 맞춘다(POINT_ICON_BASELINE_CLASS 설명 참고). */}
        <PointIcon size={STAT_ICON_SIZE} className={POINT_ICON_BASELINE_CLASS} />
      </span>
    </span>
  );
}

interface NameBlockProps {
  item: HallOfFameItem;
  /** 1위 카드는 이름을 한 단계 크게 쓴다. */
  isLarge?: boolean;
}

/**
 * 한국어 표기 + 원어. 일본 가수처럼 한국어 표기가 따로 있으면(예: 요루시카 / ヨルシカ)
 * 둘째 줄에 원어를 적는다. 노래방 검색은 원어로 하는 경우가 많아 같이 보여야 찾기 쉽다.
 */
function NameBlock({ item, isLarge = false }: NameBlockProps) {
  const name = toDisplayName(item);
  const original = name !== item.artist ? item.artist : null;
  return (
    <span className="flex min-w-0 flex-1 flex-col">
      <span className={cn('truncate', isLarge ? 'text-xl font-black' : 'font-bold')}>{name}</span>
      {original && <span className="text-muted-foreground truncate text-xs">{original}</span>}
    </span>
  );
}

/** 1위 — 사진과 함께 크게. 순위 숫자 대신 금빛 카드와 사진 크기로 1위임을 드러낸다. */
function ChampionCard({ item }: { item: HallOfFameItem }) {
  return (
    // 이름·별·포인트는 사진 아래쪽 선에 맞춘다(가운데 정렬보다 포스터처럼 읽힌다).
    <div className="flex items-end gap-3 rounded-2xl border border-amber-500/40 bg-gradient-to-br from-amber-400/20 to-amber-400/0 p-3">
      <ArtistPhoto
        name={item.artist}
        imageUrl={item.imageUrl}
        className="w-24 shrink-0 rounded-xl shadow-[0_0_0_3px_var(--color-amber-400),0_0_24px_rgb(251_191_36/0.35)]"
        fallbackClassName="text-5xl"
      />
      <NameBlock item={item} isLarge />
      <span className="pb-1">
        <Stat wins={item.wins} totalVotes={item.totalVotes} />
      </span>
    </div>
  );
}

/** 2위부터 한 줄. 비어 있는 자리는 "—"로 남겨 마지막 순위까지의 틀을 유지한다. */
function RankRow({ rank, item }: { rank: number; item: HallOfFameItem | undefined }) {
  return (
    // 원어 둘째 줄이 있는 줄과 없는 줄의 높이가 같아야 목록이 고르게 보인다.
    <li
      className={cn(
        'flex min-h-13 items-center gap-3 border-b py-1.5 last:border-0',
        ROW_PADDING_X,
      )}
    >
      {/* 둥근 사각 타일: 줄마다 같은 크기라 순위 칸이 세로로 가지런히 선다. */}
      <span
        className={cn(
          'flex size-8 shrink-0 items-center justify-center rounded-lg text-base font-black tabular-nums',
          RANK_TILE[rank] ?? DEFAULT_RANK_TILE,
          !item && 'opacity-40',
        )}
      >
        {rank}
      </span>
      {item ? (
        <>
          <NameBlock item={item} />
          <Stat wins={item.wins} totalVotes={item.totalVotes} />
        </>
      ) : (
        <span className="text-muted-foreground/40 flex-1">—</span>
      )}
    </li>
  );
}

interface YearCalendarProps {
  winners: HallOfFameWinner[];
}

/** 한 해 12칸(가로 4 × 세로 3). 확정된 달은 1위 사진으로 채우고, 아직 없는 달은 빈칸으로 둔다. */
function YearCalendar({ winners }: YearCalendarProps) {
  const years = getWinnerYears(winners);
  // 처음엔 가장 최근 기록이 있는 해. 기록이 전혀 없으면 올해 칸을 빈 채로 보여준다.
  const [year, setYear] = useState(() => years.at(-1) ?? new Date().getFullYear());
  const index = years.indexOf(year);

  const byMonth = new Map(
    winners
      .filter(winner => Number(winner.month.slice(0, 4)) === year)
      .map(winner => [Number(winner.month.slice(5, 7)), winner]),
  );

  return (
    <section aria-label={`${year}년 이달의 아티스트`} className="flex flex-col gap-2">
      <div className="text-muted-foreground flex items-center justify-between text-sm font-bold">
        <span>{year} 연간 달력</span>
        <span className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon"
            className="size-7"
            aria-label="이전 해"
            disabled={index <= 0}
            onClick={() => setYear(years[index - 1])}
          >
            <ChevronLeft className="size-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="size-7"
            aria-label="다음 해"
            disabled={index < 0 || index >= years.length - 1}
            onClick={() => setYear(years[index + 1])}
          >
            <ChevronRight className="size-4" />
          </Button>
        </span>
      </div>

      <ol className="grid grid-cols-4 gap-2">
        {Array.from({ length: 12 }, (_, i) => {
          const month = i + 1;
          const winner = byMonth.get(month);
          return (
            <li
              key={month}
              className="bg-muted/50 relative aspect-square overflow-hidden rounded-lg border"
              title={winner ? `${month}월 ${toDisplayName(winner)}` : undefined}
            >
              {winner && (
                <ArtistPhoto
                  name={winner.artist}
                  imageUrl={winner.imageUrl}
                  className="absolute inset-0 h-full w-full"
                  fallbackClassName="text-3xl"
                />
              )}
              <span
                className={cn(
                  'absolute top-1.5 left-2 text-xs font-black',
                  winner
                    ? 'text-white [text-shadow:0_1px_4px_rgb(0_0_0)]'
                    : 'text-muted-foreground/50',
                )}
              >
                {month}월
              </span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

export default function HallOfFame() {
  const { data, isPending, isError, refetch } = useArtistHallOfFameQuery();

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex shrink-0 items-center gap-2">
        <Button
          asChild
          variant="ghost"
          size="icon"
          className="size-8"
          aria-label="이달의 아티스트로 돌아가기"
        >
          <Link href="/vote">
            <ArrowLeft className="size-5" />
          </Link>
        </Button>
        <h1 className="text-2xl font-bold">명예의 전당</h1>
      </div>

      {isPending ? (
        <StaticLoading />
      ) : isError ? (
        <div className="flex h-64 flex-col items-center justify-center gap-4">
          <TriangleAlert className="text-muted-foreground h-16 w-16" />
          <p className="text-muted-foreground text-xl">명예의 전당을 불러오지 못했어요</p>
          <Button variant="outline" onClick={() => refetch()}>
            다시 시도
          </Button>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto pb-2">
          {data.items[0] ? (
            <ChampionCard item={data.items[0]} />
          ) : (
            <p className="text-muted-foreground py-10 text-center">아직 확정된 기록이 없어요</p>
          )}

          {data.items.length > 0 && (
            <ol>
              {Array.from({ length: HALL_OF_FAME_SIZE - 1 }, (_, i) => {
                const rank = i + 2;
                return <RankRow key={rank} rank={rank} item={data.items[rank - 1]} />;
              })}
            </ol>
          )}

          <YearCalendar winners={data.winners} />
        </div>
      )}
    </div>
  );
}
