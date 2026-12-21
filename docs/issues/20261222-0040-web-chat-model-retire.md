---
id: 20261222-0040-web-chat-model-retire
title: 웹 챗봇(api/chat) 모델을 gpt-4o-mini 종료 전에 교체
status: todo
priority: high
created: 2026-12-22
external:
---

## 맥락

`apps/web/src/app/api/chat/route.ts`가 `gpt-4o-mini`를 쓴다. OpenAI 공지상 gpt-4o-mini는 **2027-01-14 종료**이고
공식 대체 모델은 `gpt-6-luna`다(https://developers.openai.com/api/docs/deprecations).
크롤링 배치는 같은 이유로 `packages/crawling/src/utils/openai.ts`에서 교체했다(gpt-6-luna / gpt-6.1-terra).

교체할 때 주의: gpt-6 계열은 기본 `reasoning_effort`가 medium이고, reasoning이 켜져 있으면 `temperature`(1 외),
`max_tokens`, `top_p`, penalty 계열을 400으로 거부한다. 라우트가 넘기는 파라미터를 먼저 확인한다.
`max_tokens`를 쓰고 있다면 `max_completion_tokens`로 바꾸고, reasoning 토큰이 한도를 다 쓰면 빈 본문이 HTTP 200으로 온다.

## 완료 조건

- [ ] `api/chat` 모델 교체 + 거부되는 파라미터 제거
- [ ] 배포 후 검색 화면 챗봇 응답 확인

## 로그

- 2026-12-22: 등록 (크롤링 모델 교체 중 발견)
