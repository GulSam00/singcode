import { NextResponse } from 'next/server';

import createClient from '@/lib/supabase/server';
import { ApiResponse } from '@/types/apiRoute';
import { SongUserStateIds } from '@/types/song';
import { getAuthenticatedUser } from '@/utils/getAuthenticatedUser';

/**
 * 로그인 사용자의 부를 곡·즐겨찾기·재생목록 곡 id 목록.
 *
 * 차트·최신곡·부를 곡 카드가 "이미 담은 곡인지"를 판정하는 데 쓴다.
 * 곡 목록 API마다 사용자 테이블을 조인하는 대신 id만 한 번 받아 클라이언트가 판정하면
 * 차트(공용 캐시)와 사용자 상태(개인 캐시)를 따로 캐시할 수 있고, 응답도 id 문자열뿐이라 가볍다.
 */
export async function GET(): Promise<NextResponse<ApiResponse<SongUserStateIds>>> {
  try {
    const supabase = await createClient();
    const userId = await getAuthenticatedUser(supabase);

    // 세 테이블은 서로 독립이라 병렬로 조회한다.
    const [tosings, likes, saves] = await Promise.all([
      supabase.from('tosings').select('song_id').eq('user_id', userId),
      supabase.from('like_activities').select('song_id').eq('user_id', userId),
      supabase.from('save_activities').select('song_id').eq('user_id', userId),
    ]);

    const failed = [tosings, likes, saves].find(result => result.error);
    if (failed?.error) throw failed.error;

    const toIds = (rows: { song_id: string }[] | null) => (rows ?? []).map(row => row.song_id);

    return NextResponse.json({
      success: true,
      data: {
        toSingIds: toIds(tosings.data),
        likeIds: toIds(likes.data),
        // 한 곡이 여러 재생목록에 들어 있을 수 있어 중복을 걷어낸다.
        saveIds: [...new Set(toIds(saves.data))],
      },
    });
  } catch (error) {
    if (error instanceof Error && error.cause === 'auth') {
      return NextResponse.json(
        { success: false, error: 'User not authenticated' },
        { status: 401 },
      );
    }

    console.error('Error in user-state API:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to get song user state' },
      { status: 500 },
    );
  }
}
