import { type KyCatalog, lookupKyByTitle } from './kyCatalog';
import { featCreditsDiffer, pickKyCandidates, untruncateMananaSong } from './kyMananaCandidates';
import { precheckSongMatch } from './songMatchPrecheck';

/**
 * 전체 곡 금영 번호 점검(ky-audit)의 1단계: 네트워크 없이 manana 금영 목록과 비교해 곡마다 할 일을 정한다. 순수 함수.
 *
 * 번호가 있는 곡
 *   - verified_rule   목록의 그 번호 곡과 규칙 판정으로 일치 + feat 같음 → 확인 끝(kysing 안 감)
 *   - suspect         목록에 그 번호가 있는데 규칙으로 일치가 안 나옴 → kysing + AI로 확인
 *   - not_in_catalog  목록에 그 번호가 없음(manana 반영 전 신곡이거나 금영에서 내려간 번호) → kysing으로 확인
 * 번호가 없는 곡
 *   - filled_rule     목록에서 규칙으로 일치하는 후보가 딱 하나(feat 같음, 다른 곡이 안 가진 번호) → kysing 없이 저장 예정
 *                     (2026-12-30: kysing이 분당 약 30회를 넘으면 10분씩 막아 전부 확인하면 수백 시간이 걸린다.
 *                      기존 번호를 verified_rule로 끝내는 것과 같은 기준을 빈 번호에도 쓴다)
 *   - candidate       그 밖에 후보가 나옴(이미 다른 곡이 가진 번호 제외) → kysing으로 확인 후 저장
 *   - no_candidate    후보 없음 → 끝. 번역 제목처럼 목록에서 못 찾는 곡은 매주 크롤링의 YouTube 단계가 맡는다
 *
 * manana 목록은 금영 자체 데이터를 옮긴 것이라 "제목·가수가 규칙으로 같다"면 kysing을 다시 열지 않는다.
 * 그래야 8만 곡 점검이 며칠이 아니라 몇 시간에 끝난다. 애매한 곡만 kysing(공식)과 AI가 본다.
 */

export interface KyAuditSong {
  id: string;
  title: string;
  artist: string;
  num_ky: string | null;
}

export type KyAuditTask =
  | { kind: 'verified_rule'; song: KyAuditSong }
  | { kind: 'suspect'; song: KyAuditSong; kyTitle: string; kySinger: string }
  | { kind: 'not_in_catalog'; song: KyAuditSong }
  | { kind: 'filled_rule'; song: KyAuditSong; numKy: string; kyTitle: string; kySinger: string }
  | { kind: 'candidate'; song: KyAuditSong; candidateNumbers: string[] }
  | { kind: 'no_candidate'; song: KyAuditSong };

export type KyAuditKind = KyAuditTask['kind'];

/** kysing을 열어야 하는 할 일 */
export const NEEDS_CHECK: ReadonlySet<KyAuditKind> = new Set([
  'suspect',
  'not_in_catalog',
  'candidate',
]);

const toCredit = (ky: { title: string; singer: string }) => ({
  title: ky.title,
  artist: ky.singer,
});

export const classifyKyAuditSong = (
  song: KyAuditSong,
  catalog: KyCatalog,
  /** 번호 → 그 번호를 가진 곡 id (DB 전체) */
  ownerByNumber: ReadonlyMap<string, string>,
): KyAuditTask => {
  const numKy = song.num_ky?.trim();

  if (numKy) {
    const entry = catalog.byNumber.get(numKy);
    if (!entry) return { kind: 'not_in_catalog', song };

    const ky = untruncateMananaSong(song, entry);
    const pre = precheckSongMatch(song.title, song.artist, ky.title, ky.singer);
    const sameVersion = !featCreditsDiffer(song, { title: ky.title, artist: ky.singer });
    return pre.verdict === 'match' && sameVersion
      ? { kind: 'verified_rule', song }
      : { kind: 'suspect', song, kyTitle: entry.title, kySinger: entry.singer };
  }

  const candidates = pickKyCandidates(song, lookupKyByTitle(catalog, song.title)).filter(
    candidate => {
      const owner = ownerByNumber.get(candidate.no);
      return !owner || owner === song.id;
    },
  );
  const candidateNumbers = candidates.map(candidate => candidate.no);

  // 규칙 일치 + 같은 버전(feat)인 후보가 정확히 하나면 확인 끝. 둘 이상이면(같은 곡 여러 반주 번호) kysing으로 가린다.
  const ruleMatched = candidates.filter(
    candidate =>
      candidate.ruleMatch &&
      !featCreditsDiffer(song, toCredit(untruncateMananaSong(song, candidate))),
  );
  if (ruleMatched.length === 1) {
    const [only] = ruleMatched;
    return {
      kind: 'filled_rule',
      song,
      numKy: only!.no,
      kyTitle: only!.title,
      kySinger: only!.singer,
    };
  }

  return candidateNumbers.length > 0
    ? { kind: 'candidate', song, candidateNumbers }
    : { kind: 'no_candidate', song };
};

/** 번호 → 가진 곡 id. 같은 번호가 여러 곡에 있으면(unique 제약상 없어야 한다) 처음 것. */
export const buildOwnerIndex = (songs: readonly KyAuditSong[]): Map<string, string> => {
  const owners = new Map<string, string>();
  for (const song of songs) {
    const no = song.num_ky?.trim();
    if (no && !owners.has(no)) owners.set(no, song.id);
  }
  return owners;
};

export const planKyAudit = (songs: readonly KyAuditSong[], catalog: KyCatalog): KyAuditTask[] => {
  const owners = buildOwnerIndex(songs);
  return songs.map(song => classifyKyAuditSong(song, catalog, owners));
};

export const countByKind = (tasks: readonly KyAuditTask[]): Record<KyAuditKind, number> => {
  const counts: Record<KyAuditKind, number> = {
    verified_rule: 0,
    filled_rule: 0,
    suspect: 0,
    not_in_catalog: 0,
    candidate: 0,
    no_candidate: 0,
  };
  for (const task of tasks) counts[task.kind]++;
  return counts;
};

/**
 * 2단계(kysing 확인)에 걸릴 시간 추정(분). 후보 곡은 평균 1.3개를 연다고 본다(2026-12 차트 드라이런 실측 근사).
 * secondsPerPage는 kysing 페이지 하나(실측 약 4초), concurrency는 동시에 여는 페이지 수.
 */
export const estimateCheckMinutes = (
  counts: Record<KyAuditKind, number>,
  secondsPerPage: number,
  concurrency: number,
): number => {
  const pages = counts.suspect + counts.not_in_catalog + counts.candidate * 1.3;
  return Math.ceil((pages * secondsPerPage) / Math.max(1, concurrency) / 60);
};

/** 이어 하기용 키. 번호가 바뀐 곡은 다시 본다. */
export const auditTaskKey = (song: KyAuditSong): string => `${song.id}:${song.num_ky ?? ''}`;
