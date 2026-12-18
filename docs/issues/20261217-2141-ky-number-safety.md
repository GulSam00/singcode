---
id: 20261217-2141-ky-number-safety
title: 금영 번호 크롤링 안전성 (일시 실패 시 번호 삭제·영구 누락, 1,000건 조회 한계)
status: doing
priority: high
created: 2026-12-17
external:
---

## 맥락

`20261124-0104` 작업 후 크롤링을 검토하다 발견했다. 금영 번호(`num_ky`)를 다루는 두 배치가
"페이지를 못 받음"과 "결과가 정말 없음"을 구분하지 않는다.

**1. 검증 배치가 맞는 번호를 지울 수 있다** — `src/cron/crawlYoutubeVerify.ts` + `src/crawling/isValidKYExistNumber.ts`

- kysing.kr 결과가 비면(사이트 장애·차단·렌더링 실패 포함) `false`를 돌려주고, 검증 배치는 그 곡의 `num_ky`를 null로 덮어쓴다.
- AI 검증(`validateSongMatch`)의 오판도 같은 경로로 번호를 지운다.
- 금영 사이트가 한동안 불안정하면 매주 월요일에 번호가 대량으로 사라질 수 있다.

**2. 수집 배치가 일시 실패를 영구 실패로 기록한다** — `src/cron/crawlYoutube.ts`

- YouTube 접속이 실패해도 `scrapeSongNumber`가 null을 돌려주고, 이를 "결과 없음"과 같이 보고 `invalid_ky_songs`에 넣는다.
- 이 목록에 든 곡은 다시 시도하지 않는다.
- TJ 신곡이 들어온 당일 밤에 바로 검색하므로, 금영이 아직 등록하지 않은 곡도 영구 실패로 남는다.
  이슈 `20261027-1001`의 "신곡 KY 확인율 약 10%"가 이 구조 때문일 가능성이 있다.

**3. 조회가 1,000행에서 잘린다**

Supabase API는 한 번에 최대 1,000행을 돌려주는데(코드 주석에도 있다), 아래 조회는 페이지를 나눠 읽지 않는다.

| 함수 (`src/supabase/getDB.ts`)            | 잘리면                                                                                                 |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `getInvalidKYSongsDB`                     | 실패 목록 1,000건 이후의 곡을 처음 보는 곡으로 알고 **매일** YouTube 검색·AI 검증을 다시 돌린다        |
| `getVerifyKySongsDB`                      | 이미 검증한 곡을 **매주** 다시 검증한다                                                                |
| `getSongsKyNullDB`, `getSongsKyNotNullDB` | 최근 1,000곡만 대상이 되고 오래된 곡은 처리되지 않는다. 검증 배치의 `index >= 5000` 상한은 닿지 않는다 |

실제로 넘었는지 먼저 확인한다(사용자 실행).

```sql
select (select count(*) from invalid_ky_songs) invalid, (select count(*) from verify_ky_songs) verified;
```

**2026-12-17 확인 결과**: `invalid_ky_songs` 39,975건, `verify_ky_songs` 39,108건. 둘 다 1,000건을 크게 넘는다.

- 수집 배치가 아는 실패 곡은 39,975건 중 약 1,000건(정렬 없이 잘림)뿐이라, 대상 1,000곡 대부분을 **매일 다시 검색**한다.
  Actions 사용 시간(`20261120-0058`)의 유력한 원인이다.
- 검증 배치도 같은 이유로 최근 1,000곡 대부분을 **매주 다시 검증**한다(페이지 로드 + AI 호출).
- **함정**: 잘리는 1,000건은 정렬이 없어 대개 오래된 행이다. 그래서 최근에 실패한 신곡은 우연히 매일 재시도되고 있다.
  1,000건 제한만 고치면 2번(영구 실패)이 그대로 드러나 신곡 금영 번호가 더 안 잡힌다. **재시도 정책과 함께 고쳐야 한다.**
- 중복 행이 쌓였는지, 두 테이블에 함께 든 곡이 있는지 아래 SQL로 확인했다. 결과: 중복 0, 겹침 0.
  `songs` 79,095곡 중 `num_ky is null`이 39,985곡이고, 그중 39,975곡이 이미 실패 목록에 있다(**미시도 10곡**).
  번호가 있는 39,110곡 중 39,108곡이 검증 완료다(**미검증 2곡**). 즉 매일·매주 돌리는 일의 거의 전부가 재처리다.
- 재시도 정책은 전체 4만 곡이 아니라 **최근 곡에 한정**한다(예: 생성 90일 이내 곡을 7일 간격으로 재시도).
  오래전에 실패한 곡은 금영에 실제로 없을 가능성이 높아 다시 돌릴 가치가 낮다.

```sql
select
  (select count(*) - count(distinct id) from invalid_ky_songs) invalid_dup,
  (select count(*) - count(distinct id) from verify_ky_songs) verified_dup,
  (select count(*) from invalid_ky_songs i join verify_ky_songs v using (id)) both_tables,
  (select count(*) from songs) songs_total,
  (select count(*) from songs where num_ky is null) ky_null;
```

**기타**: `isValidKYExistNumber`가 `timeout: 0`으로 페이지를 열어 무한 대기할 수 있다. `crawlYoutubeVerify`는 `browser.close()`를 await하지 않는다.

## 결정 (2026-12-17, 사용자 확인)

재시도 기록은 `verify_ky_songs`가 아니라 **`invalid_ky_songs`에 컬럼을 추가**해서 한다. 두 테이블을 합치지 않는다.

- `verify_ky_songs` = 번호가 **있고** 맞다고 확인된 곡 (검증 배치 `ky-verify`)
- `invalid_ky_songs` = 번호가 **없고** 찾다가 실패한 곡 (수집 배치 `ky-youtube`) ← 재시도 대상

```sql
alter table public.invalid_ky_songs
  add column if not exists last_tried_at timestamptz not null default now(),
  add column if not exists try_count int not null default 1;
```

수집 배치 동작:

1. 대상 = `num_ky is null`인 곡 중
   - 실패 목록에 없는 곡(첫 시도), 또는
   - 실패 목록에 있고, **최근 곡**(생성 90일 이내)이며, `last_tried_at`이 7일 이상 지났고, `try_count`가 상한(5) 미만인 곡
2. 다시 실패 → 새 행 대신 `last_tried_at = now()`, `try_count + 1`로 갱신
3. 성공 → `num_ky`를 채우고 실패 목록에서 그 행 삭제
4. 페이지를 못 받음(일시 장애) → 아무것도 기록하지 않음

대상 선정은 DB 쪽(SQL 함수 등)에서 해서, 4만 행을 통째로 가져와 메모리에서 거르는 구조(1,000행 제한 문제)를 없앤다.
검증 배치도 "번호 있음 + 검증 목록에 없음"을 DB 쪽에서 고른다.
검증 실패로 번호를 지운 곡은 `num_ky is null` + 실패 목록에 없음 → 수집 배치의 첫 시도 대상이 되므로 따로 기록하지 않는다.

**배포 순서 주의**: 저장소 기본 브랜치가 `develop`이라 예약 워크플로는 develop 코드로 돈다.
SQL(컬럼·함수)을 운영 DB에 먼저 실행한 뒤 코드를 develop에 머지해야 한다. 순서가 바뀌면 다음 23:00 실행이 깨진다.

## 완료 조건

- [x] 위 SQL로 `invalid_ky_songs`·`verify_ky_songs` 건수 확인 (사용자)
- [x] 중복·겹침 확인 SQL 실행 (사용자)
- [x] 페이지 로드 실패·타임아웃과 "결과 없음"을 구분. 로드 실패는 건너뛰기만 하고 DB를 건드리지 않음
- [x] 검증 배치는 "다른 곡이 확인됨"처럼 명확한 불일치일 때만 `num_ky`를 지움 (또는 지우지 않고 별도 표시)
- [x] `invalid_ky_songs`에 `last_tried_at`·`try_count` 추가, 최근 곡만 재시도 (위 결정). SQL 파일 작성, 실행은 사용자
- [x] 1,000행 제한을 넘는 조회를 페이지 단위(`range`)로 읽거나, 제외 조건을 DB 쿼리로 옮김
- [x] `timeout: 0` 제거, 브라우저 정리를 `try/finally` + `await`로
- [x] `packages/crawling/CLAUDE.md` 반영
- [x] 운영 DB에 `apps/web/ky-invalid-retry.sql` 실행 (사용자)
- [ ] develop 머지 후 첫 `ky-youtube`·`ky-verify` 실행이 초록불이고 처리 곡 수가 수십 곡 수준인지 확인

## 로그

- 2026-12-17: 등록 (크롤링 검토 결과 묶음 1)
- 2026-12-17: 건수 확인 — invalid 39,975 / verified 39,108. 1,000행 제한에 걸려 매일·매주 재처리 중. 제한만 고치면 신곡 재시도가 사라지므로 재시도 정책과 묶어서 처리
- 2026-12-17: 중복 0·겹침 0 확인. songs 79,095 / ky_null 39,985(미시도 10곡) / 검증 대상 미검증 2곡. 재시도는 최근 곡에 한정하기로 방향 정리
- 2026-12-17: 착수. 재시도 기록은 `invalid_ky_songs` 컬럼 추가로 결정(사용자). 브랜치 `fix/ky-number-safety`
- 2026-12-17: 구현 — 조회 결과를 `found`/`not_found`/`match`/`mismatch`/`error` 판별 유니온으로 바꿈(`KyYoutubeSearchResult`, `KyNumberCheckResult`). `error`(타임아웃 30초·HTTP 오류·YouTube 동의/차단 화면·AI 판정 실패)는 두 배치 모두 DB를 건드리지 않음. `validateSongMatch`의 빈 응답·형식 오류도 "불일치"가 아니라 예외로 올림
- 2026-12-17: 검증 배치에서 금영 검색 결과가 **비어 있는** 경우는 번호를 지우지 않고 로그만 남기고, 검증 목록에도 넣지 않아 다음 주에 다시 확인하도록 함. 빈 결과는 사이트 개편·부분 렌더링·차단 페이지와 구분할 수 없어 "다른 곡이 확인됨"만 지우는 쪽이 안전하다고 판단. 이런 곡이 계속 남으면 로그(`KY 검색 결과 없음 → 번호 유지`)로 따로 정리한다
- 2026-12-17: 대상 선정을 DB 함수로 이동 — `apps/web/ky-invalid-retry.sql`(컬럼 추가 + `get_ky_crawl_targets` + `get_ky_verify_targets`, service_role만 실행). 로컬 Postgres 16에서 문법·대상 선정·권한·재실행 확인. 배치 한도는 `KY_CRAWL_LIMIT`(500)·`KY_VERIFY_LIMIT`(1000), 재시도는 `KY_RECENT_DAYS`(90)·`KY_RETRY_DAYS`(7)·`KY_MAX_TRIES`(5). 전부 오류거나 RPC가 실패하면 exit code 1
- 2026-12-17: `packages/crawling/CLAUDE.md` 금영 배치 섹션 갱신
- 2026-12-17: 사용자 작업 대기: apps/web/ky-invalid-retry.sql 실행 후 develop 머지 (예약 워크플로가 develop 코드로 돌아 SQL이 먼저여야 함. 실행 뒤 파일 끝 확인 쿼리로 대상 수·권한 확인)
- 2026-12-17: 운영 DB에 SQL 실행(사용자). 5-4 권한 확인: 두 함수 모두 anon·authenticated false, service_role true. 이제 develop 머지 가능
- 2026-12-17: #362 develop 머지 (운영 SQL 실행 후)
- 2026-12-17: **가정 정정** — 머지 직전 실행 로그(2026-12-16 `ky-youtube`)를 보니 `ky가 null인 대상 곡: 39976개`, `이미 실패한 곡: 39975개`로 **1,000행에서 잘리지 않았다**(이 프로젝트는 PostgREST 최대 행 수가 1,000보다 크다). 따라서 "1,000행 제한 때문에 매일·매주 재처리, Actions 시간의 주범"이라는 위 분석은 틀렸다. 실제로는 1곡만 처리하고 1분 안에 끝났다(`ky-verify`도 미검증 10곡, 약 2분). 이번 변경의 효과는 재처리 감소가 아니라 ① 일시 오류에 번호 삭제·영구 실패 방지 ② 최근 곡 재시도 ③ 4만 행을 통째로 받던 조회를 DB 함수로 옮긴 것(행 수가 늘어도 안전)이다
- 2026-12-18: 머지 후 첫 `ky-youtube`(32d5031) 초록불, 약 1분. 대상 10곡(첫 시도 10·재시도 0) → 성공 2, 실패 기록 7, DB 오류 1(번호 중복, `20261217-2353`에서 처리). `ky-verify`는 다음 월요일 실행에서 확인
