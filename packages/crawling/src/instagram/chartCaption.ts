import { STR_TYPE_LABEL } from '../types';

import { ALT_TEXT_LIMIT, CAPTION_LIMIT, MAX_HASHTAGS, measureCaption } from './caption';
import type { ChartManifest, ChartManifestPost } from './chartManifest';
import type { ChartSong } from './chartPosts';
import { formatPeriodLabel, formatPeriodTitle } from './schedule';

const HASHTAGS = ['#노래방', '#노래방인기곡', '#TJ노래방', '#노래추천', '#싱코드'] as const;

/** 캡션 첫 줄. 같은 게시물을 두 번 올리지 않았는지 확인할 때도 이 줄로 비교한다(신곡 게시물과 겹치지 않는다). */
export const buildChartCaptionHeadline = (period: ChartManifest['period']): string => {
  const title = formatPeriodTitle(period.from, period.to);
  const range = formatPeriodLabel(period.from, period.to);
  const label = title === range ? range : `${title} (${range})`;
  return `🏆 TJ 노래방 인기곡 | ${label}`;
};

/** 번역 표기가 원어와 다를 때만 괄호로 덧붙인다. 원어를 앞에 두는 이유는 인스타 검색이 캡션 원문을 잡기 때문이다. */
const withKorean = (original: string, korean: string | null): string =>
  korean && korean !== original ? `${original} (${korean})` : original;

/** 순위 한 줄: "1. 제목 - 가수 · TJ 52788 / KY 57828". 이미지와 같이 KY가 없으면 "-". */
export const formatChartSongLine = (song: ChartSong): string => {
  const title = withKorean(song.title, song.title_ko);
  const artist = withKorean(song.artist, song.artist_ko);
  return `${song.rank}. ${title} - ${artist} · TJ ${song.num_tj} / KY ${song.num_ky ?? '-'}`;
};

/**
 * 게시물 캡션. 캐러셀 한 장 = 장르 하나이므로 장르별로 순위를 나열해 이미지를 넘기지 않고도 번호를 복사하게 한다.
 * 2,200자를 넘으면 모든 장르에서 아래 순위부터 똑같이 줄인다(한 장르만 잘려 나가지 않게).
 */
export function buildChartCaption(manifest: Pick<ChartManifest, 'period' | 'posts'>): string {
  const head = [
    buildChartCaptionHeadline(manifest.period),
    '',
    `${formatPeriodLabel(manifest.period.from, manifest.period.to)} TJ 노래방에서 가장 많이 부른 곡이에요.`,
    '옆으로 넘기면 장르별 1~10위를 볼 수 있어요.',
  ];
  const tail = [
    '',
    '번호 검색과 부를 곡 저장은 프로필 링크의 싱코드(singcode.kr)에서 할 수 있어요.',
    '',
    HASHTAGS.slice(0, MAX_HASHTAGS).join(' '),
  ];
  const maxRank = Math.max(0, ...manifest.posts.map(post => post.songs.length));

  const compose = (shownPerGenre: number): string => {
    const sections = manifest.posts.flatMap(post => {
      const lines = post.songs.slice(0, shownPerGenre).map(formatChartSongLine);
      const hidden = post.songs.length - lines.length;
      if (hidden > 0) lines.push(`외 ${hidden}곡은 이미지에서 확인하세요`);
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
  const prefix = `TJ 노래방 ${STR_TYPE_LABEL[post.genre]} 인기곡 ${formatPeriodTitle(period.from, period.to)}: `;
  const text = prefix + post.songs.map(formatChartSongLine).join(', ');
  return text.length <= ALT_TEXT_LIMIT ? text : `${text.slice(0, ALT_TEXT_LIMIT - 1)}…`;
}
