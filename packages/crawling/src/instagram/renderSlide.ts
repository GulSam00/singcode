import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import satori from 'satori';
import sharp from 'sharp';

import type { InstaSong, PostKind } from './recentSongPosts';
import { COVER_SIZE, coverInitial } from './songCover';

const WIDTH = 1080;
const HEIGHT = 1350;
const PADDING_X = 72;

/**
 * 곡 한 줄의 높이. 곡 수와 상관없이 항상 같다.
 * 일본곡은 원어 줄까지 들어가므로 그 줄을 기준으로 잡았고, 5곡이 한 장에 꼭 맞는 값이다.
 * 바꾸면 한 장 최대 곡 수(MAX_SONGS_PER_SLIDE)도 함께 확인한다.
 */
const ROW_HEIGHT = 190;
const RULE = 3;
const NUMBER_COL_WIDTH = 300;
/** 5자리 번호(64px)가 들어가는 폭. 이니셜까지 합쳐 NUMBER_COL_WIDTH 안에 든다. */
const NUMBER_WIDTH = 200;

// 색은 라임 배경과 잉크(검정) 둘뿐이다.
export const COLOR = {
  bg: '#C8F23A',
  ink: '#0E0E12',
  sub: '#3A4A10',
};

/** 이미지 한 벌은 TJ 번호 또는 KY 번호 중 하나만 보여준다. */
export type Edition = 'TJ' | 'KY';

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

/** 기본은 Bold(700)·Regular(400) 두 벌이다. 더 굵은 글씨가 필요한 이미지(이달의 아티스트)는 extra로 더 읽는다. */
export const loadFonts = (
  extra: readonly { file: string; weight: 400 | 500 | 600 | 700 | 800 | 900 }[] = [],
) => {
  // 한글과 가나·한자를 모두 담은 Pretendard JP 하나로 일본곡 원제까지 깨지지 않게 그린다.
  const require = createRequire(import.meta.url);
  const dir = join(require.resolve('pretendard-jp/package.json'), '..', 'dist', 'public', 'static');
  const read = (file: string) => readFileSync(join(dir, file));
  return [
    { file: 'PretendardJP-Bold.otf', weight: 700 as const },
    { file: 'PretendardJP-Regular.otf', weight: 400 as const },
    ...extra,
  ].map(({ file, weight }) => ({
    name: 'Pretendard',
    data: read(file),
    weight,
    style: 'normal' as const,
  }));
};

const ellipsis: Style = {
  display: 'block',
  whiteSpace: 'nowrap',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
};

/** 번호가 없는 곡(신곡은 대개 금영 번호가 아직 없다)은 빈칸 대신 "-"로 둔다. */
const formatNumber = (value: InstaSong['num_tj']): string => {
  const text = value == null ? '' : String(value).trim();
  return text || '-';
};

/**
 * 번호 한 줄: 작은 이니셜(TJ·KY) + 큰 번호. 두 줄을 위아래로 쌓아 노래방 기계 종류와 상관없이 한 장으로 찾게 한다.
 * 이니셜 칸 폭을 고정해 번호의 오른쪽 끝과 이니셜의 왼쪽 끝이 줄마다 맞는다.
 */
const numberLine = (label: string, value: InstaSong['num_tj']): Node =>
  h({ alignItems: 'center', justifyContent: 'flex-end', gap: 14 }, [
    h({ fontSize: 26, fontWeight: 700, color: COLOR.sub, letterSpacing: 1 }, label),
    h(
      {
        width: NUMBER_WIDTH,
        justifyContent: 'flex-end',
        fontSize: 64,
        fontWeight: 700,
        lineHeight: 1.05,
      },
      formatNumber(value),
    ),
  ]);

/**
 * 한국어 표기 한 줄과, 그 바로 아래의 원어 한 줄. 한국어로 바뀐 항목만 원문을 밑에 붙여서
 * 번역이 없는 항목(원문이 곧 표기인 경우)이 두 번 나오지 않게 한다.
 */
const textWithOriginal = (
  translated: string | null | undefined,
  original: string,
  style: Style,
): Node[] => {
  // "Lemon"처럼 번역 결과가 원문과 같으면 같은 글자가 두 줄로 나오지 않게 번역이 없는 것으로 본다.
  const shown = translated && translated !== original ? translated : null;
  return [
    h({ ...ellipsis, ...style }, shown || original),
    ...(shown
      ? [h({ ...ellipsis, fontSize: 23, lineHeight: 1.3, color: COLOR.sub }, original)]
      : []),
  ];
};

/**
 * 곡 표지. 표지가 없는 곡은 같은 크기의 잉크 사각형에 제목 첫 글자를 넣어 줄 모양이 흐트러지지 않게 한다.
 * 이미지는 data URI로 받는다 — satori는 원격 URL을 직접 받지만, 그러면 렌더가 네트워크에 묶이고 WebP는 못 읽는다.
 */
const coverBox = (song: InstaSong, cover: string | undefined): Node =>
  cover
    ? {
        type: 'img',
        props: {
          src: cover,
          width: COVER_SIZE,
          height: COVER_SIZE,
          style: { width: COVER_SIZE, height: COVER_SIZE, flexShrink: 0, objectFit: 'cover' },
        },
      }
    : h(
        {
          width: COVER_SIZE,
          height: COVER_SIZE,
          flexShrink: 0,
          alignItems: 'center',
          justifyContent: 'center',
          background: COLOR.ink,
          color: COLOR.bg,
          fontSize: 56,
          fontWeight: 700,
        },
        coverInitial(song),
      );

/** 곡 한 줄. 위아래를 굵은 선으로 구분하는 목록표 모양이고, 상자나 모서리 둥글림은 쓰지 않는다. */
const songRow = (song: InstaSong, cover: string | undefined): Node =>
  h(
    {
      alignItems: 'center',
      gap: 28,
      height: ROW_HEIGHT,
      borderTop: `${RULE}px solid ${COLOR.ink}`,
    },
    [
      coverBox(song, cover),
      h({ flexDirection: 'column', flex: 1, minWidth: 0 }, [
        // 제목과 가수 각각의 한국어 바로 아래에 원어를 둔다.
        ...textWithOriginal(song.title_ko, song.title, {
          fontSize: 40,
          fontWeight: 700,
          lineHeight: 1.25,
        }),
        ...textWithOriginal(song.artist_ko, song.artist, {
          fontSize: 29,
          lineHeight: 1.3,
          marginTop: 4,
        }),
      ]),
      // TJ 번호를 위, 금영 번호를 아래에 둔다. 어느 판(TJ·KY)이든 두 번호를 함께 보여준다.
      h({ width: NUMBER_COL_WIDTH, flexShrink: 0, flexDirection: 'column', gap: 6 }, [
        numberLine('TJ', song.num_tj),
        numberLine('KY', song.num_ky),
      ]),
    ],
  );

export interface RenderMeta {
  edition: Edition;
  kind: PostKind;
  /** 상단에 크게 쓰는 제목. 예: 12월 4주차 (주 1회), 10.6–8 (그 외 기간) */
  periodLabel: string;
  /** 이 게시물 그룹의 전체 곡 수 */
  total: number;
  omittedCount: number;
  pageIndex: number;
  pageCount: number;
  /** 곡 id → 표지 data URI (`loadSongCovers`). 없는 곡은 그래픽 타일로 그린다. */
  covers?: ReadonlyMap<string, string>;
}

const buildTree = (songs: InstaSong[], meta: RenderMeta): Node => {
  const isLastPage = meta.pageIndex === meta.pageCount - 1;
  // 장 수 제한으로 못 넣은 곡은 마지막 장 하단에만 알린다. 목록 영역 높이를 건드리지 않아 5곡이 항상 들어간다.
  const omittedNote =
    isLastPage && meta.omittedCount > 0 ? `외 ${meta.omittedCount}곡은 싱코드에서 확인하세요` : '';

  return h(
    {
      flexDirection: 'column',
      width: WIDTH,
      height: HEIGHT,
      background: COLOR.bg,
      padding: `52px ${PADDING_X}px 48px`,
      boxSizing: 'border-box',
      fontFamily: 'Pretendard',
      color: COLOR.ink,
    },
    [
      // 브랜드와 서비스 소개를 맨 위에 둔다. 피드에서 첫 장만 봐도 어디서 온 게시물인지 보이게 한다.
      h({ justifyContent: 'space-between', alignItems: 'baseline' }, [
        h({ fontSize: 36, fontWeight: 700 }, 'singcode.kr'),
        h({ fontSize: 26, color: COLOR.sub }, '노래방 번호 검색 · J-POP 한글 검색'),
      ]),

      // 기간을 크게 내세운다. 곡 행마다 TJ·KY 번호가 이니셜과 함께 나오므로 판 표시 뱃지는 두지 않는다.
      h(
        {
          marginTop: 36,
          marginBottom: 36,
          fontSize: meta.periodLabel.length > 7 ? 104 : 116,
          fontWeight: 700,
          lineHeight: 1,
          letterSpacing: -3,
        },
        meta.periodLabel,
      ),

      h({ flexDirection: 'column', flex: 1 }, [
        ...songs.map(song => songRow(song, meta.covers?.get(String(song.id)))),
        // 마지막 줄 아래에도 선을 그어 목록이 열린 채 끝나 보이지 않게 한다.
        h({ borderTop: `${RULE}px solid ${COLOR.ink}` }),
      ]),

      ...(omittedNote
        ? [
            h(
              { justifyContent: 'flex-end', marginTop: 12 },
              h({ fontSize: 26, color: COLOR.sub }, omittedNote),
            ),
          ]
        : []),
    ],
  );
};

let fontsCache: ReturnType<typeof loadFonts> | null = null;

/** 한 장을 1080x1350 JPEG로 렌더한다. 인스타그램 API는 JPEG만 받는다. */
export async function renderSlideJpeg(songs: InstaSong[], meta: RenderMeta): Promise<Buffer> {
  fontsCache ??= loadFonts();
  const svg = await satori(buildTree(songs, meta) as Parameters<typeof satori>[0], {
    width: WIDTH,
    height: HEIGHT,
    fonts: fontsCache,
  });
  return sharp(Buffer.from(svg)).jpeg({ quality: 92 }).toBuffer();
}

const STORY_HEIGHT = 1920;
/**
 * 스토리 화면 위아래는 인스타가 프로필 줄·답장 칸으로 덮는다(각각 약 250px).
 * 피드 카드(1350px)를 그 사이에 두고, 남는 아래쪽에 안내 문구를 넣는다.
 */
const STORY_TOP = 250;
/** 자동 게시 스토리에는 링크 스티커를 못 붙여서, 어디로 가면 되는지 글로 적는다(문구는 2026-12-31 사용자 결정). */
export const STORY_CALL_TO_ACTION = '구글에서 singcode를 검색하세요';

/**
 * 같은 장을 스토리(1080x1920, 9:16)로 렌더한다. 카드 디자인은 피드와 똑같이 두어
 * 포스트와 스토리가 한 게시물로 보이게 하고, 남는 위아래만 같은 배경색으로 채운다.
 */
export async function renderStoryJpeg(songs: InstaSong[], meta: RenderMeta): Promise<Buffer> {
  fontsCache ??= loadFonts();
  const tree = h(
    {
      flexDirection: 'column',
      alignItems: 'center',
      width: WIDTH,
      height: STORY_HEIGHT,
      background: COLOR.bg,
      paddingTop: STORY_TOP,
      boxSizing: 'border-box',
      fontFamily: 'Pretendard',
      color: COLOR.ink,
    },
    [
      buildTree(songs, meta),
      h(
        {
          marginTop: 40,
          padding: '18px 36px',
          background: COLOR.ink,
          color: COLOR.bg,
          fontSize: 40,
          fontWeight: 700,
        },
        STORY_CALL_TO_ACTION,
      ),
    ],
  );
  const svg = await satori(tree as Parameters<typeof satori>[0], {
    width: WIDTH,
    height: STORY_HEIGHT,
    fonts: fontsCache,
  });
  return sharp(Buffer.from(svg)).jpeg({ quality: 92 }).toBuffer();
}
