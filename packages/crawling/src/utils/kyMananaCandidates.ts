import { normalizeInvisible } from './normalizeInvisible';
import { type ArtistRelation, type TitleRelation, precheckSongMatch } from './songMatchPrecheck';

/**
 * manana 공개 API(금영 제목 검색) 결과에서 "확인해 볼 만한 금영 번호"를 고른다. 순수 함수.
 *
 * manana는 후보를 주는 곳일 뿐 정답의 근거가 아니다. 예전 findKYByOpen은 manana 결과를 가수 이름 includes만으로
 * 골라 바로 저장해 오답이 많았다. 여기서는 후보만 추리고, 저장 전 확인은 kysing.kr 번호 검색 + 기존 일치 판정
 * (checkKYNumber)이 한다. 그래서 이 함수는 "불일치"를 확정하지 않고, 확인 순서만 정한다.
 */

/** manana 응답 한 줄에서 쓰는 필드. singer는 길면 "Metro Boomin,21.."처럼 잘려 온다. */
export interface MananaKySong {
  no: string;
  title: string;
  singer: string;
}

export interface KyCandidate extends MananaKySong {
  titleRelation: TitleRelation;
  artistRelation: ArtistRelation;
  /** 규칙 판정이 일치를 확정했는지 */
  ruleMatch: boolean;
}

/** 한 곡당 kysing 확인을 몇 번까지 할지. 페이지 하나에 수 초가 걸리고 AI 판정이 붙을 수 있다. */
export const MAX_CANDIDATES = 3;

/**
 * TJ 제목으로 manana 검색어를 만든다.
 * 괄호 뒤(OST·드라마명 표기)는 TJ와 금영의 표기가 달라("(Frozen(겨울왕국) OST)" ↔ "(영화"겨울 왕국")") 검색을 망치므로 자른다.
 * 괄호로 시작하는 제목처럼 자르고 나면 빈 문자열이면 원래 제목을 쓴다.
 */
export const buildMananaQuery = (title: string): string => {
  const clean = normalizeInvisible(title).trim();
  const head = clean.split(/[([{]/)[0]?.trim() ?? '';
  return head.length > 0 ? head : clean;
};

const priority = (c: KyCandidate): number => {
  if (c.ruleMatch) return 0;
  // 제목이 같고 가수 표기만 다름 — 로마자·한글 표기 차이(BTS ↔ 방탄소년단)일 수 있다
  if (
    (c.titleRelation === 'equal' || c.titleRelation === 'alt') &&
    c.artistRelation === 'different'
  )
    return 1;
  // 가수가 같고 제목 표기만 다름 — 번역·음차 제목일 수 있다. partial("우리" ↔ "내일의 우리")은 다른 곡이라 뒤로 민다
  if (c.artistRelation === 'equal' && c.titleRelation === 'different') return 2;
  if (c.artistRelation === 'equal' && c.titleRelation === 'partial') return 3;
  return Number.POSITIVE_INFINITY;
};

/**
 * 확인해 볼 후보를 우선순위대로 최대 MAX_CANDIDATES개 돌려준다.
 * - 제목·가수가 둘 다 문자열로 겹치지 않는 결과는 버린다(검색어만 같은 다른 곡이 대부분이다).
 * - 같은 번호가 여러 번 오면 하나만 남긴다.
 */
export const pickKyCandidates = (
  target: { title: string; artist: string },
  results: readonly MananaKySong[],
  max = MAX_CANDIDATES,
): KyCandidate[] => {
  const seen = new Set<string>();
  const candidates: KyCandidate[] = [];

  for (const result of results) {
    const no = result.no.trim();
    if (!/^\d+$/.test(no) || seen.has(no)) continue;
    seen.add(no);

    const pre = precheckSongMatch(target.title, target.artist, result.title, result.singer);
    candidates.push({
      no,
      title: result.title.trim(),
      singer: result.singer.trim(),
      titleRelation: pre.titleRelation,
      artistRelation: pre.artistRelation,
      ruleMatch: pre.verdict === 'match',
    });
  }

  return candidates
    .map(candidate => ({ candidate, rank: priority(candidate) }))
    .filter(({ rank }) => Number.isFinite(rank))
    .sort((a, b) => a.rank - b.rank) // Array.prototype.sort는 안정 정렬이라 같은 순위는 manana 순서를 유지한다
    .slice(0, max)
    .map(({ candidate }) => candidate);
};

/** manana 검색 결과. error(요청 실패)와 not_found(결과 없음)는 섞지 않는다. */
export type MananaSearchResult =
  | { status: 'found'; songs: MananaKySong[] }
  | { status: 'not_found' }
  | { status: 'error'; message: string };

const isMananaKySong = (value: unknown): value is MananaKySong => {
  if (typeof value !== 'object' || value === null) return false;
  const row = value as Record<string, unknown>;
  return (
    typeof row.no === 'string' && typeof row.title === 'string' && typeof row.singer === 'string'
  );
};

/**
 * manana 응답 본문을 검사한다. 비공식 API라 형태를 믿지 않는다.
 * 배열이 아니면 error, 빈 배열이면 not_found, 필드가 빠진 행은 버린다.
 */
export const parseMananaResponse = (body: unknown): MananaSearchResult => {
  if (!Array.isArray(body)) return { status: 'error', message: 'manana 응답이 배열이 아님' };
  const songs = body.filter(isMananaKySong);
  return songs.length > 0 ? { status: 'found', songs } : { status: 'not_found' };
};
