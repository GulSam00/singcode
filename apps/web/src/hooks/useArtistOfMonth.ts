import { useCallback } from 'react';

import { useCurrentArtistOfMonthQuery } from '@/queries/artistVoteQuery';

/** 'YYYY-MM-DD'(매월 1일) → "12월의 아티스트" */
export const toArtistOfMonthLabel = (month: string) => `${Number(month.slice(5, 7))}월의 아티스트`;

/**
 * 가장 최근에 확정된 이달의 아티스트와, 곡이 그 아티스트의 곡인지 판별하는 함수.
 *
 * 검색 화면 카드와 곡 카드 리본이 같은 쿼리 키를 공유하므로, 목록에 카드가 수십 장이어도
 * 요청은 한 번만 나간다(staleTime 30분). 판별은 songs.artist와 artists.name의 완전 일치다 —
 * 두 값 모두 TJ 표기라 정규화 없이 비교한다. 피처링처럼 여러 가수가 한 칸에 적힌 곡은
 * 일부러 잡지 않는다. 부분 일치로 넓히면 이름이 짧은 가수("비")가 엉뚱한 곡에 붙는다.
 */
export default function useArtistOfMonth() {
  const { data: winner = null } = useCurrentArtistOfMonthQuery();

  const isArtistOfMonth = useCallback(
    (artist: string) => winner !== null && artist === winner.artist,
    [winner],
  );

  return {
    winner,
    label: winner ? toArtistOfMonthLabel(winner.month) : null,
    isArtistOfMonth,
  };
}
