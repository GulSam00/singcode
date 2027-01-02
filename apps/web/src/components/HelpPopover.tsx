'use client';

import { CircleHelp } from 'lucide-react';
import { Popover } from 'radix-ui';
import type { ReactNode } from 'react';

import { cn } from '@/utils/cn';

interface HelpPopoverProps {
  /** 버튼의 접근성 이름. 아이콘만 있는 버튼이라 무엇에 대한 도움말인지 여기서 밝힌다. */
  label: string;
  /** 말풍선 제목 */
  title: string;
  children: ReactNode;
  /** 제목 크기에 맞춘 아이콘 크기(px) */
  iconSize?: number;
  align?: 'start' | 'center' | 'end';
  className?: string;
}

/**
 * 제목 옆 물음표 → 누르면 설명 말풍선.
 *
 * shadcn Tooltip(hover)이 아니라 Popover(click)인 이유: 사용자 대부분이 모바일(TWA)이라
 * hover가 없고, Radix Tooltip은 터치 탭으로 열리지 않는다. Popover는 탭으로 열고,
 * 바깥을 누르거나 ESC로 닫히며 포커스도 말풍선 안으로 옮겨 준다.
 * components/ui는 shadcn 원본을 고치지 않는 규칙이라 이미 설치된 radix-ui 패키지의 Popover를 직접 쓴다.
 */
export default function HelpPopover({
  label,
  title,
  children,
  iconSize = 20,
  align = 'start',
  className,
}: HelpPopoverProps) {
  return (
    <Popover.Root>
      <Popover.Trigger
        aria-label={label}
        className={cn(
          'text-muted-foreground hover:text-foreground focus-visible:ring-ring inline-flex shrink-0 items-center justify-center rounded-full transition-colors focus-visible:ring-2 focus-visible:outline-none',
          className,
        )}
      >
        <CircleHelp style={{ width: iconSize, height: iconSize }} />
      </Popover.Trigger>

      <Popover.Portal>
        <Popover.Content
          align={align}
          sideOffset={8}
          collisionPadding={12}
          className="bg-popover text-popover-foreground animate-in fade-in-0 zoom-in-95 z-50 w-72 max-w-[calc(100vw-24px)] rounded-lg border p-4 text-sm shadow-md"
        >
          <p className="mb-2 font-bold">{title}</p>
          <div className="text-muted-foreground flex flex-col gap-1.5 leading-relaxed">
            {children}
          </div>
          <Popover.Arrow className="fill-popover" />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
