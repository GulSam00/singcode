import { NextResponse } from 'next/server';

import createClient from '@/lib/supabase/server';
import { ApiResponse } from '@/types/apiRoute';
import { ArtistVoteLive } from '@/types/artistVote';

// 진행 중인 달의 1~3위와 득표 합계. 비로그인도 본다.
//
// 집계는 DB 함수(get_artist_vote_live, artist-vote-live.sql)가 한다. 이 라우트에서 artist_votes를
// 직접 읽지 않는 이유: RLS가 이번 달 남의 투표를 가리고 있어 anon 키로는 합계를 낼 수 없고,
// 가린 걸 풀면 누가 얼마를 걸었는지까지 새어 나간다. 함수는 합계만 돌려준다.
// 공개 마감(그달 마지막 14일) 판단도 함수가 한다 — 시계를 한곳에서만 읽어야 경계가 어긋나지 않는다.
export async function GET(): Promise<NextResponse<ApiResponse<ArtistVoteLive>>> {
  try {
    const supabase = await createClient();

    const { data, error } = await supabase.rpc('get_artist_vote_live');

    if (error) throw error;
    if (!data) throw new Error('get_artist_vote_live returned no data');

    return NextResponse.json({ success: true, data: data as ArtistVoteLive });
  } catch (error) {
    console.error('Error in GET artist vote live:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to get live artist votes' },
      { status: 500 },
    );
  }
}
