import { describe, expect, it } from 'vitest';

import { auditTaskKey, countByKind, estimateCheckMinutes, planKyAudit } from './kyAuditPlan';
import { buildKyCatalog } from './kyCatalog';

const catalog = buildKyCatalog([
  { no: '8270', title: 'Creep', singer: 'Radiohead' },
  { no: '58822', title: 'Creep', singer: '로이킴,정준영' },
  { no: '47944', title: '크리스마스니까', singer: '성시경,박효신,이석훈,서인국,VIXX' },
  { no: '79450', title: 'Lay Me Down', singer: 'Sam Smith' },
  { no: '8396', title: "Don't Look Back In Anger", singer: 'Oasis' },
]);

const song = (id: string, title: string, artist: string, num_ky: string | null) => ({
  id,
  title,
  artist,
  num_ky,
});

describe('planKyAudit', () => {
  const tasks = planKyAudit(
    [
      song('a', 'Creep', 'Radiohead', '8270'),
      song('b', '크리스마스', '임영웅', '47944'),
      song('c', 'Lay Me Down', 'Sam Smith(Feat.John Legend)', '79450'),
      song('d', '신곡', '가수', '99999'),
      song('e', "Don't look back in anger", 'Oasis', null),
      song('f', 'Creep', '로이킴', null),
      song('g', '없는 노래', '가수', null),
    ],
    catalog,
  );
  const kindOf = (id: string) => tasks.find(task => task.song.id === id)?.kind;

  it('번호가 있고 목록의 곡과 규칙으로 같으면 확인 끝', () => {
    expect(kindOf('a')).toBe('verified_rule');
  });

  it('번호의 곡이 다르거나 feat. 가수가 다르면 애매(kysing으로 확인)', () => {
    expect(kindOf('b')).toBe('suspect');
    expect(kindOf('c')).toBe('suspect');
  });

  it('목록에 없는 번호는 따로 분류한다', () => {
    expect(kindOf('d')).toBe('not_in_catalog');
  });

  it('번호가 없으면 목록에서 후보를 찾는다', () => {
    const e = tasks.find(task => task.song.id === 'e');
    expect(e?.kind).toBe('candidate');
    expect(e?.kind === 'candidate' && e.candidateNumbers).toEqual(['8396']);
  });

  it('다른 곡이 이미 가진 번호는 후보에서 뺀다', () => {
    const f = tasks.find(task => task.song.id === 'f');
    // 8270은 a가 가졌다. 58822(로이킴,정준영)만 남는다
    expect(f?.kind === 'candidate' && f.candidateNumbers).toEqual(['58822']);
  });

  it('후보가 없으면 끝', () => {
    expect(kindOf('g')).toBe('no_candidate');
  });

  it('종류별로 센다', () => {
    expect(countByKind(tasks)).toEqual({
      verified_rule: 1,
      suspect: 2,
      not_in_catalog: 1,
      candidate: 2,
      no_candidate: 1,
    });
  });
});

describe('estimateCheckMinutes', () => {
  it('애매·목록 없음은 1장, 후보는 1.3장으로 보고 동시 수로 나눈다', () => {
    const counts = {
      verified_rule: 0,
      suspect: 60,
      not_in_catalog: 0,
      candidate: 100,
      no_candidate: 0,
    };
    // (60 + 130) 장 × 4초 / 2 = 380초 → 7분
    expect(estimateCheckMinutes(counts, 4, 2)).toBe(7);
  });
});

describe('auditTaskKey', () => {
  it('번호가 바뀌면 다른 키다', () => {
    expect(auditTaskKey(song('a', 't', 'x', '1'))).not.toBe(auditTaskKey(song('a', 't', 'x', '2')));
  });
});
