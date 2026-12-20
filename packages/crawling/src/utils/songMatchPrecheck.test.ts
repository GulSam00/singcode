import { describe, expect, it, vi } from 'vitest';

import {
  compareArtists,
  compareTitles,
  describeRelations,
  parseAiMatchResponse,
  precheckSongMatch,
} from './songMatchPrecheck';
import { type AiJudge, validateSongMatch } from './validateSongMatch';

describe('compareTitles', () => {
  it('단어만 겹치는 다른 곡은 partial — 2026-12-16 오판정 사례', () => {
    expect(compareTitles('\u200B우리(IN ANOTHER LIFE)', '내일의 우리 (Ordinary Days)')).toBe(
      'partial',
    );
  });

  it('따옴표·아포스트로피·쉼표 표기 차이는 equal', () => {
    expect(
      compareTitles(
        "''What’s your dream?'' , ''Don't have one''",
        '"What\'s your dream?", "Don\'t have one"',
      ),
    ).toBe('equal');
  });

  it('띄어쓰기·대소문자 차이는 equal', () => {
    expect(compareTitles('사랑한만큼', '사랑한 만큼')).toBe('equal');
    expect(compareTitles('LOVE DIVE', 'Love Dive')).toBe('equal');
  });

  it('괄호 부제와 feat·OST 표기는 걷어내고 본다', () => {
    expect(compareTitles('그대라는 사치', '그대라는 사치 (Feat. 정키)')).toBe('equal');
    expect(compareTitles('Hype Boy feat. X', 'Hype Boy')).toBe('equal');
    expect(compareTitles('사랑인가요', '사랑인가요(커피프린스 1호점 OST)')).toBe('equal');
    expect(compareTitles('Spring Day [Remix]', 'Spring Day')).toBe('equal');
  });

  it('괄호 속 영문/한글 병기가 다른 쪽 제목과 같으면 alt', () => {
    expect(compareTitles('우리(IN ANOTHER LIFE)', 'In Another Life')).toBe('alt');
    expect(compareTitles('밤편지', 'Through the Night(밤편지)')).toBe('alt');
  });

  it('OST·feat 같은 괄호 표기는 부제로 쓰지 않는다', () => {
    // "(OST)"가 다른 제목 "OST"와 맞아 버리면 안 된다
    expect(compareTitles('A(OST)', 'OST')).not.toBe('alt');
  });

  it('일본어 제목: 전각·반각과 괄호 속 읽기를 정리한다', () => {
    expect(compareTitles('夜に駆ける', '夜に駆ける(요루니카케루)')).toBe('equal');
    expect(compareTitles('ＬＯＶＥ', 'love')).toBe('equal');
    // 번역 제목은 문자열로 못 맞춘다 → AI가 본다
    expect(compareTitles('夜に駆ける', '밤을 달리다')).toBe('different');
  });

  it('괄호를 빼면 비는 제목은 전체로 비교한다', () => {
    expect(compareTitles('(여자)아이들', '(여자)아이들')).toBe('equal');
  });
});

describe('compareArtists', () => {
  it('정규화 후 같으면 equal', () => {
    expect(compareArtists('이무진', '이무진')).toBe('equal');
    expect(compareArtists('IU', 'iu')).toBe('equal');
  });

  it('이름 ↔ 괄호 속 별칭은 equal', () => {
    expect(compareArtists('도경수(D.O.)', 'D.O.')).toBe('equal');
    expect(compareArtists('마크(MARK)', 'Mark')).toBe('equal');
  });

  it('괄호 속끼리만 같으면 다른 사람일 수 있어 different', () => {
    expect(compareArtists('디오(EXO)', '카이(EXO)')).toBe('different');
  });

  it('별칭·로마자는 문자열로 못 맞춰 different(→ AI)', () => {
    expect(compareArtists('도경수(D.O.)', '디오(EXO)')).toBe('different');
    expect(compareArtists('마크(MARK)', 'Mark Lee')).toBe('different');
    expect(compareArtists('김선음', '팀(Tim)')).toBe('different');
  });
});

describe('precheckSongMatch', () => {
  it('버전 표기(Remix·Live 등)가 한쪽에만 있으면 규칙으로 확정하지 않고 AI로 넘긴다', () => {
    const remix = precheckSongMatch('Song', 'Artist', 'Song (Hotter Remix)', 'Artist');
    expect(remix.verdict).toBe('ambiguous');
    expect(remix.reason).toContain('버전 표기 다름');
    expect(precheckSongMatch('노래 (Live)', '가수', '노래', '가수').verdict).toBe('ambiguous');
    // 표기 조합이 조금이라도 다르면(live ↔ live+ver) 보수적으로 AI에 맡긴다
    expect(precheckSongMatch('노래 (Live)', '가수', '노래(live ver.)', '가수').verdict).toBe(
      'ambiguous',
    );
    // 양쪽 버전 표기가 같으면 그대로 match
    expect(precheckSongMatch('노래 (Live)', '가수', '노래 (LIVE)', '가수').verdict).toBe('match');
    // OST 표기는 버전이 아니다
    expect(precheckSongMatch('노래(드라마OST)', '가수', '노래', '가수').verdict).toBe('match');
  });

  it('제목·가수 모두 같으면 AI 없이 match', () => {
    expect(precheckSongMatch('파스텔', '이무진', '파스텔', '이무진').verdict).toBe('match');
    expect(
      precheckSongMatch('\uFE0F아마 괜찮을 너에게\uFE0F', '루시', '아마 괜찮을 너에게', '루시')
        .verdict,
    ).toBe('match');
  });

  it('제목이 partial이면 가수가 같아도 match로 확정하지 않는다', () => {
    const result = precheckSongMatch('우리', '도경수', '내일의 우리', '도경수');
    expect(result.verdict).toBe('ambiguous');
    expect(result.titleRelation).toBe('partial');
  });

  it('제목이 같아도 가수가 다르면 AI로 넘긴다', () => {
    const result = precheckSongMatch('사랑한만큼', '김선음', '사랑한 만큼', '팀(Tim)');
    expect(result).toMatchObject({
      verdict: 'ambiguous',
      titleRelation: 'equal',
      artistRelation: 'different',
    });
  });
});

describe('describeRelations', () => {
  it('partial이면 다른 곡으로 보라는 경고를 넣는다', () => {
    expect(describeRelations('partial', 'different')).toContain('WARNING');
    expect(describeRelations('equal', 'equal')).not.toContain('WARNING');
  });
});

describe('parseAiMatchResponse', () => {
  it('정상 응답', () => {
    expect(parseAiMatchResponse('{"same":false,"reason":"다른 곡"}')).toEqual({
      same: false,
      reason: '다른 곡',
    });
    expect(parseAiMatchResponse('{"same":true}')).toEqual({ same: true, reason: '' });
  });

  it('빈 응답·JSON 아님·형식 틀림은 false가 아니라 예외', () => {
    expect(() => parseAiMatchResponse(null)).toThrow();
    expect(() => parseAiMatchResponse('')).toThrow();
    expect(() => parseAiMatchResponse('not json')).toThrow();
    expect(() => parseAiMatchResponse('{"isValid":true}')).toThrow();
    expect(() => parseAiMatchResponse('{"same":"yes"}')).toThrow();
    expect(() => parseAiMatchResponse('null')).toThrow();
  });
});

describe('validateSongMatch (AI 대역)', () => {
  const judgeReturning = (same: boolean): AiJudge =>
    vi.fn<AiJudge>(async () => ({ same, reason: 'stub' }));

  it('규칙으로 일치가 확정되면 AI를 부르지 않는다', async () => {
    const judge = judgeReturning(false);
    const decision = await validateSongMatch(
      { title: '파스텔', artist: '이무진' },
      { title: '파스텔', artist: '이무진' },
      judge,
    );
    expect(decision).toMatchObject({ same: true, path: 'precheck' });
    expect(judge).not.toHaveBeenCalled();
  });

  it('오판정 사례는 partial 경고와 함께 AI로 간다', async () => {
    const judge = judgeReturning(false);
    const decision = await validateSongMatch(
      { title: '우리(IN ANOTHER LIFE)', artist: '도경수(D.O.)' },
      { title: '내일의 우리 (Ordinary Days)', artist: '디오(EXO)' },
      judge,
    );
    expect(decision).toMatchObject({ same: false, path: 'ai', titleRelation: 'partial' });
    expect(vi.mocked(judge).mock.calls[0]?.[2]).toContain('WARNING');
  });

  it('가수 표기만 다른 같은 곡은 AI 판정을 따른다', async () => {
    const decision = await validateSongMatch(
      { title: "''What’s your dream?'' , ''Don't have one''", artist: '마크(MARK)' },
      { title: '"What\'s your dream?", "Don\'t have one"', artist: 'Mark Lee' },
      judgeReturning(true),
    );
    expect(decision).toMatchObject({
      same: true,
      path: 'ai',
      titleRelation: 'equal',
      artistRelation: 'different',
    });
  });

  it('AI 오류는 예외로 올라간다 (불일치로 바꾸지 않는다)', async () => {
    const judge: AiJudge = async () => {
      throw new Error('network');
    };
    await expect(
      validateSongMatch(
        { title: '우리', artist: 'A' },
        { title: '내일의 우리', artist: 'B' },
        judge,
      ),
    ).rejects.toThrow('network');
  });
});
