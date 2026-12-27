import { NextResponse } from 'next/server';

import createClient from '@/lib/supabase/server';
import { ApiResponse } from '@/types/apiRoute';
import { Song, ToSingSong } from '@/types/song';
import { getAuthenticatedUser } from '@/utils/getAuthenticatedUser';
import { SongImageEmbed, withSongImageUrl } from '@/utils/songImage';

export async function GET(): Promise<NextResponse<ApiResponse<ToSingSong[]>>> {
  try {
    const supabase = await createClient();
    const userId = await getAuthenticatedUser(supabase);

    // SongCard → SongSummary가 SongBadges를 그리므로 badges를 빼면 뱃지가 조용히 비어 보인다.
    // (게스트 목록 api/songs/tosing/guest는 select('*')라 이미 들어 있다)
    const { data, error } = await supabase
      .from('tosings')
      .select(
        `
        order_weight,
        songs (
          id,
          title,
          artist,
          title_ko,
          artist_ko,
          num_tj,
          num_ky,
          badges,
          song_images ( asset_path )
        )
      `,
      )
      .eq('user_id', userId)
      .order('order_weight')
      .returns<
        { order_weight: number; songs: (Song & { song_images?: SongImageEmbed }) | null }[]
      >();

    if (error) {
      return NextResponse.json(
        {
          success: false,
          error: error?.message || 'Unknown error',
        },
        { status: 500 },
      );
    }

    // 곡이 지워진 행(songs null)은 카드로 그릴 수 없어 뺀다.
    const toSingSongs: ToSingSong[] = data
      .filter(
        (row): row is typeof row & { songs: NonNullable<typeof row.songs> } => row.songs !== null,
      )
      .map(row => ({ order_weight: row.order_weight, songs: withSongImageUrl(row.songs) }));

    return NextResponse.json({ success: true, data: toSingSongs });
  } catch (error) {
    if (error instanceof Error && error.cause === 'auth') {
      return NextResponse.json(
        {
          success: false,
          error: 'User not authenticated',
        },
        { status: 401 },
      );
    }

    console.error('Error in tosing API:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to get tosing songs' },
      { status: 500 },
    );
  }
}

export async function POST(request: Request): Promise<NextResponse<ApiResponse<void>>> {
  try {
    const supabase = await createClient();
    const userId = await getAuthenticatedUser(supabase);

    const { songId } = await request.json();

    const { data: maxRow, error: maxError } = await supabase
      .from('tosings')
      .select('order_weight')
      .eq('user_id', userId)
      .order('order_weight', { ascending: false })
      .limit(1);

    if (maxError) throw maxError;

    const lastWeight = maxRow?.[0]?.order_weight ?? 0;
    const newWeight = lastWeight + 1;

    const { error } = await supabase
      .from('tosings')
      .insert({ user_id: userId, song_id: songId, order_weight: newWeight });

    if (error) throw error;

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Error in tosing API:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to post tosing song' },
      { status: 500 },
    );
  }
}

export async function PATCH(request: Request): Promise<NextResponse<ApiResponse<void>>> {
  try {
    const supabase = await createClient();
    const userId = await getAuthenticatedUser(supabase);

    const { songId, newWeight } = await request.json();

    if (!songId || newWeight === undefined) {
      return NextResponse.json(
        { success: false, error: 'Missing songId or newSequence' },
        { status: 400 },
      );
    }

    const { error } = await supabase
      .from('tosings')
      .update({ order_weight: newWeight })
      .match({ user_id: userId, song_id: songId });

    if (error) throw error;

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Error in tosing API:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to patch tosing song' },
      { status: 500 },
    );
  }
}

export async function DELETE(request: Request): Promise<NextResponse<ApiResponse<void>>> {
  try {
    const supabase = await createClient();
    const userId = await getAuthenticatedUser(supabase);

    const { songId } = await request.json();

    const { error } = await supabase
      .from('tosings')
      .delete()
      .match({ user_id: userId, song_id: songId });

    if (error) throw error;

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Error in tosing API:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to delete tosing song' },
      { status: 500 },
    );
  }
}
