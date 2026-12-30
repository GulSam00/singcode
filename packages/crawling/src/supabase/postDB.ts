import {
  ArtistUpsert,
  KyCrawlTarget,
  KyVerifyTarget,
  LogData,
  Song,
  TjChartRankingInsert,
} from '@/types';

import { getClient } from './getClient';

// Postgres unique_violation
const PG_UNIQUE_VIOLATION = '23505';
const NUM_TJ_LOOKUP_CHUNK = 200;

/**
 * postSongsDB 결과. 이미 있는 곡(duplicate)은 실패(failed)와 따로 센다 —
 * 매일 같은 최신곡 목록을 다시 넣으므로 중복이 섞여 실패 수가 의미를 잃으면 장애를 감지할 수 없다.
 */
export interface PostSongsResult extends LogData<Song> {
  duplicate: Song[];
}

/**
 * 곡을 넣는다. 이미 있는 곡은 건너뛰고 duplicate로 돌려준다.
 *
 * `songs.num_tj`에 unique 제약이 있는지 저장소 안에서 확인할 수 없어(스키마 SQL이 없다)
 * `upsert(..., { onConflict: 'num_tj' })`에 기대지 않는다. 대신
 * 1) num_tj로 기존 곡을 먼저 조회해 걸러내고(제약이 없어도 같은 번호가 두 번 들어가지 않는다),
 * 2) 나머지를 한 건씩 insert하며 23505(다른 unique 제약 위반)도 중복으로 분류한다.
 * 기존 곡 조회 자체가 실패하면 그 묶음은 insert하지 않고 실패로 돌린다 — 중복 행이 생기는 것보다 낫다.
 */
export async function postSongsDB(songs: Song[] | Song): Promise<PostSongsResult> {
  const supabase = getClient();
  const songsArray = Array.isArray(songs) ? songs : [songs];

  const results: PostSongsResult = { success: [], failed: [], duplicate: [] };

  // 1) num_tj로 이미 있는 곡 거르기
  const existingNumTj = new Set<string>();
  const lookupFailed = new Set<string>();
  const numTjs = [...new Set(songsArray.map(song => song.num_tj).filter(Boolean))] as string[];

  for (let i = 0; i < numTjs.length; i += NUM_TJ_LOOKUP_CHUNK) {
    const chunk = numTjs.slice(i, i + NUM_TJ_LOOKUP_CHUNK);
    const { data, error } = await supabase.from('songs').select('num_tj').in('num_tj', chunk);

    if (error) {
      console.error('postSongsDB num_tj 조회 실패:', error);
      chunk.forEach(numTj => lookupFailed.add(numTj));
      continue;
    }
    (data ?? []).forEach(row => {
      if (row.num_tj) existingNumTj.add(String(row.num_tj));
    });
  }

  // 2) 남은 곡을 한 건씩 넣기. 같은 호출 안에서 번호가 겹쳐도 한 번만 넣는다.
  for (const song of songsArray) {
    const numTj = song.num_tj;
    if (numTj && lookupFailed.has(numTj)) {
      results.failed.push({ item: song, error: '기존 곡 조회 실패로 insert하지 않음' });
      continue;
    }
    if (numTj && existingNumTj.has(numTj)) {
      results.duplicate.push(song);
      continue;
    }

    try {
      const { error } = await supabase.from('songs').insert(song);

      if (!error) {
        results.success.push(song);
        if (numTj) existingNumTj.add(numTj);
      } else if (error.code === PG_UNIQUE_VIOLATION) {
        results.duplicate.push(song);
      } else {
        results.failed.push({ item: song, error });
      }
    } catch (error) {
      results.failed.push({ item: song, error });
    }
  }

  console.log(`
    총 ${songsArray.length}곡 중:
    - 성공: ${results.success.length}곡
    - 이미 있음: ${results.duplicate.length}곡
    - 실패: ${results.failed.length}곡
  `);

  return results;
}

// 대역 순회처럼 신규 곡이 수천 건 나올 때는 행마다 insert 하면 왕복 비용이 크다.
// 청크 단위로 묶어 넣고, 청크가 실패하면 그 청크만 행 단위로 재시도해 원인 행을 골라낸다.
export async function postSongsBatchDB(songs: Song[], chunkSize: number = 200) {
  const supabase = getClient();
  const results: LogData<Song> = { success: [], failed: [] };

  // 호출부가 삽입된 곡의 id로 후속 처리(차트 매칭 등)를 할 수 있도록 select()로 반환값을 받는다.
  for (let i = 0; i < songs.length; i += chunkSize) {
    const chunk = songs.slice(i, i + chunkSize);
    const { data, error } = await supabase.from('songs').insert(chunk).select();

    if (!error) {
      results.success.push(...((data ?? chunk) as Song[]));
      continue;
    }

    for (const song of chunk) {
      const { data: inserted, error: rowError } = await supabase
        .from('songs')
        .insert(song)
        .select();

      if (rowError) results.failed.push({ item: song, error: rowError });
      else results.success.push((inserted?.[0] ?? song) as Song);
    }
  }

  return results;
}

/** 검증 통과 기록. 실패하면 false — 다음 검증 배치에서 다시 대상이 될 뿐이라 치명적이지 않다. */
export async function postVerifyKySongsDB(song: KyVerifyTarget): Promise<boolean> {
  const supabase = getClient();
  const { id, title, artist } = song;

  const { error } = await supabase
    .from('verify_ky_songs')
    .upsert({ id, title, artist }, { onConflict: 'id' });

  if (error) {
    console.error('postVerifyKySongsDB error : ', error);
    return false;
  }
  return true;
}

export async function postTjChartRankingsDB(rows: TjChartRankingInsert[]) {
  const supabase = getClient();

  const { error } = await supabase
    .from('chart_rankings')
    .upsert(rows, { onConflict: 'chart_month,type,rank' });

  if (error) {
    console.error('postTjChartRankingsDB error:', error);
    return false;
  }
  return true;
}

export async function upsertArtistsDB(rows: ArtistUpsert[], chunkSize: number = 500) {
  const supabase = getClient();

  let upserted = 0;
  for (let i = 0; i < rows.length; i += chunkSize) {
    const chunk = rows.slice(i, i + chunkSize);

    const { error } = await supabase.from('artists').upsert(chunk, { onConflict: 'name' });

    if (error) {
      console.error('upsertArtistsDB error:', error);
      continue;
    }
    upserted += chunk.length;
  }

  return { upserted, failed: rows.length - upserted };
}

/**
 * 금영 번호 수집 실패 기록. 첫 실패면 새 행(try_count 1), 재시도 실패면 같은 행의
 * last_tried_at을 지금으로, try_count를 1 올린다. id가 PK라 upsert 한 번으로 둘 다 처리한다.
 * 페이지 로드 실패 같은 일시 장애에는 부르지 않는다 — 그건 실패가 아니라 "확인 못 함"이다.
 */
export async function upsertInvalidKYSongDB(target: KyCrawlTarget): Promise<boolean> {
  const supabase = getClient();
  const { id, title, artist } = target;

  const { error } = await supabase.from('invalid_ky_songs').upsert(
    {
      id,
      title,
      artist,
      last_tried_at: new Date().toISOString(),
      try_count: (target.try_count ?? 0) + 1,
    },
    { onConflict: 'id' },
  );

  if (error) {
    console.error('upsertInvalidKYSongDB error : ', error);
    return false;
  }
  return true;
}

/**
 * 아티스트 사진 URL을 채운다.
 * 이미 채워진 행은 건드리지 않는다 — 손으로 골라 넣은 사진을 자동 백필이 덮어쓰면 안 된다.
 */
export async function updateArtistImageDB(name: string, imageUrl: string) {
  const supabase = getClient();

  const { error } = await supabase
    .from('artists')
    .update({ image_url: imageUrl })
    .eq('name', name)
    .is('image_url', null);

  if (error) {
    console.error('updateArtistImageDB error:', name, error);
    return false;
  }
  return true;
}

export interface MonthlyRankingInsert {
  vote_month: string;
  rank: number;
  artist: string;
  total_votes: number;
  top_voter_user_id: string;
  top_voter_amount: number;
}

/**
 * 그달 순위를 통째로 갈아끼운다.
 *
 * 지우고 넣는 사이에 트랜잭션이 없어 그 틈에 조회하면 결과가 비어 보인다.
 * 이 스크립트가 하루 한 번, 단일 워크플로에서만 도는 전제라 그 틈을 감수한다 —
 * 여러 곳에서 동시에 부를 수 있게 되면 그때는 RPC(단일 트랜잭션)로 바꿔야 한다.
 */
export async function replaceMonthlyRankingsDB(month: string, rows: MonthlyRankingInsert[]) {
  const supabase = getClient();

  const { error: deleteError } = await supabase
    .from('monthly_artist_rankings')
    .delete()
    .eq('vote_month', month);

  if (deleteError) throw deleteError;

  if (rows.length === 0) return 0;

  const { error: insertError } = await supabase.from('monthly_artist_rankings').insert(rows);

  if (insertError) throw insertError;

  return rows.length;
}
