import satori from 'satori';
import sharp from 'sharp';

import { displayNames, formatYearMonth } from './artistOfMonth';
import { COLOR, loadFonts } from './renderSlide';

/**
 * 이달의 아티스트 결과 이미지(1080x1350, 시안 B "라임 티켓", 2027-01-01 사용자 확정).
 * 라임 배경 위에 살짝 기운 콘서트 티켓 한 장: 왼쪽은 아티스트 사진, 오른쪽 절취선 너머 스텁에 월 숫자.
 * 시안 HTML(project-files instagram-draft/2027-01-01-artist-of-month/src/B.html)의 치수를 그대로 옮겼다.
 */

const WIDTH = 1080;
const HEIGHT = 1350;
const SIDE = 72;

const TICKET = { top: 520, side: 60, height: 560, radius: 28, rotate: -2 } as const;
const STUB_WIDTH = 250;
const HOLE = 46;
/** 사진이 들어가는 티켓 왼쪽 칸 크기. 사진은 이 크기로 미리 잘라 넣는다. */
export const ARTIST_PHOTO_SIZE = {
  width: WIDTH - TICKET.side * 2 - STUB_WIDTH,
  height: TICKET.height,
} as const;

/** 시안에서 사진을 위에서 28% 지점 기준으로 잘랐다(얼굴이 위쪽에 있는 프로필 사진이 많다). */
const PHOTO_FOCUS_Y = 0.28;

type Style = Record<string, string | number>;
type Node = {
  type: string;
  props: { style?: Style; children?: Node[] | Node | string; src?: string };
};

const h = (style: Style, children?: Node[] | Node | string): Node => ({
  type: 'div',
  props: { style: { display: 'flex', ...style }, children },
});

export interface ArtistSlideInput {
  /** 'YYYY-MM-01' 결과를 보여 주는 달 */
  month: string;
  artist: string;
  artistKo: string | null;
  wins: number;
  /** ARTIST_PHOTO_SIZE로 자른 JPEG data URI(`prepareArtistPhoto`). 없으면 잉크 바탕에 이니셜을 그린다. */
  photo: string | null;
}

/** 이름 길이에 따라 글자 크기를 줄여 두 줄 안에 들게 한다. 시안 실측: 12자("아시안 쿵푸 제너레이션")가 68px 두 줄. */
export const nameFontSize = (name: string): number => {
  const length = [...name].length;
  if (length <= 8) return 76;
  if (length <= 14) return 68;
  if (length <= 20) return 56;
  return 46;
};

/**
 * 사진을 받아 티켓 칸 크기(고해상도 대비 2배)로 잘라 JPEG data URI로 만든다.
 * satori가 원격 URL을 직접 받으면 렌더가 네트워크에 묶이고 WebP를 못 읽어서 미리 바꾼다(chartCover와 같은 이유).
 */
export async function prepareArtistPhoto(image: Buffer): Promise<string> {
  const target = { width: ARTIST_PHOTO_SIZE.width * 2, height: ARTIST_PHOTO_SIZE.height * 2 };
  const meta = await sharp(image).metadata();
  if (!meta.width || !meta.height) throw new Error('사진 크기를 읽지 못했습니다');

  // cover로 맞춘 뒤 세로는 PHOTO_FOCUS_Y 지점을 기준으로 자른다. sharp의 position은 위·가운데·아래만 있어 직접 계산한다.
  const scale = Math.max(target.width / meta.width, target.height / meta.height);
  const resized = { width: Math.ceil(meta.width * scale), height: Math.ceil(meta.height * scale) };
  const left = Math.floor((resized.width - target.width) / 2);
  const top = Math.floor((resized.height - target.height) * PHOTO_FOCUS_Y);

  const jpeg = await sharp(image)
    .resize(resized.width, resized.height)
    .extract({ left, top, width: target.width, height: target.height })
    .jpeg({ quality: 88 })
    .toBuffer();
  return `data:image/jpeg;base64,${jpeg.toString('base64')}`;
}

const photoLayer = (photo: string | null, initial: string): Node =>
  photo
    ? {
        type: 'img',
        props: {
          src: photo,
          style: {
            position: 'absolute',
            left: 0,
            top: 0,
            width: ARTIST_PHOTO_SIZE.width,
            height: ARTIST_PHOTO_SIZE.height,
            objectFit: 'cover',
          },
        },
      }
    : // 사진이 없으면 잉크 바탕에 첫 글자를 크게 둔다(곡 표지가 없을 때의 타일과 같은 규칙).
      h(
        {
          position: 'absolute',
          left: 0,
          top: 0,
          width: ARTIST_PHOTO_SIZE.width,
          height: ARTIST_PHOTO_SIZE.height,
          background: '#1C1C22',
          alignItems: 'flex-start',
          justifyContent: 'flex-end',
          padding: '24px 48px 0',
          boxSizing: 'border-box',
          fontSize: 220,
          fontWeight: 900,
          color: COLOR.bg,
          opacity: 0.35,
        },
        initial,
      );

const ticketMain = (input: ArtistSlideInput, periodDot: string): Node => {
  const { primary, secondary } = displayNames(input.artist, input.artistKo);
  return h(
    {
      position: 'relative',
      width: ARTIST_PHOTO_SIZE.width,
      height: ARTIST_PHOTO_SIZE.height,
      flexDirection: 'column',
      justifyContent: 'flex-end',
      color: '#FFFFFF',
    },
    [
      photoLayer(input.photo, [...primary][0] ?? ''),
      // 글자가 사진 위에서도 읽히게 아래쪽만 어둡게 덮는다.
      h({
        position: 'absolute',
        left: 0,
        top: 0,
        width: ARTIST_PHOTO_SIZE.width,
        height: ARTIST_PHOTO_SIZE.height,
        backgroundImage: 'linear-gradient(180deg, rgba(0,0,0,0) 30%, rgba(0,0,0,0.85) 100%)',
      }),
      h(
        {
          position: 'relative',
          flexDirection: 'column',
          padding: '44px 48px',
        },
        [
          h(
            { fontSize: 26, fontWeight: 800, letterSpacing: 4.7, color: COLOR.bg },
            `ARTIST OF THE MONTH · ${periodDot}`,
          ),
          h(
            {
              fontSize: nameFontSize(primary),
              fontWeight: 900,
              letterSpacing: -2.7,
              lineHeight: 1.05,
              marginTop: 14,
            },
            primary,
          ),
          ...(secondary
            ? [h({ fontSize: 28, fontWeight: 600, opacity: 0.7, marginTop: 8 }, secondary)]
            : []),
          h({ fontSize: 30, fontWeight: 700, marginTop: 22 }, `우승 ${input.wins}회`),
        ],
      ),
    ],
  );
};

const ticketStub = (monthNumber: number): Node =>
  h(
    {
      position: 'relative',
      width: STUB_WIDTH,
      height: TICKET.height,
      flexDirection: 'column',
      alignItems: 'center',
      justifyContent: 'center',
      background: COLOR.ink,
      color: COLOR.bg,
      borderLeft: '6px dashed rgba(200,242,58,0.6)',
    },
    [
      h({ fontSize: 24, fontWeight: 800, letterSpacing: 4.8 }, 'ADMIT'),
      h({ fontSize: 130, fontWeight: 900, lineHeight: 1, letterSpacing: -5 }, String(monthNumber)),
      h({ fontSize: 24, fontWeight: 700, marginTop: 6 }, '월의 아티스트'),
    ],
  );

/** 절취선 위아래의 반원 홈. 티켓 바깥(라임) 색 원을 겹쳐 파낸 것처럼 보이게 한다. */
const hole = (position: 'top' | 'bottom'): Node =>
  h({
    position: 'absolute',
    [position]: -HOLE / 2,
    right: STUB_WIDTH - HOLE / 2 + 3,
    width: HOLE,
    height: HOLE,
    borderRadius: HOLE / 2,
    background: COLOR.bg,
  });

const buildTree = (input: ArtistSlideInput): Node => {
  const [year, mm] = input.month.split('-').map(Number);
  const periodDot = `${year}.${String(mm).padStart(2, '0')}`;
  const nextMonth = (mm % 12) + 1;

  return h(
    {
      position: 'relative',
      width: WIDTH,
      height: HEIGHT,
      background: COLOR.bg,
      color: COLOR.ink,
      fontFamily: 'Pretendard',
    },
    [
      h(
        {
          position: 'absolute',
          left: SIDE,
          right: SIDE,
          top: 72,
          justifyContent: 'space-between',
          fontSize: 30,
          fontWeight: 700,
          paddingBottom: 22,
          borderBottom: `4px solid ${COLOR.ink}`,
        },
        [h({}, '이달의 아티스트'), h({}, periodDot)],
      ),
      h(
        {
          position: 'absolute',
          left: SIDE,
          top: 190,
          flexDirection: 'column',
          fontSize: 132,
          fontWeight: 900,
          letterSpacing: -6.6,
          lineHeight: 1.02,
        },
        [h({}, formatYearMonth(input.month)), h({}, '이달의 아티스트')],
      ),
      h(
        {
          position: 'absolute',
          left: TICKET.side,
          top: TICKET.top,
          width: WIDTH - TICKET.side * 2,
          height: TICKET.height,
          transform: `rotate(${TICKET.rotate}deg)`,
        },
        [
          h(
            {
              position: 'relative',
              width: WIDTH - TICKET.side * 2,
              height: TICKET.height,
              borderRadius: TICKET.radius,
              overflow: 'hidden',
              background: COLOR.ink,
              boxShadow: '0 30px 80px rgba(0,0,0,0.45)',
            },
            // 홈은 티켓 안(overflow hidden)에 둬야 반원으로 잘린다.
            [ticketMain(input, periodDot), ticketStub(mm), hole('top'), hole('bottom')],
          ),
        ],
      ),
      h(
        {
          position: 'absolute',
          left: SIDE,
          right: SIDE,
          bottom: 56,
          justifyContent: 'space-between',
          fontSize: 28,
          fontWeight: 700,
        },
        [h({}, `${nextMonth}월 투표 진행 중`), h({}, '구글에서 singcode를 검색하세요')],
      ),
    ],
  );
};

let fontsCache: ReturnType<typeof loadFonts> | null = null;

export async function renderArtistSlideJpeg(input: ArtistSlideInput): Promise<Buffer> {
  fontsCache ??= loadFonts([
    { file: 'PretendardJP-SemiBold.otf', weight: 600 },
    { file: 'PretendardJP-ExtraBold.otf', weight: 800 },
    { file: 'PretendardJP-Black.otf', weight: 900 },
  ]);
  const svg = await satori(buildTree(input) as Parameters<typeof satori>[0], {
    width: WIDTH,
    height: HEIGHT,
    fonts: fontsCache,
  });
  return sharp(Buffer.from(svg)).jpeg({ quality: 92 }).toBuffer();
}
