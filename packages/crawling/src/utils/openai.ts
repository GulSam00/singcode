import dotenv from 'dotenv';
import OpenAI from 'openai';

dotenv.config();

/**
 * 크롤링 배치가 쓰는 OpenAI 모델. 모델을 바꿀 때는 여기만 고친다.
 *
 * - songMatch: KY 번호 검증의 애매한 쌍 판정. 호출이 많고 답이 {same, reason} 한 줄이라
 *   가장 싼 등급을 쓴다. gpt-4o-mini(2027-01-14 종료)의 공식 대체 모델.
 * - translateJpn: 일본곡 제목·가수의 한국어 표기. 결과가 DB(title_ko·artist_ko)에 그대로 박히고
 *   검색이 이 컬럼을 훑으므로 한 단계 위 등급을 쓴다. mini 계열의 후속 등급.
 */
export const OPENAI_MODELS = {
  songMatch: 'gpt-6-luna',
  translateJpn: 'gpt-6.1-terra',
} as const;

/**
 * gpt-6 계열은 기본 reasoning_effort가 medium이다. 판정·표기 변환은 짧은 답이라 low로 충분하다.
 * reasoning이 켜져 있으면 temperature는 1 외의 값을 거부하므로(400) 요청에 temperature를 넣지 않는다.
 * ('none'이면 temperature를 받지만 openai SDK v4 타입에 'none'이 없다.)
 */
const REASONING_EFFORT = 'low' as const;

let client: OpenAI | undefined;

// 키가 없으면 OpenAI 생성자가 예외를 던지므로, import 시점이 아니라 실제로 부를 때 만든다(테스트가 키 없이 돈다).
const getClient = (): OpenAI => {
  client ??= new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
  return client;
};

export type JsonCompletionRequest = {
  model: (typeof OPENAI_MODELS)[keyof typeof OPENAI_MODELS];
  system: string;
  user: string;
};

/**
 * JSON 모드로 한 번 묻고 응답 본문(문자열)을 돌려준다. 파싱·검증은 호출하는 쪽 몫이다.
 * JSON 모드는 메시지에 "JSON"이라는 단어가 있어야 하므로 system 프롬프트에 반드시 넣는다.
 *
 * 응답이 잘렸으면(finish_reason: length) 예외로 던진다 — reasoning 토큰이 한도를 다 쓰면
 * HTTP 200에 빈/깨진 본문이 오는데, 이를 정상 응답처럼 넘기면 판정·번역이 조용히 틀어진다.
 */
export const requestJsonCompletion = async ({
  model,
  system,
  user,
}: JsonCompletionRequest): Promise<string | null> => {
  const response = await getClient().chat.completions.create({
    model,
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
    response_format: { type: 'json_object' },
    reasoning_effort: REASONING_EFFORT,
  });

  const choice = response.choices[0];
  if (choice?.finish_reason === 'length') {
    throw new Error(`OpenAI(${model}): 응답이 토큰 한도에서 잘림`);
  }
  return choice?.message.content ?? null;
};
