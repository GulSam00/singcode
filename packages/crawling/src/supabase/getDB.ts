import { VoteRow, getCurrentMonthFirstDayKST } from '@repo/constants';

import type { ChartDbSong } from '@/instagram/chartPosts';
import {
  ArtistBackfillSongRow,
  ArtistImageTarget,
  JpopTranslationTarget,
  KyCrawlTarget,
  KyVerifyTarget,
} from '@/types';

import { getClient } from './getClient';

export interface KyCrawlTargetOptions {
  limit: number;
  recentDays: number;
  retryDays: number;
  maxTries: number;
}

/**
 * 금영 번호 수집 대상. 고르는 규칙은 DB 함수 `get_ky_crawl_targets`(apps/web/ky-invalid-retry.sql)에 있다.
 * num_ky가 비어 있고, 실패 목록에 없거나(첫 시도) 최근 곡이면서 재시도 간격·횟수 조건을 만족하는 곡을 최신순으로.
 * 예전처럼 songs와 invalid_ky_songs를 통째로 받아 메모리에서 거르면 PostgREST 1,000행 제한에 잘린다.
 */
export async function getKyCrawlTargetsDB(options: KyCrawlTargetOptions): Promise<KyCrawlTarget[]> {
  const supabase = getClient();

  const { data, error } = await supabase.rpc('get_ky_crawl_targets', {
    p_limit: options.limit,
    p_recent_days: options.recentDays,
    p_retry_days: options.retryDays,
    p_max_tries: options.maxTries,
  });

  if (error) throw error;

  // 생성된 DB 타입이 없어 rpc 결과는 any다. 반환 열은 SQL 함수의 returns table과 맞춘다.
  return (data ?? []) as KyCrawlTarget[];
}

/** 금영 번호 검증 대상. num_ky가 있고 verify_ky_songs에 없는 곡 (`get_ky_verify_targets`). */
export async function getKyVerifyTargetsDB(limit: number): Promise<KyVerifyTarget[]> {
  const supabase = getClient();

  const { data, error } = await supabase.rpc('get_ky_verify_targets', { p_limit: limit });

  if (error) throw error;

  return (data ?? []) as KyVerifyTarget[];
}

// num_tj 기준 매칭을 위해 전체 곡을 num_tj 포함하여 조회
export async function getSongsAllWithTjDB(max: number = 100000) {
  const supabase = getClient();

  const { data, error } = await supabase
    .from('songs')
    .select('id, title, artist, num_tj, num_ky, badges')
    .order('created_at', { ascending: false })
    .limit(max);

  if (error) throw error;

  return data;
}

// PostgREST의 match(정규식) 연산자에 그대로 넘기는 CJK 범위 — 가나와 한자.
// 예전에는 song_tags.tag_id=101(일본어 태그)로 J-POP을 골랐지만 태그 기능을 걷어내면서
// 그 조인이 사라져, 문자 범위로 후보를 좁히는 방식으로 바꿨다.
const CJK_PATTERN = '[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9faf]';
const CJK_FILTER = `title.match.${CJK_PATTERN},artist.match.${CJK_PATTERN}`;

// PostgREST 한 번에 받아오는 행 수. 후보가 수천 건이라 페이지로 끊어 받는다.
const CJK_PAGE_SIZE = 1000;

/**
 * 아직 번역되지 않은(title_ko가 비어 있는) 곡 중 제목이나 아티스트에 가나·한자가 있는 곡.
 *
 * 한자까지 포함하는 범위라 중국어 곡도 함께 딸려 온다. 실제 일본어 판별은 호출부
 * (translationJpn)가 가나 여부와 기존 번역 이력으로 한 번 더 하므로 여기서는 넓게 가져온다.
 */
export async function getJpopCandidateSongsDB(): Promise<JpopTranslationTarget[]> {
  const supabase = getClient();
  const rows: JpopTranslationTarget[] = [];

  for (let from = 0; ; from += CJK_PAGE_SIZE) {
    const { data, error } = await supabase
      .from('songs')
      .select('id, title, artist, title_ko, artist_ko')
      .is('title_ko', null)
      .or(CJK_FILTER)
      .range(from, from + CJK_PAGE_SIZE - 1);

    if (error) throw error;

    rows.push(...(data as JpopTranslationTarget[]));
    if (data.length < CJK_PAGE_SIZE) break;
  }

  return rows;
}

/**
 * 이미 번역된 곡에서 artist → artist_ko 맵을 만든다. 아티스트당 먼저 만난 값을 쓴다.
 *
 * 같은 아티스트 표기를 매번 새로 번역하지 않으려는 게 1차 목적이고, 동시에
 * "이 아티스트는 일본 아티스트"라는 판별 근거로도 쓴다 — 태그가 하던 역할을 대신한다.
 * 米津玄師처럼 가나가 하나도 없는 이름은 이 맵에 걸려야 번역 대상으로 잡힌다.
 */
export async function getArtistKoMapDB(): Promise<Map<string, string>> {
  const supabase = getClient();
  const map = new Map<string, string>();

  for (let from = 0; ; from += CJK_PAGE_SIZE) {
    const { data, error } = await supabase
      .from('songs')
      .select('artist, artist_ko')
      .not('artist_ko', 'is', null)
      .or(CJK_FILTER)
      .range(from, from + CJK_PAGE_SIZE - 1);

    if (error) throw error;

    for (const row of data) {
      if (!row.artist || !row.artist_ko) continue;
      if (!map.has(row.artist)) map.set(row.artist, row.artist_ko);
    }

    if (data.length < CJK_PAGE_SIZE) break;
  }

  return map;
}

// 아티스트 백필용 조회. sinceIso가 있으면 그 시각 이후 등록되었거나 수정된 곡만
// (월간 증분 갱신 — updated_at도 봐야 기존 곡의 artist 오타 수정 같은 걸 놓치지 않는다),
// 없으면 전체 곡을 대상으로 한다(최초 백필).
export async function getSongsForArtistBackfillDB(
  sinceIso?: string,
): Promise<ArtistBackfillSongRow[]> {
  const supabase = getClient();

  let query = supabase.from('songs').select('artist, artist_ko').limit(200000);

  if (sinceIso) {
    // sinceIso는 서버가 계산한 값이라 사용자 입력이 섞이지 않는다 — or() 필터 문자열 조립이 안전하다.
    query = query.or(`created_at.gte.${sinceIso},updated_at.gte.${sinceIso}`);
  }

  const { data, error } = await query;

  if (error) throw error;

  return data as ArtistBackfillSongRow[];
}

// 뱃지를 아직 수집하지 않은 곡을 청크 단위로 조회한다.
// badges가 null이면 미수집, 빈 배열이면 "수집했으나 뱃지가 없는 곡"이라 둘을 구분해야 한다.
// 이 조건 자체가 재개 지점 역할을 하므로 별도 체크포인트 파일이 필요 없다.
export async function getSongsBadgeNullDB(limit: number = 1000, afterNumTj?: string) {
  const supabase = getClient();

  // 조회에 실패한 곡은 badges가 null로 남아 다음 청크에 다시 딸려 나온다.
  // 실패가 많으면 정렬 앞자리를 실패한 곡이 계속 차지해 그 뒤로 진행하지 못하므로,
  // afterNumTj 커서로 이미 시도한 구간을 건너뛴다.
  let query = supabase
    .from('songs')
    .select('id, title, artist, num_tj')
    .is('badges', null)
    .not('num_tj', 'is', null)
    .order('num_tj', { ascending: true })
    .limit(limit);

  if (afterNumTj !== undefined) query = query.gt('num_tj', afterNumTj);

  const { data, error } = await query;

  if (error) throw error;

  return data;
}

/**
 * 사진이 아직 비어 있는 아티스트를 이름순으로 가져온다.
 * 이름순인 이유는 여러 번 나눠 돌려도 매번 같은 자리에서 이어지게 하기 위함이다.
 */
export async function getArtistsWithoutImageDB(limit: number): Promise<ArtistImageTarget[]> {
  const supabase = getClient();

  const { data, error } = await supabase
    .from('artists')
    .select('name, name_ko')
    .is('image_url', null)
    .order('name', { ascending: true })
    .limit(limit);

  if (error) throw error;

  return data as ArtistImageTarget[];
}

/**
 * 이름을 콕 집어 가져온다. 사진 백필을 특정 아티스트로 시험해 볼 때 쓴다.
 * 이름순 조회는 한 글자 이름("건", "결"…)부터 걸려서 표본으로 삼기에 나쁘다.
 */
export async function getArtistsByNamesDB(names: string[]): Promise<ArtistImageTarget[]> {
  const supabase = getClient();

  const { data, error } = await supabase
    .from('artists')
    .select('name, name_ko')
    .in('name', names)
    .is('image_url', null);

  if (error) throw error;

  return data as ArtistImageTarget[];
}

/**
 * 가장 최근에 확정된 달의 상위 N명 이름을 가져온다.
 * 사진이 실제로 쓰이는 자리가 시상대(1~3위)뿐이라, 월간 확정 직후 그 이름만 채우면 된다.
 */
export async function getLatestPodiumArtistNamesDB(topN: number): Promise<string[]> {
  const supabase = getClient();

  const { data: latest, error: latestError } = await supabase
    .from('monthly_artist_rankings')
    .select('vote_month')
    .order('vote_month', { ascending: false })
    .limit(1);

  if (latestError) throw latestError;

  const month = latest?.[0]?.vote_month as string | undefined;
  if (!month) return [];

  const { data, error } = await supabase
    .from('monthly_artist_rankings')
    .select('artist')
    .eq('vote_month', month)
    .lte('rank', topN)
    .order('rank', { ascending: true });

  if (error) throw error;

  return (data ?? []).map(row => row.artist as string);
}

/** 그달 투표 전체. 집계는 rankTopArtists(@repo/constants)가 한다. */
export async function getArtistVotesByMonthDB(month: string): Promise<VoteRow[]> {
  const supabase = getClient();

  const { data, error } = await supabase
    .from('artist_votes')
    .select('user_id, artist, amount, created_at')
    .eq('vote_month', month)
    .returns<VoteRow[]>();

  if (error) throw error;

  return data ?? [];
}

/**
 * TJ 번호로 곡을 찾는다(인스타 인기곡 이미지용). 차트 API에 없는 한국어 표기와 금영 번호를 붙이는 데 쓴다.
 * 한 번에 장르 하나의 10곡만 물으므로 PostgREST 행 제한에 걸리지 않는다.
 */
export async function getSongsByNumTjDB(numTjs: readonly string[]): Promise<ChartDbSong[]> {
  if (numTjs.length === 0) return [];

  const { data, error } = await getClient()
    .from('songs')
    .select('id, title, artist, title_ko, artist_ko, num_tj, num_ky')
    .in('num_tj', [...numTjs]);

  if (error) throw error;
  return (data ?? []) as ChartDbSong[];
}

/** 이 금영 번호들을 이미 가진 곡. 번호 중복(songs_num_ky_key) 저장 실패를 미리 피하고, 어느 곡이 가졌는지 보여 주려고 쓴다. */
export async function getSongsByNumKyDB(
  numKys: readonly string[],
): Promise<Pick<ChartDbSong, 'id' | 'title' | 'artist' | 'num_tj' | 'num_ky'>[]> {
  if (numKys.length === 0) return [];

  const { data, error } = await getClient()
    .from('songs')
    .select('id, title, artist, num_tj, num_ky')
    .in('num_ky', [...numKys]);

  if (error) throw error;
  return (data ?? []) as Pick<ChartDbSong, 'id' | 'title' | 'artist' | 'num_tj' | 'num_ky'>[];
}

/** PostgREST가 한 번에 주는 최대 행 수. 이보다 크게 limit을 줘도 잘린다. */
const SONGS_PAGE_SIZE = 1000;

/**
 * 금영 번호 전체 점검용으로 songs 전부를 받는다(2026-12 기준 약 8만 곡 → 80번 요청).
 * id 순서로 range를 넘긴다. 한 페이지라도 실패하면 예외 — 일부만 보고 점검하면 결과가 틀린다.
 */
export async function getAllSongsForKyAuditDB(): Promise<
  Pick<ChartDbSong, 'id' | 'title' | 'artist' | 'num_ky'>[]
> {
  const supabase = getClient();
  const rows: Pick<ChartDbSong, 'id' | 'title' | 'artist' | 'num_ky'>[] = [];

  for (let from = 0; ; from += SONGS_PAGE_SIZE) {
    const { data, error } = await supabase
      .from('songs')
      .select('id, title, artist, num_ky')
      .order('id', { ascending: true })
      .range(from, from + SONGS_PAGE_SIZE - 1);

    if (error) throw error;
    const page = (data ?? []) as Pick<ChartDbSong, 'id' | 'title' | 'artist' | 'num_ky'>[];
    rows.push(...page);
    if (page.length < SONGS_PAGE_SIZE) break;
  }
  return rows;
}

/** in() 필터는 쿼리스트링에 실리므로 값을 이만큼씩 나눠 보낸다. */
const IN_FILTER_CHUNK = 100;

/**
 * 곡 id로 지금의 금영 번호를 받는다(ky-fix가 고치기 직전에 다시 확인하는 용도).
 * 한 묶음이라도 실패하면 예외 — 지금 값을 모르는 곡은 고치지 않는다.
 */
export async function getSongsKyByIdsDB(
  ids: readonly string[],
): Promise<Pick<ChartDbSong, 'id' | 'title' | 'artist' | 'num_ky'>[]> {
  const supabase = getClient();
  const rows: Pick<ChartDbSong, 'id' | 'title' | 'artist' | 'num_ky'>[] = [];

  for (let i = 0; i < ids.length; i += IN_FILTER_CHUNK) {
    const { data, error } = await supabase
      .from('songs')
      .select('id, title, artist, num_ky')
      .in('id', ids.slice(i, i + IN_FILTER_CHUNK));

    if (error) throw error;
    rows.push(...((data ?? []) as Pick<ChartDbSong, 'id' | 'title' | 'artist' | 'num_ky'>[]));
  }
  return rows;
}

/** getSongsByNumKyDB를 100개씩 나눠 부른다. 번호가 많아도 URL 길이 제한에 걸리지 않는다. */
export async function getSongsByNumKyChunkedDB(numKys: readonly string[]) {
  const rows: Awaited<ReturnType<typeof getSongsByNumKyDB>> = [];
  for (let i = 0; i < numKys.length; i += IN_FILTER_CHUNK) {
    rows.push(...(await getSongsByNumKyDB(numKys.slice(i, i + IN_FILTER_CHUNK))));
  }
  return rows;
}

/**
 * 진행 중인 달의 실시간 상위 N명 이름(artist_vote_live_snapshots, artist-vote-live.sql).
 * 투표 화면의 사진 타일이 이 사람들의 사진을 쓴다. 표가 바뀔 때마다 DB 트리거가 갱신하는 표라,
 * 하루 한 번 이 이름들만 채우면 새로 순위에 든 아티스트도 다음 날에는 사진이 붙는다.
 * 표가 아직 없거나(이달 첫 표 전) 표 자체가 없는 환경(SQL 미실행)이면 빈 배열이다.
 */
export async function getLiveTopArtistNamesDB(topN: number): Promise<string[]> {
  const supabase = getClient();

  const { data, error } = await supabase
    .from('artist_vote_live_snapshots')
    .select('items')
    .eq('vote_month', getCurrentMonthFirstDayKST())
    .maybeSingle<{ items: { artist: string }[] }>();

  if (error) throw error;

  return (data?.items ?? []).slice(0, topN).map(item => item.artist);
}

export interface ArtistOfMonthRow {
  artist: string;
  artistKo: string | null;
  imageUrl: string | null;
  /** 이 달까지(포함) 1위를 한 달 수 */
  wins: number;
}

/**
 * 확정된 그달 1위(monthly_artist_rankings rank 1)와 표시용 정보. 인스타 이달의 아티스트 게시물이 쓴다.
 * 확정 전이거나 그달 투표가 없으면 null이다.
 * 우승 횟수는 웹 결과 화면(getArtistWins)과 같이 그달까지만 센다 — 지난 달을 다시 만들 때 그 뒤 우승이 섞이지 않게.
 */
export async function getArtistOfMonthDB(month: string): Promise<ArtistOfMonthRow | null> {
  const supabase = getClient();

  const { data: winner, error } = await supabase
    .from('monthly_artist_rankings')
    .select('artist')
    .eq('vote_month', month)
    .eq('rank', 1)
    .maybeSingle<{ artist: string }>();
  if (error) throw error;
  if (!winner) return null;

  const [{ data: artist, error: artistError }, { count, error: winsError }] = await Promise.all([
    supabase
      .from('artists')
      .select('name_ko, image_url')
      .eq('name', winner.artist)
      .maybeSingle<{ name_ko: string | null; image_url: string | null }>(),
    supabase
      .from('monthly_artist_rankings')
      .select('vote_month', { count: 'exact', head: true })
      .eq('rank', 1)
      .eq('artist', winner.artist)
      .lte('vote_month', month),
  ]);
  if (artistError) throw artistError;
  if (winsError) throw winsError;

  return {
    artist: winner.artist,
    artistKo: artist?.name_ko ?? null,
    imageUrl: artist?.image_url ?? null,
    // 방금 읽은 1위 행이 있으니 최소 1이다. count가 비면(head 요청 실패 없이 null) 1로 본다.
    wins: Math.max(count ?? 0, 1),
  };
}
