/**
 * 한글 가수명이 로마자 표기와 같은 이름인지 본다 — Deezer가 한국 가수를 로마자로 등록해서 필요하다
 * (스탠딩에그 ↔ Standing Egg, 정국 ↔ Jung Kook, 박원 ↔ Park Won).
 *
 * 국어 로마자 표기법 하나로 바꿔 비교하면 대부분 어긋난다. 인명은 관용 표기(박 → Park, 이 → Lee)를 쓰고,
 * 외래어 가수명은 원래 영어 철자(스탠딩 → standing)로 등록돼 있기 때문이다.
 * 그래서 음절마다 흔한 표기 후보를 모아 정규식으로 만들고, 로마자 이름이 그중 하나로 읽히는지만 본다.
 *
 * 느슨한 규칙이라 단독으로 쓰지 않는다. 제목이 이미 맞은 트랙의 가수 확인에만 쓴다.
 */

const HANGUL_START = 0xac00;
const HANGUL_END = 0xd7a3;

// 초성 19자 (ㄱ ㄲ ㄴ ㄷ ㄸ ㄹ ㅁ ㅂ ㅃ ㅅ ㅆ ㅇ ㅈ ㅉ ㅊ ㅋ ㅌ ㅍ ㅎ)
const INITIALS: readonly (readonly string[])[] = [
  ['g', 'k'],
  ['kk', 'gg', 'k'],
  ['n'],
  ['d', 't'],
  ['tt', 'dd', 't'],
  ['r', 'l'],
  ['m'],
  ['b', 'p'],
  ['pp', 'bb', 'p'],
  ['s', 'sh'],
  ['ss', 's'],
  [''],
  ['j', 'ch', 'z'],
  ['jj', 'j', 'ch'],
  ['ch', 'c'],
  ['k', 'c'],
  ['t'],
  ['p', 'f'],
  ['h', ''],
];

// 중성 21자 (ㅏ ㅐ ㅑ ㅒ ㅓ ㅔ ㅕ ㅖ ㅗ ㅘ ㅙ ㅚ ㅛ ㅜ ㅝ ㅞ ㅟ ㅠ ㅡ ㅢ ㅣ)
// 외래어 음차에서 나오는 표기(ㅓ → er·or, ㅐ → a, ㅡ → 묵음)를 함께 둔다: 수퍼비 → superbee, 스탠딩 → stand.
const VOWELS: readonly (readonly string[])[] = [
  ['a', 'ah'],
  ['ae', 'e', 'a', 'ai'],
  ['ya'],
  ['yae', 'ye'],
  ['eo', 'u', 'o', 'er', 'or'],
  ['e'],
  ['yeo', 'yu', 'yo'],
  ['ye'],
  ['o', 'oh'],
  ['wa'],
  ['wae', 'we'],
  ['oe', 'oi', 'we'],
  ['yo'],
  ['u', 'oo', 'woo'],
  ['wo', 'weo'],
  ['we'],
  ['wi', 'ui', 'wee'],
  ['yu', 'yoo', 'u'],
  ['eu', 'u', ''],
  ['ui', 'eui', 'i', 'ee'],
  ['i', 'ee', 'y', 'yi'],
];

// 종성 28자 (없음 ㄱ ㄲ ㄳ ㄴ ㄵ ㄶ ㄷ ㄹ ㄺ ㄻ ㄼ ㄽ ㄾ ㄿ ㅀ ㅁ ㅂ ㅄ ㅅ ㅆ ㅇ ㅈ ㅊ ㅋ ㅌ ㅍ ㅎ)
const FINALS: readonly (readonly string[])[] = [
  [''],
  ['k', 'g', 'c'],
  ['k'],
  ['k'],
  ['n'],
  ['n'],
  ['n'],
  ['t', 'd'],
  ['l', 'r'],
  ['k', 'l'],
  ['m'],
  ['l'],
  ['l'],
  ['l'],
  ['p'],
  ['l'],
  ['m'],
  ['p', 'b'],
  ['p'],
  ['t', 's'],
  ['t', 'ss'],
  ['ng'],
  ['t', 'j'],
  ['t'],
  ['k'],
  ['t'],
  ['p'],
  ['t', ''],
];

// 규칙으로 안 나오는 성씨 관용 표기
const SURNAME_EXTRAS: Readonly<Record<string, readonly string[]>> = {
  박: ['park'],
  이: ['lee', 'rhee', 'ri'],
  최: ['choi'],
  노: ['roh'],
  류: ['ryu', 'yoo'],
  임: ['lim'],
  오: ['oh'],
};

/** 같은 글자가 이어지면 하나로 줄인다. "egg"·"kook"·"bee"를 "eg"·"kok"·"be"로 맞춰 비교한다. */
const collapse = (text: string) => text.replace(/(.)\1+/g, '$1');

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function syllableVariants(char: string): string[] {
  const code = char.charCodeAt(0) - HANGUL_START;
  const initial = INITIALS[Math.floor(code / 588)];
  const vowel = VOWELS[Math.floor((code % 588) / 28)];
  const final = FINALS[code % 28];
  const variants = new Set<string>(SURNAME_EXTRAS[char] ?? []);
  for (const i of initial) {
    for (const v of vowel) {
      for (const f of final) {
        variants.add(i + v + f);
        // ㅎ + w로 시작하는 모음은 영어식으로 wh를 쓰기도 한다(휘 → whee, 황 → whang).
        if (i === 'h' && v.startsWith('w')) variants.add('wh' + v.slice(1) + f);
      }
    }
  }
  // 초성 ㅇ + 모음 ㅡ + 받침 없음("으")처럼 빈 문자열이 나올 수 있다. 빈 후보는 "이 음절을 건너뜀"으로 둔다.
  return [...new Set([...variants].map(collapse))];
}

const isHangulSyllable = (char: string) => {
  const code = char.charCodeAt(0);
  return code >= HANGUL_START && code <= HANGUL_END;
};

/** 비교용 키: 소문자 라틴 글자만 남기고 겹친 글자를 줄인다 */
export const latinKey = (name: string) =>
  collapse(
    name
      .normalize('NFKD')
      .toLowerCase()
      .replace(/[^a-z]/g, ''),
  );

/**
 * 공백을 뺀 이름이 한글 음절로만 이뤄졌을 때 로마자 비교용 정규식을 만든다. 아니면 null.
 * 한 음절이라도 영문·숫자·쉼표가 섞이면(여러 가수, `K2 김성면`) 만들지 않는다.
 */
export function romanizedNamePattern(koreanName: string): RegExp | null {
  const chars = [...koreanName.replace(/\s+/g, '')];
  if (chars.length < 2 || chars.length > 8 || !chars.every(isHangulSyllable)) return null;

  // 긴 후보를 먼저 둔다(정규식은 앞쪽 후보부터 시도한다). 후보 안의 겹친 글자는 syllableVariants가 이미 줄였다.
  const body = chars
    .map(char => {
      const options = syllableVariants(char)
        .sort((a, b) => b.length - a.length)
        .map(escape);
      return `(?:${options.join('|')})`;
    })
    .join('');
  return new RegExp(`^${body}$`);
}

/** 한글 이름과 로마자 이름이 같은 사람으로 읽히는지 */
export function matchesRomanizedName(koreanName: string, latinName: string): boolean {
  const pattern = romanizedNamePattern(koreanName);
  if (!pattern) return false;
  const key = latinKey(latinName);
  if (key.length < 2) return false;
  // 대상 쪽도 겹친 글자를 줄여 "standingegg"가 스탠딩에그(…e+g)와 맞는다.
  return pattern.test(key);
}
