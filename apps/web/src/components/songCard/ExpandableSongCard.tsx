'use client';

import { AnimatePresence, motion } from 'framer-motion';
import { ChevronDown } from 'lucide-react';
import { ReactNode, memo, useState } from 'react';
import { toast } from 'sonner';

import MarqueeText from '@/components/MarqueeText';
import ReportSongModal from '@/components/ReportSongModal';
import SongBadges from '@/components/SongBadges';
import SongCommentSection from '@/components/SongCommentSection';
import SongCover from '@/components/SongCover';
import SongPromotionModal from '@/components/SongPromotionModal';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import useArtistOfMonth from '@/hooks/useArtistOfMonth';
import useAuthStore from '@/stores/useAuthStore';
import { Song } from '@/types/song';
import { cn } from '@/utils/cn';
import { splitDisplay } from '@/utils/songDisplay';

import SongActionButtons from './SongActionButtons';

const COPYABLE_TEXT = 'hover:text-accent cursor-pointer hover:underline hover:underline-offset-4';

const KARAOKE_BRANDS = [
  { key: 'tj', label: 'TJ', chipClassName: 'bg-brand-tj/12', labelClassName: 'text-brand-tj' },
  { key: 'ky', label: '금영', chipClassName: 'bg-brand-ky/12', labelClassName: 'text-brand-ky' },
] as const;

export interface ExpandableSongCardProps<T extends Song> {
  song: T;
  isToSing: boolean;
  isLike: boolean;
  isSave: boolean;
  /** 가이드 투어용 가상 카드. 실제 곡이 아니므로 서버를 호출하는 영역을 끈다. */
  isDemo?: boolean;

  /** 없으면 부를 곡 버튼을 숨긴다(부를 곡 화면). */
  onToggleToSing?: (song: T) => void;
  onToggleLike: (song: T) => void;
  onClickSave: (song: T) => void;

  /**
   * card: 독립된 카드(검색·부를 곡). row: 목록의 한 줄(차트·최신곡) — 테두리 대신 아래 구분선.
   */
  variant?: 'card' | 'row';
  /** 본문 왼쪽에 붙는 요소. 차트 순위 뱃지 자리. */
  leading?: ReactNode;
  /** 번호 줄 아래에 항상 보이는 요소. 부를 곡 화면의 순서 이동·삭제 버튼 자리. */
  footer?: ReactNode;
  /**
   * false면 펼치기(액션 버튼·댓글)를 끄고 번호만 보여준다. 차트 허브 미리보기처럼
   * "훑어보고 전체 보기로 들어가는" 자리에서 쓴다. 기본값 true.
   */
  expandable?: boolean;
  className?: string;
}

/**
 * 곡 카드 공용 본문 — 제목·가수 복사, 펼치기(액션 버튼 + 댓글), 홍보·수정 요청 모달.
 *
 * 원래 검색 카드(SearchResultCard)에만 있던 기능이다. 화면마다 다른 요소(순위, 드래그 핸들,
 * 정렬 버튼)는 leading/footer 슬롯으로 받고, 사용자 상태와 토글 동작은 호출부가 주입한다 —
 * 검색은 검색 API가 곡마다 계산해 준 값을, 나머지 화면은 SongCardActionsProvider의 id 집합을 쓴다.
 */
function ExpandableSongCard<T extends Song>({
  song,
  isToSing,
  isLike,
  isSave,
  isDemo = false,

  onToggleToSing,
  onToggleLike,
  onClickSave,

  variant = 'card',
  leading,
  footer,
  expandable = true,
  className,
}: ExpandableSongCardProps<T>) {
  const { id, title, artist, title_ko, artist_ko, num_tj, num_ky, badges, image_url } = song;
  const titleParts = splitDisplay(title_ko, title);
  const artistParts = splitDisplay(artist_ko, artist);

  const { isAuthenticated } = useAuthStore();

  const [isReportOpen, setIsReportOpen] = useState(false);
  const [isPromotionOpen, setIsPromotionOpen] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);

  // 가상 곡(가이드 투어)은 실제 아티스트가 아니므로 리본을 달지 않는다.
  const { label: artistOfMonthLabel, isArtistOfMonth } = useArtistOfMonth();
  const showArtistOfMonth = !isDemo && !!artistOfMonthLabel && isArtistOfMonth(artist);

  const withAuth = (message: string, action: () => void) => () => {
    if (!isAuthenticated) {
      toast.error(message);
      return;
    }
    action();
  };

  const handleCopy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(`클립보드 복사`);
    } catch {
      // 권한 거부·비보안 컨텍스트(http)에서는 clipboard API가 거절된다.
      toast.error('복사에 실패했습니다.');
    }
  };

  const toggleExpanded = () => setIsExpanded(prev => !prev);

  const handleClickReport = withAuth('로그인하고 수정 요청에 참여해주세요!', () =>
    setIsReportOpen(true),
  );
  const handleClickPromotion = withAuth('로그인하고 곡 홍보 기능을 사용해보세요!', () =>
    setIsPromotionOpen(true),
  );

  // 번호가 카드를 여는 가장 큰 이유라 브랜드색이 옅게 깔린 칩으로 먼저 보이게 한다.
  // 번호 자릿수가 달라도 칩 너비가 흔들리지 않도록 tabular-nums를 쓴다.
  const karaokeNumbers = (
    <div className="flex gap-1.5">
      {KARAOKE_BRANDS.map(({ key, label, chipClassName, labelClassName }) => (
        <div
          key={key}
          className={cn(
            'flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm font-semibold tabular-nums',
            chipClassName,
          )}
        >
          <span className={cn('text-[11px] font-extrabold', labelClassName)}>{label}</span>
          {/* 금영 번호가 비어 있는 곡이 있어 자리만 남기지 않고 대시로 보여준다 */}
          <span>{(key === 'tj' ? num_tj : num_ky) || '-'}</span>
        </div>
      ))}
    </div>
  );

  const body = (
    <div className="flex min-w-0 flex-1 flex-col gap-4">
      {/* 노래 정보 */}
      <div className="flex flex-col gap-3">
        {/* 표지 + 제목 및 가수 — 제목·가수를 누르면 해당 표기를 복사한다 */}
        <div className="flex w-full items-start gap-3">
          <SongCover imageUrl={image_url} title={titleParts.primary} />
          <div className="flex min-w-0 flex-1 flex-col gap-0.5 truncate">
            {/* 같은 곡이 일반/MR/라이브로 나란히 나오므로 무엇이 다른지 알려준다 */}
            <SongBadges badges={badges} className="mb-0.5" />
            <MarqueeText
              className={cn('text-base font-medium', COPYABLE_TEXT)}
              onClick={() => handleCopy(titleParts.primary)}
            >
              {titleParts.primary}
            </MarqueeText>
            {titleParts.secondary && (
              <MarqueeText
                className={cn('text-muted-foreground text-xs', COPYABLE_TEXT)}
                onClick={() => handleCopy(title)}
              >
                {title}
              </MarqueeText>
            )}
            <MarqueeText
              className={cn('text-muted-foreground mt-0.5 text-sm', COPYABLE_TEXT)}
              onClick={() => handleCopy(artistParts.primary)}
            >
              {artistParts.primary}
            </MarqueeText>
            {artistParts.secondary && (
              <MarqueeText
                className={cn('text-muted-foreground/70 text-xs', COPYABLE_TEXT)}
                onClick={() => handleCopy(artist)}
              >
                {artist}
              </MarqueeText>
            )}
          </div>
        </div>

        {/* 노래방 번호 — 펼칠 수 있는 카드에서는 줄 전체가 펼치기 토글이다 */}
        {expandable ? (
          <div
            className="hover:bg-muted/40 active:bg-muted/60 flex cursor-pointer items-center justify-between rounded-lg py-0.5 transition-colors"
            onClick={toggleExpanded}
            data-tour="card-expand-toggle"
          >
            {karaokeNumbers}

            <Button
              variant="ghost"
              className="text-muted-foreground h-10 w-10"
              aria-label={isExpanded ? '곡 기능 접기' : '곡 기능 펼치기'}
              aria-expanded={isExpanded}
              onClick={e => {
                e.stopPropagation();
                toggleExpanded();
              }}
            >
              <ChevronDown
                className={cn(
                  'h-5 w-5 transition-transform duration-200',
                  isExpanded && 'rotate-180',
                )}
              />
            </Button>
          </div>
        ) : (
          // 토글이 없으니 hover·커서 같은 "눌러 보세요" 신호도 뺀다. 높이는 토글 줄(버튼 h-10 + py-0.5)과 맞춘다.
          <div className="flex h-11 items-center">{karaokeNumbers}</div>
        )}
      </div>

      {footer}

      {/* 버튼 영역 - 애니메이션 적용 */}
      <AnimatePresence>
        {expandable && isExpanded && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2, ease: 'easeInOut' }}
            className="overflow-hidden"
          >
            <SongActionButtons
              isToSing={isToSing}
              isLike={isLike}
              isSave={isSave}
              onToggleToSing={onToggleToSing && (() => onToggleToSing(song))}
              onToggleLike={() => onToggleLike(song)}
              onClickSave={() => onClickSave(song)}
              onClickPromotion={handleClickPromotion}
              onClickReport={handleClickReport}
            />

            {/* 펼쳤을 때만 마운트되므로 TOP100 목록이어도 댓글은 연 카드만 불러온다.
                가상 곡은 실제 id가 없어 댓글을 조회하면 안 된다. */}
            {!isDemo && <SongCommentSection songId={id} isExpanded={isExpanded} />}
          </motion.div>
        )}
      </AnimatePresence>

      {/* 모달은 열릴 때만 마운트한다 — 목록의 카드 수만큼 Dialog가 상주하지 않게 */}
      {isPromotionOpen && (
        <Dialog open onOpenChange={setIsPromotionOpen}>
          <DialogContent className="h-[600px] max-h-[calc(100dvh-2rem)] overflow-y-auto">
            <SongPromotionModal
              songId={id}
              title={title}
              artist={artist}
              title_ko={title_ko ?? null}
              artist_ko={artist_ko ?? null}
              handleClose={() => setIsPromotionOpen(false)}
            />
          </DialogContent>
        </Dialog>
      )}

      {isReportOpen && (
        <Dialog open onOpenChange={setIsReportOpen}>
          <DialogContent>
            <ReportSongModal
              songId={id}
              title={title}
              artist={artist}
              title_ko={title_ko}
              artist_ko={artist_ko}
              num_tj={num_tj}
              num_ky={num_ky}
              handleClose={() => setIsReportOpen(false)}
            />
          </DialogContent>
        </Dialog>
      )}
    </div>
  );

  // 카드 우측 상단 모서리에 붙는 금빛 리본. 모서리 둥글기를 카드와 맞춰 접힌 띠처럼 보이게 한다.
  const artistOfMonthRibbon = showArtistOfMonth && (
    <span className="pointer-events-none absolute top-0 right-0 z-10 rounded-bl-xl bg-gradient-to-r from-amber-200 to-amber-400 px-2.5 py-1 text-[10px] leading-none font-extrabold text-amber-950">
      {artistOfMonthLabel}
    </span>
  );

  if (variant === 'row') {
    return (
      <div
        className={cn(
          'relative flex items-start gap-4 border-b px-4 py-3 last:border-0',
          // 리본이 제목 줄을 덮지 않도록 리본 높이만큼 위를 띄운다. 긴 제목은 흐르는 글자라 가리면 끝이 잘린다.
          showArtistOfMonth && 'pt-7',
          className,
        )}
      >
        {artistOfMonthRibbon}
        {leading}
        {body}
      </div>
    );
  }

  return (
    <Card
      className={cn(
        'relative w-full flex-row gap-4 overflow-hidden p-4',
        showArtistOfMonth && 'border-amber-300 pt-8 dark:border-amber-500/70',
        className,
      )}
    >
      {artistOfMonthRibbon}
      {leading}
      {body}
    </Card>
  );
}

// memo는 제네릭 시그니처를 지우므로 원래 함수 타입으로 되돌려 준다.
export default memo(ExpandableSongCard) as typeof ExpandableSongCard;
