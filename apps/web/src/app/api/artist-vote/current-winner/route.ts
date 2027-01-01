import { NextResponse } from 'next/server';

import createClient from '@/lib/supabase/server';
import { ApiResponse } from '@/types/apiRoute';
import { CurrentArtistOfMonth } from '@/types/artistVote';

interface LatestWinnerRow {
  artist: string;
  vote_month: string;
  artists: { name_ko: string | null; image_url: string | null } | null;
}

// 가장 최근에 확정된 1위 아티스트 — 검색 화면 카드와 곡 카드 리본이 함께 쓴다.
// 곡 카드는 목록의 카드 수만큼 이 값을 읽으므로, 응답은 한 행으로 가볍게 유지하고
// 표기·사진은 artists 임베드로 같은 요청에 실어 보낸다(요청을 둘로 나누지 않는다).
export async function GET(): Promise<NextResponse<ApiResponse<CurrentArtistOfMonth | null>>> {
  try {
    const supabase = await createClient();

    const { data: latest, error: latestError } = await supabase
      .from('monthly_artist_rankings')
      .select('artist, vote_month, artists(name_ko, image_url)')
      .eq('rank', 1)
      .order('vote_month', { ascending: false })
      .limit(1)
      .maybeSingle<LatestWinnerRow>();

    if (latestError) throw latestError;
    if (!latest) {
      return NextResponse.json({ success: true, data: null });
    }

    const nameKo = latest.artists?.name_ko ?? null;

    return NextResponse.json({
      success: true,
      data: {
        artist: latest.artist,
        artistKo: nameKo && nameKo !== latest.artist ? nameKo : null,
        imageUrl: latest.artists?.image_url ?? null,
        month: latest.vote_month,
      },
    });
  } catch (error) {
    console.error('Error in GET current artist of month:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to get current artist of month' },
      { status: 500 },
    );
  }
}
