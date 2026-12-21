-- 이미 저장된 금영 번호(num_ky) 중 오답 규모 추정 (이슈 20261217-2353-ky-ai-match-false-positive, 2단계)
--
-- 왜 보는가
--   예전 AI 판정은 단어만 겹치는 다른 곡을 같은 곡으로 본 적이 있다.
--     TJ "우리(IN ANOTHER LIFE) - 도경수(D.O.)" ↔ KY "내일의 우리 (Ordinary Days) - 디오(EXO)" → 일치(오답)
--   이번 수정(utils/songMatchPrecheck.ts + validateSongMatch.ts)은 앞으로의 판정만 바꾼다.
--   이미 저장되고 verify_ky_songs에 "검증 완료"로 들어간 번호는 검증 배치가 다시 보지 않는다.
--
-- 한계 (솔직하게)
--   - DB에는 금영 쪽 제목·가수가 저장되지 않는다. 번호만 있다. 그래서 SQL만으로 오답을 가려낼 수 없다.
--   - 번호를 누가 넣었는지(초기 open API 적재 / YouTube 수집 배치 / 수동)도 저장되지 않는다.
--   - 검증 배치가 지운 번호(num_ky → null)의 기록도 남지 않는다.
--   - verify_ky_songs의 title·artist는 검증 당시 songs 값을 복사한 것이라 금영 쪽 정보가 아니다.
--   따라서 할 수 있는 것은 (1) 규모 파악 (2) 무작위 표본을 kysing.kr에서 눈으로 확인
--   (3) 오답이 생기기 쉬운 모양(같은 가수의 제목 포함 관계)의 후보 추리기다.
--
-- 모두 조회만 한다. 아무것도 바꾸지 않는다.

-- ============================================================================
-- 1. 규모: num_ky 보유 곡과 검증 완료 여부
-- ============================================================================

select
  count(*) as with_num_ky,
  count(v.id) as verified,
  count(*) filter (where v.id is null) as not_verified
from public.songs s
left join public.verify_ky_songs v on v.id = s.id
where s.num_ky is not null;

-- ============================================================================
-- 2. 곡 생성 월(created_at, KST)별 num_ky 보유 곡 수
-- ============================================================================

-- 초기 적재 이후에 들어온 곡(월별 신곡)의 num_ky는 대부분 YouTube 수집 배치(AI 판정)가 채운 것이다.
-- 초기 적재분과 나눠 보는 대략적인 기준으로 쓴다. 곡 생성 월이지 번호가 채워진 월이 아니다.
select
  to_char(s.created_at at time zone 'Asia/Seoul', 'YYYY-MM') as created_month,
  count(*) as songs,
  count(*) filter (where s.num_ky is not null) as with_num_ky,
  round(100.0 * count(*) filter (where s.num_ky is not null) / count(*), 1) as num_ky_pct
from public.songs s
group by 1
order by 1 desc;

-- ============================================================================
-- 3. 무작위 표본 — kysing.kr에서 직접 확인
-- ============================================================================

-- ky_url을 열어 금영 쪽 제목·가수가 title·artist와 같은 곡인지 본다.
-- 표본 50곡 중 오답 k곡이면 전체 오답률은 대략 k/50 (50곡이면 ±7%p 정도로 거칠다. 필요하면 늘린다).
-- recent_only를 true로 바꾸면 최근 1년 생성 곡(수집 배치가 채운 번호 위주)만 뽑는다.
with params as (
  select 50 as sample_size, false as recent_only
)
select
  s.id,
  s.title,
  s.artist,
  s.num_tj,
  s.num_ky,
  'https://kysing.kr/search/?category=1&keyword=' || s.num_ky as ky_url,
  to_char(s.created_at at time zone 'Asia/Seoul', 'YYYY-MM-DD') as created_kst
from public.songs s
join public.verify_ky_songs v on v.id = s.id
cross join params p
where s.num_ky is not null
  and (not p.recent_only or s.created_at >= now() - interval '1 year')
order by random()
limit (select sample_size from params);

-- ============================================================================
-- 4. 오답이 생기기 쉬운 모양의 후보
-- ============================================================================

-- 오판정 사례는 "같은 가수의 다른 곡인데, 한쪽 제목이 다른 쪽 제목에 들어 있다"였다("우리" ↔ "내일의 우리").
-- 금영 쪽 곡이 우리 DB에도 TJ 곡으로 있으면, 짧은 제목 곡(a)이 긴 제목 곡(b)의 번호를 가져가고
-- b는 번호가 비어 있는 모양이 남는다. 그런 쌍을 추린다.
--
-- 비교용 정규화: 괄호 속 제거 → 소문자 → 글자·숫자만 남김 (utils/songMatchPrecheck.ts를 대략 흉내).
-- 보이지 않는 문자(U+200B 등)는 [^[:alnum:]] 제거에 함께 걸린다.
-- b.num_ky가 이미 채워진 쌍은 각자 번호가 있는 정상 쌍일 가능성이 커서 뺀다.
-- 결과는 "의심 후보"일 뿐이다. a.ky_url을 열어 금영 곡이 a인지 b인지 확인한다.
with norm as (
  select
    s.id,
    s.title,
    s.artist,
    s.num_ky,
    lower(regexp_replace(regexp_replace(s.title, '\([^)]*\)|\[[^]]*\]', '', 'g'), '[^[:alnum:]]', '', 'g')) as t,
    lower(regexp_replace(regexp_replace(s.artist, '\([^)]*\)', '', 'g'), '[^[:alnum:]]', '', 'g')) as a
  from public.songs s
)
select
  x.id as short_id,
  x.title as short_title,
  x.artist,
  x.num_ky as short_num_ky,
  'https://kysing.kr/search/?category=1&keyword=' || x.num_ky as ky_url,
  y.id as long_id,
  y.title as long_title,
  (v.id is not null) as short_verified
from norm x
join norm y
  on y.a = x.a
 and y.id <> x.id
 and y.t <> x.t
 and x.t <> ''
 and position(x.t in y.t) > 0
left join public.verify_ky_songs v on v.id = x.id
where x.num_ky is not null
  and y.num_ky is null
  and x.a <> ''
order by x.artist, x.title
limit 200;

-- 4번 후보 수만 보기
-- with norm as ( ...위와 같음... ) select count(*) from norm x join norm y on ... ;
