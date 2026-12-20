---
id: 20261217-2143-crawling-workflow-hardening
title: 크롤링 워크플로 공통 개선 (설치 범위·타임아웃·권한·실행 주기)
status: doing
priority: medium
created: 2026-12-17
external:
---

## 맥락

`.github/workflows/`의 크롤링 워크플로 8개가 같은 설정 단계를 복사해 쓰고 있고, 공통으로 아래 문제가 있다.
`20261120-0058-actions-usage-analysis`(사용 시간 분석)와 함께 보면 효과를 수치로 확인할 수 있다.

| 항목            | 지금                                                                                                                                  | 제안                                                              |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| 의존성 설치     | `packages/crawling`에서 `pnpm install`. pnpm 워크스페이스 기본 동작상 Next.js 포함 전체가 설치될 가능성이 높다(실행 로그로 확인 필요) | `pnpm install --frozen-lockfile --filter crawling...` + pnpm 캐시 |
| Chrome 다운로드 | Puppeteer를 안 쓰는 워크플로(번역·차트·확정·백필)도 설치 때마다 Chrome을 받는다                                                       | 그 워크플로에 `PUPPETEER_SKIP_DOWNLOAD=true`                      |
| 실행 시간 상한  | `timeout-minutes` 없음 → 페이지 하나가 멈추면 6시간 기본 한도까지 돈다                                                                | 워크플로별 상한                                                   |
| 중복 실행       | 막는 장치 없음                                                                                                                        | `concurrency` 그룹                                                |
| 권한            | `update_ky_youtube`·`verify_ky_youtube`·`crawl_tj_all_number`가 `contents: write`인데 push 단계가 없다                                | `contents: read`                                                  |
| 런타임          | Node 20(2026-04 지원 종료), `pnpm/action-setup@v2`                                                                                    | Node 22, `action-setup@v4`                                        |
| 중복 코드       | 8개 파일에 설정 단계 약 20줄 반복                                                                                                     | composite action(`.github/actions/setup-crawling`)으로 묶기       |

**실행 주기** (사용자 요청, 2026-12-17 논의)

| 워크플로            | 현재       | 제안                                            | 이유                                                                                                                                                    |
| ------------------- | ---------- | ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `translation_jpn`   | 매일 19:00 | 주 2회 (예: 월·목)                              | 일본곡 한국어 검색 반영이 3~4일 늦어지는 정도. 미번역 곡은 다음 실행이 처리해 누락 없음. 매 실행 중국곡 약 2,100곡을 다시 조회·스킵하는 낭비도 줄어든다 |
| `update_ky_youtube` | 매일 23:00 | 주 1회, `verify_ky_youtube`(월요일)와 다른 요일 | Actions 시간 최대 후보. 금영 신곡 등록을 기다리는 효과도 있다(`20261217-2141-ky-number-safety` 참고)                                                    |

## 완료 조건

- [x] 실행 로그로 현재 설치 범위·시간 확인 (전체 워크스페이스 설치 여부, Chrome 다운로드 시간)
- [x] 공통 설정을 composite action으로 분리하고 8개 워크플로에 적용
- [x] `--frozen-lockfile --filter`, pnpm 캐시, `PUPPETEER_SKIP_DOWNLOAD` 적용
- [x] `timeout-minutes`, `concurrency`, 권한 최소화
- [x] Node 22, `pnpm/action-setup@v4`로 올림
- [x] `translation_jpn` 주 2회, `update_ky_youtube` 주 1회로 주기 변경 (요일 확정)
- [x] 예약 시각을 정각이 아닌 분으로 이동
- [ ] 수동 실행(`workflow_dispatch`)으로 각 워크플로 1회 확인
- [x] `packages/crawling/CLAUDE.md` 워크플로 표 갱신 (`translation_jpn`·`backfill_artists` 누락분 포함)

## 로그

- 2026-12-17: 등록 (크롤링 검토 결과 묶음 3)
- 2026-12-17: 예약 실행이 7.5~8시간 늦게 시작한 것을 확인해 "예약 시각을 정각이 아닌 분으로" 항목 추가
- 2026-12-20: 착수 (브랜치 `chore/crawling-workflow-hardening`)
- 2026-12-20: 실행 로그 확인(2026-12-19 `update_ky_youtube` 잡) — `pnpm install`이 `Scope: all 10 workspace projects`로 1,102개 패키지를 전부 설치, 설치 단계 26초 중 Chrome·headless shell 다운로드가 약 10초. 다른 잡의 설치 단계는 14~23초. 예약 실행은 12월 내내 정시보다 4~8시간 늦게 시작했다
- 2026-12-20: composite action `.github/actions/setup-crawling` 추가, 8개 워크플로 적용. `--filter '@repo/crawling...'`는 pnpm 9.0.0(루트 `packageManager`)에서 무시돼 전체 설치되므로 pnpm 9 최신판(9.15.9, 로컬 측정 309개)을 쓰도록 했다. pnpm store 캐시가 Puppeteer postinstall을 건너뛰게 만드는 문제(side-effects-cache)를 로컬에서 재현해 설치 시 꺼 두고, Puppeteer 워크플로는 `puppeteer browsers install chrome`을 한 번 더 돈다
- 2026-12-20: 타임아웃·`concurrency`·`contents: read` 적용, cron을 정각에서 이동, `translation_jpn` 월·목 KST 19:23, `update_ky_youtube` 목 KST 23:43로 변경. YAML 파싱·actionlint 1.7.7 통과
- 2026-12-20: 사용자 작업 대기: 머지 후 각 워크플로 수동 실행 확인
