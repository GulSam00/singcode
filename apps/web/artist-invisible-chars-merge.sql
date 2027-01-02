-- 보이지 않는 문자가 붙은 아티스트 행 합치기 ("요아소비가 두 명" 문제)
--
-- 증상
--   투표 화면 검색·실시간 현황에 YOASOBI가 두 번 나온다. 두 번째는 이름 앞에 U+200B(폭 없는 공백)가
--   붙은 '\u200BYOASOBI'다. 눈으로는 같지만 artists.name(unique 키)이 달라 다른 아티스트로 취급되고,
--   투표도 두 행으로 갈라진다(2027-01-01 운영: YOASOBI 20P / \u200BYOASOBI 10P, 사진은 앞쪽만).
--
-- 원인
--   TJ 원문 songs.artist에 U+200B가 섞여 있는 곡이 있다. 아티스트 백필(pnpm backfill-artists)은
--   extractPrimaryArtist()로 이름을 고르는데, 그 안의 trim()이 U+200B를 지우지 않았다
--   (JS trim·Postgres btrim 모두 이 문자를 공백으로 보지 않는다). 코드는 같은 PR에서 고쳤다
--   (@repo/constants stripInvisibleChars). 이 파일은 이미 들어간 행을 정리한다.
--
-- 대상 문자: U+200B~U+200D, U+2060, U+FEFF, U+FE00~U+FE0F, U+00AD
--   (packages/constants/src/invisibleChars.ts와 같다 — 바꾸면 함께 바꾼다)
--
-- 순서
--   1) 조회만 하는 1~3번을 먼저 돌려 규모와 충돌을 본다.
--   2) 4번(트랜잭션)을 실행한다. 중간에 예외가 나면 전부 롤백되고 아무것도 바뀌지 않는다.
--   3) 5번으로 남은 행이 0인지 확인한다.
--   코드 수정이 develop에 머지된 뒤에 돌리는 게 안전하다. 머지 전에 증분 백필이 돌면
--   같은 곡에서 보이지 않는 문자가 붙은 이름이 다시 생길 수 있다.
--
-- Supabase SQL Editor에서 실행한다. 이 파일은 자동으로 실행되지 않는다.

-- ============================================================================
-- 1. 보이지 않는 문자가 붙은 아티스트와 합쳐질 이름 (조회만)
--    clean_exists = true  → 기존 행으로 합친다 (YOASOBI처럼 중복)
--    clean_exists = false → 이름만 고친 새 행으로 옮긴다
-- ============================================================================

with dirty as (
  select a.name,
         regexp_replace(
           regexp_replace(a.name, '[\u200B-\u200D\u2060\uFEFF\uFE00-\uFE0F\u00AD]', '', 'g'),
           '^\s+|\s+$', '', 'g'
         ) as clean_name,
         a.name_ko,
         a.image_url
  from public.artists a
  where a.name ~ '[\u200B-\u200D\u2060\uFEFF\uFE00-\uFE0F\u00AD]'
)
select d.name as dirty_name,
       encode(convert_to(d.name, 'UTF8'), 'hex') as dirty_hex,
       d.clean_name,
       exists (select 1 from public.artists c where c.name = d.clean_name) as clean_exists,
       d.name_ko,
       d.image_url is not null as has_image,
       (select count(*) from public.artist_votes v where v.artist = d.name) as vote_rows,
       (select coalesce(sum(v.amount), 0) from public.artist_votes v where v.artist = d.name) as vote_points,
       (select count(*) from public.monthly_artist_rankings r where r.artist = d.name) as ranking_rows
from dirty d
order by vote_points desc, d.name;

-- ============================================================================
-- 2. 확정 순위에서 충돌하는 달 (조회만)
--    같은 달 확정 순위에 더러운 이름과 깨끗한 이름이 둘 다 있으면 순위를 다시 매겨야 해서
--    4번이 일부러 멈춘다. 0행이어야 4번이 끝까지 돈다.
-- ============================================================================

select r.vote_month, r.rank, r.artist as dirty_name, c.rank as clean_rank, c.artist as clean_name
from public.monthly_artist_rankings r
join public.monthly_artist_rankings c
  on c.vote_month = r.vote_month
 and c.artist = regexp_replace(
       regexp_replace(r.artist, '[\u200B-\u200D\u2060\uFEFF\uFE00-\uFE0F\u00AD]', '', 'g'),
       '^\s+|\s+$', '', 'g'
     )
where r.artist ~ '[\u200B-\u200D\u2060\uFEFF\uFE00-\uFE0F\u00AD]';

-- ============================================================================
-- 3. 이름이 같은 사람이 같은 달 두 행에 건 투표 (조회만) — 4번에서 한 행으로 합산된다
-- ============================================================================

select v.user_id, v.vote_month, v.artist as dirty_name, v.amount as dirty_amount,
       c.amount as clean_amount, v.amount + c.amount as merged_amount
from public.artist_votes v
join public.artist_votes c
  on c.user_id = v.user_id
 and c.vote_month = v.vote_month
 and c.artist = regexp_replace(
       regexp_replace(v.artist, '[\u200B-\u200D\u2060\uFEFF\uFE00-\uFE0F\u00AD]', '', 'g'),
       '^\s+|\s+$', '', 'g'
     )
where v.artist ~ '[\u200B-\u200D\u2060\uFEFF\uFE00-\uFE0F\u00AD]';

-- ============================================================================
-- 4. 정리 (트랜잭션) — 여기부터 끝까지 한 번에 실행한다
-- ============================================================================

begin;

-- 4-0. 더러운 이름 → 깨끗한 이름 대응표. 두 더러운 이름이 같은 깨끗한 이름으로 접힐 수도 있다.
create temp table artist_name_fix on commit drop as
select a.name as dirty_name,
       regexp_replace(
         regexp_replace(a.name, '[\u200B-\u200D\u2060\uFEFF\uFE00-\uFE0F\u00AD]', '', 'g'),
         '^\s+|\s+$', '', 'g'
       ) as clean_name,
       a.name_ko,
       a.image_url
from public.artists a
where a.name ~ '[\u200B-\u200D\u2060\uFEFF\uFE00-\uFE0F\u00AD]';

do $$
begin
  if exists (select 1 from artist_name_fix where clean_name = '') then
    raise exception '보이지 않는 문자만으로 된 이름이 있습니다. 1번 조회로 확인하고 따로 처리하세요.';
  end if;
end $$;

-- 4-1. 깨끗한 이름의 행이 없으면 만든다. 표기·사진은 더러운 행 것을 가져온다.
insert into public.artists (name, name_ko, image_url)
select distinct on (clean_name) clean_name, name_ko, image_url
from artist_name_fix
order by clean_name, (image_url is null), (name_ko is null)
on conflict (name) do nothing;

-- 4-2. 깨끗한 행에 비어 있는 표기·사진만 채운다. 이미 있는 값은 덮지 않는다(YOASOBI 사진 유지).
update public.artists c
set name_ko = coalesce(c.name_ko, f.name_ko),
    image_url = coalesce(c.image_url, f.image_url),
    updated_at = now()
from (
  select distinct on (clean_name) clean_name, name_ko, image_url
  from artist_name_fix
  order by clean_name, (image_url is null), (name_ko is null)
) f
where c.name = f.clean_name
  and ((c.name_ko is null and f.name_ko is not null) or (c.image_url is null and f.image_url is not null));

-- 4-3. 투표 합치기. 같은 사람·같은 달에 두 행이 있으면 금액을 더한다.
--      이미 차감된 포인트의 합과 같으므로 포인트를 새로 움직이지 않는다.
insert into public.artist_votes (user_id, artist, vote_month, amount, created_at, updated_at)
select v.user_id, f.clean_name, v.vote_month, sum(v.amount), min(v.created_at), now()
from public.artist_votes v
join artist_name_fix f on f.dirty_name = v.artist
group by v.user_id, f.clean_name, v.vote_month
on conflict (user_id, artist, vote_month)
do update set amount = public.artist_votes.amount + excluded.amount,
              updated_at = excluded.updated_at;

delete from public.artist_votes v
using artist_name_fix f
where v.artist = f.dirty_name;

-- 4-4. 확정 순위. 같은 달에 깨끗한 이름이 없을 때만 이름을 바꾼다. 충돌(2번 조회)이 있으면 멈춘다.
update public.monthly_artist_rankings r
set artist = f.clean_name
from artist_name_fix f
where r.artist = f.dirty_name
  and not exists (
    select 1 from public.monthly_artist_rankings c
    where c.vote_month = r.vote_month and c.artist = f.clean_name
  );

do $$
begin
  if exists (
    select 1 from public.monthly_artist_rankings r
    join artist_name_fix f on f.dirty_name = r.artist
  ) then
    raise exception '같은 달 확정 순위에 두 이름이 모두 있습니다(2번 조회). 전부 롤백합니다 — 그달 순위를 다시 매긴 뒤 실행하세요.';
  end if;
end $$;

-- 4-5. 포인트 기록의 투표 설명 문구도 깨끗한 이름으로 맞춘다.
--      point-integrity.sql 3-2 감사 쿼리가 이 문구에서 아티스트 이름을 읽어 artist_votes와 맞춰 본다.
--      이름만 고치면 합친 투표와 기록이 어긋나 감사에 잡힌다. 금액은 건드리지 않는다.
update public.point_logs
set description = regexp_replace(description, '[\u200B-\u200D\u2060\uFEFF\uFE00-\uFE0F\u00AD]', '', 'g')
where description like '아티스트 투표%'
  and description ~ '[\u200B-\u200D\u2060\uFEFF\uFE00-\uFE0F\u00AD]';

-- 4-6. 더러운 행 삭제. 남은 참조가 있으면 FK 오류로 전부 롤백된다.
delete from public.artists a
using artist_name_fix f
where a.name = f.dirty_name;

commit;

-- 실시간 현황 스냅샷(artist_vote_live_snapshots)은 4-3의 insert/delete가 트리거를 불러 다시 계산된다.
-- 공개 마감(그달 마지막 7일) 뒤에 실행하면 트리거가 갱신하지 않으니, 그때는 아래를 한 번 돌린다:
--   select public.refresh_artist_vote_live(date_trunc('month', now() at time zone 'Asia/Seoul')::date);

-- ============================================================================
-- 5. 확인 (조회만) — 모두 0이어야 한다
-- ============================================================================

select
  (select count(*) from public.artists where name ~ '[\u200B-\u200D\u2060\uFEFF\uFE00-\uFE0F\u00AD]') as dirty_artists,
  (select count(*) from public.artist_votes where artist ~ '[\u200B-\u200D\u2060\uFEFF\uFE00-\uFE0F\u00AD]') as dirty_votes,
  (select count(*) from public.monthly_artist_rankings where artist ~ '[\u200B-\u200D\u2060\uFEFF\uFE00-\uFE0F\u00AD]') as dirty_rankings;
