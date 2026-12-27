import { OPENAI_MODELS, requestJsonCompletion } from './openai';

export interface TranslationResult {
  title_ko: string;
  artist_ko: string;
}

const SYSTEM_PROMPT = `You are a Japanese music translator specializing in song/artist name translation to Korean.

Rules:
1. Provide the most common Korean name used in Korean music streaming services (Melon, YouTube Music).
2. Artist Name: Use the standard Korean phonetic transcription (e.g., "Official髭男dism" -> "오피셜히게단디즘", "米津玄師" -> "요네즈 켄시"). Do NOT translate the meaning of artist names.
3. Song Title:
   - If there is a widely used Korean translation, use it (e.g., "夜에 駆ける" -> "밤을 달리다").
   - If not, provide the phonetic transcription (e.g., "アイドル" -> "아이돌").
4. If the input is already in Korean or English and no distinct Korean name exists, return it as-is.
5. Return ONLY JSON: {"title_ko": "...", "artist_ko": "..."}`;

const isNonEmptyString = (value: unknown): value is string =>
  typeof value === 'string' && value.trim().length > 0;

/**
 * AI 응답(JSON 문자열)을 검사해 번역 결과로 바꾼다. 비었거나 형식이 틀리면 예외.
 * 결과가 그대로 songs.title_ko·artist_ko에 저장되므로, 키가 빠졌거나 빈 문자열인 응답을
 * 타입 단언으로 통과시키면 "undefined"나 빈 값이 DB에 박힌다.
 */
export const parseTranslationResponse = (content: string | null | undefined): TranslationResult => {
  if (!content) throw new Error('translateJpnToKo: 빈 응답');

  let result: unknown;
  try {
    result = JSON.parse(content);
  } catch {
    throw new Error(`translateJpnToKo: JSON이 아닌 응답 ${content}`);
  }
  if (
    typeof result !== 'object' ||
    result === null ||
    !('title_ko' in result) ||
    !('artist_ko' in result) ||
    !isNonEmptyString(result.title_ko) ||
    !isNonEmptyString(result.artist_ko)
  ) {
    throw new Error(`translateJpnToKo: 예상하지 못한 응답 ${content}`);
  }
  return { title_ko: result.title_ko.trim(), artist_ko: result.artist_ko.trim() };
};

/** 실패(API 오류·형식 오류)는 로그를 남기고 null — 호출하는 배치가 실패 건수로 센다. */
export async function translateJpnToKo(
  title: string,
  artist: string,
): Promise<TranslationResult | null> {
  try {
    const content = await requestJsonCompletion({
      model: OPENAI_MODELS.translateJpn,
      system: SYSTEM_PROMPT,
      user: `title: "${title}", artist: "${artist}"`,
    });
    return parseTranslationResponse(content);
  } catch (error) {
    console.error('translateJpnToKo error:', error);
    return null;
  }
}
