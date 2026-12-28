import { describe, expect, it } from 'vitest';

import {
  buildMananaQuery,
  featCreditsDiffer,
  parseMananaResponse,
  pickKyCandidates,
} from './kyMananaCandidates';

describe('buildMananaQuery', () => {
  it('괄호부터 뒤(OST·드라마 표기)를 자른다', () => {
    expect(buildMananaQuery('Let It Go(Frozen(겨울왕국) OST)')).toBe('Let It Go');
    expect(buildMananaQuery("Lemon(ドラマ'アンナチュラル' OST)")).toBe('Lemon');
  });

  it("'/'는 공백으로 바꾼다", () => {
    expect(buildMananaQuery('W / X / Y')).toBe('W X Y');
  });

  it('보이지 않는 문자를 지운다', () => {
    expect(buildMananaQuery('\u200bAll I Want For Christmas Is You\u200b')).toBe(
      'All I Want For Christmas Is You',
    );
  });

  it('괄호로 시작해 자르면 빈 제목이면 원래 제목을 쓴다', () => {
    expect(buildMananaQuery('(여자)아이들')).toBe('(여자)아이들');
  });
});

describe('pickKyCandidates', () => {
  it('규칙 일치 후보를 맨 앞에 두고, 제목만 같은 다른 가수는 뒤에 둔다', () => {
    const picked = pickKyCandidates({ title: 'Creep', artist: 'Radiohead' }, [
      { no: '58822', title: 'Creep', singer: '로이킴,정준영' },
      { no: '8270', title: 'Creep', singer: 'Radiohead' },
      { no: '87944', title: 'Cheap Creeper (영화"Make Your Move")', singer: '소녀시대' },
    ]);
    expect(picked.map(c => c.no)).toEqual(['8270', '58822']);
    expect(picked[0]?.ruleMatch).toBe(true);
  });

  // 중첩 괄호 "(Frozen(겨울왕국) OST)"는 규칙 판정이 일치를 확정하지 못해 AI로 넘어간다. 순서만 맞으면 된다.
  it('OST 표기가 달라도 가수가 같은 후보를 다른 가수 버전보다 먼저 확인한다', () => {
    const [first] = pickKyCandidates(
      { title: 'Let It Go(Frozen(겨울왕국) OST)', artist: 'Idina Menzel' },
      [
        { no: '87876', title: 'Let It Go (영화"겨울 왕국")', singer: '효린(씨스타)' },
        { no: '79325', title: 'Let It Go (영화"겨울 왕국")', singer: 'Idina Menzel' },
      ],
    );
    expect(first?.no).toBe('79325');
  });

  it('제목·가수가 둘 다 겹치지 않는 결과와 중복 번호, 숫자가 아닌 번호는 버린다', () => {
    const picked = pickKyCandidates({ title: 'Lemon', artist: '米津玄師' }, [
      { no: '92163', title: 'Blue Lemonade', singer: '레드벨벳' },
      { no: '44253', title: 'Lemon (ドラマ"アンナチュラル")', singer: '米津玄師' },
      { no: '44253', title: 'Lemon (ドラマ"アンナチュラル")', singer: '米津玄師' },
      { no: 'abc', title: 'Lemon', singer: '米津玄師' },
    ]);
    expect(picked.map(c => c.no)).toEqual(['44253']);
  });

  it('가수가 같고 제목이 단어만 겹치는(partial) 후보는 번역 제목 후보보다 뒤다', () => {
    const picked = pickKyCandidates({ title: '우리', artist: '도경수' }, [
      { no: '1', title: '내일의 우리', singer: '도경수' },
      { no: '2', title: 'Us', singer: '도경수' },
    ]);
    expect(picked.map(c => c.no)).toEqual(['2', '1']);
  });

  it('최대 개수까지만 돌려준다', () => {
    const results = ['1', '2', '3', '4'].map(no => ({ no, title: 'Song', singer: `가수${no}` }));
    expect(pickKyCandidates({ title: 'Song', artist: '다른 가수' }, results, 2)).toHaveLength(2);
  });
});

describe('parseMananaResponse', () => {
  it('배열이 아니면 error, 빈 배열이면 not_found', () => {
    expect(parseMananaResponse({ message: 'x' }).status).toBe('error');
    expect(parseMananaResponse([]).status).toBe('not_found');
  });

  it('필드가 빠진 행은 버린다', () => {
    const result = parseMananaResponse([
      { no: '8270', title: 'Creep', singer: 'Radiohead' },
      { no: 1, title: 'x' },
    ]);
    expect(result).toEqual({
      status: 'found',
      songs: [{ no: '8270', title: 'Creep', singer: 'Radiohead' }],
    });
  });
});

describe('featCreditsDiffer', () => {
  it('금영 쪽에 참여 가수가 더 있으면(리믹스) 다르다', () => {
    expect(
      featCreditsDiffer(
        { title: 'Despacito', artist: 'Luis Fonsi(Feat.Daddy Yankee)' },
        { title: 'Despacito(Feat.Daddy Yankee,Justin Bieber)', artist: 'Luis Fonsi' },
      ),
    ).toBe(true);
  });

  it('금영 쪽에 참여 가수가 없으면(솔로판) 다르다', () => {
    expect(
      featCreditsDiffer(
        { title: 'Lay Me Down', artist: 'Sam Smith(Feat.John Legend)' },
        { title: 'Lay Me Down', artist: 'Sam Smith' },
      ),
    ).toBe(true);
  });

  it('제목 칸 ↔ 가수 칸, 구분자·대소문자·띄어쓰기 차이는 같다', () => {
    expect(
      featCreditsDiffer(
        { title: 'PPPP', artist: 'TAK(Feat.初音ミク,重音テト)' },
        { title: 'PPPP', artist: 'TAK feat.初音ミク、重音テト' },
      ),
    ).toBe(false);
    expect(
      featCreditsDiffer(
        { title: '꿈속에 너', artist: '에이치코드(Feat.전상근)' },
        { title: '꿈속에 너 (Feat. 전상근)', artist: '에이치코드' },
      ),
    ).toBe(false);
  });

  it('잘린 이름은 앞부분이 맞으면 같다', () => {
    expect(
      featCreditsDiffer(
        { title: 'See You Again', artist: 'Wiz Khalifa(Feat.Charlie Puth)' },
        { title: 'See You Again(Feat.Ch..)', artist: 'Wiz Khalifa' },
      ),
    ).toBe(false);
  });

  it('양쪽 모두 feat가 없으면 다르지 않다', () => {
    expect(
      featCreditsDiffer(
        { title: 'Creep', artist: 'Radiohead' },
        { title: 'Creep', artist: 'Radiohead' },
      ),
    ).toBe(false);
  });
});
