-- 곡 이미지(앨범 표지 / 가수 사진) 스키마 + Storage 버킷 + RLS 정책.
-- 이슈: docs/issues/20261227-2150-song-album-images.md
-- 여러 번 실행해도 안전하다(if not exists / on conflict / drop policy if exists).
--
-- 적용 전 확인: songs.id 타입이 uuid여야 FK가 걸린다.
--   select data_type from information_schema.columns
--   where table_schema = 'public' and table_name = 'songs' and column_name = 'id';
--
-- 구조
--   image_assets : Storage에 올린 파일 한 개 = 한 행. 출처(source, source_key)당 하나다.
--                  TJ는 ALBUM·SINGER 이미지를 여러 곡이 함께 쓰므로 파일을 곡마다 두지 않는다.
--   song_images  : 곡 → 파일. 곡당 한 행(대표 이미지 하나).
--   출처별 삭제는 image_assets에서 하면 song_images가 cascade로 따라 지워진다.
--   Storage 파일은 SQL로 지우지 않는다 — `pnpm song-images-purge`가 파일과 행을 함께 지운다.

create table if not exists public.image_assets (
  -- Storage 버킷 안의 경로. 예: tj/song/071868-1a2b3c4d.webp (끝의 8자리는 파일 내용 해시)
  path text primary key,
  source text not null check (source in ('tj_song', 'tj_album', 'tj_singer')),
  source_key text not null, -- 출처 안의 식별자 (071868, A008327, B986)
  kind text not null check (kind in ('album', 'artist')),
  origin_url text not null, -- 받아 온 원본 주소 (삭제 요청 대응·재수집용 기록)
  width smallint not null,
  height smallint not null,
  bytes integer not null check (bytes > 0),
  created_at timestamptz not null default now(),
  unique (source, source_key)
);

create index if not exists image_assets_source_idx on public.image_assets (source);

alter table public.image_assets enable row level security;

create table if not exists public.song_images (
  song_id uuid primary key references public.songs(id) on delete cascade,
  asset_path text not null references public.image_assets(path) on delete cascade on update cascade,
  kind text not null check (kind in ('album', 'artist')),
  updated_at timestamptz not null default now()
);

create index if not exists song_images_asset_path_idx on public.song_images (asset_path);

alter table public.song_images enable row level security;

-- RLS 정책 --------------------------------------------------------------
-- 곡 카드에서 읽을 예정이라 조회는 공개한다. 쓰기는 배치(service_role, RLS 우회)만 하므로 정책을 두지 않는다.
drop policy if exists "image_assets_select_public" on public.image_assets;
create policy "image_assets_select_public" on public.image_assets for select using (true);

drop policy if exists "song_images_select_public" on public.song_images;
create policy "song_images_select_public" on public.song_images for select using (true);

-- Storage 버킷 ------------------------------------------------------------
-- 공개 버킷: 곡 카드가 `/storage/v1/object/public/song-images/<path>`로 바로 읽는다(서명 URL 불필요).
--   파일 이름에 내용 해시가 붙어 같은 경로의 내용이 바뀌지 않으므로, 업로드 때 cache-control을 1년으로 준다.
--   CDN·브라우저 캐시가 오래 살아 egress가 덜 나간다.
-- 공개 버킷은 "경로를 아는 사람의 읽기"만 열린다. 목록 조회·업로드·삭제는 storage.objects에 정책이 없으니
-- service_role만 할 수 있다(정책을 추가하지 말 것).
-- 파일 크기 상한 200KB, WebP만 받는다. 실제 파일은 360px 품질 70으로 평균 약 12KB다.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('song-images', 'song-images', true, 204800, array['image/webp'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- 출처별로 규모 보기 (조회 전용)
--   select source, count(*), pg_size_pretty(sum(bytes)::bigint) from public.image_assets group by source;
--   select a.source, count(*) from public.song_images s join public.image_assets a on a.path = s.asset_path group by a.source;
