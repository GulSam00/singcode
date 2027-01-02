import { Trophy } from 'lucide-react';
import Link from 'next/link';

import HelpPopover from '@/components/HelpPopover';
import { Button } from '@/components/ui/button';

import ArtistOfMonthTab from './ArtistOfMonthTab';

// 아티스트 투표 월을 "현재 기준"으로 계산하므로 빌드 시점에 프리렌더되면 값이 낡는다.
export const dynamic = 'force-dynamic';

export default function VotePage() {
  return (
    <div className="flex h-full min-h-0 flex-col gap-4">
      {/* 포인트 투표로 뽑는 이달의 아티스트 (노래방 인기곡은 /chart/popular로 이동, 옛 /popular는 /vote로 리다이렉트) */}
      <div className="flex shrink-0 items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <h1 className="text-2xl font-bold">이달의 아티스트</h1>
          <HelpPopover label="이달의 아티스트 설명 보기" title="이달의 아티스트는 어떻게 뽑나요?">
            <p>보유한 포인트로 좋아하는 아티스트에게 투표해요. 여러 명에게 나눠 줄 수도 있어요.</p>
            <p>
              이번 달 안에는 언제든 투표를 고치거나 취소할 수 있고, 차액만큼 포인트가 차감되거나
              환불돼요.
            </p>
            <p>
              달이 끝나면 표를 모아 순위를 확정해요. 1위는 다음 한 달 동안 검색 화면과 곡 카드에
              소개돼요.
            </p>
            <p>실시간 1~3위는 그달 마지막 7일 전까지만 공개되고, 마지막 7일은 깜깜이예요.</p>
          </HelpPopover>
        </div>

        {/* 역대 기록 전체로 건너가는 입구. 어느 달을 보고 있든 닿도록 제목 줄에 둔다. */}
        <Button asChild size="sm" variant="outline">
          <Link href="/vote/hall">
            <Trophy className="size-4 text-amber-500" />
            명예의 전당
          </Link>
        </Button>
      </div>

      <ArtistOfMonthTab />
    </div>
  );
}
