-- 외부 출처 표지 찾기 기록 + image_assets 출처 확장.
-- 이슈: docs/issues/20261227-2150-song-album-images.md
-- 먼저 apps/web/song-images-schema.sql이 실행돼 있어야 한다(image_assets·song_images).
-- 여러 번 실행해도 안전하다(drop constraint if exists / if not exists).
--
-- 1) image_assets.source에 'caa'(Cover Art Archive release-group 표지)를 더한다.
--    Deezer는 API 약관(로컬 사본·별도 DB 금지)상 저장하지 않으므로 넣지 않는다.
-- 2) song_cover_searches: 표지를 찾았는데 못 찾은 곡을 기억한다.
--    이게 없으면 매 실행이 같은 곡을 다시 검색해 MusicBrainz 한도(초당 1회)를 낭비한다.

alter table public.image_assets drop constraint if exists image_assets_source_check;
alter table public.image_assets
  add constraint image_assets_source_check
  check (source in ('tj_song', 'tj_album', 'tj_singer', 'caa'));

create table if not exists public.song_cover_searches (
  song_id uuid not null references public.songs(id) on delete cascade,
  source text not null check (source in ('caa')),
  -- not_found: 검색은 됐는데 맞는 곡·표지가 없었다 (오래 뒤에 다시 본다)
  -- error: 검색 자체가 실패했다 (503 등, 곧 다시 본다)
  status text not null check (status in ('not_found', 'error')),
  reason text, -- no_result / title_mismatch / artist_mismatch / other_version / no_cover / HTTP 503 …
  try_count integer not null default 1 check (try_count > 0),
  last_tried_at timestamptz not null default now(),
  primary key (song_id, source)
);

create index if not exists song_cover_searches_retry_idx
  on public.song_cover_searches (source, status, last_tried_at);

-- 배치(service_role, RLS 우회)만 읽고 쓴다. 화면에서 쓸 일이 없어 정책을 두지 않는다(= anon은 아무것도 못 본다).
alter table public.song_cover_searches enable row level security;

-- 규모 보기 (조회 전용)
--   select source, status, reason, count(*) from public.song_cover_searches group by 1, 2, 3 order by 4 desc;
--   select count(*) from public.image_assets where source = 'caa';
