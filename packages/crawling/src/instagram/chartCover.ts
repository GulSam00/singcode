import sharp from 'sharp';

import { CHART_COVER_SIZE } from './renderChartSlide';

/** 표지 한 장을 받는 데 기다리는 시간. 받지 못하면 그래픽 타일로 그리고 넘어간다. */
const COVER_TIMEOUT_MS = 10000;

export type CoverFetcher = (url: string, init: { signal: AbortSignal }) => Promise<Response>;

/**
 * TJ 표지를 받아 satori에 넣을 JPEG data URI로 바꾼다. 실패하면 null.
 * - TJ는 없는 이미지에도 HTTP 200 + text/html을 주므로 content-type이 image/*인지 꼭 본다.
 * - satori는 원격 URL을 직접 받지만 그러면 렌더가 네트워크에 묶이고 WebP는 못 읽는다. 그래서 미리 받아 JPEG로 바꾼다.
 * - 화면에는 78px로 그리지만 고해상도 화면에서 뭉개지지 않게 두 배 크기로 줄여 둔다.
 */
export async function fetchCoverDataUri(
  url: string,
  fetcher: CoverFetcher = fetch,
): Promise<string | null> {
  try {
    const response = await fetcher(url, { signal: AbortSignal.timeout(COVER_TIMEOUT_MS) });
    const type = response.headers.get('content-type') ?? '';
    if (!response.ok || !type.startsWith('image/')) return null;

    const jpeg = await sharp(Buffer.from(await response.arrayBuffer()))
      .resize(CHART_COVER_SIZE * 2, CHART_COVER_SIZE * 2, { fit: 'cover' })
      .jpeg({ quality: 85 })
      .toBuffer();
    return `data:image/jpeg;base64,${jpeg.toString('base64')}`;
  } catch (error) {
    console.warn(`[instagram-chart] 표지 받기 실패 ${url}: ${(error as Error).message}`);
    return null;
  }
}
