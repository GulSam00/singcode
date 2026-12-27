import fs from 'fs';
import path from 'path';

import {
  getImageAssetKeysDB,
  getLinkedSongIdsDB,
  getSongIdsByNumTjDB,
  uploadSongImageFileDB,
  upsertImageAssetDB,
  upsertSongImagesDB,
} from '@/supabase/songImagesDB';
import { buildStoragePath, downloadImage, encodeWebp } from '@/utils/songImageFile';
import {
  type PlannedAsset,
  type SongImagePlanStats,
  planSongImages,
  resolveSongImageSearchYm,
} from '@/utils/songImagePlan';
import { fetchTjNewSongs, isTjNewSongItem } from '@/utils/tjNewSong';

/**
 * TJ 신곡 API의 표지·가수 사진을 WebP(품질 70)로 줄여 Storage `song-images`에 올리고
 * song_images에 곡 → 파일을 기록한다. 이슈: docs/issues/20261227-2150-song-album-images.md
 *
 * **기본은 드라이런이다.** `SONG_IMAGE_APPLY=true`일 때만 Storage·DB에 쓴다.
 * 드라이런은 매칭 수·중복을 뺀 이미지 수를 세고, 표본 몇 장을 실제로 받아 압축해 예상 용량을 낸다.
 * Supabase 환경변수가 없으면 DB 매칭은 건너뛰고 API 전체를 기준으로 센다.
 *
 * 나눠 받기·이어받기: 한 번에 `SONG_IMAGE_LIMIT`장까지만 받는다. 이미 올린 파일(image_assets)과
 * 이미 이미지가 붙은 곡(song_images)은 시작할 때 DB에서 읽어 건너뛰므로, 끊겨도 다시 돌리면 이어서 받는다.
 *
 * 환경변수
 * - SONG_IMAGE_SEARCH_YM: 조회 시작 월 (기본 201401. API가 그 달~오늘을 한 번에 준다. 2008년부터는 실패함)
 *   `current`면 recent-tj와 같은 기본 월이다. 매일 신곡 크롤링(crawl_recent_tj.yml) 뒤에 이 값으로 돈다.
 * - SONG_IMAGE_APPLY: 'true'면 실제로 쓴다
 * - SONG_IMAGE_LIMIT: 이번 실행에서 새로 받을 이미지 수 (기본 500)
 * - SONG_IMAGE_INTERVAL_MS: TJ 이미지 요청 간격 (기본 1000ms)
 * - SONG_IMAGE_SAMPLE: 드라이런에서 실제로 받아 압축해 볼 장 수 (기본 30, 0이면 안 받음)
 */

const LOG_FILE = path.join('src', 'assets', 'songImageLog.txt');
const SAMPLE_DIR = path.join('out', 'song-images-sample');

const APPLY = process.env.SONG_IMAGE_APPLY === 'true';
const LIMIT = readPositiveInt('SONG_IMAGE_LIMIT', 500);
const INTERVAL_MS = readPositiveInt('SONG_IMAGE_INTERVAL_MS', 1000);
const SAMPLE = readPositiveInt('SONG_IMAGE_SAMPLE', 30, true);

function readPositiveInt(name: string, fallback: number, allowZero = false): number {
  const raw = process.env[name]?.trim();
  if (!raw) return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 0 || (!allowZero && value === 0)) {
    throw new Error(`${name}는 ${allowZero ? '0 이상' : '1 이상'}의 정수여야 한다: "${raw}"`);
  }
  return value;
}

function log(message: string) {
  console.log(message);
  fs.appendFileSync(LOG_FILE, message + '\n', 'utf-8');
}

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

const hasSupabaseEnv = () => !!process.env.SUPABASE_URL && !!process.env.SUPABASE_KEY;

const formatBytes = (bytes: number) =>
  bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)}MB` : `${(bytes / 1024).toFixed(1)}KB`;

type ProcessResult =
  | {
      status: 'ok';
      path: string;
      originBytes: number;
      bytes: number;
      width: number;
      height: number;
      data: Buffer;
    }
  | { status: 'not_image'; reason: string }
  | { status: 'error'; message: string };

/** 받기 → 이미지 확인 → WebP 압축 → 경로 짓기 (쓰기 없음) */
async function processAsset(asset: PlannedAsset): Promise<ProcessResult> {
  const downloaded = await downloadImage(asset.candidate.url);
  if (downloaded.status !== 'ok') return downloaded;

  try {
    const encoded = await encodeWebp(downloaded.data);
    return {
      status: 'ok',
      path: buildStoragePath(asset.candidate, encoded.data),
      originBytes: downloaded.data.length,
      bytes: encoded.data.length,
      width: encoded.width,
      height: encoded.height,
      data: encoded.data,
    };
  } catch (error) {
    return {
      status: 'not_image',
      reason: `디코딩 실패: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
}

function logStats(stats: SongImagePlanStats, matched: boolean) {
  const c = stats.byCategory;
  log(`API 항목 ${stats.apiItems}곡 (형식 오류 ${stats.invalidItems})`);
  log(
    `  이미지 종류: 곡 표지 ${c.tj_song} / 앨범 표지 ${c.tj_album} / 가수 사진 ${c.tj_singer} / ` +
      `장르 그림 ${c.genre} / 빈 값 ${c.empty} / 모르는 형식 ${c.unknown}`,
  );
  if (matched) {
    log(`  songs에 없는 번호(이미지 있음): ${stats.unmatchedNumTj}`);
    log(`  이미 이미지가 붙은 곡: ${stats.songsAlreadyLinked}`);
  } else {
    log('  DB 매칭 생략(Supabase 환경변수 없음) — 아래 곡 수는 API 전체 기준이다');
  }
  log(`  이미지를 붙일 곡: ${stats.songsToLink}`);
  log(`  중복을 뺀 이미지: ${stats.uniqueAssets}장, 그중 새로 받을 것 ${stats.assetsToFetch}장`);
}

async function runDryRunSample(assets: PlannedAsset[], uniqueAssets: number) {
  if (SAMPLE === 0 || assets.length === 0) return;

  // 최신곡만 보면 곡 표지에 치우치므로 전체에서 고르게 뽑는다
  const step = Math.max(1, Math.floor(assets.length / SAMPLE));
  const sample = assets.filter((_, index) => index % step === 0).slice(0, SAMPLE);
  fs.mkdirSync(SAMPLE_DIR, { recursive: true });

  let ok = 0;
  let originTotal = 0;
  let webpTotal = 0;
  for (const asset of sample) {
    const result = await processAsset(asset);
    if (result.status === 'ok') {
      ok++;
      originTotal += result.originBytes;
      webpTotal += result.bytes;
      fs.writeFileSync(path.join(SAMPLE_DIR, result.path.replaceAll('/', '_')), result.data);
    } else {
      log(
        `  표본 실패 ${asset.candidate.url}: ${result.status === 'error' ? result.message : result.reason}`,
      );
    }
    await sleep(INTERVAL_MS);
  }

  if (ok === 0) {
    log('표본을 하나도 받지 못해 용량을 추정하지 못했다');
    return;
  }
  const avg = webpTotal / ok;
  log(
    `표본 ${ok}/${sample.length}장: 원본 평균 ${formatBytes(originTotal / ok)} → WebP 평균 ${formatBytes(avg)} ` +
      `(${Math.round((1 - webpTotal / originTotal) * 100)}% 감소)`,
  );
  log(`예상 용량: ${uniqueAssets}장 × ${formatBytes(avg)} ≈ ${formatBytes(uniqueAssets * avg)}`);
  log(`표본 파일: ${SAMPLE_DIR}/`);
}

async function applyAssets(assets: PlannedAsset[]) {
  const batch = assets.slice(0, LIMIT);
  let uploaded = 0;
  let linkedSongs = 0;
  let totalBytes = 0;
  const notImage: string[] = [];
  const errors: string[] = [];

  for (const [index, asset] of batch.entries()) {
    const { candidate } = asset;
    const result = await processAsset(asset);

    if (result.status !== 'ok') {
      const line = `${candidate.url}: ${result.status === 'error' ? result.message : result.reason}`;
      (result.status === 'error' ? errors : notImage).push(line);
    } else {
      const upload = await uploadSongImageFileDB(result.path, result.data);
      const record = upload.ok
        ? await upsertImageAssetDB({
            path: result.path,
            source: candidate.source,
            source_key: candidate.sourceKey,
            kind: candidate.kind,
            origin_url: candidate.url,
            width: result.width,
            height: result.height,
            bytes: result.bytes,
          })
        : upload;
      const link = record.ok
        ? await upsertSongImagesDB(
            asset.songIds.map(songId => ({
              song_id: songId,
              asset_path: result.path,
              kind: candidate.kind,
            })),
          )
        : record;

      if (link.ok) {
        uploaded++;
        linkedSongs += asset.songIds.length;
        totalBytes += result.bytes;
      } else {
        errors.push(`${candidate.url}: ${link.message}`);
      }
    }

    if ((index + 1) % 50 === 0) log(`  진행 ${index + 1}/${batch.length} (올림 ${uploaded})`);
    await sleep(INTERVAL_MS);
  }

  log(`올림 ${uploaded}장 (${formatBytes(totalBytes)}), 곡 ${linkedSongs}개에 연결`);
  log(
    `이미지 아님 ${notImage.length}장, 오류 ${errors.length}장, 남은 것 ${assets.length - batch.length}장`,
  );
  for (const line of notImage) log(`  [NOT_IMAGE] ${line}`);
  for (const line of errors) log(`  [ERROR] ${line}`);

  return { attempted: batch.length, succeeded: uploaded };
}

async function main() {
  log(
    `\n=== backfill-song-images ${new Date().toISOString()} (${APPLY ? 'APPLY' : 'DRY RUN'}) ===`,
  );

  const resolved = resolveSongImageSearchYm(process.env.SONG_IMAGE_SEARCH_YM);
  if (!resolved.ok) {
    log(resolved.reason);
    process.exit(1);
  }

  const fetched = await fetchTjNewSongs(resolved.searchYm);
  if (fetched.status === 'error') {
    log(`TJ API 실패 (searchYm=${resolved.searchYm}): ${fetched.message}`);
    process.exit(1);
  }
  log(`TJ API searchYm=${resolved.searchYm}: ${fetched.items.length}곡`);

  const matched = hasSupabaseEnv();
  if (APPLY && !matched) {
    log('SONG_IMAGE_APPLY=true에는 SUPABASE_URL·SUPABASE_KEY(service_role)가 필요하다');
    process.exit(1);
  }

  const [songIdsByNumTj, existingAssets, linkedSongIds] = matched
    ? await Promise.all([getSongIdsByNumTjDB(), getImageAssetKeysDB(), getLinkedSongIdsDB()])
    : [
        // DB 없이: API의 번호를 그대로 곡으로 본다 (매칭률 100% 가정)
        new Map(
          fetched.items
            .filter(isTjNewSongItem)
            .map(item => [String(item.pro), [`tj:${item.pro}`]] as const),
        ),
        new Map<string, string>(),
        new Set<string>(),
      ];
  if (matched)
    log(
      `DB: num_tj 보유 곡 ${songIdsByNumTj.size}개 번호, 올린 이미지 ${existingAssets.size}, 이미지 붙은 곡 ${linkedSongIds.size}`,
    );

  const plan = planSongImages({
    items: fetched.items,
    songIdsByNumTj,
    existingAssets,
    linkedSongIds,
  });
  logStats(plan.stats, matched);

  if (!APPLY) {
    await runDryRunSample(plan.assetsToFetch, plan.stats.uniqueAssets);
    log('드라이런이라 Storage·DB에 쓰지 않았다');
    return;
  }

  // 이미 올린 파일에 곡만 잇는 건 요청이 없으니 먼저 한다
  if (plan.linksToExistingAssets.length > 0) {
    const linked = await upsertSongImagesDB(
      plan.linksToExistingAssets.map(link => ({
        song_id: link.songId,
        asset_path: link.path,
        kind: link.kind,
      })),
    );
    log(
      linked.ok
        ? `기존 이미지에 곡 ${plan.linksToExistingAssets.length}개 연결`
        : `기존 이미지 연결 실패: ${linked.message}`,
    );
    if (!linked.ok) process.exit(1);
  }

  const { attempted, succeeded } = await applyAssets(plan.assetsToFetch);
  if (attempted > 0 && succeeded === 0) process.exit(1);
}

main().catch(error => {
  log(
    `예상하지 못한 오류: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`,
  );
  process.exit(1);
});
