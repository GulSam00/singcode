import dotenv from 'dotenv';
import OpenAI from 'openai';

import {
  type AiMatchResult,
  type ArtistRelation,
  type TitleRelation,
  describeRelations,
  parseAiMatchResponse,
  precheckSongMatch,
} from './songMatchPrecheck';

dotenv.config();

/** 판정 결과. path는 어느 단계에서 결정됐는지, reason은 그 근거(로그용). */
export type SongMatchDecision = {
  same: boolean;
  path: 'precheck' | 'ai';
  titleRelation: TitleRelation;
  artistRelation: ArtistRelation;
  reason: string;
};

export type SongPair = { title: string; artist: string };

/** AI 판정 함수. 테스트에서 실제 API 대신 끼워 넣는다. */
export type AiJudge = (
  input: SongPair,
  found: SongPair,
  relations: string,
) => Promise<AiMatchResult>;

const SYSTEM_PROMPT = `
You are a karaoke song database expert.
Decide whether two (title, artist) pairs are the SAME song by the SAME performer.
Pair A comes from the TJ karaoke catalog, Pair B from the KY (Kumyoung) karaoke catalog.

Rules:
1. Different songs that merely share some words are NOT the same.
   "우리" and "내일의 우리" are different songs, even by the same artist.
2. Spacing, case, punctuation, quote styles and Korean/English/Japanese spelling variants are the same title.
3. A parenthetical alternate title (English ↔ Korean, original ↔ reading) may be equivalent,
   e.g. "우리(IN ANOTHER LIFE)" = "In Another Life (우리)". Parenthetical notes like "(feat. X)", "(Drama OST)",
   "(Remake)" do not change the song.
4. The performer must be the same person or group. Aliases, romanization, real name vs stage name,
   and a member credited together with their group count as the same performer.
   A different performer with the same title is NOT the same song.
5. A "Hints" line describes how the strings compare after normalization. Follow its warnings.

Return only JSON: {"same": boolean, "reason": "<one short sentence>"}
`;

let client: OpenAI | undefined;

// 키가 없으면 OpenAI 생성자가 예외를 던지므로, import 시점이 아니라 실제로 부를 때 만든다(테스트가 키 없이 돈다).
const getClient = (): OpenAI => {
  client ??= new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
  return client;
};

export const askOpenAI: AiJudge = async (input, found, relations) => {
  const response = await getClient().chat.completions.create({
    model: 'gpt-4o-mini',
    messages: [
      { role: 'system', content: SYSTEM_PROMPT },
      {
        role: 'user',
        content:
          `Pair A: "${input.title}" by "${input.artist}"\n` +
          `Pair B: "${found.title}" by "${found.artist}"\n` +
          `Hints:\n${relations}`,
      },
    ],
    response_format: { type: 'json_object' },
    temperature: 0,
  });
  // 비었거나 형식이 깨진 응답은 예외 — "불일치"로 돌려주면 검증 배치가 맞는 번호를 지운다.
  return parseAiMatchResponse(response.choices[0]?.message.content);
};

/**
 * 두 (제목, 아티스트) 쌍이 같은 곡인지 판단한다. 이슈 20261217-2353 2단계.
 *
 * 1. 규칙 판정(precheckSongMatch): 핵심 제목이 같고(또는 괄호 속 부제가 맞고) 가수도 같으면 AI 없이 일치.
 * 2. 그 밖에는 AI가 본다. 규칙 판정이 본 관계(제목이 단어만 겹침, 가수 표기가 다름 등)를 힌트로 준다.
 *
 * "불일치"는 규칙으로 확정하지 않는다 — 번역·음차 제목을 문자열로 못 맞추는데, 검증 배치는 불일치면 번호를 지운다.
 * API 오류·응답 형식 오류는 false가 아니라 예외로 던진다.
 */
export const validateSongMatch = async (
  input: SongPair,
  found: SongPair,
  judge: AiJudge = askOpenAI,
): Promise<SongMatchDecision> => {
  const pre = precheckSongMatch(input.title, input.artist, found.title, found.artist);
  const { titleRelation, artistRelation } = pre;

  if (pre.verdict === 'match') {
    return { same: true, path: 'precheck', titleRelation, artistRelation, reason: pre.reason };
  }

  const ai = await judge(input, found, describeRelations(titleRelation, artistRelation));
  return {
    same: ai.same,
    path: 'ai',
    titleRelation,
    artistRelation,
    reason: ai.reason || '(AI 근거 없음)',
  };
};
