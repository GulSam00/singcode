import sharp from 'sharp';
import { describe, expect, it } from 'vitest';

import { fetchCoverDataUri } from './chartCover';
import type { CoverFetcher } from './chartCover';

const respond =
  (body: string | Uint8Array, contentType: string, status = 200): CoverFetcher =>
  async () =>
    new Response(body, { status, headers: { 'content-type': contentType } });

describe('fetchCoverDataUri', () => {
  it('이미지를 받으면 JPEG data URI로 바꾼다', async () => {
    const png = await sharp({
      create: { width: 360, height: 360, channels: 3, background: '#336699' },
    })
      .png()
      .toBuffer();
    const uri = await fetchCoverDataUri(
      'https://x/a.jpg',
      respond(new Uint8Array(png), 'image/png'),
    );
    expect(uri).toMatch(/^data:image\/jpeg;base64,/);
  });

  it('TJ가 없는 이미지에 주는 200 + text/html은 null', async () => {
    const uri = await fetchCoverDataUri('https://x/a.jpg', respond('<html></html>', 'text/html'));
    expect(uri).toBeNull();
  });

  it('HTTP 오류면 null', async () => {
    const uri = await fetchCoverDataUri('https://x/a.jpg', respond('', 'image/jpeg', 404));
    expect(uri).toBeNull();
  });

  it('네트워크 예외도 null', async () => {
    const failing: CoverFetcher = async () => {
      throw new Error('ECONNRESET');
    };
    expect(await fetchCoverDataUri('https://x/a.jpg', failing)).toBeNull();
  });
});
