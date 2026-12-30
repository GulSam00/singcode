-- 보이지 않는 문자가 섞인 곡 규모 확인 (이슈 20261217-2353-ky-ai-match-false-positive, 1단계)
--
-- 왜 보는가
--   TJ 제목·가수에 U+200B(폭 없는 공백)·U+FE0F(이체자 선택자) 같은 보이지 않는 문자가 붙은 곡이 있다.
--   금영 번호 배치(pnpm ky-youtube)는 이제 검색·AI 비교 전에 이 문자를 지운다(utils/normalizeInvisible.ts).
--   예전 코드로 실패해 invalid_ky_songs에 들어간 곡 중
--     - 생성 90일 이내 곡은 재시도 정책(7일 간격, 최대 5회)에 따라 알아서 다시 돈다.
--     - 90일이 지난 곡은 다시 돌지 않는다. 규모를 보고 아래 정리 문을 쓸지 정한다.
--
-- 대상 문자: U+200B~U+200D, U+2060, U+FEFF, U+FE00~U+FE0F, U+00AD (normalizeInvisible.ts와 같다)
--
-- 1~4번은 조회만 한다. 맨 아래 정리 문은 주석 처리돼 있다 — 실행 전 사용자 확인.

-- ============================================================================
-- 1. 보이지 않는 문자가 섞인 곡 수 (제목/가수별)
-- ============================================================================

select
  count(*) as affected_songs,
  count(*) filter (where title ~ '[\u200B-\u200D\u2060\uFEFF\uFE00-\uFE0F\u00AD]') as in_title,
  count(*) filter (where artist ~ '[\u200B-\u200D\u2060\uFEFF\uFE00-\uFE0F\u00AD]') as in_artist,
  count(*) filter (where num_ky is null) as num_ky_null
from public.songs
where title ~ '[\u200B-\u200D\u2060\uFEFF\uFE00-\uFE0F\u00AD]'
   or artist ~ '[\u200B-\u200D\u2060\uFEFF\uFE00-\uFE0F\u00AD]';

-- ============================================================================
-- 2. 그중 num_ky가 빈 곡이 실패 목록(invalid_ky_songs)에 있는지 — 생성 90일 기준으로 나눔
-- ============================================================================

-- recent(90일 이내): 재시도 정책으로 다시 돈다 (try_count 5 미만일 때)
-- old(90일 초과):    다시 돌지 않는다 → 아래 정리 문 대상
select
  case when s.created_at >= now() - interval '90 days' then 'recent_90d' else 'older' end as age,
  count(*) as num_ky_null,
  count(i.id) as in_invalid_ky_songs,
  count(*) filter (where i.id is null) as not_tried_yet,
  count(i.id) filter (where i.try_count >= 5) as max_tries_reached
from public.songs s
left join public.invalid_ky_songs i on i.id = s.id
where s.num_ky is null
  and (s.title ~ '[\u200B-\u200D\u2060\uFEFF\uFE00-\uFE0F\u00AD]'
    or s.artist ~ '[\u200B-\u200D\u2060\uFEFF\uFE00-\uFE0F\u00AD]')
group by 1
order by 1;

-- ============================================================================
-- 3. 어떤 문자가 몇 곡에 있는지
-- ============================================================================

select ch, count(*) as songs
from (
  select s.id, '200B' as ch from public.songs s where s.title || s.artist ~ '\u200B'
  union all select s.id, '200C' from public.songs s where s.title || s.artist ~ '\u200C'
  union all select s.id, '200D' from public.songs s where s.title || s.artist ~ '\u200D'
  union all select s.id, '2060' from public.songs s where s.title || s.artist ~ '\u2060'
  union all select s.id, 'FEFF' from public.songs s where s.title || s.artist ~ '\uFEFF'
  union all select s.id, 'FE00-FE0E' from public.songs s where s.title || s.artist ~ '[\uFE00-\uFE0E]'
  union all select s.id, 'FE0F' from public.songs s where s.title || s.artist ~ '\uFE0F'
  union all select s.id, '00AD' from public.songs s where s.title || s.artist ~ '\u00AD'
) t
group by ch
order by songs desc;

-- ============================================================================
-- 4. 표본 20곡 (보이지 않는 문자 자리를 [*]로 드러내 보여 줌)
-- ============================================================================

select
  s.id,
  s.created_at::date as created,
  s.num_ky,
  i.try_count,
  regexp_replace(s.title, '([\u200B-\u200D\u2060\uFEFF\uFE00-\uFE0F\u00AD])', '[*]', 'g') as title_marked,
  regexp_replace(s.artist, '([\u200B-\u200D\u2060\uFEFF\uFE00-\uFE0F\u00AD])', '[*]', 'g') as artist_marked
from public.songs s
left join public.invalid_ky_songs i on i.id = s.id
where s.title ~ '[\u200B-\u200D\u2060\uFEFF\uFE00-\uFE0F\u00AD]'
   or s.artist ~ '[\u200B-\u200D\u2060\uFEFF\uFE00-\uFE0F\u00AD]'
order by s.created_at desc
limit 20;

-- ============================================================================
-- (선택) 정리 — 실행 전 사용자 확인
-- ============================================================================

-- 90일이 지나 다시 돌지 않는 곡을 실패 목록에서 지워, 수집 배치의 "첫 시도" 대상으로 되돌린다.
-- - 새 코드(보이지 않는 문자 제거)가 develop에 머지·배포된 뒤에 실행할 것. 먼저 지우면 예전 코드로 다시 실패한다.
-- - 2번 결과의 older.in_invalid_ky_songs가 지워질 행 수다. 수집 배치는 하루 500곡(KY_CRAWL_LIMIT)이고
--   최신 곡부터 고르므로, 오래된 곡은 그날 신곡을 처리하고 남는 자리에서 돈다.
-- - 다시 실패하면 invalid_ky_songs에 새로 들어가지만 90일이 지난 곡이라 그 뒤로는 재시도하지 않는다.
--
-- delete from public.invalid_ky_songs i
-- using public.songs s
-- where i.id = s.id
--   and s.num_ky is null
--   and s.created_at < now() - interval '90 days'
--   and (s.title ~ '[\u200B-\u200D\u2060\uFEFF\uFE00-\uFE0F\u00AD]'
--     or s.artist ~ '[\u200B-\u200D\u2060\uFEFF\uFE00-\uFE0F\u00AD]');
