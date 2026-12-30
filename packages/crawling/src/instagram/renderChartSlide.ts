import satori from 'satori';
import sharp from 'sharp';

import type { StrType } from '../types';
import { STR_TYPE_LABEL } from '../types';

import type { ChartSong } from './chartPosts';
import { COLOR, loadFonts } from './renderSlide';

const WIDTH = 1080;
const HEIGHT = 1350;
const PADDING_X = 64;
const RULE = 3;

/**
 * 순위 한 줄의 높이. 10줄이 한 장에 꼭 맞는 값이다(머리말 높이를 뺀 나머지 / 10).
 * 일본곡은 한국어 제목 · 원제 · 가수 세 줄이 들어가므로 이보다 줄이면 아래 줄이 잘린다.
 * 머리말(제목·열 제목)을 바꾸면 마지막 줄이 바닥 여백을 넘지 않는지 다시 확인한다.
 */
const ROW_HEIGHT = 101;
export const CHART_COVER_SIZE = 78;
const RANK_WIDTH = 70;
/** 5자리 번호(42px)가 들어가는 폭. TJ·KY 두 열이 같은 폭이라 열 제목과 번호의 오른쪽 끝이 맞는다. */
const NUMBER_WIDTH = 136;
/** KY 열 왼쪽의 세로 구분선과 그 앞뒤 여백. 두 번호가 붙어 한 숫자로 읽히지 않게 한다. */
const NUMBER_DIVIDER = { margin: 14, padding: 14, width: 2 };
const ROW_GAP = 22;

type Style = Record<string, string | number>;
type Node = {
  type: string;
  props: {
    style?: Style;
    children?: Node[] | Node | string;
    src?: string;
    width?: number;
    height?: number;
  };
};

const h = (style: Style, children?: Node[] | Node | string): Node => ({
  type: 'div',
  props: { style: { display: 'flex', ...style }, children },
});

const ellipsis: Style = {
  display: 'block',
  whiteSpace: 'nowrap',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
};

/** 번역 결과가 원문과 같으면("Lemon") 번역이 없는 것으로 본다. 같은 글자가 두 번 나오지 않게 한다. */
const translated = (ko: string | null, original: string): string | null =>
  ko && ko !== original ? ko : null;

/** 번호가 없는 곡(DB에 없거나 금영 번호가 아직 없는 곡)은 빈칸 대신 "-"로 둔다. */
const formatNumber = (value: string | null): string => value?.trim() || '-';

const numberCell = (text: string, withDivider: boolean, style: Style = {}): Node =>
  h(
    {
      width: NUMBER_WIDTH,
      flexShrink: 0,
      justifyContent: 'flex-end',
      fontWeight: 700,
      ...(withDivider
        ? {
            marginLeft: NUMBER_DIVIDER.margin,
            paddingLeft: NUMBER_DIVIDER.padding,
            borderLeft: `${NUMBER_DIVIDER.width}px solid ${COLOR.sub}`,
          }
        : {}),
      ...style,
    },
    text,
  );

/** 표지가 없는 곡은 같은 크기의 잉크 사각형에 제목 첫 글자를 넣어 줄 모양이 흐트러지지 않게 한다. */
const coverBox = (song: ChartSong, cover: string | undefined): Node =>
  cover
    ? {
        type: 'img',
        props: {
          src: cover,
          width: CHART_COVER_SIZE,
          height: CHART_COVER_SIZE,
          style: {
            width: CHART_COVER_SIZE,
            height: CHART_COVER_SIZE,
            flexShrink: 0,
            objectFit: 'cover',
          },
        },
      }
    : h(
        {
          width: CHART_COVER_SIZE,
          height: CHART_COVER_SIZE,
          flexShrink: 0,
          alignItems: 'center',
          justifyContent: 'center',
          background: COLOR.ink,
          color: COLOR.bg,
          fontSize: 36,
          fontWeight: 700,
        },
        Array.from(translated(song.title_ko, song.title) ?? song.title)[0] ?? '♪',
      );

/**
 * 곡 정보 칸. 신곡 이미지와 같은 규칙으로 한국어 표기를 먼저 크게 쓰고 원제를 아래에 작게 붙인다.
 * 줄 높이가 신곡 이미지의 절반이라 가수는 "한국어 · 원어" 한 줄로 합친다.
 */
const songText = (song: ChartSong): Node => {
  const titleKo = translated(song.title_ko, song.title);
  const artistKo = translated(song.artist_ko, song.artist);
  return h({ flexDirection: 'column', flex: 1, minWidth: 0 }, [
    h({ ...ellipsis, fontSize: 33, fontWeight: 700, lineHeight: 1.2 }, titleKo ?? song.title),
    ...(titleKo
      ? [h({ ...ellipsis, fontSize: 20, lineHeight: 1.3, color: COLOR.sub }, song.title)]
      : []),
    h(
      { ...ellipsis, fontSize: 23, lineHeight: 1.3, marginTop: 2 },
      artistKo ? `${artistKo} · ${song.artist}` : song.artist,
    ),
  ]);
};

const songRow = (song: ChartSong, cover: string | undefined): Node =>
  h(
    {
      alignItems: 'center',
      gap: ROW_GAP,
      height: ROW_HEIGHT,
      borderTop: `${RULE}px solid ${COLOR.ink}`,
    },
    [
      h(
        {
          width: RANK_WIDTH,
          flexShrink: 0,
          justifyContent: 'center',
          // 1~3위만 한 단계 크게 써서 상위권이 먼저 눈에 들어오게 한다. 색은 바꾸지 않는다(두 색 규칙).
          fontSize: song.rank <= 3 ? 54 : 44,
          fontWeight: 700,
          letterSpacing: -2,
        },
        String(song.rank),
      ),
      coverBox(song, cover),
      songText(song),
      numberCell(song.num_tj, false, { fontSize: 42 }),
      numberCell(formatNumber(song.num_ky), true, { fontSize: 42 }),
    ],
  );

/** 목록 위 열 제목. 번호 칸과 같은 폭·같은 구분선 여백을 써서 "TJ"·"KY"가 각 열 오른쪽 끝에 맞는다. */
const columnHeader = (): Node =>
  h({ justifyContent: 'flex-end', gap: ROW_GAP, paddingBottom: 8 }, [
    numberCell('TJ', false, { fontSize: 28 }),
    // 행의 KY 칸은 폭(width) 바깥에 구분선·안쪽 여백이 더 붙는다. 머리글은 선 없이 그만큼을 바깥 여백으로 비운다.
    numberCell('KY', false, {
      fontSize: 28,
      marginLeft: NUMBER_DIVIDER.margin + NUMBER_DIVIDER.padding + NUMBER_DIVIDER.width,
    }),
  ]);

export interface ChartRenderMeta {
  genre: StrType;
  /** 상단에 크게 쓰는 제목. 예: 12월 4주차 */
  periodLabel: string;
  /** 순위 → 표지 data URI (`loadChartCovers`). 없는 순위는 그래픽 타일로 그린다. */
  covers?: ReadonlyMap<number, string>;
}

const buildTree = (songs: readonly ChartSong[], meta: ChartRenderMeta): Node =>
  h(
    {
      flexDirection: 'column',
      width: WIDTH,
      height: HEIGHT,
      background: COLOR.bg,
      padding: `48px ${PADDING_X}px 40px`,
      // satori는 border-box를 주지 않으면 padding만큼 오른쪽·아래가 잘린다.
      boxSizing: 'border-box',
      fontFamily: 'Pretendard',
      color: COLOR.ink,
    },
    [
      h({ justifyContent: 'space-between', alignItems: 'baseline' }, [
        h({ fontSize: 34, fontWeight: 700 }, 'singcode.kr'),
        h({ fontSize: 25, color: COLOR.sub }, '노래방 번호 검색 · J-POP 한글 검색'),
      ]),

      // 주차를 크게 내세우고, 어느 장르 순위인지는 오른쪽 잉크 칸에 밝힌다.
      // 집계 기간 소제목은 10줄 높이를 확보하려고 뺐다(2026-12-28 사용자 요청). 기간은 캡션이 맡는다.
      h({ justifyContent: 'space-between', alignItems: 'center', marginTop: 24, marginBottom: 6 }, [
        h({ fontSize: 104, fontWeight: 700, lineHeight: 1, letterSpacing: -3 }, meta.periodLabel),
        h({ padding: '4px 22px', background: COLOR.ink }, [
          h({ fontSize: 52, fontWeight: 700, color: COLOR.bg }, STR_TYPE_LABEL[meta.genre]),
        ]),
      ]),

      columnHeader(),

      h({ flexDirection: 'column', flex: 1 }, [
        ...songs.map(song => songRow(song, meta.covers?.get(song.rank))),
        // 마지막 줄 아래에도 선을 그어 목록이 열린 채 끝나 보이지 않게 한다.
        h({ borderTop: `${RULE}px solid ${COLOR.ink}` }),
      ]),
    ],
  );

let fontsCache: ReturnType<typeof loadFonts> | null = null;

/** 장르 하나의 1~10위를 1080x1350 JPEG 한 장으로 렌더한다. */
export async function renderChartSlideJpeg(
  songs: readonly ChartSong[],
  meta: ChartRenderMeta,
): Promise<Buffer> {
  fontsCache ??= loadFonts();
  const svg = await satori(buildTree(songs, meta) as Parameters<typeof satori>[0], {
    width: WIDTH,
    height: HEIGHT,
    fonts: fontsCache,
  });
  return sharp(Buffer.from(svg)).jpeg({ quality: 92 }).toBuffer();
}
