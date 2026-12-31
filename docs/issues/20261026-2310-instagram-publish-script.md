---
id: 20261026-2310-instagram-publish-script
title: 인스타그램 신곡 이미지 게시 스크립트 작성
status: doing
priority: medium
created: 2026-10-26
external:
---

## 맥락

신곡 이미지 생성(`packages/crawling`의 `ig-recent-images`)은 develop에 들어갔다. 이미지를 Instagram Graph API로 게시하는 단계가 남았다.
API는 JPEG와 공개 이미지 URL을 요구하므로 Supabase Storage 공개 버킷이 먼저 필요하다. Meta 앱과 토큰 설정은 직접 해야 한다.

## 완료 조건

- [x] ~~Supabase Storage 공개 버킷 생성~~ — Buffer 경유로 바꿔 필요 없어짐 (이미지는 Buffer에 직접 업로드)
- [x] 이미지 업로드 후 Buffer API로 게시하는 스크립트 (`pnpm ig-publish`)
- [x] 주 1회 GitHub Actions 워크플로우 (`publish_instagram.yml`, 일요일 KST 01:37, TJ판만. 처음엔 3일 주기였다)
- [x] 게시 캡션·해시태그 문구 확정 (2026-12-27 사용자 확인: 디자인·"N월 N주차" 표기, 일요일 게시물 2개)
- [ ] 첫 Buffer 초안 확인 후 저장소 변수 `IG_PUBLISH_MODE=queue`로 자동 게시 전환 (사용자 작업 대기)

## 로그

- 2026-10-26: 등록
- 2026-12-27: Meta Graph API 직접 연동 대신 Buffer 경유로 결정(사용자). Meta 앱·토큰·공개 버킷이 필요 없다. 게시 스크립트·캡션·워크플로 작성. 예약 실행은 우선 Buffer 초안으로만 넣는다. 사용자가 `BUFFER_API_KEY` secret 등록함
- 2026-12-27: 초안 피드백 반영 — 주 1회(일요일, 지난 일~토)·"N월 N주차" 제목, singcode.kr·소개 문구를 상단으로, 날짜 밑 요약 줄 제거, 게시물당 최대 10장. 곡별 앨범 표지는 검토만(저작권·약관·매칭률)
- 2026-12-28: 첫 수동 실행(월요일 00:4x KST)에서 게시일이 오늘(월)로 잡혀 기간이 월~일, 제목이 `12.21–27`로 나옴 → 기본 게시일을 가장 최근 일요일로 수정. Buffer 채널을 프로페셔널로 다시 연결하며 중복 채널 생김(사용자 정리)
- 2026-12-28: 게시 이미지 곡마다 표지(song_images) 추가, 없으면 첫 글자 타일. 실데이터 확인은 수동 preview 실행으로.
- 2026-12-30: 신곡 게시물을 스토리(9:16)로도 함께 올리기로 결정(사용자, 인기곡 제외). queue에서 포스트 dueAt으로 스토리 customScheduled 예약, 스토리 첫 줄 [스토리] 구분, 중복 비교 정규화
- 2026-12-31: 스토리 양식 변경(사용자) — Buffer 본문 "노래방 신곡 | 12월 4주차", 이미지 하단 "구글에서 singcode를 검색하세요".
