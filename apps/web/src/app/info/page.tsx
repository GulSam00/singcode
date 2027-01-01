'use client';

import { CircleDollarSign, Flag, Folder, History, Megaphone, Star } from 'lucide-react';
import { useRouter } from 'next/navigation';

import CountUp from '@/components/reactBits/CountUp';
import GradientText from '@/components/reactBits/GradientText';
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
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

        <div className="flex items-center gap-1 text-2xl font-bold text-[#FFC300]">
          <CircleDollarSign />

          <GradientText className="text-2xl" colors={['#FFD700', '#FFA000', '#E65100']}>
            <CountUp to={point} duration={0.2} />
          </GradientText>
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
