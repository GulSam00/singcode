---
id: 20261222-0038-remove-public-chat-endpoint
title: 인증 없는 공개 /api/chat 엔드포인트 제거
status: done
priority: high
created: 2026-12-22
external:
---

## 맥락

`POST /api/chat`은 인증·레이트리밋 없이 공개된 OpenAI 프록시였다. 누구든 이 URL로 요청하면
우리 `OPENAI_API_KEY`로 과금된다. 이를 호출하던 `ChatBot.tsx`는 이미 어디서도 import되지 않는
고아 컴포넌트라, 화면에서는 기능이 사라졌는데 비용 노출 면만 남아 있었다.

## 완료 조건

- [x] `apps/web/src/app/api/chat/route.ts` 삭제
- [x] 챗봇 전용 코드 삭제: `ChatBot.tsx`, `MusicCard.tsx`, `lib/api/openAIchat.ts`, `utils/safeParseJson.ts`
- [x] `apps/web`의 `openai` 의존성 제거 (크롤링 패키지는 번역에 계속 쓰므로 유지)
- [x] build · lint · check-types 통과
- [ ] Vercel의 `OPENAI_API_KEY` 정리 여부 확인 — 사용자 작업 대기

## 로그

- 2026-12-22: 등록 및 코드 제거. `turbo.json`의 `OPENAI_API_KEY`는 크롤링(`translationJpn`, KY 매칭)이 쓰므로 유지.
