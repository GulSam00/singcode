---
id: 20261222-0012-remove-public-chat-api
title: 인증 없는 공개 OpenAI 프록시 /api/chat 제거 (안 쓰는 챗봇)
status: todo
priority: high
created: 2026-12-21
external:
---

## 맥락

AI 모델 사용처를 조사하다(`20261222-0003-ai-model-upgrade`) 발견했다.

- 검색 화면 챗봇 `apps/web/src/app/search/ChatBot.tsx`를 import하는 곳이 없다 → 화면에서 안 쓴다.
- 그런데 `POST /api/chat`(`apps/web/src/app/api/chat/route.ts`)은 배포돼 있고 **인증·rate limit이 없다**.
  요청 본문의 `messages`를 그대로 OpenAI(`gpt-4o-mini`, `responses.create`)에 넘기며 `role: 'system'` 메시지도 막지 않는다.
- Vercel에 `OPENAI_API_KEY`가 있으면 **누구나 우리 키로 임의 프롬프트를 돌릴 수 있는 공개 프록시**다(비용·악용 위험).

## 완료 조건

- [ ] `ChatBot.tsx`, `lib/api/openAIchat.ts`, `app/api/chat/route.ts` 제거 (다른 참조 없는지 재확인)
- [ ] 웹에서 OpenAI를 더 안 쓰면 `apps/web`의 `openai` 의존성 제거, `apps/web/CLAUDE.md`의 "AI Chat" 설명 정리
- [ ] Vercel 환경변수 `OPENAI_API_KEY` 제거 (사용자 작업. 크롤링은 GitHub Actions secret을 따로 쓰므로 영향 없음 — 확인 후)
- [ ] OpenAI 대시보드 사용량에서 악용 흔적 확인, 의심되면 키 교체 (사용자 작업)
- [ ] lint·tsc·build 통과

## 로그

- 2026-12-21: 등록 (high). 코드 확인 — 인증·rate limit 없음
