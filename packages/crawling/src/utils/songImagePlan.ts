import {
  type SongImageSource,
  type TjImageCandidate,
  type TjThumbnailCategory,
  categorizeTjThumbnail,
  classifyTjThumbnail,
} from './tjAlbumImage';
import { type ResolveSearchYmResult, isTjNewSongItem, resolveSearchYm } from './tjNewSong';

/**
 * TJ 신곡 API 응답 → "무엇을 받아 올리고, 어느 곡에 붙일지" 계획. 네트워크·DB 없이 도는 순수 함수다.
 *
 * TJ는 ALBUM·SINGER 이미지를 여러 곡이 함께 쓴다. 그래서 파일(asset)은 (source, sourceKey)당 하나만 받고,
 * 곡은 그 파일을 가리키게 한다. 같은 표지를 곡 수만큼 받지 않으니 TJ 요청과 Storage 용량이 함께 준다.
 */

/** image_assets의 (source, source_key) 키. getImageAssetKeysDB와 같은 형식이다. */
export const assetKey = (candidate: { source: SongImageSource; sourceKey: string }) =>
  `${candidate.source}:${candidate.sourceKey}`;

export interface PlannedAsset {
  candidate: TjImageCandidate;
  /** 이 파일을 붙일 곡 id들 */
  songIds: string[];
}

export interface PlannedLink {
  songId: string;
  path: string;
  kind: TjImageCandidate['kind'];
}

export interface SongImagePlanStats {
  apiItems: number;
  invalidItems: number;
  /** API 항목의 이미지 종류별 수 (곡 기준, DB 매칭 전) */
  byCategory: Record<TjThumbnailCategory, number>;
  /** 이미지 후보가 있는데 songs에 그 num_tj가 없는 항목 */
  unmatchedNumTj: number;
  /** 이번 계획으로 이미지가 붙을 곡 수 (이미 붙은 곡 제외) */
  songsToLink: number;
  /** 이미 song_images가 있어 건너뛴 곡 */
  songsAlreadyLinked: number;
  /** 중복을 뺀 전체 이미지 수 (이미 올린 것 포함) */
  uniqueAssets: number;
  /** 새로 받아 올려야 하는 이미지 수 */
  assetsToFetch: number;
}

export interface SongImagePlan {
  /** 새로 받을 파일. 같은 출처 순서(API 순서 = 최신곡 먼저)를 유지한다 */
  assetsToFetch: PlannedAsset[];
  /** 이미 올린 파일에 곡만 이어 붙이면 되는 경우 */
  linksToExistingAssets: PlannedLink[];
  stats: SongImagePlanStats;
}

export interface PlanInput {
  items: unknown[];
  /** num_tj → songs.id 목록. 저장소에서 num_tj unique를 증명할 수 없어 여러 개일 수 있다고 본다 */
  songIdsByNumTj: ReadonlyMap<string, readonly string[]>;
  /** 이미 올린 파일: assetKey → Storage 경로 */
  existingAssets: ReadonlyMap<string, string>;
  /** 이미 song_images가 있는 곡 */
  linkedSongIds: ReadonlySet<string>;
}

const emptyCategoryCount = (): Record<TjThumbnailCategory, number> => ({
  tj_song: 0,
  tj_album: 0,
  tj_singer: 0,
  genre: 0,
  empty: 0,
  unknown: 0,
});

export function planSongImages({
  items,
  songIdsByNumTj,
  existingAssets,
  linkedSongIds,
}: PlanInput): SongImagePlan {
  const byCategory = emptyCategoryCount();
  const pending = new Map<string, PlannedAsset>();
  const links: PlannedLink[] = [];
  const allAssetKeys = new Set<string>();
  // 같은 곡이 응답에 두 번 나와도 한 번만 센다
  const seenSongIds = new Set<string>();
  let invalidItems = 0;
  let unmatchedNumTj = 0;
  let songsAlreadyLinked = 0;

  for (const item of items) {
    if (!isTjNewSongItem(item)) {
      invalidItems++;
      continue;
    }

    byCategory[categorizeTjThumbnail(item.thumbnailImg)]++;
    const candidate = classifyTjThumbnail(item.thumbnailImg);
    if (!candidate) continue;

    const songIds = songIdsByNumTj.get(String(item.pro)) ?? [];
    if (songIds.length === 0) {
      unmatchedNumTj++;
      continue;
    }

    const key = assetKey(candidate);
    allAssetKeys.add(key);

    for (const songId of songIds) {
      if (seenSongIds.has(songId)) continue;
      seenSongIds.add(songId);

      if (linkedSongIds.has(songId)) {
        songsAlreadyLinked++;
        continue;
      }

      const existingPath = existingAssets.get(key);
      if (existingPath) {
        links.push({ songId, path: existingPath, kind: candidate.kind });
        continue;
      }

      const planned = pending.get(key);
      if (planned) planned.songIds.push(songId);
      else pending.set(key, { candidate, songIds: [songId] });
    }
  }

  const assetsToFetch = [...pending.values()];
  return {
    assetsToFetch,
    linksToExistingAssets: links,
    stats: {
      apiItems: items.length,
      invalidItems,
      byCategory,
      unmatchedNumTj,
      songsToLink:
        links.length + assetsToFetch.reduce((sum, asset) => sum + asset.songIds.length, 0),
      songsAlreadyLinked,
      uniqueAssets: allAssetKeys.size,
      assetsToFetch: assetsToFetch.length,
    },
  };
}

/** 과거 전체를 채울 때의 시작 월. 이 API는 200801부터는 실패한다(resultCode 04). */
export const BACKFILL_SEARCH_YM = '201401';
/** 매일 신곡 크롤링 뒤에 쓰는 값. recent-tj와 같은 기본 월(KST 이번 달, 1~3일은 지난달)을 쓴다. */
export const CURRENT_SEARCH_YM = 'current';

/**
 * `SONG_IMAGE_SEARCH_YM` 해석.
 * - 비어 있음 → 201401 (과거 전체 백필)
 * - `current` → recent-tj와 같은 기본 월. 매일 32,000곡(10MB)을 받지 않고 이번 달 신곡만 본다.
 * - YYYYMM → 그 달부터 (형식·미래 달 검증은 resolveSearchYm)
 */
export function resolveSongImageSearchYm(
  raw: string | undefined,
  now: Date = new Date(),
): ResolveSearchYmResult {
  const value = raw?.trim();
  if (!value) return { ok: true, searchYm: BACKFILL_SEARCH_YM };
  if (value === CURRENT_SEARCH_YM) return resolveSearchYm(undefined, now);
  return resolveSearchYm(value, now);
}
