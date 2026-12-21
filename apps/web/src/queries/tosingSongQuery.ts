import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import {
  deleteToSingSong,
  getToSingSong,
  patchToSingSong,
  postToSingSongArray,
  postToSingSongMerge,
} from '@/lib/api/tosing';
import { SONG_USER_STATE_KEY } from '@/queries/songUserStateQuery';
import { ToSingSong } from '@/types/song';

// 부를 노래 목록 가져오기
export function useToSingSongQuery(isAuthenticated: boolean, guestToSingSongs: ToSingSong[]) {
  return useQuery({
    queryKey: isAuthenticated
      ? ['toSingSong']
      : ['toSingSong', 'guest', guestToSingSongs.map(song => song.songs.id)],
    queryFn: async () => {
      if (isAuthenticated) {
        const response = await getToSingSong();
        if (!response.success) {
          return [];
        }
        return response.data || [];
      } else {
        // 게스트의 경우 로컬 스토리지 데이터 반환 (서버 요청 X)
        return guestToSingSongs;
      }
    },
  });
}

// 부를 노래 추가
export function usePostToSingSongMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (songIds: string[]) => postToSingSongArray({ songIds }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['toSingSong'] });
      queryClient.invalidateQueries({ queryKey: ['searchSong'] });
      queryClient.invalidateQueries({ queryKey: SONG_USER_STATE_KEY });
    },
    onError: error => {
      console.error('error', error);
      alert(error.message ?? 'POST 실패');
    },
  });
}

// 게스트로 담아둔 곡을 로그인 계정으로 병합
// 실패해도 로컬을 비우지 않아야 재시도가 가능하므로, 성공 판정은 호출부에서 한다.
export function useMergeGuestToSingMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (songIds: string[]) => postToSingSongMerge({ songIds }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['toSingSong'] });
      queryClient.invalidateQueries({ queryKey: ['searchSong'] });
      queryClient.invalidateQueries({ queryKey: SONG_USER_STATE_KEY });
    },
    onError: error => {
      // 사용자가 시킨 동작이 아니라 배경에서 도는 병합이라 alert로 막지 않는다
      console.error('게스트 부를 곡 병합 실패:', error);
    },
  });
}

// 부를 노래 삭제
export function useDeleteToSingSongMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (songId: string) => deleteToSingSong({ songId }),
    onMutate: async (songId: string) => {
      await queryClient.cancelQueries({ queryKey: ['toSingSong'] });
      const prev = queryClient.getQueryData(['toSingSong']);
      queryClient.setQueryData(['toSingSong'], (old: ToSingSong[] | undefined) => {
        return (old ?? []).filter(song => song.songs.id !== songId);
      });
      return { prev };
    },
    onError: (error, variables, context) => {
      console.error('error', error);
      alert(error.message ?? 'DELETE 실패');
      queryClient.setQueryData(['toSingSong'], context?.prev);
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ['searchSong'] });
      queryClient.invalidateQueries({ queryKey: SONG_USER_STATE_KEY });
    },
  });
}

// 부를 노래 순서 변경
export function usePatchToSingSongMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      songId,
      newWeight,
    }: {
      songId: string;
      newWeight: number;
      newItems: ToSingSong[];
    }) => patchToSingSong({ songId, newWeight }),
    onMutate: async ({ songId, newWeight, newItems }) => {
      await queryClient.cancelQueries({ queryKey: ['toSingSong'] });
      const prev = queryClient.getQueryData(['toSingSong']);
      // 이동된 항목의 order_weight를 newWeight로 반영해 stale 방지
      const optimisticItems = newItems.map(item =>
        item.songs.id === songId ? { ...item, order_weight: newWeight } : item,
      );
      queryClient.setQueryData(['toSingSong'], optimisticItems);
      return { prev };
    },
    onError: (error, variables, context) => {
      console.error('error', error);
      alert(error.message ?? 'PATCH 실패');
      queryClient.setQueryData(['toSingSong'], context?.prev);
    },
  });
}
