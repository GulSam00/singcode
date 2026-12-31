'use client';

import { Lock, TriangleAlert } from 'lucide-react';
import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { useArtistVoteLiveQuery } from '@/queries/artistVoteQuery';
import { ArtistVoteLive, ArtistVoteLiveItem } from '@/types/artistVote';
import { cn } from '@/utils/cn';
import { formatVoteShare } from '@/utils/formatVoteShare';
import { TreemapInput, TreemapRect, squarify, withMinimumShare } from '@/utils/treemap';

/** 타일 상자의 가로:세로. 계산(squarify)과 CSS(aspect-ratio)가 같은 값을 봐야 칸 모양이 맞는다. */
const TILE_ASPECT = 16 / 10;

/**
 * 칸 하나가 차지할 수 있는 최소 몫. 1위가 독주하면 3위 칸이 실선처럼 얇아져 사진도 숫자도
 * 안 보이게 되는 걸 막는다. 이 보정이 걸리면 넓이와 비율이 정확히 같지 않으므로 숫자는 원래 값을 적는다.
 */
const MIN_TILE_SHARE = 0.1;

/** 순위별 강조색. 배지 바탕과 큰 % 글자에 같이 쓴다. */
const RANK_TONE: Record<number, { badge: string; text: string }> = {
  1: { badge: 'bg-amber-300 text-amber-950', text: 'text-amber-300' },
  2: { badge: 'bg-pink-400 text-pink-950', text: 'text-pink-300' },
  3: { badge: 'bg-cyan-300 text-cyan-950', text: 'text-cyan-300' },
};

const DAY_MS = 24 * 60 * 60 * 1000;

type Tile =
  | { kind: 'artist'; key: string; item: ArtistVoteLiveItem }
  | { kind: 'rest'; key: 'rest'; votes: number };

/** "1월 17일" — 공개 마감 시각(18일 0시)의 전날. 사람이 읽는 "어디까지의 현황"이다. */
const toLastOpenDayLabel = (cutoffAt: string) => {
  const kst = new Date(new Date(cutoffAt).getTime() + 9 * 60 * 60 * 1000 - DAY_MS);
  return `${kst.getUTCMonth() + 1}월 ${kst.getUTCDate()}일`;
};

/** 다음 달 1일 = 최종 발표일. "2월 1일" */
const toAnnounceLabel = (month: string) => {
  const next = Number(month.slice(5, 7)) % 12;
  return `${next + 1}월 1일`;
};

const toDday = (cutoffAt: string, now: number) => {
  const days = Math.ceil((new Date(cutoffAt).getTime() - now) / DAY_MS);
  return days <= 1 ? '오늘 공개 마감' : `공개 D-${days - 1}`;
};

function buildTiles(live: ArtistVoteLive): TreemapRect<Tile>[] {
  const topVotes = live.items.reduce((sum, item) => sum + item.totalVotes, 0);
  const restVotes = Math.max(live.totalVotes - topVotes, 0);

  const inputs: TreemapInput<Tile>[] = [
    ...live.items.map(item => ({
      value: item.totalVotes,
      data: { kind: 'artist' as const, key: item.artist, item },
    })),
    // "그 외"는 값이 3위보다 커도 맨 끝에 둔다. 순위의 일부가 아니라 나머지 묶음이라서다.
    ...(restVotes > 0
      ? [
          {
            value: restVotes,
            data: { kind: 'rest' as const, key: 'rest' as const, votes: restVotes },
          },
        ]
      : []),
  ];

  return squarify(withMinimumShare(inputs, MIN_TILE_SHARE), TILE_ASPECT);
}

interface TileSize {
  /** 0~1, 타일 상자 대비. 칸이 좁을 때 글자를 줄이는 기준이다. */
  width: number;
  height: number;
}

interface ArtistTileProps extends TileSize {
  item: ArtistVoteLiveItem;
  total: number;
}

function ArtistTile({ item, total, width, height }: ArtistTileProps) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const showImage = !!item.imageUrl && failedUrl !== item.imageUrl;
  const tone = RANK_TONE[item.rank] ?? RANK_TONE[3];
  const name = item.artistKo && item.artistKo !== item.artist ? item.artistKo : item.artist;
  // 칸이 좁으면 이름을 빼고 %만 남긴다. 이름이 잘려 "데이..."가 되는 것보다 숫자 하나가 낫다.
  const isCompact = width < 0.24 || height < 0.32;
  // 키가 낮은 칸에서 순위 배지를 왼쪽 위에 두면 아래에서 올라온 %와 겹친다.
  // 넉넉한 칸만 배지를 모서리에 띄우고, 나머지는 % 바로 위에 붙여 한 덩어리로 쌓는다.
  const isLarge = width >= 0.3 && height >= 0.5;

  return (
    <>
      {showImage ? (
        // next/image가 아닌 이유: image_url 도메인이 정해져 있지 않고 remotePatterns가 없다(ArtistPortrait와 같다).
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={item.imageUrl ?? undefined}
          alt=""
          className="absolute inset-0 h-full w-full object-cover"
          onError={() => setFailedUrl(item.imageUrl)}
        />
      ) : (
        <span
          aria-hidden
          className="bg-muted text-muted-foreground/40 absolute inset-0 flex items-center justify-center text-5xl font-black"
        >
          {name.slice(0, 1)}
        </span>
      )}
      <span
        aria-hidden
        className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent"
      />

      {isLarge && (
        <span
          className={cn(
            'absolute top-2 left-2 rounded-md px-1.5 py-0.5 text-[11px] font-black',
            tone.badge,
          )}
        >
          {item.rank}위
        </span>
      )}

      <span className="relative mt-auto flex min-w-0 flex-col items-start p-2 text-white">
        {!isLarge && (
          <span
            className={cn(
              'mb-1 rounded px-1 py-px text-[10px] leading-none font-black',
              tone.badge,
            )}
          >
            {item.rank}위
          </span>
        )}
        <span
          className={cn(
            'leading-none font-black tabular-nums',
            tone.text,
            isCompact ? 'text-base' : isLarge ? 'text-2xl' : 'text-xl',
          )}
        >
          {formatVoteShare(item.totalVotes, total)}
        </span>
        {!isCompact && (
          <span className="mt-1 max-w-full truncate text-xs font-bold">
            {name} · {item.totalVotes}P
          </span>
        )}
      </span>
    </>
  );
}

interface RestTileProps extends TileSize {
  votes: number;
  total: number;
}

function RestTile({ votes, total, width, height }: RestTileProps) {
  const isCompact = width < 0.2 || height < 0.25;
  return (
    <span className="bg-muted text-muted-foreground relative mt-auto flex h-full w-full flex-col justify-end p-2">
      <span
        className={cn('leading-none font-bold tabular-nums', isCompact ? 'text-sm' : 'text-lg')}
      >
        {formatVoteShare(votes, total)}
      </span>
      {!isCompact && <span className="mt-1 text-xs">그 외</span>}
    </span>
  );
}

interface ArtistVoteLiveTilesProps {
  className?: string;
}

/**
 * 진행 중인 달의 실시간 1~3위를 사진 타일로 보여준다. 칸 넓이가 곧 득표 비율이다.
 *
 * 그달 마지막 14일은 공개 마감 직전 현황에서 멈춘다(DB가 판단해 isFrozen으로 알려 준다).
 * 그때는 사진의 색을 빼고 "어디까지의 현황인지"를 위에 적어, 멈춘 화면을 실시간으로 오해하지 않게 한다.
 */
export default function ArtistVoteLiveTiles({ className }: ArtistVoteLiveTilesProps) {
  const { data: live, isPending, isError, refetch } = useArtistVoteLiveQuery();
  // 렌더 중 Date.now()를 직접 부르면 순수성 규칙에 걸린다. D-day는 화면을 연 시점 기준이면 충분하다.
  const [now] = useState(() => Date.now());

  if (isPending) {
    return (
      <div
        className={cn('bg-muted w-full animate-pulse rounded-2xl', className)}
        style={{ aspectRatio: TILE_ASPECT }}
      />
    );
  }

  if (isError || !live) {
    return (
      <div
        className={cn(
          'text-muted-foreground flex items-center justify-between gap-2 rounded-2xl border p-3 text-sm',
          className,
        )}
      >
        <span className="flex items-center gap-2">
          <TriangleAlert className="size-4" />
          투표 현황을 불러오지 못했어요
        </span>
        <Button size="sm" variant="outline" onClick={() => refetch()}>
          다시 시도
        </Button>
      </div>
    );
  }

  const tiles = buildTiles(live);

  return (
    <section
      aria-label="이번 달 투표 현황"
      className={cn('bg-card flex flex-col gap-2 rounded-2xl border p-3', className)}
    >
      <div className="text-muted-foreground flex items-center justify-between text-xs">
        {live.isFrozen ? (
          <span className="flex items-center gap-1 font-bold">
            <Lock className="size-3.5" />
            {toLastOpenDayLabel(live.cutoffAt)}까지의 현황
          </span>
        ) : (
          <span className="flex items-center gap-1.5 font-extrabold text-rose-500">
            <span className="size-1.5 rounded-full bg-rose-500 shadow-[0_0_8px] shadow-rose-500" />
            LIVE
          </span>
        )}
        <span>
          총 {live.totalVotes}P · {live.voterCount}명 참여
          {!live.isFrozen && ` · ${toDday(live.cutoffAt, now)}`}
        </span>
      </div>

      {tiles.length === 0 ? (
        // 빈 타일 상자를 통째로 비워 두면 아래 투표 목록만 밀려 내려간다. 안내 한 줄 높이로 줄인다.
        <div className="bg-muted text-muted-foreground flex h-20 w-full items-center justify-center rounded-xl text-sm">
          아직 이번 달 표가 없어요. 첫 표를 던져 보세요!
        </div>
      ) : (
        <div
          className={cn(
            'relative w-full overflow-hidden rounded-xl',
            // 멈춘 현황은 색을 빼 "지금"이 아님을 먼저 눈으로 알린다.
            live.isFrozen && 'grayscale-[0.7]',
          )}
          style={{ aspectRatio: TILE_ASPECT }}
        >
          {tiles.map(rect => (
            <div
              key={rect.data.key}
              // 순위가 바뀌어 칸이 움직일 때 미끄러지듯 자리를 바꾼다.
              className="absolute p-px transition-[left,top,width,height] duration-700 ease-out"
              style={{
                left: `${rect.x * 100}%`,
                top: `${rect.y * 100}%`,
                width: `${rect.width * 100}%`,
                height: `${rect.height * 100}%`,
              }}
            >
              <div className="relative flex h-full w-full flex-col overflow-hidden rounded-[3px]">
                {rect.data.kind === 'artist' ? (
                  <ArtistTile
                    item={rect.data.item}
                    total={live.totalVotes}
                    width={rect.width}
                    height={rect.height}
                  />
                ) : (
                  <RestTile
                    votes={rect.data.votes}
                    total={live.totalVotes}
                    width={rect.width}
                    height={rect.height}
                  />
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {live.isFrozen && (
        <p className="text-muted-foreground text-xs leading-relaxed">
          지금부터는 깜깜이 투표예요. 마지막 14일의 표는 {toAnnounceLabel(live.month)} 최종 발표 때
          함께 공개돼요. 순위는 아직 뒤집힐 수 있어요.
        </p>
      )}
    </section>
  );
}
