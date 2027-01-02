import { stripInvisibleChars } from '@repo/constants';

/**
 * 화면에 보이지 않는 문자를 지운다. TJ 제목·가수에 섞여 들어와 문자열 비교·AI 판정 입력을 어지럽힌다.
 * (2026-12-18 실측에서 YouTube 검색 결과는 이 문자 유무와 관계없이 같았다 — 검색 실패의 원인은 아니다.)
 * 예: "\u200B우리(IN ANOTHER LIFE)", "\uFE0F아마 괜찮을 너에게\uFE0F"
 *
 * 지우는 문자의 범위는 @repo/constants의 stripInvisibleChars가 정한다(아티스트 이름 정규화와 공유).
 * 이모지 글자 자체, 한글·가나·한자 등 보이는 문자는 건드리지 않는다.
 * 지운 뒤 생긴 연속 공백은 하나로 줄이고 앞뒤 공백을 잘라낸다 — 검색·비교용이라 키로 쓰지 않는다.
 */
export const normalizeInvisible = (text: string): string =>
  stripInvisibleChars(text).replace(/\s+/g, ' ').trim();
