import { type CoverTargetSong, type DeezerTrack, buildSearchPairs } from './deezerCover';

/**
 * MusicBrainz 녹음 검색 + Cover Art Archive(CAA) 표지. Deezer 대신 쓰려는 출처다(이슈 20261227-2150).
 *
 * 왜 이 출처인가 (2026-12-29 약관 확인)
 * - Deezer API 약관은 로컬 사본·별도 DB 추출을 금지한다(III-4). Storage 복사가 막힌다.
 * - Apple Search API는 홍보 목적 + 구매 배지 옆에만 쓸 수 있고, Discogs는 6시간 넘게 보관을 금지한다.
 * - MusicBrainz 데이터는 공개 데이터이고, CAA는 보관·재사용 제한을 두지 않는다(표지 저작권은 음반사에 남는다 — TJ 표지와 같은 조건).
 *
 * MusicBrainz는 한국 곡도 한글 제목·가수로 등록돼 있어(밤양갱 / 비비, 꽃바람 / 박상철) Deezer처럼 로마자 다리가 덜 필요하다.
 * 판정은 Deezer와 같은 규칙(pickDeezerCover)을 쓰도록 후보를 DeezerTrack 모양으로 바꾼다.
 */

const MB_RELEASES_PER_RECORDING = 3;

/** Lucene 구문에서 큰따옴표 안에 넣을 값. 역슬래시와 큰따옴표만 막으면 된다. */
const quote = (text: string) => `"${text.replace(/[\\"]/g, '\\$&')}"`;

/**
 * 검색어 후보: `recording:"제목" AND artist:"가수"` 짝들(순서는 Deezer와 같다), 마지막에 제목만.
 * MusicBrainz 가수명은 띄어쓰기가 TJ와 다를 때가 있어("스탠딩에그" ↔ "스탠딩 에그") artist 조건이 0건을 만든다.
 * 제목만 검색해도 가수는 pickDeezerCover가 따로 확인한다.
 */
export function buildMusicBrainzQueries(song: CoverTargetSong): string[] {
  const pairs = buildSearchPairs(song);
  const queries = pairs.map(
    ([artist, title]) => `recording:${quote(title)} AND artist:${quote(artist)}`,
  );
  if (pairs.length > 0) queries.push(`recording:${quote(pairs[0][1])}`);
  return queries;
}

/** 표지 주소. release-group 단위라 같은 앨범의 여러 판(재발매·지역판) 중 대표 표지가 나온다. */
export const coverArtUrl = (releaseGroupId: string) =>
  `https://coverartarchive.org/release-group/${releaseGroupId}/front-500`;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const asString = (value: unknown) => (typeof value === 'string' ? value : undefined);

/**
 * `/ws/2/recording?fmt=json` 응답을 후보 목록으로 바꾼다. 형식이 틀리면 null(오류로 센다).
 * 녹음 하나에 음반이 여러 개라, 서로 다른 release-group마다 후보 하나를 만든다(앞에서 MB_RELEASES_PER_RECORDING개).
 * 가수는 첫 크레디트 이름이다. TJ 가수 칸도 대개 주 가수 하나라 이쪽이 비교에 맞다.
 */
export function parseMusicBrainzRecordings(body: unknown): DeezerTrack[] | null {
  if (!isRecord(body) || !Array.isArray(body.recordings)) return null;

  const candidates: DeezerTrack[] = [];
  for (const recording of body.recordings) {
    if (!isRecord(recording)) continue;
    const id = asString(recording.id);
    const title = asString(recording.title);
    const credits = Array.isArray(recording['artist-credit']) ? recording['artist-credit'] : [];
    const firstCredit = credits.find(isRecord);
    const artistName = firstCredit ? asString(firstCredit.name) : undefined;
    const artistId =
      firstCredit && isRecord(firstCredit.artist) ? asString(firstCredit.artist.id) : undefined;
    if (!id || !title || !artistName) continue;

    const releases = Array.isArray(recording.releases) ? recording.releases.filter(isRecord) : [];
    const seenGroups = new Set<string>();
    for (const release of releases) {
      const group = isRecord(release['release-group']) ? release['release-group'] : null;
      const groupId = group ? asString(group.id) : undefined;
      if (!groupId || seenGroups.has(groupId)) continue;
      seenGroups.add(groupId);
      candidates.push({
        id,
        title,
        artist: { id: artistId ?? artistName, name: artistName },
        album: {
          id: groupId,
          title: asString(group?.title) ?? asString(release.title) ?? '',
          cover_xl: coverArtUrl(groupId),
        },
      });
      if (seenGroups.size >= MB_RELEASES_PER_RECORDING) break;
    }
  }
  return candidates;
}

/** Retry-After(초 또는 HTTP 날짜)를 ms로. 없거나 이상하면 null. 너무 길면 2분으로 자른다. */
export function parseRetryAfter(header: string | null, now = Date.now()): number | null {
  if (!header) return null;
  const seconds = Number(header);
  const ms = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(header) - now;
  if (!Number.isFinite(ms) || ms < 0) return null;
  return Math.min(ms, 120_000);
}
