import { addDays, differenceInCalendarDays, format, parseISO } from 'date-fns';

import { getTodayKST } from '@repo/constants';

const DATE_FORMAT = 'yyyy-MM-dd';

/** 이미지를 몇 일마다 올리는지. 매주 일요일에 지난 한 주(일~토) 신곡을 올린다. */
export const DEFAULT_CYCLE_DAYS = 7;
/**
 * 게시일을 세는 기준일. 이 날부터 CYCLE_DAYS 간격으로 게시한다.
 * 주 1회 cron이 늦게 시작해 날짜를 넘겨도 엉뚱한 날 올리지 않도록, 게시일인지 이 기준일로 한 번 더 확인한다.
 * (3일 주기였을 때는 cron의 *\/3이 매달 1일에 다시 시작해 간격이 깨지는 문제도 있었다.)
 */
export const DEFAULT_CYCLE_ANCHOR = '2026-10-18'; // 일요일

/** 기준일로부터 cycleDays의 배수만큼 떨어진 날이면 게시일이다. */
export function isPostingDay(
  postDate: string,
  anchor = DEFAULT_CYCLE_ANCHOR,
  cycleDays = DEFAULT_CYCLE_DAYS,
): boolean {
  const diff = differenceInCalendarDays(parseISO(postDate), parseISO(anchor));
  return ((diff % cycleDays) + cycleDays) % cycleDays === 0;
}

/**
 * 게시일에 올릴 신곡의 기간. 게시일 전날부터 cycleDays일 전까지다.
 * 게시일 당일은 넣지 않는다 — 당일 신곡은 그날 밤 크롤링이 돌아야 들어오기 때문이다.
 */
export function getPeriod(postDate: string, cycleDays = DEFAULT_CYCLE_DAYS) {
  const base = parseISO(postDate);
  return {
    from: format(addDays(base, -cycleDays), DATE_FORMAT),
    to: format(addDays(base, -1), DATE_FORMAT),
  };
}

/** 이미지 상단에 크게 쓰는 기간 문구. 예: 10.6–8, 9.30–10.2, 10.8 */
export function formatPeriodLabel(from: string, to: string): string {
  const [, fromMonth, fromDay] = from.split('-').map(Number);
  const [, toMonth, toDay] = to.split('-').map(Number);

  if (from === to) return `${fromMonth}.${fromDay}`;
  if (fromMonth === toMonth) return `${fromMonth}.${fromDay}–${toDay}`;
  return `${fromMonth}.${fromDay}–${toMonth}.${toDay}`;
}

/**
 * "N월 N주차". 한 주(일~토)가 두 달에 걸치면 목요일이 속한 달의 주로 센다(ISO 8601 주 번호와 같은 규칙).
 * 주차는 그 달의 목요일 중 몇 번째인지다. 예: 2026-12-20~26 → 목요일 12/24 → 12월 4주차.
 */
export function formatWeekLabel(from: string): string {
  const thursday = addDays(parseISO(from), 4);
  return `${thursday.getMonth() + 1}월 ${Math.ceil(thursday.getDate() / 7)}주차`;
}

/** 이미지 상단 제목. 일~토 한 주 단위면 "12월 4주차", 그 외 기간이면 "10.6–8". */
export function formatPeriodTitle(from: string, to: string): string {
  const days = differenceInCalendarDays(parseISO(to), parseISO(from)) + 1;
  const startsOnSunday = parseISO(from).getDay() === 0;
  return days === 7 && startsOnSunday ? formatWeekLabel(from) : formatPeriodLabel(from, to);
}

/** today 이전(당일 포함) 가장 최근 게시일. 월요일에 수동 실행해도 전날 일요일 게시물(지난 일~토)을 만든다. */
export function latestPostingDay(
  today: string,
  anchor = DEFAULT_CYCLE_ANCHOR,
  cycleDays = DEFAULT_CYCLE_DAYS,
): string {
  const diff = differenceInCalendarDays(parseISO(today), parseISO(anchor));
  const offset = ((diff % cycleDays) + cycleDays) % cycleDays;
  return format(addDays(parseISO(today), -offset), DATE_FORMAT);
}

/**
 * 이미지 생성과 게시가 같은 게시일을 쓰도록 한 곳에서 정한다.
 * IG_POST_DATE를 주면 그 날짜 그대로, 없으면 오늘(KST) 기준 가장 최근 게시일이다.
 * 예전에는 오늘 날짜를 그대로 써서, 월요일에 수동 실행하면 기간이 월~일이 되고 제목이 "12.21–27"로 나왔다.
 */
export function resolvePostDate(
  env: NodeJS.ProcessEnv = process.env,
  today = getTodayKST(),
): string {
  if (env.IG_POST_DATE) return env.IG_POST_DATE;
  const cycleDays = Number(env.IG_CYCLE_DAYS) || DEFAULT_CYCLE_DAYS;
  const anchor = env.IG_CYCLE_ANCHOR || DEFAULT_CYCLE_ANCHOR;
  return latestPostingDay(today, anchor, cycleDays);
}

/**
 * 인기곡 이미지의 게시 기준일. 매주 수요일에 올린다(2026-12-28 사용자 결정).
 * 일요일 신곡 게시물과 같은 날 겹치지 않게 주 중간으로 뺐다.
 */
export const CHART_CYCLE_ANCHOR = '2026-10-21'; // 수요일

/**
 * 인기곡 게시일에 보여 줄 순위 기간: 게시일 직전의 일~토 한 주.
 * 제목을 "N월 N주차"로 쓰려면 기간이 일~토여야 한다. 수요일 게시면 나흘 전 토요일까지다.
 * 게시일이 토요일이면 그날은 아직 집계 중이라 한 주 전 토요일까지로 잡는다.
 */
export function getChartPeriod(postDate: string) {
  const base = parseISO(postDate);
  const daysSinceSaturday = (base.getDay() + 1) % 7 || 7;
  const saturday = addDays(base, -daysSinceSaturday);
  return {
    from: format(addDays(saturday, -6), DATE_FORMAT),
    to: format(saturday, DATE_FORMAT),
  };
}

/** 인기곡 이미지 생성과 게시가 같은 게시일을 쓰도록 한 곳에서 정한다. IG_POST_DATE가 없으면 가장 최근 수요일. */
export function resolveChartPostDate(
  env: NodeJS.ProcessEnv = process.env,
  today = getTodayKST(),
): string {
  if (env.IG_POST_DATE) return env.IG_POST_DATE;
  return latestPostingDay(today, CHART_CYCLE_ANCHOR, DEFAULT_CYCLE_DAYS);
}
