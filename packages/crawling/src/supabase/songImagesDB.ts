import type { SongImageKind, SongImageSource } from '@/utils/tjAlbumImage';

import { getClient } from './getClient';

/**
 * 곡 이미지(song_images · image_assets · Storage 버킷 song-images) 접근.
 * 스키마: apps/web/song-images-schema.sql. 쓰기는 service_role 키로만 된다(RLS 정책이 조회만 연다).
 */

export const SONG_IMAGE_BUCKET = 'song-images';
/** 경로에 내용 해시가 붙어 같은 경로의 내용이 바뀌지 않으므로 1년 캐시를 준다 (egress 절감) */
const CACHE_CONTROL_SECONDS = '31536000';
const PAGE_SIZE = 1000;
const WRITE_CHUNK = 500;
const STORAGE_REMOVE_CHUNK = 100;

export interface ImageAssetRow {
  path: string;
  source: SongImageSource;
  source_key: string;
  kind: SongImageKind;
  origin_url: string;
  width: number;
  height: number;
  bytes: number;
}

export interface SongImageRow {
  song_id: string;
  asset_path: string;
  kind: SongImageKind;
}

/** PostgREST 1,000행 제한을 넘기기 위해 range로 끊어 받는다. */
async function selectAllPages<T>(
  fetchPage: (
    from: number,
    to: number,
  ) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await fetchPage(from, from + PAGE_SIZE - 1);
    if (error) throw new Error(error.message);
    if (!data || data.length === 0) break;
    rows.push(...data);
    if (data.length < PAGE_SIZE) break;
  }
  return rows;
}

/** num_tj → songs.id 목록 */
export async function getSongIdsByNumTjDB(): Promise<Map<string, string[]>> {
  const supabase = getClient();
  const rows = await selectAllPages<{ id: string; num_tj: string }>((from, to) =>
    supabase
      .from('songs')
      .select('id, num_tj')
      .not('num_tj', 'is', null)
      .order('id')
      .range(from, to),
  );

  const map = new Map<string, string[]>();
  for (const { id, num_tj } of rows) {
    const key = num_tj.trim();
    const list = map.get(key);
    if (list) list.push(id);
    else map.set(key, [id]);
  }
  return map;
}

/** 이미 올린 파일: `${source}:${source_key}` → path */
export async function getImageAssetKeysDB(): Promise<Map<string, string>> {
  const supabase = getClient();
  const rows = await selectAllPages<Pick<ImageAssetRow, 'path' | 'source' | 'source_key'>>(
    (from, to) =>
      supabase
        .from('image_assets')
        .select('path, source, source_key')
        .order('path')
        .range(from, to),
  );
  return new Map(rows.map(row => [`${row.source}:${row.source_key}`, row.path]));
}

export async function getLinkedSongIdsDB(): Promise<Set<string>> {
  const supabase = getClient();
  const rows = await selectAllPages<{ song_id: string }>((from, to) =>
    supabase.from('song_images').select('song_id').order('song_id').range(from, to),
  );
  return new Set(rows.map(row => row.song_id));
}

export type WriteResult = { ok: true } | { ok: false; message: string };

/**
 * WebP 파일을 올린다. 같은 경로가 이미 있으면 성공으로 본다 —
 * 경로에 내용 해시가 들어 있어 같은 경로면 같은 파일이고, 업로드 뒤 DB 기록 전에 끊긴 실행을 이어받을 때 생긴다.
 */
export async function uploadSongImageFileDB(path: string, data: Buffer): Promise<WriteResult> {
  const supabase = getClient();
  const { error } = await supabase.storage.from(SONG_IMAGE_BUCKET).upload(path, data, {
    contentType: 'image/webp',
    cacheControl: CACHE_CONTROL_SECONDS,
    upsert: false,
  });
  if (!error) return { ok: true };
  if (/already exists|Duplicate/i.test(error.message)) return { ok: true };
  return { ok: false, message: error.message };
}

/**
 * 파일 기록. (source, source_key)가 이미 있으면 새 경로로 갈아끼운다 —
 * TJ가 표지를 바꿔 해시가 달라진 경우다. song_images.asset_path는 on update cascade로 따라간다.
 * 예전 경로의 Storage 파일은 남으므로 purge 스크립트로 정리한다.
 */
export async function upsertImageAssetDB(row: ImageAssetRow): Promise<WriteResult> {
  const supabase = getClient();
  const { error } = await supabase
    .from('image_assets')
    .upsert(row, { onConflict: 'source,source_key' });
  return error ? { ok: false, message: error.message } : { ok: true };
}

export async function upsertSongImagesDB(rows: SongImageRow[]): Promise<WriteResult> {
  const supabase = getClient();
  for (let i = 0; i < rows.length; i += WRITE_CHUNK) {
    const chunk = rows
      .slice(i, i + WRITE_CHUNK)
      .map(row => ({ ...row, updated_at: new Date().toISOString() }));
    const { error } = await supabase.from('song_images').upsert(chunk, { onConflict: 'song_id' });
    if (error)
      return { ok: false, message: `${i}~${i + chunk.length - 1}번째 묶음: ${error.message}` };
  }
  return { ok: true };
}

/** 출처(필요하면 키 하나까지)로 파일 목록을 찾는다. 삭제 요청 대응용. */
export async function getImageAssetsBySourceDB(
  source: SongImageSource,
  sourceKey?: string,
): Promise<Pick<ImageAssetRow, 'path' | 'source_key'>[]> {
  const supabase = getClient();
  return selectAllPages<Pick<ImageAssetRow, 'path' | 'source_key'>>((from, to) => {
    let query = supabase.from('image_assets').select('path, source_key').eq('source', source);
    if (sourceKey) query = query.eq('source_key', sourceKey);
    return query.order('path').range(from, to);
  });
}

/**
 * Storage 파일을 먼저 지우고, 지워진 경로만 image_assets에서 지운다(song_images는 cascade).
 * 순서를 반대로 하면 DB에서 사라진 파일이 Storage에 고아로 남아 찾을 길이 없어진다.
 */
export async function deleteImageAssetsDB(
  paths: string[],
): Promise<{ deleted: number; failed: string[] }> {
  const supabase = getClient();
  let deleted = 0;
  const failed: string[] = [];

  for (let i = 0; i < paths.length; i += STORAGE_REMOVE_CHUNK) {
    const chunk = paths.slice(i, i + STORAGE_REMOVE_CHUNK);
    const { error: storageError } = await supabase.storage.from(SONG_IMAGE_BUCKET).remove(chunk);
    if (storageError) {
      failed.push(...chunk.map(path => `${path} (storage: ${storageError.message})`));
      continue;
    }
    const { error: dbError } = await supabase.from('image_assets').delete().in('path', chunk);
    if (dbError) {
      failed.push(...chunk.map(path => `${path} (db: ${dbError.message})`));
      continue;
    }
    deleted += chunk.length;
  }
  return { deleted, failed };
}

/** Deezer로 표지를 찾을 대상 곡. 표지(song_images)가 아직 없는 곡만 */
export interface CoverlessSong {
  id: string;
  title: string;
  artist: string;
  title_ko: string | null;
  artist_ko: string | null;
  num_ky: string | null;
  release: string | null;
}

const COVERLESS_SELECT =
  'id, title, artist, title_ko, artist_ko, num_ky, release, song_images(song_id)';

// anti-join용 임베드 칸은 결과에 필요 없으니 필요한 칸만 다시 고른다.
const stripEmbed = (rows: CoverlessSong[]): CoverlessSong[] =>
  rows.map(({ id, title, artist, title_ko, artist_ko, num_ky, release }) => ({
    id,
    title,
    artist,
    title_ko,
    artist_ko,
    num_ky,
    release,
  }));

/**
 * release가 releaseFrom 이후인데 표지가 없는 곡.
 * `song_images`를 임베드한 뒤 `is null`로 거르면 PostgREST가 anti-join(left join + null)으로 처리한다.
 */
export async function getCoverlessSongsSinceDB(releaseFrom: string): Promise<CoverlessSong[]> {
  const supabase = getClient();
  const rows = await selectAllPages<CoverlessSong & { song_images?: unknown }>((from, to) =>
    supabase
      .from('songs')
      .select(COVERLESS_SELECT)
      .gte('release', releaseFrom)
      .is('song_images', null)
      .order('id')
      .range(from, to),
  );
  return stripEmbed(rows);
}

/** 금영 번호가 있는데 표지가 없는 곡 표본. id(uuid) 순이라 사실상 무작위다. */
export async function getCoverlessKySongsSampleDB(limit: number): Promise<CoverlessSong[]> {
  const supabase = getClient();
  const { data, error } = await supabase
    .from('songs')
    .select(COVERLESS_SELECT)
    .not('num_ky', 'is', null)
    .is('song_images', null)
    .order('id')
    .limit(limit);
  if (error) throw new Error(error.message);
  return stripEmbed((data ?? []) as (CoverlessSong & { song_images?: unknown })[]);
}

export interface KyCoverCounts {
  kySongs: number;
  kySongsWithoutCover: number;
}

/** 금영 번호가 있는 곡 수와 그중 표지가 없는 곡 수 (행을 받지 않고 개수만 센다) */
export async function countKyCoversDB(): Promise<KyCoverCounts> {
  const supabase = getClient();
  const [all, coverless] = await Promise.all([
    supabase.from('songs').select('id', { count: 'exact', head: true }).not('num_ky', 'is', null),
    supabase
      .from('songs')
      .select('id, song_images(song_id)', { count: 'exact', head: true })
      .not('num_ky', 'is', null)
      .is('song_images', null),
  ]);
  if (all.error) throw new Error(all.error.message);
  if (coverless.error) throw new Error(coverless.error.message);
  return { kySongs: all.count ?? 0, kySongsWithoutCover: coverless.count ?? 0 };
}

/** song_cover_searches 한 행 (apps/web/song-cover-search-schema.sql) */
export interface CoverSearchRecord {
  status: 'not_found' | 'error';
  reason: string | null;
  try_count: number;
  last_tried_at: string;
}

/** 표지를 찾아 저장하는 외부 출처 (song_cover_searches.source) */
export type CoverSearchSource = 'deezer' | 'caa';

export type CoverSearchTarget = CoverlessSong & {
  /** 출처별 찾기 기록. 없는 출처는 아직 찾아 보지 않았다. */
  searches: Partial<Record<CoverSearchSource, CoverSearchRecord>>;
};

const isCoverSearchSource = (value: string): value is CoverSearchSource =>
  value === 'deezer' || value === 'caa';

/**
 * 표지가 없는 곡 한 페이지(1,000행)를, 모든 출처의 찾기 기록과 함께 받는다.
 * 기록은 곡에 임베드해 같이 받는다 — 기록 표 전체를 따로 받으면 수만 행을 매번 내려받는다.
 * 재시도할지는 호출부가 출처마다 utils/coverSearchRetry.ts로 정한다.
 */
export async function getCoverSearchTargetsPageDB(
  page: number,
  kyOnly: boolean,
): Promise<CoverSearchTarget[]> {
  const supabase = getClient();
  let query = supabase
    .from('songs')
    .select(
      `${COVERLESS_SELECT}, song_cover_searches(source, status, reason, try_count, last_tried_at)`,
    )
    .is('song_images', null);
  if (kyOnly) query = query.not('num_ky', 'is', null);
  const { data, error } = await query
    .order('id')
    .range(page * PAGE_SIZE, (page + 1) * PAGE_SIZE - 1);
  if (error) throw new Error(error.message);

  type Row = CoverlessSong & { song_cover_searches?: (CoverSearchRecord & { source: string })[] };
  const rows = (data ?? []) as Row[];
  const songs = stripEmbed(rows);
  return songs.map((song, index) => {
    const searches: CoverSearchTarget['searches'] = {};
    for (const record of rows[index].song_cover_searches ?? []) {
      if (!isCoverSearchSource(record.source)) continue;
      searches[record.source] = {
        status: record.status,
        reason: record.reason,
        try_count: record.try_count,
        last_tried_at: record.last_tried_at,
      };
    }
    return { ...song, searches };
  });
}

/** 못 찾음·오류 기록. 이미 있으면 시도 횟수를 하나 올린다(호출부가 이전 기록을 넘긴다). */
export async function upsertCoverSearchDB(
  songId: string,
  source: CoverSearchSource,
  status: CoverSearchRecord['status'],
  reason: string,
  previous: CoverSearchRecord | null,
): Promise<WriteResult> {
  const supabase = getClient();
  const { error } = await supabase.from('song_cover_searches').upsert(
    {
      song_id: songId,
      source,
      status,
      reason: reason.slice(0, 200),
      try_count: (previous?.try_count ?? 0) + 1,
      last_tried_at: new Date().toISOString(),
    },
    { onConflict: 'song_id,source' },
  );
  return error ? { ok: false, message: error.message } : { ok: true };
}

/** 표지를 붙인 곡의 찾기 기록은 출처와 상관없이 모두 지운다(더 볼 일이 없다). */
export async function deleteCoverSearchesDB(songId: string): Promise<WriteResult> {
  const supabase = getClient();
  const { error } = await supabase.from('song_cover_searches').delete().eq('song_id', songId);
  return error ? { ok: false, message: error.message } : { ok: true };
}
