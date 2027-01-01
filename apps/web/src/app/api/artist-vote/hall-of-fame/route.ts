import { NextResponse } from 'next/server';

import { HallOfFameSourceRow, rankHallOfFame } from '@/app/api/artist-vote/_lib/rankHallOfFame';
import createClient from '@/lib/supabase/server';
import { ApiResponse } from '@/types/apiRoute';
import { HallOfFameResponse } from '@/types/artistVote';

/**
 * 명예의 전당: 역대 순위(별 → 포인트) 10위까지 + 연간 달력용 월별 1위.
 *
 * 확정된 달 전체를 읽어 서버에서 합친다. 한 달에 최대 30행이라 10년을 쌓아도 3,600행 수준이고,
 * 정렬 규칙을 SQL 뷰로 빼면 규칙을 고칠 때마다 DB 변경이 필요해진다.
 * 기록이 훨씬 커지면 그때 집계 뷰(또는 RPC)로 옮긴다.
 */

/**
 * PostgREST는 한 번에 최대 1,000행(Supabase 기본 max_rows)만 돌려주고 넘치는 건 조용히 자른다.
 * 약 3년이면 그 선을 넘으므로 페이지로 나눠 끝까지 읽는다. 자르면 오래된 달의 별·포인트가 빠진다.
 */
const PAGE_SIZE = 1000;
export async function GET(): Promise<NextResponse<ApiResponse<HallOfFameResponse>>> {
  try {
    const supabase = await createClient();

    const rows: HallOfFameSourceRow[] = [];
    for (let from = 0; ; from += PAGE_SIZE) {
      const { data, error } = await supabase
        .from('monthly_artist_rankings')
        .select('vote_month, rank, artist, total_votes, artists(name_ko, image_url)')
        // 페이지 경계에서 행이 겹치거나 빠지지 않도록 유일한 순서(월 + 순위)로 고정한다.
        .order('vote_month', { ascending: true })
        .order('rank', { ascending: true })
        .range(from, from + PAGE_SIZE - 1)
        .returns<HallOfFameSourceRow[]>();

      if (error) throw error;
      rows.push(...(data ?? []));
      if (!data || data.length < PAGE_SIZE) break;
    }

    return NextResponse.json({ success: true, data: rankHallOfFame(rows) });
  } catch (error) {
    console.error('Error in GET artist hall of fame:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to get hall of fame' },
      { status: 500 },
    );
  }
}
