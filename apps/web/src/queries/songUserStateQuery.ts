import { QueryClient, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';

import { deleteLikeSong, postLikeSong } from '@/lib/api/likeSong';
import { getSongUserState } from '@/lib/api/songUserState';
import { deleteToSingSong, postToSingSong } from '@/lib/api/tosing';
import { ApiResponse } from '@/types/apiRoute';
import { Method } from '@/types/common';
import { SongUserStateIds } from '@/types/song';

export const SONG_USER_STATE_KEY = ['songUserState'] as const;

// 같은 키로 묶어 두면 "아직 끝나지 않은 토글이 있는지"를 isMutating으로 물을 수 있다.
const TOGGLE_MUTATION_KEY = ['songUserState', 'toggle'] as const;

type StateField = keyof SongUserStateIds;

interface ToggleVariables {
  songId: string;
  method: Extract<Method, 'POST' | 'DELETE'>;
}

interface ToggleContext {
  prev: SongUserStateIds | undefined;
}

const EMPTY_STATE: SongUserStateIds = { toSingIds: [], likeIds: [], saveIds: [] };

/**
 * 로그인 사용자의 부를 곡·즐겨찾기·재생목록 id 목록.
 * 게스트는 서버에 상태가 없으므로 요청하지 않는다(부를 곡은 localStorage에서 따로 판정).
 */
export function useSongUserStateQuery(isAuthenticated: boolean) {
  return useQuery({
    queryKey: SONG_USER_STATE_KEY,
    queryFn: async () => {
      const response = await getSongUserState();
      if (!response.success) {
        throw new Error(response.error ?? '곡 상태를 불러오지 못했어요.');
      }
      return response.data;
    },
    enabled: isAuthenticated,
  });
}

/** 성공 응답이 아니면 예외로 바꿔 onError(롤백)로 흘려보낸다. */
const assertSuccess = (response: ApiResponse<void>) => {
  if (!response.success) {
    throw new Error(response.error ?? '요청에 실패했어요.');
  }
};

const applyToggle = (
  state: SongUserStateIds,
  field: StateField,
  { songId, method }: ToggleVariables,
): SongUserStateIds => {
  const withoutSong = state[field].filter(id => id !== songId);
  return {
    ...state,
    [field]: method === 'POST' ? [...withoutSong, songId] : withoutSong,
  };
};

/**
 * 부를 곡·즐겨찾기 토글의 공통 뼈대 — 낙관적 갱신, 실패 시 롤백, 끝나면 재검증.
 *
 * 연타로 토글이 겹치면 먼저 끝난 요청의 재검증 결과가 뒤에 남은 요청의 낙관적 상태를
 * 덮어써 버튼이 깜빡인다. 마지막 토글이 끝났을 때만 재검증한다.
 */
type SongRequest = (body: { songId: string }) => Promise<ApiResponse<void>>;

function useToggleUserStateMutation(
  field: StateField,
  requests: { post: SongRequest; delete: SongRequest },
  relatedKeys: readonly (readonly string[])[],
) {
  const queryClient = useQueryClient();

  return useMutation<void, Error, ToggleVariables, ToggleContext>({
    mutationKey: TOGGLE_MUTATION_KEY,
    mutationFn: async ({ songId, method }) => {
      const request = method === 'POST' ? requests.post : requests.delete;
      assertSuccess(await request({ songId }));
    },
    onMutate: async variables => {
      await queryClient.cancelQueries({ queryKey: SONG_USER_STATE_KEY });
      const prev = queryClient.getQueryData<SongUserStateIds>(SONG_USER_STATE_KEY);

      queryClient.setQueryData<SongUserStateIds>(SONG_USER_STATE_KEY, old =>
        applyToggle(old ?? EMPTY_STATE, field, variables),
      );

      return { prev };
    },
    onError: (error, _variables, context) => {
      console.error(`${field} 토글 실패:`, error);
      toast.error('요청에 실패했어요. 잠시 후 다시 시도해주세요.');
      queryClient.setQueryData(SONG_USER_STATE_KEY, context?.prev);
    },
    onSettled: () => {
      // 지금 끝나는 이 요청도 isMutating에 1로 잡힌다.
      if (queryClient.isMutating({ mutationKey: TOGGLE_MUTATION_KEY }) > 1) return;
      invalidateSongUserState(queryClient, relatedKeys);
    },
  });
}

/** 사용자 상태와, 같은 정보를 다른 모양으로 들고 있는 목록 캐시를 함께 무효화한다. */
export function invalidateSongUserState(
  queryClient: QueryClient,
  relatedKeys: readonly (readonly string[])[] = [],
) {
  queryClient.invalidateQueries({ queryKey: SONG_USER_STATE_KEY });
  // 검색 결과도 곡마다 isToSing·isLike·isSave를 들고 있어 함께 낡는다.
  queryClient.invalidateQueries({ queryKey: ['searchSong'] });
  relatedKeys.forEach(queryKey => queryClient.invalidateQueries({ queryKey }));
}

export function useToggleToSingStateMutation() {
  return useToggleUserStateMutation(
    'toSingIds',
    { post: postToSingSong, delete: deleteToSingSong },
    [['toSingSong']],
  );
}

export function useToggleLikeStateMutation() {
  return useToggleUserStateMutation('likeIds', { post: postLikeSong, delete: deleteLikeSong }, [
    ['likeSong'],
  ]);
}
