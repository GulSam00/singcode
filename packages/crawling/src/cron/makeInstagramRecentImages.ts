import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { Manifest, ManifestPost, manifestFileName, toStoryFileName } from '../instagram/manifest';
import { buildRecentSongPosts } from '../instagram/recentSongPosts';
import type { InstaSong, Post } from '../instagram/recentSongPosts';
import { Edition, renderSlideJpeg, renderStoryJpeg } from '../instagram/renderSlide';
import {
  DEFAULT_CYCLE_ANCHOR,
  DEFAULT_CYCLE_DAYS,
  formatPeriodTitle,
  getPeriod,
  isPostingDay,
  resolvePostDate,
} from '../instagram/schedule';
import { loadSongCovers } from '../instagram/songCover';
import type { CoverDownloader } from '../instagram/songCover';
import { getClient } from '../supabase/getClient';
import { SONG_IMAGE_BUCKET } from '../supabase/songImagesDB';

/**
 * 최근 며칠간 들어온 TJ 신곡으로 인스타그램용 이미지를 만든다.
 * - 7일(IG_CYCLE_DAYS)마다 한 번(일요일), TJ용과 KY용을 같은 날 함께 만든다. 기간은 게시일 전날부터 7일 전까지(일~토)다.
 * - KY용은 그 기간 신곡 중 KY 번호가 확인된 곡만 담는다.
 * - 일본곡과 그 외는 서로 다른 게시물(이미지 묶음)로 나눈다.
 * - 해당 번호의 신곡이 없으면 그 번호는 건너뛴다. 모두 없으면 아무것도 만들지 않는다.
 * - 만든 이미지마다 어떤 데이터를 넣었는지 manifest.json으로 남긴다. 게시(Instagram API)는 별도 단계다.
 * - 곡마다 song_images의 표지를 왼쪽에 넣는다. 표지가 없거나 받지 못한 곡은 그래픽 타일로 그리고 게시는 계속한다.
 *
 * IG_POST_DATE=YYYY-MM-DD  게시일을 지정한다 (기본: 오늘 KST 기준 가장 최근 일요일). 기간은 이 날짜에서 거꾸로 계산한다.
 * IG_ENFORCE_CYCLE=true    게시일이 아니면 아무것도 하지 않는다. 주 1회 cron이 늦어져 날짜를 넘겨도 엉뚱한 날 만들지 않는다.
 * IG_CYCLE_DAYS=7          게시 간격(일).
 * IG_CYCLE_ANCHOR=날짜      게시 간격을 세는 기준일.
 * IG_EDITIONS=TJ,KY        만들 번호 종류 (기본: TJ,KY).
 * IG_OUT_DIR=out/instagram 출력 폴더 (결과는 <폴더>/<게시일>/ 아래에 쌓인다).
 * IG_STORY=false          스토리(9:16) 이미지를 만들지 않는다 (기본: 만든다. 게시 단계가 포스트와 같은 시각에 스토리로 올린다).
 * IG_FROM_MANIFEST=<경로>  DB를 조회하지 않고 manifest.json 내용으로 이미지를 다시 만든다.
 *                          곡 정보를 JSON에서 고친 뒤 재생성할 때 쓴다.
 */
const NUMBER_COLUMN: Record<Edition, 'num_tj' | 'num_ky'> = { TJ: 'num_tj', KY: 'num_ky' };

const parseEditions = (): Edition[] => {
  const requested = (process.env.IG_EDITIONS || 'TJ,KY').split(',').map(value => value.trim());
  return (['TJ', 'KY'] as const).filter(edition => requested.includes(edition));
};

/** songs 조회 결과 한 행. song_images는 songs.id를 PK로 갖는 1:1 관계라 객체(또는 null)로 온다. */
interface SongRow extends Omit<InstaSong, 'cover_path'> {
  song_images: { asset_path: string } | { asset_path: string }[] | null;
}

const toInstaSong = ({ song_images: image, ...song }: SongRow): InstaSong => ({
  ...song,
  // PostgREST가 관계를 1:1로 못 알아보면 배열로 준다. 어느 쪽이든 첫 값을 쓴다.
  cover_path: (Array.isArray(image) ? image[0]?.asset_path : image?.asset_path) ?? null,
});

async function fetchSongs(period: Manifest['period'], edition: Edition): Promise<InstaSong[]> {
  const { data, error } = await getClient()
    .from('songs')
    .select('id, title, artist, title_ko, artist_ko, num_tj, num_ky, song_images(asset_path)')
    .gte('release', period.from)
    .lte('release', period.to)
    .not(NUMBER_COLUMN[edition], 'is', null)
    .order('release', { ascending: true })
    .order('id', { ascending: true });

  if (error) throw error;
  return ((data ?? []) as SongRow[]).map(toInstaSong);
}

/** 공개 버킷이지만 서명·URL 조립 없이 같은 클라이언트로 받는다. 키가 anon이어도 공개 버킷은 읽힌다. */
const downloadCover: CoverDownloader = async path => {
  const { data, error } = await getClient().storage.from(SONG_IMAGE_BUCKET).download(path);
  if (error) throw new Error(error.message);
  return Buffer.from(await data.arrayBuffer());
};

/** 표지를 받아 오고, 못 받은 곡은 경고로 남긴다(Actions 요약에 보이도록 ::warning::). */
async function loadCovers(songs: InstaSong[], label: string) {
  const { covers, missing, failed } = await loadSongCovers(songs, downloadCover);
  console.log(
    `[instagram] ${label} 표지 ${covers.size}/${songs.length}곡 (표지 없음 ${missing}, 받기 실패 ${failed.length})`,
  );
  for (const { songId, path, reason } of failed) {
    console.log(
      `::warning::[instagram] 표지를 받지 못해 타일로 그립니다: ${songId} ${path} (${reason})`,
    );
  }
  return covers;
}

async function renderPost(
  post: Pick<Post, 'kind' | 'total' | 'omittedCount' | 'slides'>,
  edition: Edition,
  period: Manifest['period'],
  files: string[],
  storyFiles: string[] | undefined,
  dir: string,
) {
  const periodLabel = formatPeriodTitle(period.from, period.to);
  const covers = await loadCovers(post.slides.flat(), `${edition} ${post.kind}`);

  for (const [index, songs] of post.slides.entries()) {
    const meta = {
      edition,
      kind: post.kind,
      periodLabel,
      total: post.total,
      omittedCount: post.omittedCount,
      pageIndex: index,
      pageCount: post.slides.length,
      covers,
    };
    writeFileSync(join(dir, files[index]), await renderSlideJpeg(songs, meta));
    // 스토리는 같은 장을 9:16으로 다시 그린다. 표지는 위에서 받은 것을 그대로 쓴다.
    const storyFile = storyFiles?.[index];
    if (storyFile) writeFileSync(join(dir, storyFile), await renderStoryJpeg(songs, meta));
  }
}

async function generate(postDate: string, outDir: string) {
  const cycleDays = Number(process.env.IG_CYCLE_DAYS) || DEFAULT_CYCLE_DAYS;
  const anchor = process.env.IG_CYCLE_ANCHOR || DEFAULT_CYCLE_ANCHOR;

  if (process.env.IG_ENFORCE_CYCLE === 'true' && !isPostingDay(postDate, anchor, cycleDays)) {
    console.log(
      `[instagram] ${postDate}은 게시일이 아니어서 건너뜁니다. (${cycleDays}일 간격, 기준 ${anchor})`,
    );
    return;
  }

  const period = getPeriod(postDate, cycleDays);
  const editions = parseEditions();
  const withStory = process.env.IG_STORY !== 'false';
  const dir = join(outDir, postDate);
  const posts: ManifestPost[] = [];
  const emptyEditions: Edition[] = [];

  console.log(`[instagram] 게시일 ${postDate} / 신곡 기간 ${period.from} ~ ${period.to}`);

  for (const edition of editions) {
    const built = buildRecentSongPosts(await fetchSongs(period, edition));

    if (built.length === 0) {
      emptyEditions.push(edition);
      console.log(`[instagram] ${edition} 신곡이 없어 건너뜁니다.`);
      continue;
    }

    mkdirSync(dir, { recursive: true });
    for (const post of built) {
      const files = post.slides.map((_, i) => `${edition}-${post.kind}-${i + 1}.jpg`);
      const storyFiles = withStory ? files.map(toStoryFileName) : undefined;
      await renderPost(post, edition, period, files, storyFiles, dir);
      posts.push({
        edition,
        kind: post.kind,
        total: post.total,
        omittedCount: post.omittedCount,
        slides: post.slides,
        files,
        ...(storyFiles ? { storyFiles } : {}),
      });
      console.log(
        `[instagram] ${edition} ${post.kind} ${post.total}곡 → ${files.length}장 (생략 ${post.omittedCount}곡)`,
      );
    }
  }

  if (posts.length === 0) {
    console.log('[instagram] 만들 이미지가 없습니다.');
    return;
  }

  const manifest: Manifest = {
    postDate,
    period,
    generatedAt: new Date().toISOString(),
    query: { editions },
    emptyEditions,
    posts,
  };
  writeFileSync(join(dir, manifestFileName), JSON.stringify(manifest, null, 2) + '\n');
  console.log(`[instagram] 데이터 기록: ${join(dir, manifestFileName)}`);
}

/** 곡 정보를 고친 매니페스트로 같은 파일명의 이미지를 덮어써서 다시 만든다. */
async function regenerate(manifestPath: string) {
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf-8')) as Manifest;
  const dir = dirname(manifestPath);

  for (const post of manifest.posts) {
    await renderPost(post, post.edition, manifest.period, post.files, post.storyFiles, dir);
    console.log(`[instagram] 재생성 ${post.edition} ${post.kind} ${post.files.length}장`);
  }

  manifest.regeneratedAt = new Date().toISOString();
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
}

async function main() {
  if (process.env.IG_FROM_MANIFEST) {
    await regenerate(process.env.IG_FROM_MANIFEST);
    return;
  }
  await generate(resolvePostDate(), process.env.IG_OUT_DIR || 'out/instagram');
}

main().catch(error => {
  console.error('[instagram] 이미지 생성 실패:', error);
  process.exit(1);
});
