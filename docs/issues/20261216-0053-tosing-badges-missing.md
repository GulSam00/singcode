---
id: 20261216-0053-tosing-badges-missing
title: 부를 곡(/tosing) 목록에 버전 뱃지가 안 나옴
status: done
priority: low
created: 2026-12-16
external:
---

## 맥락

`/tosing`의 `SongCard`는 `SongSummary`를 통해 `SongBadges`(MR·LIVE·TJ 60↑)를 그린다. 그런데 로그인
사용자의 목록을 주는 `apps/web/src/app/api/songs/tosing/route.ts`가 `songs(...)` 임베드에서 `badges`를
고르지 않아 뱃지가 늘 빈 배열처럼 보인다. 에러 없이 조용히 비어 보여 눈에 띄지 않았다.

비로그인 사용자의 목록(`api/songs/tosing/guest`)은 `select('*')`라 `badges`가 들어 있다. 같은 화면이
**로그인 여부에 따라 뱃지가 보였다 안 보였다** 하는 상태다.

다른 화면(검색 `api/search`, TJ 차트 `api/tj-chart`, 최신곡 `api/songs/recent-add`)은 `badges`를 가져온다.
`badges`는 `packages/crawling`의 `tj-badges`가 매일 채우는 `songs.badges` 컬럼이다.

0104(크롤링 정리) 작업 중 발견했다. 범위 밖이라 보류.

## 완료 조건

- [x] `api/songs/tosing/route.ts`의 `songs(...)` 임베드에 `badges` 추가
- [x] `/tosing` 응답 타입이 `badges`를 포함하는지 확인 (`Song`의 `badges?: string[] | null`)
- [x] 로그인 상태 `/tosing`에서 MR·LIVE·60↑ 뱃지가 보이는지 확인
- [x] 같은 패턴으로 `badges`를 빠뜨린 `songs` 임베드가 더 있는지 점검 (예: 좋아요·저장 목록)

## 로그

- 2026-12-16: 등록 (later)
- 2026-12-20: 착수 (doing) — 브랜치 `fix/tosing-badges`
- 2026-12-20: `api/songs/tosing/route.ts` 임베드에 `badges` 추가. 응답 타입 `ToSingSong.songs: Song`이 이미 `badges?: string[] | null`을 가져 타입 변경 없음
- 2026-12-20: 점검 — 뱃지를 그리는 화면(부를 곡·TJ 차트·최신곡·검색)의 쿼리는 이제 모두 `badges`를 가져온다. 좋아요·저장 목록(`api/songs/like`, `api/songs/save`)은 `songs(*)`를 받지만 매핑에서 `badges`를 버리는데, `/info/like`·`/info/save`가 뱃지를 그리지 않으므로 그대로 둠. 신고·홍보·관리자 신고·merge 임베드도 뱃지 미표시라 제외
- 2026-12-20: 사용자 작업 대기: 배포 후 로그인 상태 /tosing에서 뱃지 확인
- 2026-12-21: #369 머지·배포 후 로그인 상태 `/tosing`에서 뱃지 표시 확인(사용자). 완료
