'use client';

import { ReactNode, createContext, useCallback, useContext, useMemo } from 'react';
import { toast } from 'sonner';

import useSaveSongModal from '@/hooks/useSaveSongModal';
import {
  useSongUserStateQuery,
  useToggleLikeStateMutation,
  useToggleToSingStateMutation,
} from '@/queries/songUserStateQuery';
import useAuthStore from '@/stores/useAuthStore';
import useFooterAnimateStore from '@/stores/useFooterAnimateStore';
import useGuestToSingStore from '@/stores/useGuestToSingStore';
import { Song } from '@/types/song';

import AddFolderModal from './AddFolderModal';

export interface SongUserState {
  isToSing: boolean;
  isLike: boolean;
  isSave: boolean;
}

interface SongCardActionsContextValue {
  getUserState: (songId: string) => SongUserState;
  toggleToSing: (song: Song) => void;
  toggleLike: (song: Song) => void;
  openSave: (song: Song) => void;
}

const SongCardActionsContext = createContext<SongCardActionsContextValue | null>(null);

/**
 * 검색 외 화면(차트·최신곡·부를 곡)의 곡 카드에 사용자 상태와 토글 동작을 공급한다.
 *
 * - 상태: 로그인 사용자는 `/api/songs/user-state`의 id 집합을 한 번 받아 판정한다.
 *   곡 목록 API마다 사용자 테이블을 조인하면 공용 차트 응답이 사용자별로 갈라져 캐시를 못 쓴다.
 *   게스트의 부를 곡은 localStorage(useGuestToSingStore)에서 판정한다.
 * - 재생목록 모달은 카드마다 두지 않고 여기 하나만 둔다.
 *
 * 카드가 목록 길이만큼(TOP100) 있으므로 판정은 Set 조회(O(1))로 한다.
 */
export function SongCardActionsProvider({ children }: { children: ReactNode }) {
  const { isAuthenticated } = useAuthStore();
  const { setFooterAnimateKey } = useFooterAnimateStore();
  const { guestToSingSongs, addGuestToSingSong, removeGuestToSingSong } = useGuestToSingStore();

  const { data: userState } = useSongUserStateQuery(isAuthenticated);
  const { mutate: mutateToSing } = useToggleToSingStateMutation();
  const { mutate: mutateLike } = useToggleLikeStateMutation();

  // 검색 화면과 달리 결과 캐시를 낙관적으로 고칠 대상이 없어 query 인자는 비워 둔다.
  const {
    saveModalType,
    setSaveModalType,
    selectedSaveSong,
    handleToggleSave,
    postSaveSong,
    patchSaveSong,
  } = useSaveSongModal('', 'all');

  const sets = useMemo(() => {
    const toSingIds = isAuthenticated
      ? (userState?.toSingIds ?? [])
      : guestToSingSongs.map(item => item.songs.id);

    return {
      toSing: new Set(toSingIds),
      like: new Set(isAuthenticated ? (userState?.likeIds ?? []) : []),
      save: new Set(isAuthenticated ? (userState?.saveIds ?? []) : []),
    };
  }, [isAuthenticated, userState, guestToSingSongs]);

  const getUserState = useCallback(
    (songId: string): SongUserState => ({
      isToSing: sets.toSing.has(songId),
      isLike: sets.like.has(songId),
      isSave: sets.save.has(songId),
    }),
    [sets],
  );

  const toggleToSing = useCallback(
    (song: Song) => {
      const isToSing = sets.toSing.has(song.id);

      // 게스트도 부를 곡은 담을 수 있다 — 로그인하면 useMergeGuestToSing이 계정으로 옮긴다.
      if (!isAuthenticated) {
        if (isToSing) {
          removeGuestToSingSong(song.id);
        } else {
          addGuestToSingSong(song);
          setFooterAnimateKey('TOSING');
        }
        return;
      }

      if (!isToSing) setFooterAnimateKey('TOSING');
      mutateToSing({ songId: song.id, method: isToSing ? 'DELETE' : 'POST' });
    },
    [
      sets,
      isAuthenticated,
      addGuestToSingSong,
      removeGuestToSingSong,
      setFooterAnimateKey,
      mutateToSing,
    ],
  );

  const toggleLike = useCallback(
    (song: Song) => {
      if (!isAuthenticated) {
        toast.error('로그인하고 곡을 저장해보세요!');
        return;
      }

      const isLike = sets.like.has(song.id);
      if (!isLike) setFooterAnimateKey('INFO');
      mutateLike({ songId: song.id, method: isLike ? 'DELETE' : 'POST' });
    },
    [sets, isAuthenticated, setFooterAnimateKey, mutateLike],
  );

  const openSave = useCallback(
    (song: Song) => {
      // 비로그인 안내는 handleToggleSave가 한다.
      handleToggleSave(song, sets.save.has(song.id) ? 'PATCH' : 'POST');
    },
    [sets, handleToggleSave],
  );

  const value = useMemo(
    () => ({ getUserState, toggleToSing, toggleLike, openSave }),
    [getUserState, toggleToSing, toggleLike, openSave],
  );

  return (
    <SongCardActionsContext.Provider value={value}>
      {children}

      {selectedSaveSong && (
        <AddFolderModal
          modalType={saveModalType}
          closeModal={() => setSaveModalType('')}
          song={selectedSaveSong}
          postSaveSong={postSaveSong}
          patchSaveSong={patchSaveSong}
        />
      )}
    </SongCardActionsContext.Provider>
  );
}

export function useSongCardActions() {
  const context = useContext(SongCardActionsContext);
  if (!context) {
    // 조용히 기본값으로 떨어지면 버튼이 눌려도 아무 일도 안 일어나 원인을 찾기 어렵다.
    throw new Error('useSongCardActions는 SongCardActionsProvider 안에서만 쓸 수 있어요.');
  }
  return context;
}
