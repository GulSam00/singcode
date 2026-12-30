import { getClient } from './getClient';

// PostgREST는 delete 필터를 쿼리스트링에 실으므로 id를 너무 많이 넣으면 URL 길이 제한에 걸린다.
const IDS_PER_REQUEST = 100;

async function deleteByIds(table: string, column: string, ids: string[]) {
  const supabase = getClient();
  let deleted = 0;

  for (let i = 0; i < ids.length; i += IDS_PER_REQUEST) {
    const chunk = ids.slice(i, i + IDS_PER_REQUEST);
    const { error } = await supabase.from(table).delete().in(column, chunk);

    if (error) {
      console.error(`${table} 삭제 실패:`, error);
      return { deleted, failed: ids.length - deleted };
    }

    deleted += chunk.length;
  }

  return { deleted, failed: 0 };
}

// invalid_ky_songs / verify_ky_songs는 별도 song_id 컬럼 없이
// PK인 id가 곧 songs.id를 참조한다 (FK: invalid_ky_song_id_fkey).
export async function deleteKyLogsBySongIdsDB(songIds: string[]) {
  const invalid = await deleteByIds('invalid_ky_songs', 'id', songIds);
  const verified = await deleteByIds('verify_ky_songs', 'id', songIds);

  return { invalid, verified };
}

export async function deleteSongsByIdsDB(songIds: string[]) {
  return deleteByIds('songs', 'id', songIds);
}

/** 금영 번호를 찾은 곡을 실패 목록에서 뺀다. 없는 행이면 아무 일도 하지 않는다. */
export async function deleteInvalidKYSongDB(id: string): Promise<boolean> {
  const supabase = getClient();

  const { error } = await supabase.from('invalid_ky_songs').delete().eq('id', id);

  if (error) {
    console.error('deleteInvalidKYSongDB error:', id, error);
    return false;
  }
  return true;
}

/** 번호를 비운 곡을 검증 완료 목록에서 뺀다. 나중에 새 번호가 들어오면 ky-verify가 다시 확인하게 하려는 것. */
export async function deleteVerifyKySongDB(id: string): Promise<boolean> {
  const supabase = getClient();

  const { error } = await supabase.from('verify_ky_songs').delete().eq('id', id);

  if (error) {
    console.error('deleteVerifyKySongDB error:', id, error);
    return false;
  }
  return true;
}
