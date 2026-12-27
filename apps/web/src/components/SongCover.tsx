'use client';

import { Music } from 'lucide-react';
import { useState } from 'react';

import { cn } from '@/utils/cn';

interface SongCoverProps {
  imageUrl?: string | null;
  /** 대체 텍스트에 쓰는 곡 제목 */
  title: string;
  className?: string;
}

/**
 * 곡 카드 왼쪽의 앨범 표지 썸네일. 표지가 없거나 불러오지 못하면 음표 아이콘을 그린다.
 *
 * next/image를 쓰지 않는 이유: 원본이 이미 360px WebP라 최적화로 얻을 게 적고,
 * Vercel 이미지 최적화 사용량만 늘린다. 크기를 고정해 목록이 그려질 때 레이아웃이 밀리지 않게 한다.
 */
export default function SongCover({ imageUrl, title, className }: SongCoverProps) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const showImage = !!imageUrl && failedUrl !== imageUrl;

  return (
    <div
      className={cn(
        'bg-muted text-muted-foreground flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-md',
        className,
      )}
    >
      {showImage ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={imageUrl}
          alt={`${title} 앨범 표지`}
          width={56}
          height={56}
          loading="lazy"
          decoding="async"
          className="h-full w-full object-cover"
          // 파일이 지워졌거나 네트워크가 끊긴 경우. 같은 URL로 다시 시도하지 않는다.
          onError={() => setFailedUrl(imageUrl)}
        />
      ) : (
        <Music className="h-5 w-5" aria-hidden />
      )}
    </div>
  );
}
