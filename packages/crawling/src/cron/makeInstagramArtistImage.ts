import dotenv from 'dotenv';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { getTodayKST } from '@repo/constants';

import {
  DEFAULT_ARTIST_OUT_DIR,
  artistManifestFileName,
  isArtistPostingWindow,
  resolveArtistPostPlan,
} from '../instagram/artistOfMonth';
import type { ArtistOfMonthManifest } from '../instagram/artistOfMonth';
import { prepareArtistPhoto, renderArtistSlideJpeg } from '../instagram/renderArtistSlide';
import { getArtistOfMonthDB } from '../supabase/getDB';

dotenv.config();

/**
 * 지난달 이달의 아티스트(확정된 1위)로 인스타 결과 이미지 한 장을 만든다. 게시는 ig-artist-publish.
 *
 * IG_ARTIST_MONTH        결과 달 YYYY-MM (기본: 오늘 KST의 지난달). 놓친 달을 다시 만들 때 쓴다.
 * IG_ENFORCE_WINDOW=true 매달 1~3일(KST)에만 만든다. 예약 실행용 — 확정 워크플로가 매일 돌아서 그 뒤에 붙어 돈다.
 * IG_OUT_DIR             출력 폴더 (기본 out/instagram-artist)
 *
 * 결과: <IG_OUT_DIR>/<YYYY-MM>/artist-<YYYY-MM>.jpg + artist-manifest.json
 * 확정 전이거나 그달 투표가 없으면 아무것도 만들지 않고 정상 종료한다(게시 단계는 매니페스트가 없으면 건너뛴다).
 */

const PHOTO_TIMEOUT_MS = 15000;

/** 사진을 받는다. 실패해도 게시는 그래픽 티켓으로 계속한다(경고만). */
async function fetchPhoto(url: string): Promise<string | null> {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(PHOTO_TIMEOUT_MS) });
    const type = response.headers.get('content-type') ?? '';
    if (!response.ok || !type.startsWith('image/')) {
      console.warn(
        `::warning::[instagram-artist] 사진 응답이 이미지가 아닙니다 (${response.status} ${type}): ${url}`,
      );
      return null;
    }
    return await prepareArtistPhoto(Buffer.from(await response.arrayBuffer()));
  } catch (error) {
    console.warn(
      `::warning::[instagram-artist] 사진 받기 실패 ${url}: ${(error as Error).message}`,
    );
    return null;
  }
}

async function main() {
  const today = getTodayKST();
  const manualMonth = process.env.IG_ARTIST_MONTH?.trim();

  if (!manualMonth && process.env.IG_ENFORCE_WINDOW === 'true' && !isArtistPostingWindow(today)) {
    console.log(`[instagram-artist] 게시 기간(매달 1~3일)이 아니라 건너뜁니다: ${today}`);
    return;
  }

  const plan = resolveArtistPostPlan(today, manualMonth);
  const winner = await getArtistOfMonthDB(plan.month);
  if (!winner) {
    console.log(`[instagram-artist] ${plan.month} 확정 결과가 없어 만들지 않습니다.`);
    return;
  }

  const photo = winner.imageUrl ? await fetchPhoto(winner.imageUrl) : null;
  if (!winner.imageUrl) {
    console.warn(
      `::warning::[instagram-artist] ${winner.artist} 사진(artists.image_url)이 없어 그래픽 티켓으로 그립니다.`,
    );
  }

  const monthKey = plan.month.slice(0, 7);
  const dir = join(process.env.IG_OUT_DIR || DEFAULT_ARTIST_OUT_DIR, monthKey);
  mkdirSync(dir, { recursive: true });

  const file = `artist-${monthKey}.jpg`;
  writeFileSync(
    join(dir, file),
    await renderArtistSlideJpeg({
      month: plan.month,
      artist: winner.artist,
      artistKo: winner.artistKo,
      wins: winner.wins,
      photo,
    }),
  );

  const manifest: ArtistOfMonthManifest = {
    month: plan.month,
    postDate: plan.postDate,
    dueAt: plan.dueAt,
    artist: winner.artist,
    artistKo: winner.artistKo,
    wins: winner.wins,
    hasPhoto: photo !== null,
    file,
    generatedAt: new Date().toISOString(),
  };
  writeFileSync(join(dir, artistManifestFileName), JSON.stringify(manifest, null, 2) + '\n');

  console.log(
    `[instagram-artist] ${monthKey} ${winner.artist} (우승 ${winner.wins}회, 사진 ${photo ? '있음' : '없음'}) → ${join(dir, file)}, 게시 ${plan.dueAt}`,
  );
}

main().catch(error => {
  console.error(
    '[instagram-artist] 이미지 생성 실패:',
    error instanceof Error ? error.message : error,
  );
  process.exit(1);
});
