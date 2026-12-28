import sharp from 'sharp';

import type { InstaSong } from './recentSongPosts';

/**
 * 게시 이미지의 곡별 표지.
 *
 * 표지는 `song_images`(Storage 버킷 song-images, WebP)에서만 읽는다. 출처 순서(TJ → Deezer → Apple …)는
 * 그 표를 채우는 쪽이 지킨다 — TJ 표지는 매일 신곡 크롤링(`crawl_recent_tj.yml`의 song-images 단계)이,
 * 나머지 출처는 곡 이미지 배치가 넣는다. 게시 단계에서 외부 사이트를 다시 뒤지지 않아서
 * 같은 곡이 곡 카드와 인스타에서 서로 다른 그림으로 나오지 않고, 게시가 외부 API 상태에 묶이지 않는다.
 *
 * 표지가 없거나 받기에 실패한 곡은 그래픽 타일(제목 첫 글자)로 그린다. 표지 하나 때문에 게시를 멈추지 않는다.
 */

/** 이미지 안에 그려지는 표지 한 변(px). 행 높이 190 안에 위아래 여백을 두고 들어가는 크기다. */
export const COVER_SIZE = 124;
/** 합성할 때 넣는 원본 크기. 표시 크기의 2배로 넣어 JPEG로 구울 때 뭉개지지 않게 한다. */
const COVER_SOURCE_SIZE = COVER_SIZE * 2;

/** Storage 경로 → 이미지 바이트. 테스트에서 네트워크 없이 바꿔 끼울 수 있게 밖에서 받는다. */
export type CoverDownloader = (path: string) => Promise<Buffer>;

export interface CoverLoadResult {
  /** 곡 id → satori `<img src>`에 넣을 data URI */
  covers: Map<string, string>;
  /** song_images에 표지가 없던 곡 수 */
  missing: number;
  /** 표지 경로는 있었지만 받거나 변환하지 못한 곡 */
  failed: { songId: string; path: string; reason: string }[];
}

const songKey = (song: InstaSong) => String(song.id);

/**
 * satori는 WebP를 읽지 못하므로(PNG·JPEG만 지원) PNG로 바꾼다.
 * 투명 배경 표지가 라임 배경 위에서 비쳐 보이지 않도록 흰 바탕을 깐다.
 */
export async function toCoverDataUri(image: Buffer): Promise<string> {
  const png = await sharp(image)
    .resize(COVER_SOURCE_SIZE, COVER_SOURCE_SIZE, { fit: 'cover' })
    .flatten({ background: '#ffffff' })
    .png()
    .toBuffer();
  return `data:image/png;base64,${png.toString('base64')}`;
}

/**
 * 곡들의 표지를 받아 data URI로 만든다. 같은 파일을 여러 곡이 쓰면(TJ 앨범·가수 사진) 한 번만 받는다.
 * 실패는 모아서 돌려주고 던지지 않는다 — 호출부가 경고로 남기고 타일로 그린다.
 */
export async function loadSongCovers(
  songs: InstaSong[],
  download: CoverDownloader,
): Promise<CoverLoadResult> {
  const covers = new Map<string, string>();
  const failed: CoverLoadResult['failed'] = [];
  const byPath = new Map<string, Promise<string>>();
  let missing = 0;

  for (const song of songs) {
    const path = song.cover_path?.trim();
    if (!path) {
      missing += 1;
      continue;
    }

    let pending = byPath.get(path);
    if (!pending) {
      pending = download(path).then(toCoverDataUri);
      byPath.set(path, pending);
    }

    try {
      covers.set(songKey(song), await pending);
    } catch (error) {
      failed.push({
        songId: songKey(song),
        path,
        reason: error instanceof Error ? error.message : String(error),
      });
    }
  }

  return { covers, missing, failed };
}

/** 그래픽 타일에 쓰는 글자. 괄호·기호로 시작하는 제목은 첫 글자(문자·숫자)를 찾아 쓴다. */
export function coverInitial(song: InstaSong): string {
  const title = song.title_ko || song.title;
  const match = /[\p{L}\p{N}]/u.exec(title);
  return (match?.[0] ?? '♪').toUpperCase();
}
