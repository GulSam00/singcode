'use client';

import { useState } from 'react';

import PointAmount from '@/components/PointAmount';
import { ArtistRankingItem } from '@/types/artistVote';
import { cn } from '@/utils/cn';
import { formatVoteShare } from '@/utils/formatVoteShare';

import ArtistName from './ArtistName';
import ArtistPortrait from './ArtistPortrait';
import WinStars from './WinStars';

/** 'YYYY-MM-01' → '12월' */
const toMonthLabel = (month: string) => `${Number(month.slice(5, 7))}월`;

/**
 * 4위 아래 막대의 농도. 같은 색 하나를 옅게 단계지어 구간을 구분한다.
 * 서로 다른 색을 쓰면 순위가 아니라 종류가 다른 것처럼 읽힌다.
 */
const BAR_TONES = [
  { from: 4, to: 10, bar: 'bg-foreground/70' },
  { from: 11, to: 20, bar: 'bg-foreground/45' },
  { from: 21, to: 30, bar: 'bg-foreground/25' },
];

const getBarTone = (rank: number) =>
  BAR_TONES.find(tone => rank >= tone.from && rank <= tone.to)?.bar ?? 'bg-foreground/25';

interface WinnerPosterProps {
  item: ArtistRankingItem;
  month: string;
}

/**
 * 1위 — 사진을 화면 폭 가득 포스터로 깐다.
 *
 * 지금까지 확정된 달 대부분이 후보 한 명이라, 작은 카드 하나만 두면 화면이 텅 빈다.
 * 결과 화면의 주인공은 1위 한 명이므로 그 한 명이 화면을 채우게 한다. 후보가 여럿인 달은
 * 포스터 아래로 2·3위 카드와 4위 이하 목록이 이어 붙는다.
 */
function WinnerPoster({ item, month }: WinnerPosterProps) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const showImage = !!item.artistImage && failedUrl !== item.artistImage;
  const name = item.artistKo && item.artistKo !== item.artist ? item.artistKo : item.artist;
  const originalName = name !== item.artist ? item.artist : null;

  return (
    <div className="relative aspect-[4/4.3] w-full overflow-hidden rounded-3xl bg-amber-950">
      {showImage ? (
        // next/image가 아닌 이유: image_url 도메인이 정해져 있지 않고 remotePatterns가 없다(ArtistPortrait와 같다).
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={item.artistImage ?? undefined}
          alt={item.artist}
          className="absolute inset-0 h-full w-full object-cover"
          onError={() => setFailedUrl(item.artistImage)}
        />
      ) : (
        // 사진이 아직 없으면(배치가 다음 날 채운다) 금빛 바탕에 이니셜을 크게 둔다.
        <span
          aria-hidden
          className="absolute inset-0 flex items-center justify-center bg-gradient-to-br from-amber-400 to-amber-800 text-[9rem] font-black text-amber-950/30"
        >
          {name.slice(0, 1)}
        </span>
      )}
      {/* 사진이 밝아도 흰 글자가 읽히도록 아래쪽만 어둡게 깐다. */}
      <span
        aria-hidden
        className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/25 via-45% to-transparent to-75%"
      />

      {/* 역대 우승 별은 포스터 왼쪽 위에 새긴다. 별을 누르면 그 달의 상세가 열린다. */}
      <WinStars artist={item.artist} wins={item.wins} className="absolute top-4 left-4 w-auto" />

      <div className="absolute inset-x-0 bottom-0 flex flex-col p-5 text-white">
        <span className="text-sm font-extrabold text-amber-300">
          {toMonthLabel(month)}의 아티스트
        </span>
        <span className="mt-1 text-3xl leading-tight font-black break-keep">{name}</span>
        {originalName && <span className="mt-0.5 text-sm text-white/80">{originalName}</span>}

        <div className="mt-3 flex flex-wrap gap-1.5">
          <StatChip>
            <PointAmount
              value={item.totalVotes}
              iconSize={14}
              className="font-bold text-amber-300"
            />{' '}
            득표
          </StatChip>
          {item.topVoterNickname && (
            <StatChip>
              최다 투표 {item.topVoterNickname}
              {item.topVoterAmount !== null && (
                <>
                  {' '}
                  <PointAmount value={item.topVoterAmount} iconSize={14} />
                </>
              )}
            </StatChip>
          )}
          {item.wins.length > 1 && (
            <StatChip>
              통산 <strong className="text-amber-300 tabular-nums">{item.wins.length}회</strong>{' '}
              우승
            </StatChip>
          )}
        </div>
      </div>
    </div>
  );
}

function StatChip({ children }: { children: React.ReactNode }) {
  return (
    <span className="rounded-full bg-white/15 px-2.5 py-1 text-xs font-bold backdrop-blur-sm">
      {children}
    </span>
  );
}

interface RunnerCardProps {
  item: ArtistRankingItem;
  total: number;
}

/** 2·3위 — 포스터 아래 나란히 놓는 작은 카드. "2위 · 30.0% · 30P" 순서로 적는다. */
function RunnerCard({ item, total }: RunnerCardProps) {
  return (
    <div className="bg-card flex min-w-0 flex-1 items-center gap-2.5 rounded-2xl border p-2">
      <ArtistPortrait name={item.artist} imageUrl={item.artistImage} size={48} tone="brass" />
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="text-[11px] font-extrabold text-[#8a7450] tabular-nums dark:text-[#d3bf95]">
          {item.rank}위 · {formatVoteShare(item.totalVotes, total)} · {item.totalVotes}P
        </span>
        <ArtistName
          name={item.artist}
          artistKo={item.artistKo}
          className="truncate text-sm font-bold"
        />
      </span>
    </div>
  );
}

interface BarRowProps {
  item: ArtistRankingItem;
  total: number;
  /** 1위 득표. 막대 길이의 기준이라 전 구간이 같은 자로 재진다. */
  maxVotes: number;
}

/** 4~30위 — 액자 없이 한 줄. 막대 길이는 득표량, 농도는 순위 구간을 뜻한다. */
function BarRow({ item, total, maxVotes }: BarRowProps) {
  const width = maxVotes > 0 ? (item.totalVotes / maxVotes) * 100 : 0;

  return (
    <div className="flex w-full items-center gap-3 border-b px-2 py-2 last:border-0">
      <span className="text-muted-foreground w-6 shrink-0 text-sm font-bold tabular-nums">
        {item.rank}
      </span>

      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <ArtistName name={item.artist} artistKo={item.artistKo} className="text-sm" />
        <span className="bg-muted h-1 w-full overflow-hidden rounded-full">
          {/* 득표가 아주 적어도 막대가 사라지지 않도록 최소 폭을 남긴다 */}
          <span
            className={cn('block h-full rounded-full', getBarTone(item.rank))}
            style={{ width: `${Math.max(width, 2)}%` }}
          />
        </span>
      </span>

      <span className="text-muted-foreground shrink-0 text-right text-xs tabular-nums">
        <PointAmount value={item.totalVotes} iconSize={12} className="flex justify-end" />
        <span className="block">{formatVoteShare(item.totalVotes, total)}</span>
      </span>
    </div>
  );
}

interface ArtistRankingBoardProps {
  items: ArtistRankingItem[];
  /** 조회 중인 달(YYYY-MM-01). 포스터의 "N월의 아티스트"에 쓴다. */
  month: string;
}

export default function ArtistRankingBoard({ items, month }: ArtistRankingBoardProps) {
  const total = items.reduce((sum, item) => sum + item.totalVotes, 0);
  const maxVotes = Math.max(...items.map(item => item.totalVotes), 1);

  // 공동 1위는 집계 규칙(rankArtistVotes)이 동점을 갈라 한 명만 1위로 두므로 첫 줄이 곧 우승자다.
  const [winner] = items;
  const runners = items.filter(item => item.rank === 2 || item.rank === 3);
  const rest = items.filter(item => item.rank >= 4);

  if (!winner) return null;

  return (
    <div className="flex flex-col gap-3">
      <WinnerPoster item={winner} month={month} />

      {runners.length > 0 && (
        <div className="flex gap-2.5">
          {runners.map(item => (
            <RunnerCard key={item.artist} item={item} total={total} />
          ))}
        </div>
      )}

      {rest.length > 0 && (
        <div className="flex flex-col">
          {rest.map(item => (
            <BarRow key={item.artist} item={item} total={total} maxVotes={maxVotes} />
          ))}
        </div>
      )}
    </div>
  );
}
