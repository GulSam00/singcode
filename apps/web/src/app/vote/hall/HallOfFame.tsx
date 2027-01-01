'use client';

import { ArrowLeft, ChevronLeft, ChevronRight, TriangleAlert } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';

import StaticLoading from '@/components/StaticLoading';
import { Button } from '@/components/ui/button';
import { HALL_OF_FAME_SIZE } from '@/constants/hallOfFame';
import { useArtistHallOfFameQuery } from '@/queries/artistVoteQuery';
import { HallOfFameItem, HallOfFameWinner } from '@/types/artistVote';
import { cn } from '@/utils/cn';

import FacetedStar from '../FacetedStar';
import PointIcon from '../PointIcon';

import { getWinnerYears, toDisplayName } from './hallOfFame';

/** 2·3위 순위 숫자 색. 1위는 큰 카드가 따로 있어 여기 없다. */
const RANK_TONE: Record<number, string> = {
  2: 'text-slate-400 dark:text-slate-200',
  3: 'text-orange-700 dark:text-orange-300',
};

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

interface StatProps {
  wins: number;
  totalVotes: number;
  /** 아이콘 크기(px). 글자 크기는 아이콘을 따라간다. */
  size: number;
}

/** "★ 2  P 70" — 별과 포인트를 숫자 하나씩으로 적는다. 개수만큼 별을 늘어놓지 않는다. */
function Stat({ wins, totalVotes, size }: StatProps) {
  const textStyle = { fontSize: Math.round(size * 0.9) };
  return (
    <span className="flex shrink-0 items-center gap-3 font-black tabular-nums">
      <span className="flex items-center gap-1" aria-label={`우승 ${wins}회`}>
        <FacetedStar size={size + 4} />
        <span style={textStyle}>{wins}</span>
      </span>
      <span className="flex items-center gap-1" aria-label={`누적 ${totalVotes}포인트`}>
        <PointIcon size={size} />
        <span style={textStyle}>{totalVotes}</span>
      </span>
    </span>
  );
}

/** 1위 — 사진과 함께 크게 */
function ChampionCard({ item }: { item: HallOfFameItem }) {
  return (
    <div className="flex items-center gap-4 rounded-2xl border border-amber-500/40 bg-gradient-to-br from-amber-400/20 to-amber-400/0 p-3">
      <ArtistPhoto
        name={item.artist}
        imageUrl={item.imageUrl}
        className="w-24 shrink-0 rounded-xl shadow-[0_0_0_3px_var(--color-amber-400),0_0_24px_rgb(251_191_36/0.35)]"
        fallbackClassName="text-5xl"
      />
      <div className="flex min-w-0 flex-col">
        <span className="text-4xl leading-none font-black text-amber-500 italic dark:text-amber-300">
          1
        </span>
        <span className="mt-1 text-xl leading-tight font-black break-keep">
          {toDisplayName(item)}
        </span>
        <span className="mt-2">
          <Stat wins={item.wins} totalVotes={item.totalVotes} size={18} />
        </span>
      </div>
    </div>
  );
}

/** 2~10위 한 줄. 비어 있는 자리는 "—"로 남겨 10위까지의 틀을 유지한다. */
function RankRow({ rank, item }: { rank: number; item: HallOfFameItem | undefined }) {
  return (
    <li className="flex items-center gap-3 border-b px-1 py-1 last:border-0">
      <span
        className={cn(
          'w-6 shrink-0 text-center text-lg font-black italic',
          item ? (RANK_TONE[rank] ?? 'text-muted-foreground') : 'text-muted-foreground/40',
        )}
      >
        {rank}
      </span>
      {item ? (
        <>
          <span className="min-w-0 flex-1 truncate font-bold">{toDisplayName(item)}</span>
          <Stat wins={item.wins} totalVotes={item.totalVotes} size={15} />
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

/** 한 해 12칸. 확정된 달은 1위 사진으로 채우고, 아직 없는 달은 빈칸으로 둔다. */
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

      <ol className="grid grid-cols-6 gap-1.5">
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
                  fallbackClassName="text-xl"
                />
              )}
              <span
                className={cn(
                  'absolute top-1 left-1.5 text-[10px] font-black',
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
        <span className="text-muted-foreground text-sm">우승 TOP {HALL_OF_FAME_SIZE}</span>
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
