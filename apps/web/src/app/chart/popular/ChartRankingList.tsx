'use client';

import { Construction } from 'lucide-react';
import { useState } from 'react';

import MonthSelector from '@/components/MonthSelector';
import StaticLoading from '@/components/StaticLoading';
import { ScrollArea } from '@/components/ui/scroll-area';
import { useTjChartQuery } from '@/queries/tjChartQuery';
import { StrType } from '@/types/tjChart';
import { cn } from '@/utils/cn';
import { getPrevMonthFirstDayKST, shiftMonth } from '@/utils/kst';

import ChartRankItem from '../ChartRankItem';

import ChartGenreFilter from './ChartGenreFilter';

export default function ChartRankingList() {
  const [genre, setGenre] = useState<StrType>(StrType.All);
  // 차트는 월 단위로 마감되고, 전월 차트는 매달 1일 배치(crawl_tj_chart)가 돌아야 생긴다.
  // 예약 실행이 몇 시간씩 늦어 1일에는 전월이 비어 있는 일이 잦으므로, 처음에는 달을 지정하지 않고
  // 서버가 고른 달(데이터가 있는 가장 최근 월)을 따른다. 사용자가 월을 고르면 그때부터 그 값이 주인이 된다.
  const [selectedMonth, setSelectedMonth] = useState<string | null>(null);

  const { data, isPending, isError, isPlaceholderData } = useTjChartQuery(
    selectedMonth ?? undefined,
    genre,
  );

  // 응답 전이나 조회 실패 시에도 월 선택기에 쓸 값이 있어야 해서 전월로 받쳐 둔다.
  const month = selectedMonth ?? data?.month ?? getPrevMonthFirstDayKST();

  if (isPending) {
    return <StaticLoading />;
  }

  const availableMonths = data?.availableMonths ?? [];
  const items = data?.items ?? [];

  // availableMonths는 최신순이므로 마지막 원소가 가장 오래된 월이다.
  const latestMonth = availableMonths.at(0);
  const oldestMonth = availableMonths.at(-1);
  const canGoPrev = !!oldestMonth && month > oldestMonth;
  // 전월이 아직 집계 전이면 빈 달로 넘어가지 않도록, 데이터가 있는 최신 월까지만 이동을 허용한다.
  const canGoNext = !!latestMonth && month < latestMonth;

  // 아직 집계되지 않은 월을 보고 있으면 availableMonths에 없어 셀렉트 값이 비어버린다.
  // 현재 조회 월을 항상 선택지에 포함시키고 최신순 정렬은 그대로 유지한다.
  const selectableMonths = availableMonths.includes(month)
    ? availableMonths
    : [...availableMonths, month].sort().reverse();

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      {/* 차트 제목은 페이지 h1로 빠졌고, 여기서는 조회 월 선택만 한 줄을 통째로 쓴다. */}
      <MonthSelector
        month={month}
        selectableMonths={selectableMonths}
        canGoPrev={canGoPrev}
        canGoNext={canGoNext}
        onPrev={() => setSelectedMonth(shiftMonth(month, -1))}
        onNext={() => setSelectedMonth(shiftMonth(month, 1))}
        onChange={setSelectedMonth}
      />

      <ChartGenreFilter value={genre} onChange={setGenre} />

      <ScrollArea className="min-h-0 flex-1">
        <div className={cn('transition-opacity', isPlaceholderData && 'opacity-50')}>
          {isError || items.length === 0 ? (
            <div className="flex h-64 flex-col items-center justify-center gap-4">
              <Construction className="text-muted-foreground h-16 w-16" />
              <p className="text-muted-foreground text-xl">데이터를 준비중이에요</p>
            </div>
          ) : (
            items.map(item => <ChartRankItem key={item.id} item={item} />)
          )}
        </div>
      </ScrollArea>
    </div>
  );
}
