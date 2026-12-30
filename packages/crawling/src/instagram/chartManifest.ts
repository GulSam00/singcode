import type { StrType } from '../types';

import type { ChartSong } from './chartPosts';

/** 인기곡 이미지 한 장(장르 하나)에 실제로 그린 값. 게시 단계가 캡션·대체 텍스트를 이 값으로 만든다. */
export interface ChartManifestPost {
  genre: StrType;
  file: string;
  songs: ChartSong[];
  /** 표지를 받지 못해 그래픽 타일로 그린 순위 */
  missingCoverRanks: number[];
}

export interface ChartManifest {
  /** 이미지를 올리는 날(게시일, 수요일) */
  postDate: string;
  /** 순위 기간 (양 끝 포함, 일~토) */
  period: { from: string; to: string };
  /** 이미지 제목. 예: 12월 4주차 */
  periodLabel: string;
  generatedAt: string;
  /** 장르 순서 그대로 = 캐러셀 장 순서 */
  posts: ChartManifestPost[];
}

export const chartManifestFileName = 'chart-manifest.json';

/** 신곡 이미지(out/instagram)와 같은 날짜 폴더를 쓰면 게시 단계가 서로의 파일을 집을 수 있어 폴더를 나눈다. */
export const DEFAULT_CHART_OUT_DIR = 'out/instagram-chart';
