import { normalizeInvisible } from './normalizeInvisible';

/**
 * 금영 번호 검증의 1차 판정(규칙 기반, 순수 함수). 이슈 20261217-2353 2단계.
 *
 * AI(validateSongMatch)는 단어만 겹치는 다른 곡을 같은 곡으로 본 적이 있다.
 *   TJ "우리(IN ANOTHER LIFE) - 도경수(D.O.)" ↔ KY "내일의 우리 (Ordinary Days) - 디오(EXO)" → ✅ (오답)
 * 그래서 문자열로 확실히 판단되는 경우는 여기서 끝내고, 애매한 경우만 AI에 넘기며
 * 제목·가수가 어떤 관계인지(hint)를 함께 알려준다.
 *
 * 여기서는 "같다"만 확정한다. "다르다"는 확정하지 않는다 — 번역 제목(일본어 ↔ 한국어)이나
 * 로마자 표기(BTS ↔ 방탄소년단)는 문자열로 못 맞추는데, 검증 배치는 불일치면 번호를 지우기 때문이다.
 */

/** 제목 관계 */
export type TitleRelation =
  /** 괄호·feat·기호·띄어쓰기·대소문자를 걷어낸 핵심 제목이 같다 */
  | 'equal'
  /** 한쪽 괄호 속 부제(영문/한글 병기)가 다른 쪽 핵심 제목과 같다 */
  | 'alt'
  /** 한쪽 핵심 제목이 다른 쪽 안에 들어 있고 괄호 밖에 단어가 더 있다 ("우리" ↔ "내일의 우리") */
  | 'partial'
  /** 문자열로는 겹치지 않는다 (번역·음차일 수 있음) */
  | 'different';

/** 가수 관계 */
export type ArtistRelation =
  /** 정규화 후 같거나, 한쪽 이름이 다른 쪽 괄호 속 별칭과 같다 ("도경수(D.O.)" ↔ "D.O.") */
  | 'equal'
  /** 문자열로는 다르다 (별칭·로마자·그룹 표기일 수 있어 AI가 본다) */
  | 'different';

export type PrecheckResult =
  | { verdict: 'match'; titleRelation: TitleRelation; artistRelation: 'equal'; reason: string }
  | {
      verdict: 'ambiguous';
      titleRelation: TitleRelation;
      artistRelation: ArtistRelation;
      reason: string;
    };

// 따옴표·아포스트로피 변형. 기호 제거 단계에서 어차피 지워지지만, 의도를 드러내려고 먼저 통일한다.
const QUOTES =
  /[\u0022\u0027\u0060\u00B4\u2018\u2019\u201A\u201B\u201C\u201D\u201E\u201F\u2032\u2033\uFF02\uFF07]/g;
// 괄호 묶음: () [] {} 〈〉 《》 「」 『』 【】 (NFKC로 전각 괄호는 반각이 된다)
const BRACKETS = /[([{〈《「『【]([^)\]}〉》」』】]*)[)\]}〉》」』】]/g;
// 괄호 밖 feat 표기: "Song feat. X", "Song ft. X", "Song featuring X", "Song (with X)"는 괄호에서 처리
const FEAT_TAIL = /\s(?:feat\.?|ft\.|featuring)\s.*$/i;
// 괄호 속이 이런 표기면 부제(별칭 제목)로 보지 않는다
const MARKER =
  /^(?:feat\.?|ft\.?|featuring|with|prod\.?|from|sung by|원곡|드라마|영화|애니|게임|웹툰)\b|\b(?:ost|o\.s\.t|remix|ver\.?|version|inst\.?|instrumental|mr|live|acoustic|edit|remaster(?:ed)?|part\.?\s*\d+|pt\.?\s*\d+)\b|ost$|버전$|삽입곡$|주제곡$|테마$/i;

// 괄호 속 버전 표기. 같은 곡이라도 반주 번호가 따로 있는 경우가 많아, 한쪽에만 있으면 규칙으로 일치를 확정하지 않는다.
const VERSION =
  /\b(remix|live|inst|instrumental|mr|acoustic|edit|remaster(?:ed)?|ver|version)\b|버전|라이브|리믹스/gi;

/** 괄호 속에서 찾은 버전 표기 집합 (정렬된 문자열, 비교용) */
const versionKey = (inner: string[]): string => {
  const tags = new Set<string>();
  for (const content of inner) {
    for (const m of content.toLowerCase().matchAll(VERSION)) {
      const tag = m[0];
      tags.add(
        tag === 'instrumental'
          ? 'inst'
          : tag.startsWith('remaster')
            ? 'remaster'
            : tag === 'version'
              ? 'ver'
              : tag,
      );
    }
  }
  return [...tags].sort().join(',');
};

/** 비교용 정규화: 보이지 않는 문자 제거, NFKC, 소문자, 따옴표 통일 */
const basic = (text: string): string =>
  normalizeInvisible(text).normalize('NFKC').toLowerCase().replace(QUOTES, "'");

/** 글자·숫자만 남긴다 (띄어쓰기·기호·따옴표 제거). 한글·가나·한자는 \p{L}이라 남는다. */
const compact = (text: string): string => text.replace(/[^\p{L}\p{N}]/gu, '');

type Parts = {
  /** 괄호와 feat 꼬리를 뺀 핵심 */
  core: string;
  /** 괄호를 벗기고 이어 붙인 전체 */
  flat: string;
  /** 괄호 속 내용들 (compact) */
  inner: string[];
  /** 괄호 속 버전 표기 (remix·live 등) */
  version: string;
};

const split = (raw: string): Parts => {
  const text = basic(raw);
  const inner: string[] = [];
  const outside = text.replace(BRACKETS, (_, content: string) => {
    inner.push(content.trim());
    return ' ';
  });
  const core = compact(outside.replace(FEAT_TAIL, ''));
  const flat = compact(text);
  const version = versionKey(inner);
  return {
    version,
    // "(여자)아이들"처럼 괄호를 빼면 비는 경우가 있어 그때는 전체를 쓴다
    core: core || flat,
    flat,
    inner: inner
      .filter(content => content && !MARKER.test(content))
      .map(compact)
      .filter(Boolean),
  };
};

/**
 * 제목을 찾아보기용 키로 바꾼다: 핵심 제목, 괄호를 벗긴 전체, 괄호 속 부제.
 * 두 제목이 키를 하나라도 공유하면 compareTitles가 equal 또는 alt를 낸다. 금영 전체 목록 색인(kyCatalog)이 쓴다.
 */
export const titleKeys = (title: string): string[] => {
  const parts = split(title);
  return [...new Set([parts.core, parts.flat, ...parts.inner].filter(Boolean))];
};

export const compareTitles = (a: string, b: string): TitleRelation => {
  const pa = split(a);
  const pb = split(b);
  if (pa.core === pb.core || pa.flat === pb.flat) return 'equal';

  const altsA = [pa.core, ...pa.inner];
  const altsB = [pb.core, ...pb.inner];
  if (altsA.some(alt => altsB.includes(alt))) return 'alt';

  // 한쪽 핵심이 다른 쪽 핵심 안에 들어 있으면 단어가 덧붙은 것이다. 같은 단어를 쓴 다른 곡일 가능성이 크다.
  if (pa.core.includes(pb.core) || pb.core.includes(pa.core)) return 'partial';
  return 'different';
};

export const compareArtists = (a: string, b: string): ArtistRelation => {
  const pa = split(a);
  const pb = split(b);
  if (pa.flat === pb.flat || pa.core === pb.core) return 'equal';
  // 이름 ↔ 괄호 속 별칭은 같은 사람으로 본다 ("도경수(D.O.)" ↔ "D.O.").
  // 괄호 속끼리 같은 건 인정하지 않는다 — "디오(EXO)" ↔ "카이(EXO)"는 다른 사람이다.
  if (pa.inner.includes(pb.core) || pb.inner.includes(pa.core)) return 'equal';
  return 'different';
};

export const precheckSongMatch = (
  inputTitle: string,
  inputArtist: string,
  foundTitle: string,
  foundArtist: string,
): PrecheckResult => {
  const titleRelation = compareTitles(inputTitle, foundTitle);
  const artistRelation = compareArtists(inputArtist, foundArtist);

  // "Song" ↔ "Song (Remix)"처럼 버전 표기만 다르면 핵심 제목은 같아도 다른 반주 번호일 수 있다.
  const sameVersion = split(inputTitle).version === split(foundTitle).version;

  if (
    (titleRelation === 'equal' || titleRelation === 'alt') &&
    artistRelation === 'equal' &&
    sameVersion
  ) {
    return {
      verdict: 'match',
      titleRelation,
      artistRelation,
      reason: `제목 ${titleRelation}, 가수 equal (규칙 판정)`,
    };
  }
  return {
    verdict: 'ambiguous',
    titleRelation,
    artistRelation,
    reason: `제목 ${titleRelation}, 가수 ${artistRelation}${sameVersion ? '' : ', 버전 표기 다름'} → AI 판정`,
  };
};

/** AI에게 넘길 관계 설명. 규칙 판정이 본 것을 그대로 알려 단어만 겹치는 경우를 경계하게 한다. */
export const describeRelations = (
  titleRelation: TitleRelation,
  artistRelation: ArtistRelation,
): string => {
  const title: Record<TitleRelation, string> = {
    equal: 'The core titles are identical after normalization.',
    alt: 'A parenthetical alternate title on one side equals the other title.',
    partial:
      'WARNING: one core title is contained in the other with EXTRA WORDS outside parentheses ' +
      '(e.g. "우리" vs "내일의 우리"). Treat this as DIFFERENT songs unless the extra words are ' +
      'clearly just a translation or transliteration of the same title.',
    different:
      'The titles share no normalized string. They are the same only if one is a translation ' +
      'or transliteration of the other (e.g. Japanese ↔ Korean reading, English ↔ Hangul spelling).',
  };
  const artist: Record<ArtistRelation, string> = {
    equal: 'The artists match after normalization.',
    different:
      'The artist strings differ. Accept only if they are the same performer under an alias, ' +
      'romanization, real name / stage name, or a member credited with their group ' +
      '(e.g. "도경수(D.O.)" = "디오(EXO)", "마크(MARK)" = "Mark Lee", "방탄소년단" = "BTS"). ' +
      'A different person singing a song with the same title is NOT the same song.',
  };
  return `${title[titleRelation]}\n${artist[artistRelation]}`;
};

export type AiMatchResult = { same: boolean; reason: string };

/**
 * AI 응답(JSON 문자열)을 검사한다. 비었거나 형식이 틀리면 예외 —
 * "불일치"로 돌려주면 검증 배치가 맞는 번호를 지우기 때문이다(이슈 20261217-2141).
 */
export const parseAiMatchResponse = (content: string | null | undefined): AiMatchResult => {
  if (!content) throw new Error('validateSongMatch: 빈 응답');

  let result: unknown;
  try {
    result = JSON.parse(content);
  } catch {
    throw new Error(`validateSongMatch: JSON이 아닌 응답 ${content}`);
  }
  if (
    typeof result !== 'object' ||
    result === null ||
    !('same' in result) ||
    typeof result.same !== 'boolean'
  ) {
    throw new Error(`validateSongMatch: 예상하지 못한 응답 ${content}`);
  }
  const reason = 'reason' in result && typeof result.reason === 'string' ? result.reason : '';
  return { same: result.same, reason };
};
