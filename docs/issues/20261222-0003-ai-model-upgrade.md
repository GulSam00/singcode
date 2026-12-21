---
id: 20261222-0003-ai-model-upgrade
title: 크롤링 AI 모델 교체 (금영 곡 일치 판정·일본곡 번역)
status: todo
priority: medium
created: 2026-12-21
external:
---

## 맥락

`packages/crawling`에서 OpenAI 모델을 쓰는 곳은 두 군데다(사용자 요청 범위). SDK는 `openai@^4.96`.

| 위치                             | 모델           | 쓰임                                                                                                                      | 실행                                      |
| -------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| `src/utils/validateSongMatch.ts` | `gpt-4o-mini`  | 금영 곡 일치 판정. 2353 이후 규칙 1차 판정으로 확정 못 한 경우만 호출, `temperature: 0`, `json_object`로 `{same, reason}` | 주 1회 `ky-youtube`(목) + `ky-verify`(월) |
| `src/utils/translateJpnToKo.ts`  | `gpt-5.4-mini` | 일본곡 제목·가수 한국어 번역                                                                                              | 주 2회 `trans-jpn`(월·목)                 |

`gpt-4o-mini`는 오래된 모델이고, 금영 판정에서 "우리(IN ANOTHER LIFE)" ↔ "내일의 우리"를 같은 곡으로 본 적이 있다(`20261217-2353`).
웹의 챗봇(`apps/web/src/app/api/chat`)은 이 이슈 범위가 아니다 → `20261222-0012-remove-public-chat-api`.

## 완료 조건

- [ ] 교체할 모델 결정: OpenAI 공식 문서로 현재 권장 소형 모델과 가격·지원 기능(JSON 출력, temperature 등)을 확인한다(기억으로 정하지 않는다)
- [ ] 두 곳의 모델 이름을 상수/환경변수(예: `KY_MATCH_MODEL`, `TRANS_JPN_MODEL`, turbo.json globalEnv 포함)로 빼서 코드 수정 없이 바꿀 수 있게
- [ ] 새 모델이 기존 파라미터를 지원하는지 확인 (일부 추론 모델은 `temperature`를 받지 않는다). 응답 형식이 깨지면 예외를 던지는 기존 계약 유지
- [ ] 교체 전후 비교: 2353의 알려진 판정 사례(우리 ↔ 내일의 우리, What's your dream?, 사랑한만큼 등)와 번역 표본(`TRANS_JPN_DRY_RUN=1`)
- [ ] `openai` SDK 메이저 업그레이드는 새 기능이 꼭 필요할 때만
- [ ] `packages/crawling/CLAUDE.md` 모델 표기 갱신

## 로그

- 2026-12-21: 등록. 범위는 크롤링 모델 두 곳(사용자 확인)
