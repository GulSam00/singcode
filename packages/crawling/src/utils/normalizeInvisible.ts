/**
 * 화면에 보이지 않는 문자를 지운다. TJ 제목·가수에 섞여 들어와 문자열 비교·AI 판정 입력을 어지럽힌다.
 * (2026-12-18 실측에서 YouTube 검색 결과는 이 문자 유무와 관계없이 같았다 — 검색 실패의 원인은 아니다.)
 * 예: "\u200B우리(IN ANOTHER LIFE)", "\uFE0F아마 괜찮을 너에게\uFE0F"
 *
 * 지우는 것
 * - U+200B~U+200D 폭 없는 공백·비결합자·결합자(ZWJ)
 * - U+2060 단어 결합자, U+FEFF BOM(폭 없는 줄바꿈 금지 공백)
 * - U+FE00~U+FE0F 이체자 선택자(이모지 표시용 VS-16 포함)
 * - U+00AD 소프트 하이픈
 *
 * 이모지 글자 자체, 한글·가나·한자 등 보이는 문자는 건드리지 않는다.
 * 지운 뒤 생긴 연속 공백은 하나로 줄이고 앞뒤 공백을 잘라낸다.
 */
// 결합 문자(ZWJ·이체자 선택자)를 단독으로 지우려는 의도라 이 규칙 경고는 해당하지 않는다.
// eslint-disable-next-line no-misleading-character-class
const INVISIBLE_CHARS = /[\u200B-\u200D\u2060\uFEFF\uFE00-\uFE0F\u00AD]/g;

export const normalizeInvisible = (text: string): string =>
  text.replace(INVISIBLE_CHARS, '').replace(/\s+/g, ' ').trim();
