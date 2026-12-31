-- Deezer 표지 저장 허용. 이슈: docs/issues/20261227-2150-song-album-images.md
-- 먼저 song-images-schema.sql, song-cover-search-schema.sql이 실행돼 있어야 한다.
-- 여러 번 실행해도 안전하다(drop constraint if exists).
--
-- 2026-12-31 사용자 결정: 출처 순서 TJ → Deezer → Cover Art Archive.
-- Deezer API 약관(III-4 로컬 사본·별도 DB 금지, III-1 비상업)에 걸린다는 점을 알고 정했다.
-- 지울 때는 SQL이 아니라 `SONG_IMAGE_PURGE_SOURCE=deezer pnpm song-images-purge`(Storage 파일까지 지운다).

alter table public.image_assets drop constraint if exists image_assets_source_check;
alter table public.image_assets
  add constraint image_assets_source_check
  check (source in ('tj_song', 'tj_album', 'tj_singer', 'deezer', 'caa'));

alter table public.song_cover_searches drop constraint if exists song_cover_searches_source_check;
alter table public.song_cover_searches
  add constraint song_cover_searches_source_check
  check (source in ('deezer', 'caa'));
