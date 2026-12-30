-- 금영 번호 수집 재시도 + 대상 선정을 DB로 옮기기 (이슈 20261217-2141-ky-number-safety)
--
-- 왜 필요한가
--   - 수집 배치(pnpm ky-youtube)와 검증 배치(pnpm ky-verify)는 songs·invalid_ky_songs·verify_ky_songs를
--     통째로 받아 메모리에서 걸렀다. PostgREST는 한 번에 1,000행까지만 돌려주므로 4만 행짜리
--     실패·검증 목록이 잘려, 이미 실패한 곡을 매일 다시 검색하고 이미 검증한 곡을 매주 다시 검증했다.
--   - 실패 목록에 한 번 들어간 곡은 다시 시도하지 않았다. 금영이 TJ보다 늦게 등록하는 신곡도
--     당일 밤 한 번 실패하면 영구 실패로 남았다.
--
-- 이 파일이 하는 일
--   1) invalid_ky_songs에 last_tried_at·try_count 추가 — 재시도 간격·횟수를 기록한다.
--   2) get_ky_crawl_targets() — 수집 대상(첫 시도 + 재시도 조건을 만족하는 최근 곡)을 DB에서 고른다.
--   3) get_ky_verify_targets() — 검증 대상(번호 있음 + 검증 목록에 없음)을 DB에서 고른다.
--   4) 실행 권한은 service_role(배치가 쓰는 키)에만 준다.
--
-- 실행 순서 (중요)
--   이 파일을 운영 DB에 먼저 실행한 뒤 코드를 develop에 머지한다. 예약 워크플로는 develop 코드로
--   돌기 때문에, 순서가 바뀌면 다음 23:00 실행이 "함수 없음"으로 실패한다.
--
-- 여러 번 실행해도 안전하다 (add column if not exists / create or replace / revoke·grant).

-- ============================================================================
-- 1. 재시도 기록 컬럼
-- ============================================================================

-- 기존 행은 기본값 now()·1을 받는다. 그래서 오늘 실행하면 기존 실패 곡(최근 90일분)은
-- 7일 뒤부터 재시도 대상이 된다 — 한꺼번에 몰리지 않게 하려는 의도라 그대로 둔다.
alter table public.invalid_ky_songs
  add column if not exists last_tried_at timestamptz not null default now(),
  add column if not exists try_count int not null default 1;

-- ============================================================================
-- 2. 수집 대상
-- ============================================================================

-- num_ky가 빈 곡 중
--   - 실패 목록에 없는 곡(첫 시도, try_count = null), 또는
--   - 실패 목록에 있고, 생성 p_recent_days일 이내이며, 마지막 시도가 p_retry_days일 이상 지났고,
--     시도 횟수가 p_max_tries 미만인 곡
-- 을 최신 곡 순으로 p_limit개. 오래전에 실패한 곡은 금영에 실제로 없을 가능성이 높아 다시 돌리지 않는다.
create or replace function public.get_ky_crawl_targets(
  p_limit int default 500,
  p_recent_days int default 90,
  p_retry_days int default 7,
  p_max_tries int default 5
)
returns table (
  id public.songs.id%type,
  title public.songs.title%type,
  artist public.songs.artist%type,
  num_tj public.songs.num_tj%type,
  try_count int
)
language sql
stable
security invoker
set search_path = ''
as $$
  select s.id, s.title, s.artist, s.num_tj, i.try_count
  from public.songs s
  left join public.invalid_ky_songs i on i.id = s.id
  where s.num_ky is null
    and (
      i.id is null
      or (
        s.created_at >= now() - make_interval(days => p_recent_days)
        and i.last_tried_at <= now() - make_interval(days => p_retry_days)
        and i.try_count < p_max_tries
      )
    )
  order by s.created_at desc
  limit p_limit;
$$;

-- ============================================================================
-- 3. 검증 대상
-- ============================================================================

-- 번호가 있고 아직 검증하지 않은 곡. 순서는 예전 배치와 같이 updated_at 오름차순
-- (오래 손대지 않은 곡부터). 검증 결과 "결과 없음"이던 곡은 검증 목록에 안 들어가 다음에 다시 나온다.
create or replace function public.get_ky_verify_targets(p_limit int default 1000)
returns table (
  id public.songs.id%type,
  title public.songs.title%type,
  artist public.songs.artist%type,
  num_ky public.songs.num_ky%type
)
language sql
stable
security invoker
set search_path = ''
as $$
  select s.id, s.title, s.artist, s.num_ky
  from public.songs s
  where s.num_ky is not null
    and not exists (select 1 from public.verify_ky_songs v where v.id = s.id)
  order by s.updated_at asc
  limit p_limit;
$$;

-- ============================================================================
-- 4. 권한 — 배치(service_role 키)만 부른다
-- ============================================================================

-- Postgres는 새 함수에 PUBLIC 실행 권한을 기본으로 주고, Supabase는 anon·authenticated에도 준다.
-- security invoker라 RLS는 그대로 적용되지만, 브라우저에서 부를 이유가 없는 배치 전용 함수라 막아 둔다.
revoke all on function public.get_ky_crawl_targets(int, int, int, int) from public, anon, authenticated;
revoke all on function public.get_ky_verify_targets(int) from public, anon, authenticated;
grant execute on function public.get_ky_crawl_targets(int, int, int, int) to service_role;
grant execute on function public.get_ky_verify_targets(int) to service_role;

-- ============================================================================
-- 5. 확인 (읽기 전용)
-- ============================================================================

-- 5-1. 컬럼이 붙었는지와 실패 목록 시도 횟수 분포
select try_count, count(*) as songs, min(last_tried_at) as oldest_try, max(last_tried_at) as newest_try
from public.invalid_ky_songs
group by try_count
order by try_count;

-- 5-2. 오늘 수집 대상 수 (첫 시도 / 재시도). 실행 직후에는 재시도가 0이고 7일 뒤부터 생긴다.
select count(*) filter (where try_count is null) as first_try,
       count(*) filter (where try_count is not null) as retry,
       count(*) as total
from public.get_ky_crawl_targets(100000);

-- 5-3. 검증 대상 수 (2026-12-17 기준 미검증 2곡이었다)
select count(*) as verify_targets from public.get_ky_verify_targets(100000);

-- 5-4. 권한 확인 — service_role만 true여야 한다
select p.oid::regprocedure as signature,
       has_function_privilege('anon', p.oid, 'execute')          as anon,
       has_function_privilege('authenticated', p.oid, 'execute') as authenticated,
       has_function_privilege('service_role', p.oid, 'execute')  as service_role
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname in ('get_ky_crawl_targets', 'get_ky_verify_targets');
