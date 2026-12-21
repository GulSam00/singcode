---
id: 20261222-0003-ai-model-upgrade
title: AI 모델 점검 — 오래된 모델 교체, 안 쓰는 챗봇 정리
status: todo
priority: high
created: 2026-12-21
external:
---

## 맥락

OpenAI 모델을 쓰는 곳이 세 군데이고, 둘은 오래된 `gpt-4o-mini`다. SDK도 `openai@^4.96`(web·crawling)이다.

| 위치                                               | 모델           | 쓰임                                                        | 실제 사용                            |
| -------------------------------------------------- | -------------- | ----------------------------------------------------------- | ------------------------------------ |
| `packages/crawling/src/utils/validateSongMatch.ts` | `gpt-4o-mini`  | 금영 곡 일치 판정 (2353에서 규칙 1차 판정 뒤 애매한 경우만) | 주 1회 `ky-youtube` + 월 `ky-verify` |
| `packages/crawling/src/utils/translateJpnToKo.ts`  | `gpt-5.4-mini` | 일본곡 제목·가수 한국어 번역                                | 주 2회 `trans-jpn`                   |
| `apps/web/src/app/api/chat/route.ts`               | `gpt-4o-mini`  | 검색 화면 AI 챗봇                                           | **안 쓰임** — 아래 참고              |

**챗봇은 화면에 붙어 있지 않다.** `src/app/search/ChatBot.tsx`를 import하는 곳이 없고,
`lib/api/openAIchat.ts` → `POST /api/chat`도 ChatBot에서만 부른다. 그런데 `/api/chat`은 배포돼 있고
**인증·rate limit이 없다**(2026-12-21 코드 확인). 요청 본문의 `messages`를 그대로 OpenAI에 넘기며
`role: 'system'` 메시지도 막지 않는다. 즉 Vercel에 `OPENAI_API_KEY`가 있으면 **누구나 우리 키로 임의 프롬프트를 돌릴 수 있는 공개 프록시**다.
화면에서 쓰지 않으므로 모델 교체보다 **삭제가 먼저**다(우선순위 high).

## 완료 조건

- [x] `/api/chat` 인증·rate limit 여부 확인 — 둘 다 없음
- [ ] `ChatBot.tsx`·`openAIchat.ts`·`api/chat` 제거 (사용자 확인). 웹에서 OpenAI를 더 안 쓰면 `apps/web`의 `openai` 의존성과 Vercel `OPENAI_API_KEY`도 정리
- [ ] OpenAI 대시보드 사용량에서 `/api/chat` 악용 흔적 확인 (사용자)
- [ ] 교체할 모델 결정: OpenAI 공식 문서로 현재 권장 소형 모델·가격 확인 (기억으로 정하지 않는다). 다른 제공자로 옮길지도 함께 판단
- [ ] `validateSongMatch`·`translateJpnToKo`의 모델을 상수/환경변수(예: `KY_MATCH_MODEL`, `TRANS_JPN_MODEL`)로 빼서 코드 수정 없이 바꿀 수 있게
- [ ] 교체 전후 비교: 2353의 알려진 판정 사례(우리 ↔ 내일의 우리, What's your dream?, 사랑한만큼 등)와 번역 표본으로 결과 확인 — 번역은 `TRANS_JPN_DRY_RUN=1`
- [ ] 필요하면 `openai` SDK 메이저 업그레이드(structured output 등 새 기능이 필요할 때만)
- [ ] `packages/crawling/CLAUDE.md`·`apps/web/CLAUDE.md`의 모델 표기 갱신

## 로그

- 2026-12-21: 등록. 사용처 조사 — 챗봇이 화면에 연결돼 있지 않고, `/api/chat`이 인증 없는 공개 OpenAI 프록시임을 발견해 high로 올림
