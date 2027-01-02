'use client';

import { useEffect, useRef } from 'react';

import { getAutocompleteOptionId } from '@/hooks/useAutocompleteNavigation';
import { cn } from '@/utils/cn';
import { type SearchCandidate } from '@/utils/getArtistAlias';

interface SearchAutocompleteProps {
  autoCompleteList: SearchCandidate[];
  onSelect: (value: string) => void;
  /** 키보드로 이동 중인 후보. 아무것도 고르지 않은 상태는 -1 */
  activeIndex: number;
  onActiveIndexChange: (index: number) => void;
  /** 입력창의 aria-controls / aria-activedescendant 가 가리키는 id */
  listboxId: string;
  className?: string;
}

/**
 * 한 번에 보이는 후보 수. 그 이상은 목록 안에서 스크롤한다.
 * 드롭다운이 absolute라 길어지면 페이지 바닥을 넘어 바깥 스크롤바가 생겼다(투표 화면 가수 검색).
 * 높이 = 항목(py-2 + text-sm 20px = 2.25rem) × 개수 + ul 위아래 여백(py-1 = 0.5rem).
 */
const VISIBLE_COUNT = 5;
const LIST_MAX_HEIGHT = `calc(${VISIBLE_COUNT} * 2.25rem + 0.5rem)`;

export default function SearchAutocomplete({
  autoCompleteList,
  onSelect,
  activeIndex,
  onActiveIndexChange,
  listboxId,
  className,
}: SearchAutocompleteProps) {
  const listRef = useRef<HTMLUListElement>(null);

  // 키보드(↑↓)로 6번째 이후 후보로 가면 목록 밖으로 나가 보이지 않는다. 활성 후보를 보이는 칸 안으로 당긴다.
  // scrollIntoView를 쓰지 않는 이유: 목록이 화면 아래(하단 탭바 뒤)에 걸쳐 있으면 페이지까지 같이 굴러간다.
  // 목록의 scrollTop만 직접 맞춰 바깥 스크롤은 건드리지 않는다.
  useEffect(() => {
    const list = listRef.current;
    if (!list || activeIndex < 0) return;
    const option = list.children.item(activeIndex);
    if (!(option instanceof HTMLElement)) return;

    const top = option.offsetTop;
    const bottom = top + option.offsetHeight;
    if (top < list.scrollTop) {
      list.scrollTop = top;
    } else if (bottom > list.scrollTop + list.clientHeight) {
      list.scrollTop = bottom - list.clientHeight;
    }
  }, [activeIndex]);

  if (autoCompleteList.length === 0) return null;

  return (
    <div
      className={cn(
        'bg-popover text-popover-foreground absolute top-full left-0 z-50 mt-1 w-full overflow-hidden rounded-md border shadow-md',
        className,
      )}
    >
      {/* listbox 안의 항목은 option 이어야 한다. button 을 두면 포커스가 입력창을 떠나
          aria-activedescendant 방식(포커스는 입력창에 두고 활성 후보만 가리키는 것)이 깨진다. */}
      {/* overscroll-contain: 목록 끝까지 스크롤한 뒤 손가락을 더 밀어도 뒤의 페이지가 같이 움직이지 않게 한다. */}
      <ul
        ref={listRef}
        id={listboxId}
        role="listbox"
        aria-label="아티스트 검색어 추천"
        className="overflow-y-auto overscroll-contain py-1"
        style={{ maxHeight: LIST_MAX_HEIGHT }}
      >
        {autoCompleteList.map((item, index) => (
          <li
            key={`${item.value}-${item.label}`}
            id={getAutocompleteOptionId(listboxId, index)}
            role="option"
            aria-selected={index === activeIndex}
            className={cn(
              'flex w-full cursor-pointer items-center gap-2 px-4 py-2 text-left text-sm select-none',
              index === activeIndex && 'bg-accent text-accent-foreground',
            )}
            // 클릭으로 입력창의 포커스가 빠지면 드롭다운이 먼저 닫혀 선택이 취소된다.
            onMouseDown={e => e.preventDefault()}
            onMouseEnter={() => onActiveIndexChange(index)}
            onClick={() => onSelect(item.value)}
          >
            <span>{item.label}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
