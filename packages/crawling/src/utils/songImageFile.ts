import { createHash } from 'crypto';
import sharp from 'sharp';

import type { SongImageSource } from './tjAlbumImage';

/**
 * 곡 이미지 파일 처리: 받기 → 진짜 이미지인지 확인 → WebP 압축 → Storage 경로 짓기.
 * 네트워크와 Storage는 호출부(cron)가 맡고, 여기는 Storage에 무엇을 올릴지까지만 정한다.
 */

export const WEBP_QUALITY = 70;
/** TJ 원본이 360px이라 그대로 둔다. 더 큰 출처가 붙어도 곡 카드·인스타 합성에는 360이면 충분하다. */
export const MAX_EDGE = 360;
/** 원본이 이보다 크면 이미지가 아니거나 비정상이다 (TJ 360px JPG는 20~50KB). */
const MAX_DOWNLOAD_BYTES = 2 * 1024 * 1024;
const DOWNLOAD_TIMEOUT = 15000;
const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

const SOURCE_DIR: Record<SongImageSource, string> = {
  tj_song: 'tj/song',
  tj_album: 'tj/album',
  tj_singer: 'tj/singer',
  deezer: 'deezer/album',
  caa: 'caa/release-group',
};

/**
 * 받기 결과.
 * - `not_image`: 응답은 왔지만 이미지가 아니다. TJ는 없는 파일에도 HTTP 200 + HTML을 준다.
 *   다시 받아도 같으므로 영구 실패로 본다.
 * - `error`: 네트워크·HTTP 오류. 다음 실행에 다시 시도한다.
 */
export type DownloadResult =
  | { status: 'ok'; data: Buffer; contentType: string }
  | { status: 'not_image'; reason: string }
  | { status: 'error'; message: string };

export const isImageContentType = (value: string | null): boolean =>
  !!value && /^image\/(jpeg|png|webp|gif)\b/i.test(value.trim());

export async function downloadImage(url: string): Promise<DownloadResult> {
  let response: Response;
  try {
    response = await fetch(url, {
      headers: { 'User-Agent': USER_AGENT },
      signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT),
    });
  } catch (error) {
    return { status: 'error', message: error instanceof Error ? error.message : String(error) };
  }

  if (response.status === 404) return { status: 'not_image', reason: 'HTTP 404' };
  if (!response.ok) return { status: 'error', message: `HTTP ${response.status}` };

  const contentType = response.headers.get('content-type');
  if (!isImageContentType(contentType)) {
    // 본문은 버린다 — 연결을 오래 붙잡지 않도록 읽지 않고 취소한다.
    await response.body?.cancel().catch(() => undefined);
    return { status: 'not_image', reason: `content-type=${contentType ?? '(없음)'}` };
  }

  const data = Buffer.from(await response.arrayBuffer());
  if (data.length === 0) return { status: 'not_image', reason: '빈 파일' };
  if (data.length > MAX_DOWNLOAD_BYTES) {
    return { status: 'not_image', reason: `파일이 너무 큼 (${data.length} bytes)` };
  }
  return { status: 'ok', data, contentType: contentType as string };
}

export interface EncodedImage {
  data: Buffer;
  width: number;
  height: number;
}

/**
 * WebP(품질 70)로 다시 인코딩한다. 긴 변이 360px보다 크면 줄이고, 작으면 키우지 않는다.
 * 디코딩이 실패하면(헤더만 이미지인 깨진 파일) 예외가 난다 — 호출부가 not_image로 센다.
 * 메타데이터(EXIF 등)는 sharp 기본값대로 버린다. 방향은 rotate()로 먼저 적용한다.
 */
export async function encodeWebp(input: Buffer): Promise<EncodedImage> {
  const { data, info } = await sharp(input)
    .rotate()
    .resize({ width: MAX_EDGE, height: MAX_EDGE, fit: 'inside', withoutEnlargement: true })
    .webp({ quality: WEBP_QUALITY })
    .toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

/**
 * Storage 경로. 끝에 내용 해시 8자리를 붙인다.
 * 같은 경로의 내용이 절대 바뀌지 않으니 cache-control을 길게 줘도 낡은 그림이 남지 않는다.
 * TJ가 표지를 바꾸면 새 경로가 생기고 image_assets.path가 갈아끼워진다(song_images는 on update cascade).
 */
export function buildStoragePath(
  candidate: { source: SongImageSource; sourceKey: string },
  data: Buffer,
) {
  const hash = createHash('sha256').update(data).digest('hex').slice(0, 8);
  return `${SOURCE_DIR[candidate.source]}/${candidate.sourceKey}-${hash}.webp`;
}
