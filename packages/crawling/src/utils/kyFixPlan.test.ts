import { describe, expect, it } from 'vitest';

import {
  type KyFixInput,
  isSameTitleMismatch,
  latestBySong,
  parseFixLogRows,
  parseFixPlanRows,
  parseTsvBody,
  pickAuditFills,
  pickAuditMismatches,
  planKyFill,
  planKyFix,
  planKyRevert,
} from './kyFixPlan';

const replace = (songId: string, oldNo: string, newNo: string): KyFixInput => ({
  songId,
  oldNo,
  finding: { kind: 'replace', newNo },
});
const clear = (songId: string, oldNo: string): KyFixInput => ({
  songId,
  oldNo,
  finding: { kind: 'clear' },
});

describe('planKyFix', () => {
  it('비울 곡과 바꿀 곡의 옛 번호를 먼저 모두 비우고, 그다음 새 번호를 넣는다', () => {
    const plan = planKyFix(
      [replace('a', '100', '200'), clear('b', '300')],
      new Map([
        ['a', '100'],
        ['b', '300'],
      ]),
      new Map([
        ['100', 'a'],
        ['300', 'b'],
      ]),
    );
    expect(plan.clearIds).toEqual(['a', 'b']);
    expect(plan.assigns).toEqual([{ songId: 'a', newNo: '200' }]);
  });

  it('서로 번호가 뒤바뀐 두 곡은 둘 다 비운 뒤 넣으므로 중복 없이 바뀐다', () => {
    const plan = planKyFix(
      [replace('a', '100', '200'), replace('b', '200', '100')],
      new Map([
        ['a', '100'],
        ['b', '200'],
      ]),
      new Map([
        ['100', 'a'],
        ['200', 'b'],
      ]),
    );
    expect(plan.clearIds).toEqual(['a', 'b']);
    expect(plan.assigns).toEqual([
      { songId: 'a', newNo: '200' },
      { songId: 'b', newNo: '100' },
    ]);
  });

  it('새 번호를 계획 밖의 곡이 가지고 있으면 보류한다', () => {
    const plan = planKyFix(
      [replace('a', '100', '200')],
      new Map([['a', '100']]),
      new Map([
        ['100', 'a'],
        ['200', 'z'],
      ]),
    );
    expect(plan.decisions[0]).toMatchObject({ action: 'keep' });
    expect(plan.clearIds).toEqual([]);
    expect(plan.assigns).toEqual([]);
  });

  it('보류가 연쇄되면 그 번호를 받으려던 곡도 보류한다', () => {
    // c의 새 번호는 계획 밖 z가 가져 c 보류 → c의 옛 번호 300이 안 비워지므로 300을 받으려던 b도 보류
    // → b의 옛 번호 200도 안 비워지므로 a도 보류
    const plan = planKyFix(
      [replace('a', '100', '200'), replace('b', '200', '300'), replace('c', '300', '400')],
      new Map([
        ['a', '100'],
        ['b', '200'],
        ['c', '300'],
      ]),
      new Map([
        ['100', 'a'],
        ['200', 'b'],
        ['300', 'c'],
        ['400', 'z'],
      ]),
    );
    expect(plan.decisions.map(d => d.action)).toEqual(['keep', 'keep', 'keep']);
    expect(plan.clearIds).toEqual([]);
  });

  it('점검 뒤 DB 번호가 바뀐 곡은 건드리지 않는다', () => {
    const plan = planKyFix([clear('a', '100')], new Map([['a', '555']]), new Map());
    expect(plan.decisions[0]).toMatchObject({ action: 'keep' });
    expect(plan.clearIds).toEqual([]);
  });

  it('DB에 없는 곡은 보류한다', () => {
    const plan = planKyFix([clear('a', '100')], new Map(), new Map());
    expect(plan.decisions[0]).toMatchObject({ action: 'keep', reason: '곡이 DB에 없음' });
  });

  it('같은 새 번호를 두 곡이 받으려 하면 뒤의 곡을 보류한다', () => {
    const plan = planKyFix(
      [replace('a', '100', '200'), replace('b', '300', '200')],
      new Map([
        ['a', '100'],
        ['b', '300'],
      ]),
      new Map([
        ['100', 'a'],
        ['300', 'b'],
      ]),
    );
    expect(plan.decisions.map(d => d.action)).toEqual(['replace', 'keep']);
    expect(plan.assigns).toEqual([{ songId: 'a', newNo: '200' }]);
  });
});

describe('planKyRevert', () => {
  it('지금 값이 수정 때 넣은 값인 곡만, 비운 뒤 옛 번호를 넣어 되돌린다', () => {
    const result = planKyRevert(
      [
        { songId: 'a', oldNo: '100', newNo: '200' },
        { songId: 'b', oldNo: '200', newNo: '100' },
        { songId: 'c', oldNo: '300', newNo: null },
      ],
      new Map<string, string | null>([
        ['a', '200'],
        ['b', '100'],
        ['c', null],
      ]),
      new Map([
        ['200', 'a'],
        ['100', 'b'],
      ]),
    );
    expect(result.clearIds).toEqual(['a', 'b']);
    expect(result.assigns).toEqual([
      { songId: 'a', newNo: '100' },
      { songId: 'b', newNo: '200' },
      { songId: 'c', newNo: '300' },
    ]);
    expect(result.skipped).toEqual([]);
  });

  it('수정 뒤 다른 배치가 바꾼 곡, 옛 번호를 다른 곡이 가져간 곡은 건너뛴다', () => {
    const result = planKyRevert(
      [
        { songId: 'a', oldNo: '100', newNo: '200' },
        { songId: 'c', oldNo: '300', newNo: null },
      ],
      new Map<string, string | null>([
        ['a', '999'],
        ['c', null],
      ]),
      new Map([['300', 'z']]),
    );
    expect(result.clearIds).toEqual([]);
    expect(result.assigns).toEqual([]);
    expect(result.skipped.map(s => s.songId)).toEqual(['a', 'c']);
  });
});

describe('파일 읽기', () => {
  it('parseTsvBody는 머리글과 빈 줄을 뺀다', () => {
    expect(parseTsvBody('h1\th2\na\tb\n\nc\td\n')).toEqual([
      ['a', 'b'],
      ['c', 'd'],
    ]);
  });

  it('latestBySong은 곡마다 마지막 줄을 남긴다', () => {
    expect(
      latestBySong([
        { songId: 'a', v: 1 },
        { songId: 'b', v: 2 },
        { songId: 'a', v: 3 },
      ]),
    ).toEqual([
      { songId: 'b', v: 2 },
      { songId: 'a', v: 3 },
    ]);
  });

  it('pickAuditMismatches는 틀림 의심 줄만 고른다', () => {
    const rows = [
      ['suspect', '맞음', 's1', 'A', 'x', '100', 'A / x', '', '', ''],
      [
        'suspect',
        '틀림 의심',
        's2',
        '크리스마스니까',
        '성시경',
        '47944',
        '다른 곡 / 임영웅',
        '',
        '',
        '',
      ],
      ['candidate', '저장 예정', 's3', 'C', 'z', '', 'C / z', '555', '', ''],
    ];
    expect(pickAuditMismatches(rows)).toEqual([
      {
        songId: 's2',
        title: '크리스마스니까',
        artist: '성시경',
        oldNo: '47944',
        kyLabel: '다른 곡 / 임영웅',
      },
    ]);
  });

  it('parseFixPlanRows는 판정 이름을 입력으로 바꾸고 모르는 판정은 버린다', () => {
    const rows = [
      ['a', 't', 'x', '100', '', '교체', '200', '', ''],
      ['b', 't', 'x', '300', '', '비움', '', '', ''],
      ['c', 't', 'x', '400', '', '보류', '', '', '조회 실패'],
      ['d', 't', 'x', '500', '', '???', '', '', ''],
    ];
    expect(parseFixPlanRows(rows)).toEqual([
      { songId: 'a', oldNo: '100', finding: { kind: 'replace', newNo: '200' } },
      { songId: 'b', oldNo: '300', finding: { kind: 'clear' } },
      { songId: 'c', oldNo: '400', finding: { kind: 'keep', reason: '조회 실패' } },
    ]);
  });

  it('parseFixLogRows는 곡마다 마지막 상태를 쓴다(비우기 뒤 넣기)', () => {
    const rows = [
      ['t1', 'a', '100', '', 'clear'],
      ['t2', 'b', '300', '', 'clear'],
      ['t3', 'a', '100', '200', 'assign'],
    ];
    expect(parseFixLogRows(rows)).toEqual([
      { songId: 'b', oldNo: '300', newNo: null },
      { songId: 'a', oldNo: '100', newNo: '200' },
    ]);
  });
});

describe('빈 번호 채우기', () => {
  it('pickAuditFills는 번호 없는 곡의 저장 예정 줄만 고른다', () => {
    const rows = [
      ['candidate', '저장 예정', 'a', 't', 'x', '', 'T / X', '8270', '', ''],
      ['candidate', '후보 모두 탈락', 'b', 't', 'x', '', '', '', '', ''],
      ['suspect', '맞음', 'c', 't', 'x', '100', '', '', '', ''],
      ['filled_rule', '저장 예정', 'd', 't', 'x', '', 'T / X', '8396', '', ''],
    ];
    expect(pickAuditFills(rows)).toEqual([
      { songId: 'a', newNo: '8270' },
      { songId: 'd', newNo: '8396' },
    ]);
  });

  it('planKyFill은 그 사이 채워진 곡, 남이 가진 번호, 겹치는 번호를 건너뛴다', () => {
    const result = planKyFill(
      [
        { songId: 'a', newNo: '1' },
        { songId: 'b', newNo: '2' },
        { songId: 'c', newNo: '3' },
        { songId: 'd', newNo: '1' },
        { songId: 'e', newNo: '5' },
      ],
      new Map<string, string | null>([
        ['a', null],
        ['b', '999'],
        ['c', null],
        ['d', null],
      ]),
      new Map([['3', 'z']]),
    );
    expect(result.saves).toEqual([{ songId: 'a', newNo: '1' }]);
    expect(result.skipped.map(s => s.songId)).toEqual(['b', 'c', 'd', 'e']);
  });
});

describe('isSameTitleMismatch', () => {
  it('금영 제목이 TJ 제목과 같으면 true (가수 잘림 오탐)', () => {
    expect(isSameTitleMismatch({ title: 'BENTLEY 1.5', kyLabel: 'BENTLEY 1.5 / 염' })).toBe(true);
    expect(isSameTitleMismatch({ title: '애정표현', kyLabel: '애정 표현 / FLOWER' })).toBe(true);
  });

  it('제목이 다르거나 금영 표기가 없으면 false', () => {
    expect(
      isSameTitleMismatch({
        title: '통일은 대박',
        kyLabel: '마지막 사랑(드라마 "맛 좀 보실래요") / 신유',
      }),
    ).toBe(false);
    expect(isSameTitleMismatch({ title: '윙크', kyLabel: '' })).toBe(false);
  });
});
