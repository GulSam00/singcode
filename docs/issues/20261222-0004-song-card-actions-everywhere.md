---
id: 20261222-0004-song-card-actions-everywhere
title: 검색 카드의 기능(복사·펼치기 5개 기능)을 부를 곡·차트 카드에도 넣기
status: todo
priority: medium
created: 2026-12-21
external:
---

## 맥락

검색 결과 카드(`apps/web/src/app/search/SearchResultCard.tsx`)에만 있는 기능을 다른 곡 카드에도 넣는다(사용자 요청).

- 제목·가수 클릭 → 클립보드 복사 (한글 표기·원어 각각)
- 펼치기(ChevronDown) → `SongActionButtons` 5개: 부를 곡 추가/제거, 즐겨찾기, 재생목록 저장, 홍보하기, 수정 요청 + `SongCommentSection`(댓글)

지금 다른 카드는 `SongSummary`(표시만)를 쓴다.

| 카드         | 파일                                  | 지금                                             | 비고                                             |
| ------------ | ------------------------------------- | ------------------------------------------------ | ------------------------------------------------ |
| 부를 곡      | `app/tosing/SongCard.tsx`             | 표시 + 맨 위/맨 아래/삭제 + 드래그 정렬(dnd-kit) | 이미 부를 곡이라 "부를 곡 추가"는 곧 삭제와 같다 |
| TJ·인기 차트 | `app/chart/ChartRankItem.tsx`         | 순위 + 표시                                      |                                                  |
| 최신곡       | `app/chart/recent/RecentSongCard.tsx` | 표시                                             |                                                  |

**설계 시 고려할 것**

- **DRY**: 복사·펼치기·액션 버튼·모달(수정 요청, 홍보)·댓글을 `SearchResultCard`에서 공용 컴포넌트(예: `components/SongCard/ExpandableSongCard`)로 뽑고, 카드별 차이(순위 칸, 드래그 핸들, 정렬 버튼)는 슬롯/props로 받는다.
- **사용자 상태(isToSing·isLike·isSave)**: 검색은 `api/search`가 곡마다 계산해 준다. 차트·최신곡 API는 주지 않는다.
  곡 목록마다 조인하기보다, 로그인 사용자의 부를 곡·즐겨찾기·저장 곡 **id 집합을 한 번 받아 클라이언트에서 판정**하는 편이 네트워크·캐시에 유리하다
  (TanStack Query로 캐시, 토글 시 낙관적 갱신). 이미 있는 훅·쿼리 키를 먼저 확인한다.
- **비로그인**: 검색 카드처럼 `withAuth`로 토스트 안내. 게스트 부를 곡(localStorage) 경로도 맞춘다.
- **부를 곡 카드**: 드래그 정렬과 펼치기가 충돌하지 않게(핸들만 드래그), "부를 곡 추가/제거" 버튼은 삭제와 중복이니 숨기거나 삭제로 대체.
- **차트 목록 길이**: TOP100에 카드마다 댓글 섹션을 미리 불러오면 안 된다 — 펼칠 때만 로드(지금 `SongCommentSection`이 `isExpanded`로 지연 로드하는지 확인).
- 가이드 투어(`data-tour="card-expand-toggle"`)·데모 카드(`isDemo`)가 깨지지 않게.

## 완료 조건

- [ ] 공용 카드 컴포넌트 추출, 검색 카드를 그걸로 교체 (동작 변화 없음)
- [ ] 차트(`ChartRankItem`)·최신곡(`RecentSongCard`)에 적용
- [ ] 부를 곡(`tosing/SongCard`)에 적용 (드래그·정렬 버튼 유지)
- [ ] 사용자 상태(isToSing·isLike·isSave)를 id 집합 쿼리로 판정, 토글 후 화면 갱신
- [ ] 비로그인·게스트 동작 확인
- [ ] lint·tsc·build 통과, 실제 화면 확인(사용자)

## 로그

- 2026-12-21: 등록 (사용자 요청)
