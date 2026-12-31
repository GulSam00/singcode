-- 이달의 아티스트 투표 "실시간 현황" (투표 화면 사진 타일).
-- 여러 번 실행해도 안전하다 (create ... if not exists / create or replace / drop ... if exists).
--
-- 공개 규칙
--   - 진행 중인 달의 1~3위와 득표 합계만 공개한다. 누가 얼마를 걸었는지는 계속 숨긴다
--     (artist_votes RLS는 그대로 둔다 — 원본 행은 여전히 확정된 달만 보인다).
--   - 그달 마지막 14일은 깜깜이 기간이다. 공개 마감 시각(다음 달 1일 0시 KST - 14일) 직전의
--     현황에서 멈춰 보여 주고, 그 뒤의 표는 다음 달 1일 확정 발표 때 드러난다.
--
-- 왜 스냅샷 표인가
--   투표는 그달 안에서 언제든 고치거나 환불할 수 있어(amount 갱신·행 삭제), 지나간 시점의
--   현황을 나중에 다시 계산할 수 없다. 그래서 표가 바뀔 때마다 트리거가 현황을 다시 계산해
--   한 줄로 저장해 두고, 공개 마감 이후에는 그 줄을 더 이상 갱신하지 않는다.
--   마감 직전 마지막 표까지 정확히 담기고, 읽을 때는 집계 없이 한 줄만 읽는다.
--
-- 실행 순서: 이 파일 전체를 한 번 실행 → 웹 배포. 맨 아래에서 이번 달 현황을 한 번 채운다.

-- 1. 스냅샷 표 ---------------------------------------------------------------

create table if not exists public.artist_vote_live_snapshots (
  vote_month date primary key,          -- 매월 1일
  total_votes integer not null default 0,
  voter_count integer not null default 0,
  -- [{ "artist": text, "total_votes": int }] 상위 3명, 순위 순
  items jsonb not null default '[]'::jsonb,
  captured_at timestamptz not null default now()
);

alter table public.artist_vote_live_snapshots enable row level security;
-- 정책을 두지 않는다. 읽기는 get_artist_vote_live(), 쓰기는 트리거 함수(둘 다 definer)로만 한다.

-- 2. 공개 마감 시각 ------------------------------------------------------------

-- p_month(매월 1일)의 공개 마감 시각. 다음 달 1일 0시 KST에서 14일을 뺀다.
-- 예) 2027-01 → 2027-01-18 00:00 KST. 1월 17일까지 공개, 18~31일은 깜깜이.
create or replace function public.artist_vote_live_cutoff(p_month date)
returns timestamptz
language sql
immutable
as $$
  select ((p_month + interval '1 month' - interval '14 days')::timestamp at time zone 'Asia/Seoul');
$$;

-- 3. 현황 재계산 ---------------------------------------------------------------

-- p_month의 현황을 다시 계산해 스냅샷에 덮어쓴다. 동점 규칙은 확정 배치(@repo/constants
-- rankArtistVotes)와 같다: 득표 내림차순 → 그달 첫 득표가 이른 순 → 이름순.
create or replace function public.refresh_artist_vote_live(p_month date)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.artist_vote_live_snapshots as s
    (vote_month, total_votes, voter_count, items, captured_at)
  select
    p_month,
    coalesce((select sum(amount) from public.artist_votes where vote_month = p_month), 0),
    (select count(distinct user_id) from public.artist_votes where vote_month = p_month),
    coalesce(
      (
        select jsonb_agg(jsonb_build_object('artist', t.artist, 'total_votes', t.total) order by t.ord)
        from (
          select artist,
                 sum(amount)::int as total,
                 row_number() over (order by sum(amount) desc, min(created_at) asc, artist asc) as ord
          from public.artist_votes
          where vote_month = p_month
          group by artist
          order by ord
          limit 3
        ) t
      ),
      '[]'::jsonb
    ),
    now()
  on conflict (vote_month) do update
    set total_votes = excluded.total_votes,
        voter_count = excluded.voter_count,
        items       = excluded.items,
        captured_at = excluded.captured_at;
end;
$$;

revoke all on function public.refresh_artist_vote_live(date) from public, anon, authenticated;

-- 4. 트리거 -------------------------------------------------------------------

-- 투표가 바뀔 때마다(cast_artist_vote가 insert/update/delete) 그 달 현황을 다시 계산한다.
-- 공개 마감 이후에는 갱신하지 않는다 — 마감 직전 상태가 그대로 "마지막 공개 현황"이 된다.
-- 행 단위가 아니라 문장 단위라 한 번의 저장에 한 번만 계산한다. 이번 달 투표만 바뀌므로
-- (cast_artist_vote가 지난 달을 건드릴 수 없다) 대상 월은 이번 달 하나다.
create or replace function public.on_artist_votes_changed()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_month date := date_trunc('month', now() at time zone 'Asia/Seoul')::date;
begin
  if now() < public.artist_vote_live_cutoff(v_month) then
    perform public.refresh_artist_vote_live(v_month);
  end if;
  return null;
end;
$$;

drop trigger if exists artist_votes_live_refresh on public.artist_votes;
create trigger artist_votes_live_refresh
  after insert or update or delete on public.artist_votes
  for each statement
  execute function public.on_artist_votes_changed();

-- 5. 조회 함수 (웹 API가 부른다) ------------------------------------------------

-- 이번 달 현황 한 덩어리를 json으로 돌려준다. 표기·사진은 읽을 때 artists에서 붙인다
-- (사진은 하루 한 번 배치가 나중에 채우므로 스냅샷에 굳혀 두면 안 된다).
create or replace function public.get_artist_vote_live()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_month date := date_trunc('month', now() at time zone 'Asia/Seoul')::date;
  v_cutoff timestamptz := public.artist_vote_live_cutoff(v_month);
  v_snapshot public.artist_vote_live_snapshots;
begin
  select * into v_snapshot from public.artist_vote_live_snapshots where vote_month = v_month;

  return jsonb_build_object(
    'month', v_month,
    'cutoffAt', v_cutoff,
    'isFrozen', now() >= v_cutoff,
    'capturedAt', v_snapshot.captured_at,
    'totalVotes', coalesce(v_snapshot.total_votes, 0),
    'voterCount', coalesce(v_snapshot.voter_count, 0),
    'items', coalesce(
      (
        select jsonb_agg(
                 jsonb_build_object(
                   'rank', e.ord,
                   'artist', e.item ->> 'artist',
                   'artistKo', a.name_ko,
                   'imageUrl', a.image_url,
                   'totalVotes', (e.item ->> 'total_votes')::int
                 )
                 order by e.ord
               )
        from jsonb_array_elements(v_snapshot.items) with ordinality as e(item, ord)
        left join public.artists a on a.name = e.item ->> 'artist'
      ),
      '[]'::jsonb
    )
  );
end;
$$;

grant execute on function public.get_artist_vote_live() to anon, authenticated;

-- 6. 이번 달 현황 채우기 --------------------------------------------------------
-- 트리거는 다음 투표부터 돈다. 지금까지 들어온 이번 달 표를 한 번 반영해 둔다.
-- (공개 마감 이후에 처음 실행하면 지금 시점 현황이 "마지막 공개 현황"이 된다는 점만 유의)
select public.refresh_artist_vote_live(date_trunc('month', now() at time zone 'Asia/Seoul')::date);
