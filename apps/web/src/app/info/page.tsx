'use client';

import { Flag, Folder, History, Megaphone, Star } from 'lucide-react';
import { useRouter } from 'next/navigation';

import HelpPopover from '@/components/HelpPopover';
import PointIcon, { POINT_ICON_BASELINE_CLASS } from '@/components/PointIcon';
import CountUp from '@/components/reactBits/CountUp';
import GradientText from '@/components/reactBits/GradientText';
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { CHECK_IN_REWARD, PROMOTION_COST_PER_DAY, REPORT_REWARD } from '@/constants/point';
import { useUserQuery } from '@/queries/userQuery';

const menuItems = [
  {
    id: 'like',
    title: '즐겨찾기 곡 관리',
    description: '좋아요를 누른 노래를 관리합니다',
    icon: <Star className="h-5 w-5" />,
  },

  {
    id: 'save',
    title: '재생목록 관리',
    description: '재생목록을 관리합니다',
    icon: <Folder className="h-5 w-5" />,
  },
  {
    id: 'promotions',
    title: '홍보 신청 관리',
    description: '홍보 신청한 곡을 확인하거나 취소합니다',
    icon: <Megaphone className="h-5 w-5" />,
  },
  {
    id: 'point-logs',
    title: '포인트 내역',
    description: '포인트 획득/사용 내역을 확인합니다',
    icon: <History className="h-5 w-5" />,
  },
  {
    id: 'reports',
    title: '수정 요청 내역',
    description: '내가 수정 요청한 곡을 확인하고 삭제합니다',
    icon: <Flag className="h-5 w-5" />,
  },
];

export default function LibraryPage() {
  const router = useRouter();

  const { data: user } = useUserQuery();

  const point = user?.point ?? 0;
  return (
    <div className="bg-background h-full space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">내 정보</h1>

        <div className="flex items-center gap-1.5 text-2xl font-bold">
          {/* 숫자와 동전만 기준선으로 묶는다. 물음표 버튼은 바깥 items-center를 따른다. */}
          <span className="flex items-baseline gap-1.5">
            <GradientText className="text-2xl" colors={['#FFD700', '#FFA000', '#E65100']}>
              <CountUp to={point} duration={0.2} />
            </GradientText>
            {/* 동전은 숫자 기준선에 맞춘다(POINT_ICON_BASELINE_CLASS 설명 참고). */}
            <PointIcon size={24} className={POINT_ICON_BASELINE_CLASS} />
            <span className="sr-only">포인트</span>
          </span>

          {/* 화면 오른쪽 끝이라 말풍선을 오른쪽에 맞춰야 잘리지 않는다. */}
          <HelpPopover
            label="포인트 모으는 방법 보기"
            title="포인트는 어떻게 모으나요?"
            align="end"
          >
            <p>
              <strong className="text-foreground">출석 체크</strong> · 로그인한 채로 앱에 들어오면
              하루 한 번 {CHECK_IN_REWARD}P가 자동으로 쌓여요.
            </p>
            <p>
              <strong className="text-foreground">수정 요청</strong> · 곡 정보 수정 요청이 승인되면{' '}
              {REPORT_REWARD}P를 드려요.
            </p>
            <p className="border-t pt-1.5">
              모은 포인트는 이달의 아티스트 투표와 곡 홍보(하루 {PROMOTION_COST_PER_DAY}P)에 쓸 수
              있어요. 투표를 줄이거나 시작 전인 홍보를 취소하면 돌려받아요.
            </p>
          </HelpPopover>
        </div>
      </div>

      {menuItems.map(item => (
        <Card
          key={item.id}
          className="group hover:bg-accent hover:text-accent-foreground cursor-pointer transition-all hover:shadow-md"
          onClick={() => router.push(`/info/${item.id}`)}
        >
          <CardHeader className="flex flex-row items-center space-y-0 pb-2">
            <div className="bg-primary/10 text-primary group-hover:text-accent-foreground mr-4 rounded-lg p-2">
              {item.icon}
            </div>
            <div>
              <CardTitle className="text-lg">{item.title}</CardTitle>
              <CardDescription className="group-hover:text-accent-foreground/80">
                {item.description}
              </CardDescription>
            </div>
          </CardHeader>
        </Card>
      ))}
    </div>
  );
}
