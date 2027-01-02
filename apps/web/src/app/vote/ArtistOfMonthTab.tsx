'use client';

import { ChartPie, Construction, List, Loader2, TriangleAlert } from 'lucide-react';
import { useState } from 'react';

import ArtistOfMonthCard from '@/components/ArtistOfMonthCard';
import MonthSelector from '@/components/MonthSelector';
import StaticLoading from '@/components/StaticLoading';
import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import { useArtistRankingsQuery } from '@/queries/artistVoteQuery';
import { cn } from '@/utils/cn';
import { getCurrentMonthFirstDayKST, shiftMonth } from '@/utils/kst';

import ArtistRankingBoard from './ArtistRankingBoard';
import ArtistRankingChart from './ArtistRankingChart';
import ArtistVoteLiveTiles from './ArtistVoteLiveTiles';
import ArtistVotePanel from './ArtistVotePanel';

export default function ArtistOfMonthTab() {
  // 들어오면 투표가 진행 중인 이번 달부터 보여준다. 지난 결과는 위쪽 "지난달의 아티스트" 카드나
  // 월 선택기로 찾아간다. 예전에는 가장 최근 확정 월을 기본으로 뒀는데, 그러면 투표하러 온 사람이
  // 매번 다음 달로 한 번 더 넘겨야 했고 투표 화면이 눈에 잘 띄지 않았다.
  // 이번 달 조회는 서버가 결과를 비워 availableMonths만 돌려주므로(rankings 라우트) 비용이 작다.
  const [selectedMonth, setSelectedMonth] = useState<string>(getCurrentMonthFirstDayKST);
  // 같은 순위 데이터를 순위표로 볼지, 득표 비중 파이로 볼지 고르는 스위치
  const [view, setView] = useState<'list' | 'chart'>('list');

  const { data, isPending, isError, isPlaceholderData, refetch } =
    useArtistRankingsQuery(selectedMonth);

  // 자정(KST)을 넘겨 화면을 켜 둔 경우에도 "이번 달" 판정은 렌더 시점 기준으로 다시 계산한다.
  const currentMonth = getCurrentMonthFirstDayKST();
  const month = selectedMonth;
  // 이번 달은 아직 집계 전이라 순위 대신 내 투표를 편집하는 화면을 보여준다.
  const isVotingMonth = month === currentMonth;

  if (isPending) {
    return <StaticLoading />;
  }

  // 조회가 실패했을 때 결과가 없는 것처럼 보이면 안 된다.
  // 확정된 데이터가 있는데도 "아직 확정된 결과가 없어요"로 읽히면 원인을 찾을 길이 없다.
  if (isError) {
    return (
      <div className="flex h-64 flex-col items-center justify-center gap-4">
        <TriangleAlert className="text-muted-foreground h-16 w-16" />
        <p className="text-muted-foreground text-xl">순위를 불러오지 못했어요</p>
        <Button variant="outline" onClick={() => refetch()}>
          다시 시도
        </Button>
      </div>
    );
  }

  const availableMonths = data?.availableMonths ?? [];
  const items = data?.items ?? [];

  // 확정 월 + 이번 달(투표) + 현재 조회 월을 합쳐 최신순으로 둔다.
  // 아직 확정되지 않은 월을 보고 있어도 셀렉트 값이 비지 않게 하기 위함이다.
  const selectableMonths = [...new Set([...availableMonths, currentMonth, month])].sort().reverse();

  const oldestMonth = selectableMonths.at(-1);
  const canGoPrev = !!oldestMonth && month > oldestMonth;
  const canGoNext = month < currentMonth;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <MonthSelector
        month={month}
        selectableMonths={selectableMonths}
        canGoPrev={canGoPrev}
        canGoNext={canGoNext}
        onPrev={() => setSelectedMonth(shiftMonth(month, -1))}
        onNext={() => setSelectedMonth(shiftMonth(month, 1))}
        onChange={setSelectedMonth}
      />

      {isVotingMonth ? (
        <>
          {/* 지난달 1위. 누르면 그달 확정 결과로 넘어간다 — 결과를 보러 온 사람의 입구다.
              확정된 달이 아직 없으면 카드가 스스로 숨는다. */}
          <ArtistOfMonthCard
            onSelect={winner => setSelectedMonth(winner.month)}
            actionLabel="결과 보기"
            size="compact"
          />

          {/* 투표하기 전에 판세부터 본다. 비로그인도 볼 수 있어야 해서 패널(로그인 덮개) 바깥에 둔다. */}
          <ArtistVoteLiveTiles className="shrink-0" />
          <ArtistVotePanel />
        </>
      ) : (
        <>
          {items.length > 0 && (
            <div className="flex shrink-0 items-center justify-end gap-2">
              {/* 지난 달 결과를 보다가 바로 이번 달 투표로 넘어갈 수 있게 둔다.
                  월 선택기의 다음 달 버튼으로도 갈 수 있지만 그건 눈에 잘 띄지 않는다. */}
              <Button size="sm" variant="outline" onClick={() => setSelectedMonth(currentMonth)}>
                투표하러 가기
              </Button>

              <div className="bg-muted flex items-center gap-0.5 rounded-md p-0.5">
                <Button
                  variant={view === 'list' ? 'default' : 'ghost'}
                  size="icon"
                  className="size-7"
                  aria-label="순위표로 보기"
                  aria-pressed={view === 'list'}
                  onClick={() => setView('list')}
                >
                  <List className="size-4" />
                </Button>
                <Button
                  variant={view === 'chart' ? 'default' : 'ghost'}
                  size="icon"
                  className="size-7"
                  aria-label="차트로 보기"
                  aria-pressed={view === 'chart'}
                  onClick={() => setView('chart')}
                >
                  <ChartPie className="size-4" />
                </Button>
              </div>
            </div>
          )}

          <ScrollArea className="min-h-0 flex-1">
            <div className={cn('transition-opacity', isPlaceholderData && 'opacity-50')}>
              {items.length === 0 ? (
                isPlaceholderData ? (
                  // 이 비어 있음은 직전에 보던 달의 응답이다. 지금 고른 달이 미확정이라는
                  // 근거가 못 되므로, 응답이 오기 전까지 단정하지 않고 기다리는 중임만 알린다.
                  <div className="flex h-64 items-center justify-center">
                    <Loader2 className="text-muted-foreground h-16 w-16 animate-spin" />
                  </div>
                ) : (
                  <div className="flex h-64 flex-col items-center justify-center gap-4">
                    <Construction className="text-muted-foreground h-16 w-16" />
                    {/* 확정된 달이 아예 없는 것과, 고른 달만 비어 있는 것은 다른 상황이다. */}
                    <p className="text-muted-foreground text-xl">
                      {availableMonths.length === 0
                        ? '아직 확정된 결과가 없어요'
                        : `${Number(month.slice(5, 7))}월 결과는 아직 확정되지 않았어요`}
                    </p>
                  </div>
                )
              ) : view === 'chart' ? (
                <ArtistRankingChart items={items} />
              ) : (
                <ArtistRankingBoard items={items} month={month} />
              )}
            </div>
          </ScrollArea>
        </>
      )}
    </div>
  );
}
