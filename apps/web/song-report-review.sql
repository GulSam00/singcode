-- 곡 정보 수정 요청(song_reports) 승인·거부를 DB 함수 하나로 처리하고, 승인 시 요청자에게 30P를 준다.
--
-- 왜 함수로 옮기나
--   예전 PATCH /api/admin/reports/[id]는 ① songs 수정 ② song_reports 상태 변경을 따로 보냈다.
--   중간에 실패하면 곡은 바뀌었는데 요청은 "대기중"으로 남았고, 보상 포인트는 코드 경로가 없어
--   관리자가 DB에서 직접 넣었다(point-integrity.sql 섹션 3 주석). 이제 곡 수정·상태 변경·30P 지급·
--   이전 값 기록이 한 트랜잭션이다. 하나라도 실패하면 모두 롤백돼 포인트가 빠지거나 두 번 나가지 않는다.
--
-- 실행 순서 (중요)
--   1) 섹션 1~3을 한 번에 실행한다. 여러 번 실행해도 안전하다(if not exists / create or replace).
--   2) 섹션 1-2의 관리자 id를 본인 값으로 바꿔 실행한다. Vercel 환경 변수 ADMIN_USER_ID와 같은 값이다.
--      이 행이 없으면 관리자 화면에서 승인/거부가 'not_admin'(403)으로 실패한다.
--   3) 그다음 웹 코드(라우트가 review_song_report를 부르는 버전)를 배포한다.
--      배포 전에 실행해도 옛 라우트는 영향이 없다(새 컬럼은 nullable, 새 함수는 아직 안 불림).

-- ============================================================================
-- 1. 관리자 목록
-- ============================================================================
-- 웹 라우트는 ADMIN_USER_ID 환경 변수로 관리자를 가른다. 하지만 RPC는 로그인한 누구나 PostgREST로
-- 직접 부를 수 있어서, 포인트를 주는 함수는 DB 안에서도 관리자인지 확인해야 한다.
-- 표는 RLS만 켜고 정책을 두지 않는다 → anon/authenticated는 읽지도 쓰지도 못하고,
-- 아래 definer 함수(소유자 권한)만 조회한다.

-- 1-1.
create table if not exists public.app_admins (
  user_id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.app_admins enable row level security;
revoke all on table public.app_admins from anon, authenticated;

-- 1-2. 본인 id로 바꿔 실행한다 (Supabase 대시보드 Authentication → Users의 User UID).
-- insert into public.app_admins (user_id) values ('00000000-0000-0000-0000-000000000000')
-- on conflict (user_id) do nothing;

-- ============================================================================
-- 2. song_reports에 처리 기록 컬럼 추가
-- ============================================================================
-- previous_value: 승인 직전 곡의 값. 잘못 승인했을 때 되돌릴 근거다. null이면 원래도 비어 있었다는 뜻이다
--                 (reviewed_at이 있으면 처리된 행이므로 "기록 없음"과 구분된다).
-- reviewed_at:    승인·거부한 시각.
alter table public.song_reports add column if not exists previous_value text;
alter table public.song_reports add column if not exists reviewed_at timestamptz;

-- ============================================================================
-- 3. 승인·거부 함수
-- ============================================================================
-- p_action: 'approve' | 'reject'
-- 반환: {"status": "applied" | "rejected", "awarded": 30 | 0}
-- 실패 키(raise exception, 웹 라우트가 분기): not_authenticated · not_admin · invalid_action ·
--   report_not_found · report_already_processed · song_not_found · user_not_found
-- num_ky에 다른 곡이 이미 가진 번호를 넣으면 songs_num_ky_key unique 위반(23505)이 그대로 올라간다.
--
-- 잠금 순서: song_reports 행 → songs 행 → users 행(apply_point_change_internal 전제).
-- 같은 요청을 두 번 눌러도 첫 번째가 song_reports 행을 잡고 있어, 두 번째는 기다렸다가
-- status가 pending이 아니어서 report_already_processed로 끝난다 → 30P가 두 번 나가지 않는다.
create or replace function public.review_song_report(
  p_report_id public.song_reports.id%type,
  p_action text
)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  c_reward constant integer := 30;  -- 웹 src/constants/point.ts REPORT_REWARD와 함께 바꾼다
  v_uid uuid := auth.uid();
  v_report public.song_reports%rowtype;
  v_prev text;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;

  if not exists (select 1 from public.app_admins where user_id = v_uid) then
    raise exception 'not_admin';
  end if;

  if p_action is null or p_action not in ('approve', 'reject') then
    raise exception 'invalid_action';
  end if;

  select * into v_report
    from public.song_reports
   where id = p_report_id
     for update;

  if not found then
    raise exception 'report_not_found';
  end if;

  if v_report.status::text <> 'pending' then
    raise exception 'report_already_processed';
  end if;

  if p_action = 'reject' then
    update public.song_reports
       set status = 'rejected', reviewed_at = now()
     where id = p_report_id;
    return json_build_object('status', 'rejected', 'awarded', 0);
  end if;

  -- 승인: 바꾸기 전 값을 잠근 채로 읽고, 같은 문장 흐름에서 덮어쓴다.
  -- 컬럼 이름을 동적 SQL로 만들지 않고 category마다 적는다 — 허용된 네 컬럼 밖으로 나갈 길이 없다.
  -- suggested_value가 null이면 "데이터 없음" 제안이라 그 값을 비운다(예전 라우트와 같다).
  case v_report.category::text
    when 'title_translation' then
      select title_ko::text into v_prev from public.songs where id = v_report.song_id for update;
      if not found then raise exception 'song_not_found'; end if;
      update public.songs set title_ko = v_report.suggested_value where id = v_report.song_id;
    when 'artist_translation' then
      select artist_ko::text into v_prev from public.songs where id = v_report.song_id for update;
      if not found then raise exception 'song_not_found'; end if;
      update public.songs set artist_ko = v_report.suggested_value where id = v_report.song_id;
    when 'num_tj' then
      select num_tj::text into v_prev from public.songs where id = v_report.song_id for update;
      if not found then raise exception 'song_not_found'; end if;
      update public.songs set num_tj = v_report.suggested_value where id = v_report.song_id;
    when 'num_ky' then
      select num_ky::text into v_prev from public.songs where id = v_report.song_id for update;
      if not found then raise exception 'song_not_found'; end if;
      update public.songs set num_ky = v_report.suggested_value where id = v_report.song_id;
    else
      -- song_reports.category에 새 값이 생겼는데 여기를 안 고친 경우. 조용히 승인만 되면 안 된다.
      raise exception 'invalid_category';
  end case;

  update public.song_reports
     set status = 'applied', previous_value = v_prev, reviewed_at = now()
   where id = p_report_id;

  -- users 행 잠금은 apply_point_change_internal의 update가 잡는다. 탈퇴한 요청자면 user_not_found로
  -- 전체가 롤백된다 — 그때는 거부하거나 DB에서 직접 처리한다.
  -- description은 예전 수동 지급과 같은 문구를 써서 point-integrity.sql 섹션 3 감사 조회가 계속 맞게 한다.
  perform public.apply_point_change_internal(v_report.user_id, c_reward, '신고 승인 보상');

  return json_build_object('status', 'applied', 'awarded', c_reward);
end;
$$;

revoke all on function public.review_song_report(public.song_reports.id%type, text)
  from public, anon;
grant execute on function public.review_song_report(public.song_reports.id%type, text)
  to authenticated;

-- ============================================================================
-- 4. 확인 (읽기 전용)
-- ============================================================================
-- 4-1. 관리자 행이 들어갔는지
-- select * from public.app_admins;
-- 4-2. 최근 처리 기록과 지급 내역
-- select id, category, suggested_value, previous_value, status, reviewed_at
--   from public.song_reports where reviewed_at is not null order by reviewed_at desc limit 10;
-- select user_id, amount, balance_after, created_at from public.point_logs
--  where description = '신고 승인 보상' order by created_at desc limit 10;
