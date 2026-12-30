---
id: 20261027-1003-twa-rebuild-upload
title: TWA 재빌드와 Play Console 업로드
status: done
priority: high
created: 2026-10-27
external:
---

## 맥락

minSdkVersion 24, 버전 16 변경(#343)이 develop에 머지됐다. Play Console이 minSdk 21을 거부해서 올린 수정이다.
`pnpm --filter twa run update`는 versionCode를 올리므로 한 번만 실행한다. 재생성 확인에는 Yes로 답한다. 업로드 결과는 아직 확인하지 못했다.

## 완료 조건

- [x] `build:android` 로 AAB 생성 (`update`는 실행하지 않음 — twa-manifest.json에 이미 버전 16·minSdk 24가 반영돼 있었다)
- [x] Play Console 업로드 성공 확인

## 로그

- 2026-10-27: 등록
- 2026-12-13: 사용자가 로컬(Windows)에서 pnpm 설치 후 `build:android`로 재빌드, Play Console 업로드 완료. 완료(done). 후속: 1004 실기기 배너 확인
