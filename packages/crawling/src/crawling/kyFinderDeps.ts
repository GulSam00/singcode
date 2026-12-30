import { getSongsByNumKyDB } from '@/supabase/getDB';
import { type AiJudge, askOpenAI } from '@/utils/validateSongMatch';

import type { KyFindOutcome, KyNumberOwner } from './kyNumberFinder';

/** 금영 번호 찾기 배치(ky-youtube, ky-manana, ky-audit)가 함께 쓰는 실행 부품. */

/** DB에서 이 번호들을 이미 가진 곡을 찾는다. 실패하면 예외 — 주인을 모르면 저장하지 않는다. */
export const findOwnersInDb = async (
  numKys: readonly string[],
): Promise<Map<string, KyNumberOwner>> => {
  const rows = await getSongsByNumKyDB(numKys);
  return new Map(
    rows
      .filter(row => row.num_ky)
      .map(row => [String(row.num_ky), { id: row.id, title: row.title, artist: row.artist }]),
  );
};

/** 키가 없을 때 쓰는 AI 판정. 던지면 checkKYNumber가 error로 돌려주고 그 후보는 저장되지 않는다. */
const noKeyJudge: AiJudge = async () => {
  throw new Error('OPENAI_API_KEY 없음 — AI 판정 필요');
};

/** OPENAI_API_KEY가 있으면 OpenAI, 없으면 규칙 판정만(애매한 후보는 오류로 남음). */
export const resolveJudge = (): AiJudge => (process.env.OPENAI_API_KEY ? askOpenAI : noKeyJudge);

export const OUTCOME_LABEL: Record<KyFindOutcome['status'], string> = {
  save: '저장 예정',
  no_candidate: '후보 없음',
  rejected: '후보 모두 탈락',
  error: '오류',
};

/** TSV 한 칸. 탭·줄바꿈이 섞이면 열이 밀리므로 공백으로 바꾼다. */
export const tsvField = (value: string) => value.replace(/[\t\r\n]+/g, ' ');

export const toTsv = (rows: readonly (readonly string[])[]): string =>
  rows.map(row => row.map(tsvField).join('\t')).join('\n') + '\n';
