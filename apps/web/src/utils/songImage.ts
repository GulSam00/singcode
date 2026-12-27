/**
 * 곡 앨범 표지(가수 사진 대체 포함) URL.
 *
 * 파일은 배치(packages/crawling `pnpm song-images`)가 Supabase Storage 공개 버킷 `song-images`에
 * WebP(360px, 품질 70)로 올리고, `song_images`(song_id → asset_path)에 경로를 적는다.
 * 스키마: apps/web/song-images-schema.sql
 *
 * API 라우트는 select 절에 `SONG_IMAGE_SELECT`를 넣고 `toSongImageUrl`로 URL을 만들어 내려준다.
 * 경로에 내용 해시가 붙어 같은 URL의 내용이 바뀌지 않으므로(cache-control 1년) 브라우저·CDN 캐시가 오래 산다.
 */

export const SONG_IMAGE_BUCKET = 'song-images';

/** songs를 조회하는 select 절에 붙이는 임베드. song_images.song_id가 PK라 1:1로 객체 하나가 온다. */
export const SONG_IMAGE_SELECT = 'song_images(asset_path)';

interface SongImageRow {
  asset_path: string;
}

/** PostgREST 임베드 결과. 1:1 관계는 객체지만, 관계 추론이 바뀌면 배열로 올 수 있어 둘 다 받는다. */
export type SongImageEmbed = SongImageRow | SongImageRow[] | null | undefined;

const publicBaseUrl = (() => {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/+$/, '');
  return supabaseUrl ? `${supabaseUrl}/storage/v1/object/public/${SONG_IMAGE_BUCKET}/` : null;
})();

/** 경로 → 공개 URL. 경로가 없거나 Supabase URL 환경변수가 없으면 null(카드가 기본 아이콘을 그린다). */
export function toSongImageUrl(embed: SongImageEmbed): string | null {
  const row = Array.isArray(embed) ? embed[0] : embed;
  const path = row?.asset_path?.trim();
  if (!path || !publicBaseUrl) return null;
  // 경로는 배치가 `tj/song/071868-1a2b3c4d.webp` 형식으로 짓는다. 폴더 구분자는 살리고 나머지만 인코딩한다.
  return publicBaseUrl + path.split('/').map(encodeURIComponent).join('/');
}

/** 행에서 임베드를 떼고 image_url을 붙인다. 응답에 song_images 원형이 새지 않게 한다. */
export function withSongImageUrl<T extends { song_images?: SongImageEmbed }>(
  row: T,
): Omit<T, 'song_images'> & { image_url: string | null } {
  const { song_images, ...rest } = row;
  return { ...rest, image_url: toSongImageUrl(song_images) };
}
