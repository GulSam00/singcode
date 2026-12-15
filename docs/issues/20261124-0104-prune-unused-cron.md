---
id: 20261124-0104-prune-unused-cron
title: 쓰지 않는 크롤링 스크립트·워크플로 정리
status: done
priority: low
created: 2026-11-24
external:
---

## 맥락

`packages/crawling`과 `.github/workflows`에 지금은 돌지 않거나 의미가 없어 보이는 스크립트가 섞여 있다.
쓰는 것과 안 쓰는 것이 구분되지 않아서, 어떤 배치가 데이터를 바꾸는지 파악하기 어렵다.
그래서 **지우거나, 실행되지 않는 보관 폴더(예: `packages/crawling/src/_archive/`)로 옮긴다.**
보관 폴더는 tsconfig·lint 대상에서 빼고, `package.json` 스크립트와 워크플로에서 참조를 끊는다.

### 현재 구성 (2026-11-24 develop 기준)

**예약 실행 워크플로 (7개)**

| 워크플로                   | 주기               | 스크립트                                    |
| -------------------------- | ------------------ | ------------------------------------------- |
| `crawl_recent_tj`          | 매일 23:00 KST     | `recent-tj`, `tj-badges`                    |
| `update_ky_youtube`        | 매일 23:00 KST     | `ky-youtube`                                |
| `verify_ky_youtube`        | 매주 월 23:00 KST  | `ky-verify`                                 |
| `translation_jpn`          | 매일 19:00 KST     | `trans-jpn`                                 |
| `finalize_artist_of_month` | 매일 00:10 KST     | `finalize-artist`, `backfill-artist-images` |
| `backfill_artists`         | 매월 1일 10:00 KST | `backfill-artists`                          |
| `crawl_tj_chart`           | 매월 1일 10:00 KST | `tj-chart`                                  |

**수동 실행만 있는 워크플로**: `crawl_tj_all_number` (`tj-all-number`)

**워크플로 없이 `package.json` 스크립트만 있는 것**: `ky-open`(`findKYByOpen.ts`), `ky-update`(ky-youtube + ky-verify 병렬),
`remove-dead-songs`, `tj-chart-backfill`, `ig-recent-images`

**어디서도 참조하지 않는 파일**: `src/postAllOpenSongs.ts`, `src/postByRelease.ts`, `src/crawling/crawlTJSongByNumber.ts`
(파일명 기준 grep 결과. import 경로로 쓰이는지는 착수 시 다시 확인)

### 판단 기준

- 지운다: 참조가 없고 다시 쓸 일이 없는 일회성 스크립트
- 보관 폴더로 옮긴다: 지금은 안 돌지만 다시 쓸 수 있는 백필·복구 스크립트 (예: `tj-chart-backfill`, `remove-dead-songs`)
- 그대로 둔다: 예약 워크플로가 부르는 것, 앞으로 쓸 계획이 있는 것(`ig-recent-images`는 `20261026-2310` 게시 스크립트가 사용 예정)
- `finalize_artist_of_month`가 매일 도는 이유(월 경계 처리)를 확인하고, 매일일 필요가 없으면 주기를 줄인다

### 확정 목록 (2026-12-15 사용자 확인)

경로는 `packages/crawling/src/` 기준.

**삭제** (git 기록에 남는다)

| 대상                                                                                         | 이유                                                       |
| -------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| `postAllOpenSongs.ts` + `assets/allOpenprogress.json`, `assets/allOpenAlphaProgress.json`    | 초기 DB 구축(open API 음절 순회). 일회성                   |
| `postByRelease.ts`                                                                           | 초기 DB 구축(발매월 2007~2025 순회). 일회성                |
| `crawling/crawlTJSongByNumber.ts`                                                            | 참조 없는 헬퍼                                             |
| `cron/crawlTjChartBackfill.ts` + `tj-chart-backfill` + `assets/tjChartBackfillUnmatched.txt` | 2025-01~2026-07 백필 완료. 이후는 매월 `tj-chart`가 채운다 |
| `findKYByOpen.ts` + `ky-open`                                                                | 금영 open API 조회. YouTube 기반 `ky-youtube`로 대체됨     |

`findKYByOpen`·`postAllOpenSongs`·`postByRelease`가 사라지면서 `@repo/open-api` 의존성도 뺐다.

**보관** (`src/_archive/`, lint·타입 체크 제외, 손으로만 실행)

| 대상                                                           | 끊은 참조                    |
| -------------------------------------------------------------- | ---------------------------- |
| `cron/removeDeadTjSongs.ts` (사라진 TJ 곡 정리, 기본 미리보기) | `remove-dead-songs` 스크립트 |

`crawlAllTJSongByNumber.ts`(TJ 번호 전수)는 처음에 보관으로 옮겼다가 되살렸다. `recent-tj`는 실행 시점의
최신곡 페이지만 보므로, 크롤링이 멈춘 기간(예: 2026-11-05~22 Actions 중단)에 페이지에서 내려간 신곡은
번호 전수 크롤링으로만 메울 수 있다. `tj-all-number` 스크립트와 수동 워크플로 `crawl_tj_all_number.yml`을 그대로 둔다.

**유지**: 예약 워크플로 7개와 그 스크립트(`recent-tj`, `tj-badges`, `ky-youtube`, `ky-verify`, `trans-jpn`,
`finalize-artist`, `backfill-artist-images`, `backfill-artists`, `tj-chart`), `ky-update`, `ig-recent-images`와 `src/instagram/*`.
워크플로 주기는 바꾸지 않는다.

`finalize_artist_of_month`가 매일 도는 건 의도한 것이다. 확정이 멱등이라 여러 번 돌아도 결과가 같고,
1일 실행이 GitHub Actions 지연·실패로 밀리거나 빠져도 다음 날 실행이 메워준다. 주기를 줄이지 않는다.

**실행 로그**: 커밋돼 있던 `assets/tjAllNumberLog.txt`, `assets/tjAllNumberProgress.json`, `assets/tjBadgeErrors.txt`,
`assets/deadSongsRemoved.json`을 지우고 `.gitignore`로 다시 커밋되지 않게 한다.

## 완료 조건

- [x] 스크립트·워크플로별 유지 / 보관 / 삭제 목록 확정 (사용자 확인)
- [x] 삭제·보관 대상의 `package.json` 스크립트, 워크플로, import 참조 정리
- [x] 보관 폴더를 tsconfig·eslint·vitest 대상에서 제외
- [x] `packages/crawling/CLAUDE.md`의 스크립트 목록 갱신
- [x] `pnpm --filter crawling lint`, 타입 체크, `test` 통과

## 로그

- 2026-11-24: 등록
- 2026-12-15: 유지/보관/삭제 목록 확정. 일회성 스크립트 5종 삭제, `@repo/open-api` 의존성 제거
- 2026-12-15: `crawlAllTJSongByNumber`·`removeDeadTjSongs`를 `src/_archive/`로 옮기고 `tj-all-number`·`remove-dead-songs` 스크립트, `crawl_tj_all_number.yml` 제거. tsconfig `exclude`·eslint `ignores`에 추가(vitest는 `*.test.ts`만 잡아 따로 설정 불필요)
- 2026-12-15: 커밋돼 있던 실행 로그 4종(`tjAllNumberLog.txt`, `tjAllNumberProgress.json`, `tjBadgeErrors.txt`, `deadSongsRemoved.json`) 삭제 후 `.gitignore`에 추가. `assets/.gitkeep`으로 폴더 유지(`appendFileSync`는 폴더가 없으면 실패). 아티팩트 업로드는 `if-no-files-found: ignore`라 영향 없음
- 2026-12-15: `packages/crawling/CLAUDE.md` 스크립트 목록·`_archive` 설명 갱신. lint(0 errors), `tsc --noEmit`, vitest 19건 통과. 완료
- 2026-12-15: 사용자 요청으로 `crawlAllTJSongByNumber`를 `src/cron/`으로 되돌리고 `tj-all-number` 스크립트·`crawl_tj_all_number.yml` 복구. 누락 신곡 복구 수단이 이것뿐이라서. 진행 파일이 gitignore돼 매 실행이 구간 처음부터 돈다
