---
id: 20261227-2150-song-album-images
title: 곡 앨범 표지를 Storage에 WebP로 저장 (TJ 신곡 API)
status: doing
priority: medium
created: 2026-12-27
external:
---

## 맥락

인스타 신곡 게시물과 앞으로 singcode.kr 곡 카드에 곡마다 앨범 표지를 넣으려 한다.
TJ 월별 신곡 API(`newSongOfMonth`)의 `thumbnailImg`가 TJ 번호에 붙은 실제 표지라 이름 매칭이 필요 없다.

사용자 결정 (2026-12-27)

- 출처 순서: **TJ 먼저**, 없으면 Deezer → Apple Music → …(체인은 다음 단계)
- 표지가 없으면 **가수 사진**을 쓴다 (TJ `SINGER`)
- 주소만 저장하지 않고 **Supabase Storage에 복사**, **WebP 품질 70**(360px 유지)
- **2014년 이후 과거 표지까지 모두** 저장. 곡 카드에도 쓸 예정(UI는 이번 범위 밖)

조사 결과 (2026-12-27)

- 폴더별 의미: `SONG_MATCH`=곡 표지(파일명 = 6자리 TJ 번호), `ALBUM`=앨범 표지, `SINGER`=가수 사진,
  `GENRE`=여러 곡이 함께 쓰는 장르 기본 그림(버림). `_thumb` 72px, 빼면 360px.
- TJ는 없는 파일에도 **HTTP 200 + text/html**을 준다 → content-type 확인 필수, 번호로 URL을 지어내지 않는다.
- `searchYm=201401` 한 번에 32,521곡(10MB). `200801`은 resultCode 04로 실패 → 2014년 이전은 이 API로 못 채운다.
- 표지 비율: 2014~2024 발매 15~33%, 2025 78%, 2026 95%.
- 드라이런(DB 매칭 없이 API 전체 기준): 이미지 붙일 곡 12,783, 중복 뺀 이미지 11,444장,
  표본 30장 원본 평균 48.2KB → WebP 13.3KB(72% 감소), **예상 약 150MB**.
- 이용 조건: TJ 사이트에 웹 이용약관 없음(개인정보처리방침 등만). robots.txt는 `SONG_ALBUMIMG`·`legacy/api`를 막지 않는다.
  표지 저작권은 음반사에 있어 복제 보관의 부담이 주소 저장보다 크다 → 출처별 삭제 스크립트를 둔다.

설계

- `image_assets`(Storage 파일 1개 = 1행, `(source, source_key)` unique) + `song_images`(곡 → 파일).
  ALBUM·SINGER는 여러 곡이 한 파일을 함께 쓴다. 스키마: `apps/web/song-images-schema.sql`.
- 버킷 `song-images`: 공개 읽기, 쓰기는 service_role만, WebP만·200KB 상한.
  경로에 내용 해시를 붙여(`tj/song/071868-1a2b3c4d.webp`) 내용이 바뀌지 않으니 cache-control 1년 → egress 절감.
- `pnpm song-images`: 기본 드라이런. `SONG_IMAGE_APPLY=true`일 때만 쓴다. 한 번에 `SONG_IMAGE_LIMIT`장(기본 500),
  요청 간격 1초. 시작할 때 이미 올린 파일·이미지 붙은 곡을 읽어 건너뛰므로 끊겨도 이어받는다.
- `pnpm song-images-purge`: 출처(·키)로 Storage 파일 → DB 행 순으로 삭제. 기본 미리보기.

## 완료 조건

1단계 (코드, PR)

- [x] 테이블·버킷·RLS SQL (`apps/web/song-images-schema.sql`)
- [x] TJ 이미지 분류·다운로드(content-type 확인)·WebP 압축·Storage 업로드 코드 + 단위 테스트
- [x] 백필 스크립트(드라이런 기본, 나눠 받기·이어받기)와 출처별 삭제 스크립트
- [x] DB 없이 드라이런: 이미지 수·예상 용량 확인

2단계 (사용자 확인 후)

- [x] `songs.id`가 uuid인지 확인 후 스키마 SQL 실행 (사용자, 2026-12-27)
- [ ] Supabase Storage 현재 사용량 확인 (무료 1GB, 이번 추가 약 130MB) — 사용자 확인 대기
- [x] 수동 워크플로 `song_images.yml` 추가 (기본 드라이런, 표본 WebP를 아티팩트로)
- [x] service_role 키로 실데이터 드라이런 → 12,765곡 매칭(미매칭 25), 11,421장
- [x] `apply`로 나눠 실행 — 500 + 약 2,650 + 2,400×3 + 1,055. 실패 0. 한 장에 약 2초라 회당 2,400장이 90분 제한 안쪽
- [x] 매일 신곡에 붙이기: `crawl_recent_tj.yml`에서 `tj-badges` 다음 `song-images`(`SONG_IMAGE_SEARCH_YM=current`)
- [x] 곡 카드(검색·부를 곡·차트·최신곡)에 표지 표시 — API가 `song_images`를 임베드해 `image_url`을 내려준다(`utils/songImage.ts`)
- [x] Deezer 드라이런(`pnpm song-images-deezer`, `song_images.yml` `source=deezer`): 신곡·금영 곡 표본 매칭률, 금영 곡 중 표지 없는 수
- [x] Cover Art Archive 저장 코드(`pnpm song-images-caa`, `source=caa-save`)와 "못 찾음" 기록 SQL(`apps/web/song-cover-search-schema.sql`)
- [x] `song-cover-search-schema.sql` 실행 (사용자, 2026-12-30)
- [x] CAA 소량 저장 시험: 300곡 중 63곡 저장
- [x] Deezer를 2순위로 되돌림: `pnpm song-images-covers`(Deezer → CAA), `source=covers-save`
- [x] `song-cover-deezer-schema.sql` 실행 (사용자, 2026-12-31)
- [x] Deezer 드라이런(300곡 중 90) → apply 90곡 저장, 실패 0
- [x] 매일 자동 실행 `song_covers_daily.yml` (1,000곡/일)

## 로그

- 2026-12-27: 등록, 조사·1단계 코드 작성. 출처 순서·Storage·WebP 70·과거 전체 저장은 사용자 결정
- 2026-12-27: PR #376 머지. 사용자가 songs.id uuid 확인·스키마 SQL 실행. 드라이런용 수동 워크플로 추가
- 2026-12-27: 실데이터 드라이런 후 사용자 승인(500장 시험 → 나머지). 6회 실행으로 11,421장 저장, 12,765곡 연결, 실패 0
- 2026-12-27: 사용자 요청으로 매일 신곡 표지 자동 연결 추가 (다음: 곡 카드 표시 → Deezer 체인)
- 2026-12-27: 곡 카드 표지 표시 추가 (다음: Deezer 체인)
- 2026-12-28: Deezer 드라이런 스크립트 추가. 고급 검색 문법(`artist:"" track:""`)이 엉뚱한 결과를 줘 자유 검색어로 바꿈. 한글 제목은 Deezer에 로마자로 등록돼 있어 못 찾는 곡이 많을 것으로 예상
- 2026-12-28: 첫 Deezer 드라이런(금영 표본 16/100). 가수 불일치 26곡 대부분이 로마자 가수명 탓이라 로마자 비교 규칙과 MR·리믹스 트랙 제외를 추가
- 2026-12-29: 재드라이런 금영 표본 32/100. 저장 전 약관 확인에서 Deezer API 약관이 로컬 사본·별도 DB를 금지해 Deezer 저장 보류(사용자 결정: 다른 출처 시험). Apple·Discogs도 약관상 제외, Cover Art Archive(MusicBrainz) 드라이런 추가
- 2026-12-29: CAA 첫 드라이런(run 52562481008) 100곡 중 79곡이 MusicBrainz 503. 응답 온 21곡 중 16곡 표지 찾음, 오답 없음. 간격 2초·Retry-After 재시도·시간 예산 추가
- 2026-12-29: 재실행(run 52642888216) 금영 표본 찾음 20, 503 42, 응답 온 곡 기준 34%, 오답 0. Deezer는 약관상 저장 불가라 CAA로 저장 준비(사용자 결정)
- 2026-12-30: CAA 저장 스크립트·"못 찾음" 기록 테이블 SQL·수동 워크플로 입력 추가. 못 찾음은 60일 뒤 최대 3회, 503 등 오류는 다음 날 다시 본다
- 2026-12-30: 스키마 실행(사용자), CAA 드라이런 100곡 중 11곡, 사용자 승인으로 300곡 저장 시험 → 63곡 저장, 503 144곡
- 2026-12-31: 사용자 결정으로 Deezer 저장 재개(약관 위험 안내 후). 출처 순서 TJ → Deezer → CAA, 찾기 기록은 출처별
- 2026-12-31: 사용자 요청으로 기본 출처를 Deezer 하나로 바꿈(CAA는 끔, 저장된 63곡은 남김)
- 2026-12-31: Deezer 300곡 저장 시험 → 90곡 저장, 실패 0
- 2027-01-01: 사용자 결정으로 매일 1,000곡씩 Deezer 표지 저장 워크플로 추가
