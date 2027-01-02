/**
 * 화면에 보이지 않는 문자. TJ 제목·가수 원문에 섞여 들어온다.
 * 예: "\u200BYOASOBI" — 눈으로는 "YOASOBI"와 같지만 문자열로는 다른 값이다.
 *
 * - U+200B~U+200D 폭 없는 공백·비결합자·결합자(ZWJ)
 * - U+2060 단어 결합자, U+FEFF BOM(폭 없는 줄바꿈 금지 공백)
 * - U+FE00~U+FE0F 이체자 선택자(이모지 표시용 VS-16 포함)
 * - U+00AD 소프트 하이픈
 *
 * JS의 String.prototype.trim()과 Postgres의 btrim()은 이 문자들을 지우지 않는다(공백이 아니라
 * 서식 문자로 분류된다). 그래서 따로 지워야 한다.
 * SQL 쪽(apps/web/artist-invisible-chars-merge.sql)도 같은 범위를 쓴다 — 바꾸면 함께 바꾼다.
 */
// 결합 문자(ZWJ·이체자 선택자)를 단독으로 지우려는 의도라 이 규칙 경고는 해당하지 않는다.
// eslint-disable-next-line no-misleading-character-class
const INVISIBLE_CHARS = /[\u200B-\u200D\u2060\uFEFF\uFE00-\uFE0F\u00AD]/g;

/**
 * 보이지 않는 문자만 지운다. 공백은 건드리지 않는다 — 이름 키(artists.name)로 쓰는 값이라
 * 연속 공백까지 접으면 이미 저장된 이름과 달라져 새 행이 생긴다.
 */
export const stripInvisibleChars = (text: string): string => text.replace(INVISIBLE_CHARS, '');
