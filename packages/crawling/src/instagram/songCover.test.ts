import sharp from 'sharp';
import { describe, expect, it, vi } from 'vitest';

import type { InstaSong } from './recentSongPosts';
import { coverInitial, loadSongCovers, toCoverDataUri } from './songCover';

const webp = (color: string) =>
  sharp({ create: { width: 360, height: 360, channels: 3, background: color } })
    .webp({ quality: 70 })
    .toBuffer();

const song = (id: string, cover_path: string | null, title = '노래'): InstaSong => ({
  id,
  title,
  artist: '가수',
  cover_path,
});

describe('toCoverDataUri', () => {
  it('WebP를 satori가 읽는 248px PNG data URI로 바꾼다', async () => {
    const uri = await toCoverDataUri(await webp('#ff0000'));
    expect(uri.startsWith('data:image/png;base64,')).toBe(true);

    const png = Buffer.from(uri.split(',')[1], 'base64');
    const meta = await sharp(png).metadata();
    expect(meta.format).toBe('png');
    expect([meta.width, meta.height]).toEqual([248, 248]);
  });
});

describe('loadSongCovers', () => {
  it('표지가 있는 곡만 담고, 없는 곡은 missing으로 센다', async () => {
    const image = await webp('#00ff00');
    const download = vi.fn(async () => image);

    const result = await loadSongCovers(
      [song('a', 'tj/song/1.webp'), song('b', null), song('c', '  ')],
      download,
    );

    expect([...result.covers.keys()]).toEqual(['a']);
    expect(result.missing).toBe(2);
    expect(result.failed).toEqual([]);
  });

  it('여러 곡이 같은 파일(앨범·가수 사진)을 쓰면 한 번만 받는다', async () => {
    const image = await webp('#0000ff');
    const download = vi.fn(async () => image);

    const result = await loadSongCovers(
      [song('a', 'tj/album/A1.webp'), song('b', 'tj/album/A1.webp')],
      download,
    );

    expect(download).toHaveBeenCalledTimes(1);
    expect(result.covers.get('a')).toBe(result.covers.get('b'));
  });

  it('받기에 실패해도 던지지 않고 failed에 남겨 나머지 곡은 그린다', async () => {
    const image = await webp('#123456');
    const download = vi.fn(async (path: string) => {
      if (path === 'broken.webp') throw new Error('Object not found');
      return image;
    });

    const result = await loadSongCovers([song('a', 'broken.webp'), song('b', 'ok.webp')], download);

    expect([...result.covers.keys()]).toEqual(['b']);
    expect(result.failed).toEqual([
      { songId: 'a', path: 'broken.webp', reason: 'Object not found' },
    ]);
  });

  it('이미지가 아닌 바이트는 변환 실패로 failed에 남긴다', async () => {
    const result = await loadSongCovers([song('a', 'x.webp')], async () =>
      Buffer.from('<html>not found</html>'),
    );

    expect(result.covers.size).toBe(0);
    expect(result.failed).toHaveLength(1);
  });
});

describe('coverInitial', () => {
  it('제목 첫 글자를 쓴다. 번역된 일본곡은 한국어 제목을 쓴다', () => {
    expect(coverInitial(song('a', null, '눈사람'))).toBe('눈');
    expect(coverInitial({ ...song('a', null, 'レモン'), title_ko: '레몬' })).toBe('레');
  });

  it('괄호·기호로 시작하면 첫 문자·숫자를 찾고, 영문은 대문자로 쓴다', () => {
    expect(coverInitial(song('a', null, '(Prod.) slayz'))).toBe('P');
    expect(coverInitial(song('a', null, '"abc"'))).toBe('A');
    expect(coverInitial(song('a', null, '...'))).toBe('♪');
  });
});
