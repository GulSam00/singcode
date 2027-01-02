import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

interface VoteLivePrefState {
  /** 투표 화면의 실시간 현황을 글자 순위표로 접어 둘지. 기기마다 기억한다. */
  isCollapsed: boolean;
  toggleCollapsed: () => void;
}

/**
 * 실시간 투표 현황의 접힘 상태. 서버에 저장할 만한 값이 아니라(계정보다 기기·화면 크기에 따른 취향)
 * localStorage에 둔다. 처음 렌더는 기본값(펼침)이고 저장값은 마운트 직후 반영된다.
 */
const useVoteLivePrefStore = create(
  persist<VoteLivePrefState>(
    set => ({
      isCollapsed: false,
      toggleCollapsed: () => set(state => ({ isCollapsed: !state.isCollapsed })),
    }),
    {
      name: 'vote_live_pref',
      storage: createJSONStorage(() => localStorage),
    },
  ),
);

export default useVoteLivePrefStore;
