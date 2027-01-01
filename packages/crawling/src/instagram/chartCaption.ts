import { STR_TYPE_LABEL } from '../types';

import {
  ALT_TEXT_LIMIT,
  CAPTION_CLOSING,
  CAPTION_LIMIT,
  MAX_HASHTAGS,
  formatSongLine,
  measureCaption,
} from './caption';
import type { ChartManifest, ChartManifestPost } from './chartManifest';
import type { ChartSong } from './chartPosts';
import { formatPeriodLabel, formatPeriodTitle } from './schedule';

// #TJ노래방은 뺀다(2027-01-01 사용자 요청). 제목·본문에서 TJ를 빼 종합 순위로 보이게 한 것과 같은 의도다.
const HASHTAGS = ['#노래방', '#노래방인기곡', '#노래추천', '#싱코드'] as const;

/**
 * 캡션에 싣는 장르별 순위 수. 이미지는 1~10위지만 캡션은 1~5위만 쓴다(2026-12-30 사용자 결정).
 * 6장르 × 5곡이면 2,200자 안에 든다(12/20~26 실측은 캡션 끝에서 확인). 그래도 넘치면 모든 장르에서 같은 수만큼 줄인다.
 */
export const CHART_CAPTION_TOP_N = 5;

/** 캡션 첫 줄. 같은 게시물을 두 번 올리지 않았는지 확인할 때도 이 줄로 비교한다(신곡 게시물과 겹치지 않는다). */
export const buildChartCaptionHeadline = (period: ChartManifest['period']): string => {
  const title = formatPeriodTitle(period.from, period.to);
  const range = formatPeriodLabel(period.from, period.to);
  const label = title === range ? range : `${title} (${range})`;
  // 제목·본문에 TJ를 쓰지 않는다. 곡 줄에 TJ·KY 번호를 둘 다 싣는 "노래방 인기곡"으로 보이게 하려는 사용자 의도다(2026-12-30).
  // 반대로 "TJ·금영 통합 순위"처럼 사실과 다른 말도 쓰지 않는다 — 순위는 TJ 차트다.
  return `🏆 노래방 인기곡 | ${label}`;
};

/** 순위 한 줄: "1. 제목 - 가수 · TJ 52788 / KY 57828". 번호 표기는 신곡 캡션과 같다. */
export const formatChartSongLine = (song: ChartSong): string =>
  `${song.rank}. ${formatSongLine(song)}`;

/**
 * 게시물 캡션. 캐러셀 한 장 = 장르 하나이므로 장르별로 순위를 나열해 이미지를 넘기지 않고도 번호를 복사하게 한다.
 * 장르마다 1~CHART_CAPTION_TOP_N위만 싣고, 그래도 2,200자를 넘으면 모든 장르에서 아래 순위부터 똑같이 줄인다.
 */
export function buildChartCaption(manifest: Pick<ChartManifest, 'period' | 'posts'>): string {
  const head = [
    buildChartCaptionHeadline(manifest.period),
    '',
    // 두 줄은 사용자가 직접 정한 문구다(2026-12-30). 6~10위 안내는 넣지 않는다.
    '지난주 노래방에서는 어떤 노래가 인기였을까요?',
    `장르별 TOP ${CHART_CAPTION_TOP_N}를 모았어요!`,
  ];
  const tail = ['', CAPTION_CLOSING, '', HASHTAGS.slice(0, MAX_HASHTAGS).join(' ')];
  const maxRank = Math.min(
    CHART_CAPTION_TOP_N,
    Math.max(0, ...manifest.posts.map(post => post.songs.length)),
  );

  const compose = (shownPerGenre: number): string => {
    const sections = manifest.posts.flatMap(post => {
      // 6위 아래는 이미지에 있다. 장르마다 "외 N곡"을 붙이면 목록이 지저분해져 붙이지 않는다.
      const lines = post.songs.slice(0, shownPerGenre).map(formatChartSongLine);
      return ['', `[${STR_TYPE_LABEL[post.genre]}]`, ...lines];
    });
    return [...head, ...sections, ...tail].join('\n');
  };

  for (let shown = maxRank; shown >= 0; shown -= 1) {
    const caption = compose(shown);
    if (measureCaption(caption) <= CAPTION_LIMIT) return caption;
  }
  throw new Error(`캡션 머리말·꼬리말만으로 ${CAPTION_LIMIT}자를 넘습니다.`);
}

/** 장마다 붙이는 대체 텍스트. 화면 낭독기 사용자도 그 장르의 순위와 번호를 들을 수 있게 한다. */
export function buildChartAltText(
  post: Pick<ChartManifestPost, 'genre' | 'songs'>,
  period: ChartManifest['period'],
): string {
  const prefix = `노래방 ${STR_TYPE_LABEL[post.genre]} 인기곡 ${formatPeriodTitle(period.from, period.to)}: `;
  const text = prefix + post.songs.map(formatChartSongLine).join(', ');
  return text.length <= ALT_TEXT_LIMIT ? text : `${text.slice(0, ALT_TEXT_LIMIT - 1)}…`;
}
