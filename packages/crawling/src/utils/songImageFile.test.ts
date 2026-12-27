import sharp from 'sharp';
import { describe, expect, it } from 'vitest';

import { MAX_EDGE, buildStoragePath, encodeWebp, isImageContentType } from './songImageFile';

const solidJpeg = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 3, background: { r: 200, g: 80, b: 40 } } })
    .jpeg()
    .toBuffer();

describe('isImageContentType', () => {
  it('이미지 MIME만 통과 — TJ의 "없는 파일" 응답(text/html)은 거부', () => {
    expect(isImageContentType('image/jpeg')).toBe(true);
    expect(isImageContentType('IMAGE/PNG; charset=binary')).toBe(true);
    expect(isImageContentType('text/html')).toBe(false);
    expect(isImageContentType('text/html; charset=utf-8')).toBe(false);
    expect(isImageContentType(null)).toBe(false);
  });
});

describe('encodeWebp', () => {
  it('360px 원본은 크기를 유지하고 WebP로 바꾼다', async () => {
    const out = await encodeWebp(await solidJpeg(360, 360));
    expect(out).toMatchObject({ width: 360, height: 360 });
    expect((await sharp(out.data).metadata()).format).toBe('webp');
  });

  it('큰 이미지는 긴 변을 360으로 줄이고, 작은 이미지는 키우지 않는다', async () => {
    const big = await encodeWebp(await solidJpeg(1000, 500));
    expect(big).toMatchObject({ width: MAX_EDGE, height: 180 });
    const small = await encodeWebp(await solidJpeg(72, 72));
    expect(small).toMatchObject({ width: 72, height: 72 });
  });

  it('이미지가 아닌 데이터는 예외', async () => {
    await expect(encodeWebp(Buffer.from('<html></html>'))).rejects.toThrow();
  });
});

describe('buildStoragePath', () => {
  it('출처 폴더 + 키 + 내용 해시 8자리', () => {
    const path = buildStoragePath({ source: 'tj_song', sourceKey: '071868' }, Buffer.from('a'));
    expect(path).toMatch(/^tj\/song\/071868-[0-9a-f]{8}\.webp$/);
    // 내용이 같으면 경로도 같다
    expect(buildStoragePath({ source: 'tj_song', sourceKey: '071868' }, Buffer.from('a'))).toBe(
      path,
    );
    expect(buildStoragePath({ source: 'tj_song', sourceKey: '071868' }, Buffer.from('b'))).not.toBe(
      path,
    );
  });
});
