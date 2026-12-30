import { describe, expect, it } from 'vitest';

import {
  CHART_CYCLE_ANCHOR,
  formatPeriodLabel,
  formatPeriodTitle,
  formatWeekLabel,
  getChartPeriod,
  getPeriod,
  isPostingDay,
  latestPostingDay,
  resolveChartPostDate,
  resolvePostDate,
} from './schedule';

describe('isPostingDay', () => {
  it('기준일과 그로부터 3일 간격의 날만 게시일이다', () => {
    expect(isPostingDay('2026-10-19', '2026-10-19', 3)).toBe(true);
    expect(isPostingDay('2026-10-20', '2026-10-19', 3)).toBe(false);
    expect(isPostingDay('2026-10-21', '2026-10-19', 3)).toBe(false);
    expect(isPostingDay('2026-10-22', '2026-10-19', 3)).toBe(true);
  });

  it('월말에도 간격이 깨지지 않는다 (cron의 */3과 다른 점)', () => {
    // 10/31 다음 게시일은 11/1이 아니라 11/3이다
    expect(isPostingDay('2026-10-31', '2026-10-19', 3)).toBe(true);
    expect(isPostingDay('2026-11-01', '2026-10-19', 3)).toBe(false);
    expect(isPostingDay('2026-11-02', '2026-10-19', 3)).toBe(false);
    expect(isPostingDay('2026-11-03', '2026-10-19', 3)).toBe(true);
  });

  it('기준일보다 앞선 날도 같은 간격으로 계산한다', () => {
    expect(isPostingDay('2026-10-16', '2026-10-19', 3)).toBe(true);
    expect(isPostingDay('2026-10-17', '2026-10-19', 3)).toBe(false);
  });
});

describe('getPeriod', () => {
  it('게시일 전날부터 3일 전까지다', () => {
    expect(getPeriod('2026-10-19', 3)).toEqual({ from: '2026-10-16', to: '2026-10-18' });
  });

  it('달이 바뀌어도 날짜를 올바르게 센다', () => {
    expect(getPeriod('2026-11-01', 3)).toEqual({ from: '2026-10-29', to: '2026-10-31' });
  });

  it('연속한 두 게시일의 기간은 겹치지 않고 빈틈이 없다', () => {
    const first = getPeriod('2026-10-19', 3);
    const second = getPeriod('2026-10-22', 3);

    expect(second.from).toBe('2026-10-19');
    expect(first.to).toBe('2026-10-18');
  });
});

describe('formatPeriodLabel', () => {
  it('같은 달이면 월을 한 번만 쓴다', () => {
    expect(formatPeriodLabel('2026-10-06', '2026-10-08')).toBe('10.6–8');
  });

  it('달이 다르면 양쪽에 월을 쓴다', () => {
    expect(formatPeriodLabel('2026-09-30', '2026-10-02')).toBe('9.30–10.2');
  });

  it('하루짜리 기간이면 날짜 하나만 쓴다', () => {
    expect(formatPeriodLabel('2026-10-08', '2026-10-08')).toBe('10.8');
  });
});

describe('주 1회 게시 (기본값)', () => {
  it('일요일마다 게시일이고, 지난 일~토가 기간이다', () => {
    expect(isPostingDay('2026-12-27')).toBe(true); // 일요일
    expect(isPostingDay('2026-12-28')).toBe(false);
    expect(isPostingDay('2027-01-03')).toBe(true);
    expect(getPeriod('2026-12-27')).toEqual({ from: '2026-12-20', to: '2026-12-26' });
  });
});

describe('formatWeekLabel', () => {
  it('목요일이 속한 달의 몇 번째 목요일인지로 센다', () => {
    expect(formatWeekLabel('2026-12-20')).toBe('12월 4주차'); // 목 12/24
    expect(formatWeekLabel('2026-11-29')).toBe('12월 1주차'); // 11/29~12/5, 목 12/3
    expect(formatWeekLabel('2026-12-27')).toBe('12월 5주차'); // 12/27~1/2, 목 12/31
    expect(formatWeekLabel('2027-01-03')).toBe('1월 1주차'); // 목 1/7
  });
});

describe('formatPeriodTitle', () => {
  it('일~토 한 주면 주차, 아니면 기간', () => {
    expect(formatPeriodTitle('2026-12-20', '2026-12-26')).toBe('12월 4주차');
    expect(formatPeriodTitle('2026-12-24', '2026-12-26')).toBe('12.24–26');
  });
});

describe('latestPostingDay / resolvePostDate', () => {
  it('월요일에 실행해도 전날 일요일을 게시일로 잡는다', () => {
    expect(latestPostingDay('2026-12-28')).toBe('2026-12-27'); // 월
    expect(latestPostingDay('2026-12-27')).toBe('2026-12-27'); // 일 당일
    expect(latestPostingDay('2027-01-02')).toBe('2026-12-27'); // 토
  });

  it('IG_POST_DATE가 있으면 그대로 쓴다', () => {
    expect(resolvePostDate({ IG_POST_DATE: '2026-12-24' }, '2026-12-28')).toBe('2026-12-24');
    expect(resolvePostDate({}, '2026-12-28')).toBe('2026-12-27');
    expect(
      resolvePostDate({ IG_CYCLE_DAYS: '3', IG_CYCLE_ANCHOR: '2026-10-19' }, '2026-12-28'),
    ).toBe('2026-12-27');
  });
});

describe('getChartPeriod', () => {
  it('수요일 게시면 직전 일~토 한 주다', () => {
    expect(getChartPeriod('2026-12-30')).toEqual({ from: '2026-12-20', to: '2026-12-26' });
  });

  it('일요일 게시면 바로 전날까지의 한 주다', () => {
    expect(getChartPeriod('2026-12-27')).toEqual({ from: '2026-12-20', to: '2026-12-26' });
  });

  it('토요일 게시면 그날은 빼고 한 주 전 토요일까지다', () => {
    expect(getChartPeriod('2026-12-26')).toEqual({ from: '2026-12-13', to: '2026-12-19' });
  });

  it('기간은 항상 일~토라 주차 제목이 나온다', () => {
    const period = getChartPeriod('2026-12-30');
    expect(formatPeriodTitle(period.from, period.to)).toBe('12월 4주차');
  });
});

describe('resolveChartPostDate', () => {
  it('IG_POST_DATE가 있으면 그대로 쓴다', () => {
    expect(resolveChartPostDate({ IG_POST_DATE: '2026-12-31' }, '2026-12-28')).toBe('2026-12-31');
  });

  it('없으면 오늘 기준 가장 최근 수요일', () => {
    expect(resolveChartPostDate({}, '2026-12-30')).toBe('2026-12-30');
    expect(resolveChartPostDate({}, '2026-12-28')).toBe('2026-12-23');
  });

  it('수요일 기준일은 게시일 판정에도 그대로 쓴다', () => {
    expect(isPostingDay('2026-12-30', CHART_CYCLE_ANCHOR)).toBe(true);
    expect(isPostingDay('2026-12-27', CHART_CYCLE_ANCHOR)).toBe(false);
  });
});
