import dotenv from 'dotenv';
import OpenAI from 'openai';

dotenv.config();

const client = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY,
});

/**
 * AI를 활용해 두 (제목, 아티스트) 쌍이 같은 곡인지 판단한다.
 * 표기 차이(띄어쓰기, 영문/한글 혼용, 특수문자 등)는 같은 곡으로 허용한다.
 * API 오류나 응답 형식 오류는 false가 아니라 예외로 던진다.
 */
export const validateSongMatch = async (
  inputTitle: string,
  inputArtist: string,
  foundTitle: string,
  foundArtist: string,
): Promise<boolean> => {
  // 완전 일치 시 API 호출 없이 즉시 반환
  if (inputTitle === foundTitle && inputArtist === foundArtist) return true;

  const response = await client.chat.completions.create({
    model: 'gpt-4o-mini',
    messages: [
      {
        role: 'system',
        content: `
        You are a music database expert. 
        Decide if two (title, artist) pairs refer to the same song recording.
        
        Rules:
        1. Ignore additional info in parentheses like "(Original Artist Name)", "(Movie OST)", or "Remake".
        2. Allow spelling variants, spaces, case, and Language mix (KR/EN/JP).
        3. If the song title and the PERFORMING artist are the same, it is a MATCH, even if the original composer/artist is mentioned in the found title.
        
        Return JSON: {"isValid": boolean}
      `,
      },
      {
        role: 'user',
        content: `Pair A: "${inputTitle}" by "${inputArtist}"\nPair B: "${foundTitle}" by "${foundArtist}"`,
      },
    ],
    response_format: { type: 'json_object' },
    temperature: 0,
  });

  // 응답이 비었거나 형식이 깨진 경우를 "불일치"로 돌려주면 검증 배치가 맞는 번호를 지운다.
  // 판정을 못 한 것이므로 예외로 올려 호출부가 건너뛰게 한다.
  const content = response.choices[0]?.message.content;
  if (!content) throw new Error('validateSongMatch: 빈 응답');

  const result: unknown = JSON.parse(content);
  if (
    typeof result !== 'object' ||
    result === null ||
    !('isValid' in result) ||
    typeof result.isValid !== 'boolean'
  ) {
    throw new Error(`validateSongMatch: 예상하지 못한 응답 ${content}`);
  }
  return result.isValid;
};
