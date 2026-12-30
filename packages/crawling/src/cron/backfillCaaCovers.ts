import fs from 'fs';
import path from 'path';

import { COVER_SOURCES, findCover } from '@/crawling/coverSources';
import {
  type CoverSearchTarget,
  deleteCoverSearchDB,
  getCoverSearchTargetsPageDB,
  getImageAssetKeysDB,
  uploadSongImageFileDB,
  upsertCoverSearchDB,
  upsertImageAssetDB,
  upsertSongImagesDB,
} from '@/supabase/songImagesDB';
import { shouldSearchCover } from '@/utils/coverSearchRetry';
import { buildStoragePath, downloadImage, encodeWebp } from '@/utils/songImageFile';
import { assetKey } from '@/utils/songImagePlan';

/**
 * TJ 표지가 없는 곡에 Cover Art Archive(MusicBrainz) 표지를 붙인다. 이슈: docs/issues/20261227-2150-song-album-images.md
 *
 * 흐름: 표지 없는 곡(기본 금영 번호 있는 곡) → 찾기 기록으로 거르기(coverSearchRetry) → MusicBrainz 검색·판정·CAA 표지 확인
 *       → 받기 → WebP 70 → Storage `caa/release-group/<MBID>-<hash>.webp` → image_assets(source=caa) → song_images
 * 못 찾은 곡·오류 난 곡은 song_cover_searches에 남겨 다음 실행이 건너뛰거나 나중에 다시 본다.
 *
 * **기본은 드라이런이다.** `SONG_IMAGE_APPLY=true`일 때만 Storage·DB에 쓴다(service_role 키 필요).
 * 드라이런은 검색·판정까지만 하고 표지를 받지 않으며 찾기 기록도 남기지 않는다.
 *
 * Deezer는 쓰지 않는다 — API 약관이 로컬 사본·별도 DB를 금지한다(2026-12-29 확인).
 * 같은 앨범(release-group)을 여러 곡이 쓰면 파일은 하나만 올린다(image_assets의 source·source_key가 유일).
 * 삭제: `SONG_IMAGE_PURGE_SOURCE=caa pnpm song-images-purge`.
 *
 * 환경변수
 * - SONG_IMAGE_APPLY: 'true'면 저장
 * - SONG_IMAGE_CAA_LIMIT: 한 번에 찾아 볼 곡 수 (기본 300. MusicBrainz 한도 때문에 곡당 2~10초)
 * - SONG_IMAGE_CAA_SCOPE: ky(기본, 금영 번호 있는 곡) | all
 * - SONG_IMAGE_COVER_MAX_MINUTES: 찾기에 쓸 시간 (기본 75분)
 * - SONG_IMAGE_DEEZER_INTERVAL_MS: MusicBrainz 요청 간격 (기본 2000ms)
 */

const LOG_FILE = path.join('src', 'assets', 'caaBackfillLog.txt');
const SOURCE = COVER_SOURCES.caa;

const APPLY = process.env.SONG_IMAGE_APPLY === 'true';
const LIMIT = readInt('SONG_IMAGE_CAA_LIMIT', 300);
const INTERVAL_MS = readInt('SONG_IMAGE_DEEZER_INTERVAL_MS', SOURCE.defaultIntervalMs);
const DEADLINE = Date.now() + readInt('SONG_IMAGE_COVER_MAX_MINUTES', 75) * 60_000;
const SCOPE = process.env.SONG_IMAGE_CAA_SCOPE?.trim() || 'ky';
/** 대상 고르기에서 넘길 최대 페이지 수 (1,000곡씩). 기록에 걸러져도 끝없이 넘기지 않게 한다. */
const MAX_PAGES = 60;

function readInt(name: string, fallback: number): number {
  const raw = process.env[name]?.trim();
  if (!raw) return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 0)
    throw new Error(`${name}는 0 이상의 정수여야 한다: "${raw}"`);
  return value;
}

function log(message: string) {
  console.log(message);
  fs.appendFileSync(LOG_FILE, message + '\n', 'utf-8');
}

const describe = (song: CoverSearchTarget) => `${song.title} / ${song.artist}`;

/** 찾기 기록 쓰기가 실패해도 다음 곡은 계속 본다. 기록이 안 남은 곡은 다음 실행이 다시 찾을 뿐이다. */
let recordFailures = 0;
function checkRecord(
  song: CoverSearchTarget,
  result: { ok: true } | { ok: false; message: string },
) {
  if (result.ok) return;
  recordFailures++;
  if (recordFailures <= 20) log(`  [기록 실패] ${describe(song)}: ${result.message}`);
}

/** 찾기 기록으로 거른 대상 곡을 LIMIT곡까지 모은다. */
async function collectTargets(): Promise<{ targets: CoverSearchTarget[]; skipped: number }> {
  const now = new Date();
  const targets: CoverSearchTarget[] = [];
  let skipped = 0;
  for (let page = 0; page < MAX_PAGES && targets.length < LIMIT; page++) {
    const rows = await getCoverSearchTargetsPageDB('caa', page, SCOPE !== 'all');
    for (const row of rows) {
      if (targets.length >= LIMIT) break;
      if (shouldSearchCover(row.search, now)) targets.push(row);
      else skipped++;
    }
    if (rows.length < 1000) break;
  }
  return { targets, skipped };
}

type SaveResult = { ok: true; reused: boolean; bytes: number } | { ok: false; message: string };

/** 표지를 받아 올리고 곡에 붙인다. 같은 release-group 파일이 이미 있으면 받지 않고 그 파일을 붙인다. */
async function saveCover(
  song: CoverSearchTarget,
  coverUrl: string,
  releaseGroupId: string,
  assets: Map<string, string>,
): Promise<SaveResult> {
  const key = assetKey({ source: 'caa', sourceKey: releaseGroupId });
  const existing = assets.get(key);
  if (existing) {
    const linked = await upsertSongImagesDB([
      { song_id: song.id, asset_path: existing, kind: 'album' },
    ]);
    return linked.ok ? { ok: true, reused: true, bytes: 0 } : linked;
  }

  const downloaded = await downloadImage(coverUrl);
  if (downloaded.status !== 'ok') {
    return {
      ok: false,
      message: downloaded.status === 'error' ? downloaded.message : downloaded.reason,
    };
  }
  const encoded = await encodeWebp(downloaded.data);
  const storagePath = buildStoragePath({ source: 'caa', sourceKey: releaseGroupId }, encoded.data);

  const uploaded = await uploadSongImageFileDB(storagePath, encoded.data);
  if (!uploaded.ok) return uploaded;
  const recorded = await upsertImageAssetDB({
    path: storagePath,
    source: 'caa',
    source_key: releaseGroupId,
    kind: 'album',
    origin_url: coverUrl,
    width: encoded.width,
    height: encoded.height,
    bytes: encoded.data.length,
  });
  if (!recorded.ok) return recorded;
  const linked = await upsertSongImagesDB([
    { song_id: song.id, asset_path: storagePath, kind: 'album' },
  ]);
  if (!linked.ok) return linked;

  assets.set(key, storagePath);
  return { ok: true, reused: false, bytes: encoded.data.length };
}

async function main() {
  log(
    `\n=== song-images-caa ${new Date().toISOString()} ${APPLY ? '(APPLY)' : '(DRY RUN)'} scope=${SCOPE} limit=${LIMIT} ===`,
  );
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_KEY) {
    log('SUPABASE_URL·SUPABASE_KEY가 필요하다');
    process.exit(1);
  }
  if (SCOPE !== 'ky' && SCOPE !== 'all')
    throw new Error(`SONG_IMAGE_CAA_SCOPE는 ky 또는 all: "${SCOPE}"`);

  const { targets, skipped } = await collectTargets();
  log(`대상 ${targets.length}곡 (찾기 기록 때문에 이번에 건너뛴 곡 ${skipped}곡)`);
  const assets = APPLY ? await getImageAssetKeysDB() : new Map<string, string>();

  const counts = { saved: 0, reused: 0, notFound: 0, searchError: 0, saveError: 0, timeout: 0 };
  let bytes = 0;
  const reasons = new Map<string, number>();
  const failures: string[] = [];

  for (const song of targets) {
    if (Date.now() > DEADLINE) {
      counts.timeout++;
      continue;
    }
    const outcome = await findCover(SOURCE, INTERVAL_MS, song);

    if (outcome.kind === 'error') {
      counts.searchError++;
      if (APPLY)
        checkRecord(
          song,
          await upsertCoverSearchDB(song.id, 'caa', 'error', outcome.message, song.search),
        );
      continue;
    }
    const { result } = outcome;
    if (result.status !== 'match') {
      counts.notFound++;
      reasons.set(result.status, (reasons.get(result.status) ?? 0) + 1);
      if (APPLY)
        checkRecord(
          song,
          await upsertCoverSearchDB(song.id, 'caa', 'not_found', result.status, song.search),
        );
      continue;
    }

    if (!APPLY) {
      counts.saved++;
      if (counts.saved <= 30)
        log(`  [찾음] ${describe(song)} ⇄ ${result.track.title} / ${result.track.artist.name}`);
      continue;
    }

    const saved = await saveCover(song, result.coverUrl, String(result.albumId), assets);
    if (!saved.ok) {
      counts.saveError++;
      failures.push(`${describe(song)}: ${saved.message}`);
      // 받기·저장 실패는 다음 날 다시 본다.
      checkRecord(
        song,
        await upsertCoverSearchDB(song.id, 'caa', 'error', `save: ${saved.message}`, song.search),
      );
      continue;
    }
    if (saved.reused) counts.reused++;
    else counts.saved++;
    bytes += saved.bytes;
    if (song.search) checkRecord(song, await deleteCoverSearchDB(song.id, 'caa'));
  }

  log(
    `${APPLY ? '저장' : '찾음(저장 안 함)'} ${counts.saved}곡` +
      (APPLY
        ? ` (새 파일 ${counts.saved}장 ${(bytes / 1024 / 1024).toFixed(1)}MB, 기존 파일 재사용 ${counts.reused}곡)`
        : '') +
      ` / 못 찾음 ${counts.notFound} / 검색 오류 ${counts.searchError} / 저장 오류 ${counts.saveError} / 시간 초과 ${counts.timeout}`,
  );
  log(`못 찾은 이유: ${[...reasons].map(([reason, n]) => `${reason} ${n}`).join(', ') || '-'}`);
  for (const line of failures.slice(0, 20)) log(`  [저장 오류] ${line}`);
  if (recordFailures > 0) log(`찾기 기록 실패 ${recordFailures}건`);
  if (!APPLY) log('드라이런이라 Storage·DB에 쓰지 않았다');

  // 전부 오류였다면(키 문제·서비스 장애) 워크플로를 빨간불로 남긴다.
  const tried = targets.length - counts.timeout;
  if (tried > 0 && counts.searchError + counts.saveError === tried) process.exit(1);
}

main().catch(error => {
  log(
    `예상하지 못한 오류: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`,
  );
  process.exit(1);
});
