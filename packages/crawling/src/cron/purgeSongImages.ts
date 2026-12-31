import { deleteImageAssetsDB, getImageAssetsBySourceDB } from '@/supabase/songImagesDB';
import type { SongImageSource } from '@/utils/tjAlbumImage';

/**
 * 출처별로 곡 이미지를 지운다 (권리자 삭제 요청·출처 교체 대응).
 * Storage 파일 → image_assets 행 순서로 지우고, song_images는 cascade로 함께 지워진다.
 *
 * **기본은 미리보기다.** `SONG_IMAGE_PURGE_APPLY=true`일 때만 지운다.
 *
 * 환경변수
 * - SONG_IMAGE_PURGE_SOURCE: tj_song | tj_album | tj_singer | caa (필수)
 * - SONG_IMAGE_PURGE_KEY: 출처 안의 키 하나만 지울 때 (예: A008327)
 * - SONG_IMAGE_PURGE_APPLY: 'true'면 실제로 지운다
 */

const SOURCES: readonly SongImageSource[] = ['tj_song', 'tj_album', 'tj_singer', 'deezer', 'caa'];

const isSource = (value: string): value is SongImageSource =>
  (SOURCES as readonly string[]).includes(value);

async function main() {
  const source = process.env.SONG_IMAGE_PURGE_SOURCE?.trim() ?? '';
  const key = process.env.SONG_IMAGE_PURGE_KEY?.trim() || undefined;
  const apply = process.env.SONG_IMAGE_PURGE_APPLY === 'true';

  if (!isSource(source)) {
    console.error(`SONG_IMAGE_PURGE_SOURCE는 ${SOURCES.join(' | ')} 중 하나여야 한다: "${source}"`);
    process.exit(1);
  }

  const assets = await getImageAssetsBySourceDB(source, key);
  console.log(`${source}${key ? `:${key}` : ''} 이미지 ${assets.length}장`);
  for (const asset of assets.slice(0, 20)) console.log(`  ${asset.path}`);
  if (assets.length > 20) console.log(`  … 외 ${assets.length - 20}장`);

  if (!apply) {
    console.log('미리보기라 지우지 않았다. 지우려면 SONG_IMAGE_PURGE_APPLY=true');
    return;
  }

  const { deleted, failed } = await deleteImageAssetsDB(assets.map(asset => asset.path));
  console.log(`삭제 ${deleted}장, 실패 ${failed.length}장`);
  for (const line of failed) console.log(`  [FAILED] ${line}`);
  if (failed.length > 0) process.exit(1);
}

main().catch(error => {
  console.error(error instanceof Error ? (error.stack ?? error.message) : String(error));
  process.exit(1);
});
