import fs from 'fs';
import path from 'path';

import { COVER_SOURCES, type CoverSource, findCover } from '@/crawling/coverSources';
import {
  type CoverSearchSource,
  type CoverSearchTarget,
  deleteCoverSearchesDB,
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
 * TJ 표지가 없는 곡에 외부 출처 표지를 붙인다. 이슈: docs/issues/20261227-2150-song-album-images.md
 *
 * 출처(2026-12-31 사용자 결정): TJ(매일 song-images가 따로 채움) → Deezer만. Cover Art Archive는 쓰지 않는다
 * (CAA 시험 때 저장한 63곡은 남아 있다). 다시 쓰려면 SONG_IMAGE_COVER_CHAIN=deezer,caa.
 * 곡마다 순서대로 찾아 처음 찾은 출처의 표지를 저장한다.
 *       → 받기 → WebP 70 → Storage `<출처>/<앨범 키>-<hash>.webp` → image_assets → song_images
 * 출처마다 못 찾음·오류를 song_cover_searches에 남겨, 다음 실행이 그 출처만 건너뛰거나 나중에 다시 본다.
 *
 * **Deezer 저장은 Deezer API 약관(III-4 로컬 사본·별도 DB 금지, III-1 비상업)에 걸린다.** 사용자가 알고 정했다(2026-12-31).
 * 문제가 되면 `SONG_IMAGE_PURGE_SOURCE=deezer pnpm song-images-purge`로 한 번에 지운다.
 *
 * **기본은 드라이런이다.** `SONG_IMAGE_APPLY=true`일 때만 Storage·DB에 쓴다(service_role 키 필요).
 * 드라이런은 검색·판정까지만 하고 표지를 받지 않으며 찾기 기록도 남기지 않는다.
 * 같은 앨범을 여러 곡이 쓰면 파일은 하나만 올린다(image_assets의 source·source_key가 유일).
 *
 * 환경변수
 * - SONG_IMAGE_APPLY: 'true'면 저장
 * - SONG_IMAGE_COVER_CHAIN: 찾을 출처 순서 (기본 deezer. deezer,caa처럼 여러 개 가능)
 * - SONG_IMAGE_COVER_LIMIT: 한 번에 찾아 볼 곡 수 (기본 300)
 * - SONG_IMAGE_COVER_SCOPE: ky(기본, 금영 번호 있는 곡) | all
 * - SONG_IMAGE_COVER_MAX_MINUTES: 찾기에 쓸 시간 (기본 75분)
 */

const LOG_FILE = path.join('src', 'assets', 'externalCoverLog.txt');

const APPLY = process.env.SONG_IMAGE_APPLY === 'true';
const LIMIT = readInt('SONG_IMAGE_COVER_LIMIT', 300);
const DEADLINE = Date.now() + readInt('SONG_IMAGE_COVER_MAX_MINUTES', 75) * 60_000;
const SCOPE = process.env.SONG_IMAGE_COVER_SCOPE?.trim() || 'ky';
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

function resolveChain(): CoverSource[] {
  const raw = process.env.SONG_IMAGE_COVER_CHAIN?.trim() || 'deezer';
  const names = raw.split(',').map(name => name.trim());
  const chain: CoverSource[] = [];
  for (const name of names) {
    if (name !== 'deezer' && name !== 'caa')
      throw new Error(`SONG_IMAGE_COVER_CHAIN에 모르는 출처: "${name}" (deezer, caa 중에서)`);
    if (!chain.some(source => source.name === name)) chain.push(COVER_SOURCES[name]);
  }
  return chain;
}

function log(message: string) {
  console.log(message);
  fs.appendFileSync(LOG_FILE, message + '\n', 'utf-8');
}

const describe = (song: CoverSearchTarget) => `${song.title} / ${song.artist}`;

/** 이번에 찾아 볼 출처: 찾기 기록상 지금 다시 봐도 되는 출처만, 순서대로. */
const sourcesToTry = (song: CoverSearchTarget, chain: CoverSource[], now: Date) =>
  chain.filter(source => shouldSearchCover(song.searches[source.name] ?? null, now));

/** 찾아 볼 출처가 하나라도 남은 곡을 LIMIT곡까지 모은다. */
async function collectTargets(
  chain: CoverSource[],
): Promise<{ targets: CoverSearchTarget[]; skipped: number }> {
  const now = new Date();
  const targets: CoverSearchTarget[] = [];
  let skipped = 0;
  for (let page = 0; page < MAX_PAGES && targets.length < LIMIT; page++) {
    const rows = await getCoverSearchTargetsPageDB(page, SCOPE !== 'all');
    for (const row of rows) {
      if (targets.length >= LIMIT) break;
      if (sourcesToTry(row, chain, now).length > 0) targets.push(row);
      else skipped++;
    }
    if (rows.length < 1000) break;
  }
  return { targets, skipped };
}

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

async function record(
  song: CoverSearchTarget,
  source: CoverSearchSource,
  status: 'not_found' | 'error',
  reason: string,
) {
  if (!APPLY) return;
  checkRecord(
    song,
    await upsertCoverSearchDB(song.id, source, status, reason, song.searches[source] ?? null),
  );
}

type SaveResult = { ok: true; reused: boolean; bytes: number } | { ok: false; message: string };

/** 표지를 받아 올리고 곡에 붙인다. 같은 앨범 파일이 이미 있으면 받지 않고 그 파일을 붙인다. */
async function saveCover(
  song: CoverSearchTarget,
  source: CoverSearchSource,
  coverUrl: string,
  albumKey: string,
  assets: Map<string, string>,
): Promise<SaveResult> {
  const key = assetKey({ source, sourceKey: albumKey });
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
  const storagePath = buildStoragePath({ source, sourceKey: albumKey }, encoded.data);

  const uploaded = await uploadSongImageFileDB(storagePath, encoded.data);
  if (!uploaded.ok) return uploaded;
  const recorded = await upsertImageAssetDB({
    path: storagePath,
    source,
    source_key: albumKey,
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

interface SourceStats {
  saved: number;
  reused: number;
  bytes: number;
  notFound: number;
  searchError: number;
  saveError: number;
  reasons: Map<string, number>;
}

const emptyStats = (): SourceStats => ({
  saved: 0,
  reused: 0,
  bytes: 0,
  notFound: 0,
  searchError: 0,
  saveError: 0,
  reasons: new Map(),
});

type SongOutcome = 'saved' | 'not_found' | 'error';

/** 한 곡을 출처 순서대로 찾는다. 처음 찾은 출처에서 멈춘다. */
async function processSong(
  song: CoverSearchTarget,
  sources: CoverSource[],
  stats: Record<CoverSearchSource, SourceStats>,
  assets: Map<string, string>,
  matchLog: string[],
): Promise<SongOutcome> {
  let sawError = false;
  for (const source of sources) {
    const sourceStats = stats[source.name];
    const outcome = await findCover(source, source.defaultIntervalMs, song);

    if (outcome.kind === 'error') {
      sourceStats.searchError++;
      sawError = true;
      await record(song, source.name, 'error', outcome.message);
      continue;
    }
    const { result } = outcome;
    if (result.status !== 'match') {
      sourceStats.notFound++;
      sourceStats.reasons.set(result.status, (sourceStats.reasons.get(result.status) ?? 0) + 1);
      await record(song, source.name, 'not_found', result.status);
      continue;
    }

    const matchLine = `  [${source.name}] ${describe(song)} ⇄ ${result.track.title} / ${result.track.artist.name}`;
    if (!APPLY) {
      sourceStats.saved++;
      matchLog.push(matchLine);
      return 'saved';
    }

    const saved = await saveCover(song, source.name, result.coverUrl, result.albumId, assets);
    if (!saved.ok) {
      // 받기·저장 실패는 그 출처만 다음 날 다시 본다. 다음 출처로 넘어가 다른 표지를 찾아 본다.
      sourceStats.saveError++;
      sawError = true;
      log(`  [저장 오류] [${source.name}] ${describe(song)}: ${saved.message}`);
      await record(song, source.name, 'error', `save: ${saved.message}`);
      continue;
    }
    if (saved.reused) sourceStats.reused++;
    else sourceStats.saved++;
    sourceStats.bytes += saved.bytes;
    matchLog.push(matchLine);
    if (Object.keys(song.searches).length > 0)
      checkRecord(song, await deleteCoverSearchesDB(song.id));
    return 'saved';
  }
  return sawError ? 'error' : 'not_found';
}

async function main() {
  const chain = resolveChain();
  log(
    `\n=== song-images-covers ${new Date().toISOString()} ${APPLY ? '(APPLY)' : '(DRY RUN)'} chain=${chain.map(source => source.name).join('→')} scope=${SCOPE} limit=${LIMIT} ===`,
  );
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_KEY) {
    log('SUPABASE_URL·SUPABASE_KEY가 필요하다');
    process.exit(1);
  }
  if (SCOPE !== 'ky' && SCOPE !== 'all')
    throw new Error(`SONG_IMAGE_COVER_SCOPE는 ky 또는 all: "${SCOPE}"`);

  const { targets, skipped } = await collectTargets(chain);
  log(`대상 ${targets.length}곡 (모든 출처가 찾기 기록 때문에 쉬는 곡 ${skipped}곡)`);
  const assets = APPLY ? await getImageAssetKeysDB() : new Map<string, string>();

  const stats: Record<CoverSearchSource, SourceStats> = { deezer: emptyStats(), caa: emptyStats() };
  const totals: Record<SongOutcome | 'timeout', number> = {
    saved: 0,
    not_found: 0,
    error: 0,
    timeout: 0,
  };
  const matchLog: string[] = [];
  const now = new Date();

  for (const song of targets) {
    if (Date.now() > DEADLINE) {
      totals.timeout++;
      continue;
    }
    const outcome = await processSong(
      song,
      sourcesToTry(song, chain, now),
      stats,
      assets,
      matchLog,
    );
    totals[outcome]++;
  }

  const verb = APPLY ? '저장' : '찾음(저장 안 함)';
  log(
    `곡 기준: ${verb} ${totals.saved} / 모든 출처에서 못 찾음 ${totals.not_found} / 오류 섞임 ${totals.error} / 시간 초과 ${totals.timeout}`,
  );
  for (const source of chain) {
    const s = stats[source.name];
    log(
      `[${source.name}] ${verb} ${s.saved}` +
        (APPLY
          ? ` (새 파일 ${(s.bytes / 1024 / 1024).toFixed(1)}MB, 기존 파일 재사용 ${s.reused})`
          : '') +
        ` / 못 찾음 ${s.notFound} / 검색 오류 ${s.searchError} / 저장 오류 ${s.saveError}` +
        ` / 이유: ${[...s.reasons].map(([reason, n]) => `${reason} ${n}`).join(', ') || '-'}`,
    );
  }
  for (const line of matchLog.slice(0, 40)) log(line);
  if (recordFailures > 0) log(`찾기 기록 실패 ${recordFailures}건`);
  if (!APPLY) log('드라이런이라 Storage·DB에 쓰지 않았다');

  // 전부 오류였다면(키 문제·서비스 장애) 워크플로를 빨간불로 남긴다.
  const tried = targets.length - totals.timeout;
  if (tried > 0 && totals.error === tried) process.exit(1);
}

main().catch(error => {
  log(
    `예상하지 못한 오류: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`,
  );
  process.exit(1);
});
