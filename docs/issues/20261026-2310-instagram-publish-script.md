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
- [x] 3일 주기 GitHub Actions 워크플로우 (`publish_instagram.yml`, 매일 KST 20:37, TJ판만)
- [ ] 게시 캡션·해시태그 문구 확정 (초안 작성, 사용자 확인 대기)
- [ ] 첫 Buffer 초안 확인 후 저장소 변수 `IG_PUBLISH_MODE=queue`로 자동 게시 전환 (사용자 작업 대기)

## 로그

- 2026-10-26: 등록
- 2026-12-27: Meta Graph API 직접 연동 대신 Buffer 경유로 결정(사용자). Meta 앱·토큰·공개 버킷이 필요 없다. 게시 스크립트·캡션·워크플로 작성. 예약 실행은 우선 Buffer 초안으로만 넣는다. 사용자가 `BUFFER_API_KEY` secret 등록함
