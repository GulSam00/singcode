---
id: 20261227-2155-tj-new-song-null-thumbnail
title: TJ 신곡 API에서 thumbnailImg가 null인 곡이 형식 오류로 빠짐
status: later
priority: low
created: 2026-12-27
external:
---

## 맥락

곡 이미지 작업(`20261227-2150-song-album-images`) 중 발견했다.
`utils/tjNewSong.ts`의 `isTjNewSongItem`은 `thumbnailImg`를 `string | undefined`만 허용한다.
그런데 API는 이미지가 없는 곡에 `null`을 보낸다(`searchYm=201401` 응답 32,521곡 중 65곡, 예: 52616 "12:51" / Krissy & Ericka, 2024-12-31).
이 곡들은 `recent-tj`에서 "필드 형식 불일치"로 저장되지 않았을 수 있다(다른 경로로 들어왔는지 미확인).

## 완료 조건

- [ ] 선택 필드에 `null`도 허용 (`isOptionalString` → null 포함) + 테스트
- [ ] 65곡이 `songs`에 있는지 확인하고, 없으면 `RECENT_TJ_SEARCH_YM`으로 복구

## 로그

- 2026-12-27: 등록 (later). 범위 밖이라 고치지 않음
