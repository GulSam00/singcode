# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Overview

일회성 데이터 수집/처리 스크립트 모음. 빌드 결과물을 배포하지 않으며, `tsx`로 스크립트를 직접 실행한다.

## Commands

```bash
pnpm ky-youtube        # 빈 KY 번호 수집: manana 금영 목록 → 없으면 YouTube 영상 여러 개 → kysing 확인 + AI 검증
pnpm ky-verify         # 기존 KY 번호의 실제 존재 여부 재검증 (체크포인트 지원)
pnpm ky-update         # ky-youtube + ky-verify 병렬 실행
pnpm ky-audit          # songs 전체 KY 번호 1회 점검 (있으면 검증, 없으면 찾기, 기본 미리보기, 이어 하기)
pnpm ky-fix            # 점검의 "틀림 의심" 번호 고치기 (KY_FIX_STEP=plan 기본 | apply | revert)
pnpm ky-manana         # TJ 차트에 오른 곡의 빈 금영 번호를 manana 후보 + kysing 확인으로 채움 (기본 미리보기, KY_MANANA_APPLY=true로 저장)
pnpm recent-tj         # TJ 월별 신곡 API로 최신곡 수집 (RECENT_TJ_SEARCH_YM, RECENT_TJ_DRY_RUN=true)
pnpm tj-all-number     # TJ 번호 구간 전수 크롤링 (START_NUMBER~END_NUMBER, 누락 신곡 복구용)
pnpm tj-badges         # TJ 반주 버전 뱃지(MV/MR/LV/60) 수집 (badges가 null인 곡만)
pnpm tj-chart          # TJ 공식 차트(TOP100) 전월분 수집
pnpm backfill-artists  # songs.artist에서 artists 마스터 테이블 백필
pnpm backfill-artist-images # artists.image_url을 Deezer 공개 API로 채움 (키 불필요)
pnpm song-images      # TJ 신곡 API 표지·가수 사진 → WebP 70 → Storage song-images (기본 드라이런, SONG_IMAGE_APPLY=true로 기록)
pnpm song-images-purge # 출처별 곡 이미지 삭제 (SONG_IMAGE_PURGE_SOURCE, 기본 미리보기)
pnpm song-images-deezer # TJ에 표지 없는 곡을 외부 출처에서 찾아 보기 (드라이런 전용, SONG_IMAGE_COVER_SOURCE=deezer|caa)
pnpm song-images-covers # TJ에 표지 없는 곡에 Deezer 표지 저장 (기본 드라이런, SONG_IMAGE_APPLY=true로 기록)
pnpm finalize-artist   # 이달의 아티스트 월간 확정 (지난달 투표 집계 → 순위 저장)
pnpm trans-jpn         # 일본곡 제목/아티스트 한국어 번역 (TRANS_JPN_DRY_RUN=1로 미리보기)
pnpm ig-recent-images  # 지난 한 주(일~토) TJ 신곡으로 인스타그램용 TJ·KY 이미지 생성 (IG_POST_DATE로 게시일 지정, 신곡이 없으면 건너뜀)
pnpm ig-chart-images   # 수요일 게시용: 직전 일~토 TJ 인기곡 순위로 장르별 1~10위 이미지 한 장씩 생성 (IG_CHART_GENRES)
pnpm ig-chart-publish  # 인기곡 이미지를 Buffer 캐러셀 하나로 게시 (IG_PUBLISH_MODE, ig-publish와 같은 모드)
pnpm ig-artist-images  # 지난달 이달의 아티스트(확정 1위)로 인스타 결과 이미지 한 장 생성 (IG_ARTIST_MONTH=YYYY-MM)
pnpm ig-artist-publish # 그 이미지를 Buffer로 게시, queue면 게시 달 1일 18:00 KST로 예약 (IG_PUBLISH_MODE)
pnpm ig-publish        # 만든 이미지를 Buffer로 인스타그램에 게시 (IG_PUBLISH_MODE=preview|draft|queue|now, 기본 preview)
pnpm test              # vitest 실행
pnpm lint              # ESLint
pnpm format            # Prettier 포맷
```

스크립트는 반드시 **`packages/crawling/`** 디렉토리에서 실행해야 한다. 로그 파일 및 assets 경로가 상대 경로 기준이기 때문.

실행 중에 생기는 로그·진행 파일(`tjBadgeErrors.txt`, `tjAllNumberLog.txt`, `tjAllNumberProgress.json`, `deadSongsRemoved*.json`)은 루트 `.gitignore`로 커밋에서 뺀다. 스크립트가 `fs.appendFileSync`로 바로 쓰므로 `src/assets/` 폴더는 `.gitkeep`으로 유지한다.

### 보관 스크립트 (`src/_archive/`)

지금은 돌리지 않지만 복구용으로 남겨둔 스크립트. `package.json` 스크립트와 워크플로가 없고, tsconfig `exclude`·eslint `ignores`에 들어 있어 **lint·타입 체크를 받지 않는다**(import하는 헬퍼가 바뀌어도 깨진 줄 모른다). 쓰기 전에 파일 상단 주석의 실행 방법을 보고, 임시로 include해 `tsc --noEmit`부터 확인한다. 실행은 `packages/crawling/`에서 `pnpm exec tsx src/_archive/<파일>.ts`.

| 파일                   | 용도                                                                              |
| ---------------------- | --------------------------------------------------------------------------------- |
| `removeDeadTjSongs.ts` | TJ에서 사라진 번호의 곡 정리 (기본 미리보기, `DEAD_SONGS_APPLY=true`로 실제 삭제) |

일회성으로 끝난 스크립트(초기 DB 구축 `postAllOpenSongs`·`postByRelease`, 금영 open API 조회 `findKYByOpen`, 차트 백필 `crawlTjChartBackfill`)는 지웠다. 필요하면 git 기록에서 꺼낸다.

## Environment Variables

`.env` 파일 필요 (루트가 아닌 `packages/crawling/`에 위치):

```
SUPABASE_URL=
SUPABASE_KEY=
OPENAI_API_KEY=
BUFFER_API_KEY=   # ig-publish만 쓴다. Actions에서는 secret으로 넘긴다
```

## Architecture

### 데이터 흐름

모든 스크립트는 **Supabase `songs` 테이블**을 중심으로 동작한다.

```
[songs 테이블]
  title, artist, num_tj(TJ번호), num_ky(KY번호)

주요 목표: num_ky가 null인 곡에 KY 번호를 채우는 것
```

**KY 번호 수집 (메인 파이프라인)**

```
crawlYoutube.ts (pnpm ky-youtube)
  └─ getKyCrawlTargetsDB()        # RPC get_ky_crawl_targets — 대상 선정은 DB에서
  └─ fetchKyCatalog()             # utils/kyCatalog.ts — manana 금영 전체 목록(약 5.7만 곡, 40초). 실패하면 YouTube만
  └─ findKyNumber()               # crawling/kyNumberFinder.ts — 후보 순서(2026-12-29 사용자 결정)
       1. manana 목록에서 제목 키가 겹치는 곡 → pickKyCandidates 최대 3개
       2. 없으면 YouTube @KARAOKEKY 채널 검색 결과 영상 5개(KY_YOUTUBE_RESULTS)의 번호  # crawling/youtubeKySearch.ts
     └─ 후보마다 checkKYNumber()  # crawling/isValidKYExistNumber.ts — kysing.kr에서 번호 확인
          └─ validateSongMatch()  # 규칙 1차 판정(songMatchPrecheck) → 애매하면 OpenAI gpt-6-luna
     └─ featCreditsDiffer()       # 일치여도 feat. 참여 가수가 다르면 다른 반주 버전이라 제외
  └─ decideCrawlAction()          # utils/kyBatch.ts — success / fail / skip
  └─ success: updateSongKyNumDB() → decideSaveAction()
       ok        → deleteInvalidKYSongDB()
       duplicate → upsertInvalidKYSongDB()  # 23505: 다른 곡이 이미 가진 번호 = 실패
       error     → 아무것도 기록하지 않음
  └─ fail:    upsertInvalidKYSongDB()   # last_tried_at = now, try_count + 1
  └─ skip:    아무것도 기록하지 않음      # 페이지 로드 실패·타임아웃·AI 판정 실패
```

**KY 번호 검증 (기존 데이터 재확인)**

```
crawlYoutubeVerify.ts (pnpm ky-verify)
  └─ getKyVerifyTargetsDB()       # RPC get_ky_verify_targets — num_ky 있음 + verify_ky_songs에 없음
  └─ checkKYNumber() → decideVerifyAction()
       match     → postVerifyKySongsDB()
       mismatch  → num_ky = null   # 금영 페이지가 떴고 다른 곡이 확인됐을 때만
       not_found → 유지, 로그만     # 빈 결과는 사이트 장애와 구분할 수 없어 지우지 않는다
       error     → 아무것도 안 함
```

**금영 배치 규칙** (이슈 `20261217-2141`)

- 조회 결과는 판별 유니온(`KyYoutubeSearchResult`, `KyNumberCheckResult`)이다. **`error`(페이지를 못 받음)와
  `not_found`(결과가 정말 없음)를 섞으면 안 된다** — 섞이면 일시 장애에 맞는 번호가 지워지거나 영구 실패로 남는다.
  `validateSongMatch`도 응답이 깨지면 `false`가 아니라 예외를 던진다.
- 대상 선정은 `apps/web/ky-invalid-retry.sql`의 DB 함수가 한다. 테이블을 통째로 받아 메모리에서 거르면
  PostgREST 1,000행 제한에 잘린다(실패·검증 목록이 각 4만 행). 함수 실행 권한은 service_role뿐이다.
- 재시도: `invalid_ky_songs`의 곡은 **생성 90일 이내 + 마지막 시도 7일 경과 + 시도 5회 미만**일 때만 다시 돈다.
- 환경변수: `KY_CRAWL_LIMIT`(기본 500), `KY_VERIFY_LIMIT`(1000), `KY_RECENT_DAYS`(90), `KY_RETRY_DAYS`(7), `KY_MAX_TRIES`(5),
  `KY_YOUTUBE_RESULTS`(5), `KY_CRAWL_MAX_MINUTES`(50 — 후보마다 kysing을 열어 대상이 많으면 60분 제한을 넘는다. 남은 곡은 기록 없이 다음 주로).
- **금영 사이트 제목 검색은 쓰지 않는다**(2026-12-29 사용자 결정). kysing.kr은 번호 확인에만 쓴다.
- manana 목록은 금영 신곡 반영이 두 달쯤 늦다(2026-12-29 기준 최신 2026-11-01). 신곡은 YouTube 단계가 찾는다.
- **번호 중복(23505, `songs_num_ky_key`)은 실패다.** 그 번호를 다른 곡이 이미 가졌으니 이 곡의 번호가 아니다(대개 AI 오판정).
  DB 오류로 두면 실패 목록에 들어가지 않아 같은 곡이 **매일** 검색·AI 판정·저장 실패를 반복한다. 다른 DB 오류는 기록하지 않는다.
- **보이지 않는 문자는 검색·비교 전에 지운다**(`utils/normalizeInvisible.ts`). TJ 제목·가수에 U+200B(폭 없는 공백)·U+FE0F(이체자 선택자)
  등이 섞여 있다. YouTube 검색어와 `checkKYNumber`의 AI 비교 양쪽(TJ·금영 값 모두)에 적용하고, `songs`의 DB 값은 바꾸지 않는다.
  이모지 글자와 한글·가나·한자는 남긴다.
- 처리한 곡이 모두 오류였거나 대상 조회 RPC가 실패하면 exit code 1로 끝난다(Actions 빨간불).

**차트곡 금영 번호 백필** (`pnpm ky-manana`, 수동)

```
backfillKyByManana.ts
  └─ fetchTjChart(장르, 기간)          # 기본: 어제까지 28일, 12개 장르 100위 안
  └─ getSongsByNumTjDB() → num_ky 빈 곡만, 순위 높은 순
  └─ findKyNumber()                   # crawling/kyNumberFinder.ts (YouTube 없이)
       └─ manana 금영 전체 목록에서 제목 키로 찾기   # utils/kyCatalog.ts
       └─ pickKyCandidates()          # utils/kyMananaCandidates.ts — 규칙 일치 → 제목 같음 → 가수 같음 순, 최대 3개
       └─ getSongsByNumKyDB()         # 이미 다른 곡이 가진 번호는 건너뜀
       └─ checkKYNumber()             # ky-youtube와 같은 kysing 확인 + 규칙/AI 판정
       └─ featCreditsDiffer()         # 일치여도 feat. 참여 가수가 다르면 다른 반주 버전이라 제외. 처음 남은 match 채택
  └─ out/ky-manana/<기간>.tsv          # 결과·후보별 확인 기록
```

- 왜 따로 있나: 예전 ky-youtube는 YouTube 채널 검색의 **첫 영상**만 봤다(지금은 manana → 영상 5개). 유명한 옛 곡은 다른 가수 버전이 먼저 나와
  (Creep → 로이킴, Let It Go → 효린) 실패로 남고, 실패곡은 생성 90일 이내만 재시도라 다시 돌지 않는다.
- manana는 비공식이라 **후보 출처일 뿐**이다. 예전 `findKYByOpen`처럼 manana 결과를 바로 저장하지 않는다.
- **feat. 참여 가수가 다르면 저장하지 않는다.** 규칙 판정은 feat 꼬리를 지우고 비교해 리믹스·솔로판을 같은 곡으로 본다
  (Despacito ↔ "Feat.Daddy Yankee,Justin Bieber", Lay Me Down ↔ John Legend 빠진 판). 규칙 판정은 ky-verify와 함께 쓰므로 번호 찾기(findKyNumber — ky-youtube·ky-manana·ky-audit)에서만 막는다.
- `OPENAI_API_KEY`가 없으면 규칙으로 확정되지 않는 후보는 오류로 남고 저장하지 않는다.
- 실행은 Actions `ky_manana_backfill.yml`(수동, 기본 미리보기, 결과 TSV는 아티팩트 30일). 미리보기를 보고 `apply`를 켜 다시 돌린다.
- kysing.kr 첫 요청은 쿠키 검사 페이지(HTTP 403)가 잡혀 `fetchKySong`이 오류면 한 번 더 연다(ky-youtube·ky-verify도 같은 함수).
- **kysing에는 문서 하나만 요청한다.** 번호 페이지를 그냥 열면 그림·글꼴·스크립트까지 약 90번 요청해 HTTP 429(요청 과다)로 막힌다
  (2026-12-29 전체 점검 1회차: 9,369곡 중 8,792곡 429). 결과 표는 서버가 그린 HTML에 있으므로 요청 가로채기로 문서만 받고,
  쿠키 검사 문서(`/cupid.js`)가 오면 그때만 스크립트를 허용해 쿠키를 굽고 다시 연다. 같은 탭의 YouTube 검색은 거르지 않는다.
  모든 탭이 요청 간격 `KY_MIN_INTERVAL_MS`(1000)를 함께 지키고, 429면 30·60·120초(Retry-After 우선) 쉬고 다시 연다.
- 미리보기에서 확인한 곡만 저장하려면 `KY_MANANA_ONLY=TJ:KY,…`(워크플로 `only`). 차트를 다시 받지 않고 그 곡만 보며, kysing 확인 번호가 적힌 번호와 같을 때만 저장한다(AI가 새로 일치라고 한 곡·번호는 저장 안 함).
- 환경변수: `KY_MANANA_APPLY`, `KY_MANANA_ONLY`, `KY_MANANA_FROM`/`KY_MANANA_TO`, `KY_MANANA_GENRES`, `KY_MANANA_TOP`(100), `KY_MANANA_LIMIT`(300), `KY_MANANA_OUT_DIR`.

**전체 곡 금영 번호 1회 점검** (`pnpm ky-audit`, 수동 `ky_audit.yml`)

```
auditKyNumbers.ts
  1단계 (약 3분, 네트워크는 목록·DB 조회뿐)
  └─ fetchKyCatalog() + getAllSongsForKyAuditDB()   # songs 전체를 1,000행씩
  └─ planKyAudit()                                   # utils/kyAuditPlan.ts (순수 함수)
       번호 있음: verified_rule(규칙으로 일치, 끝) / suspect(애매) / not_in_catalog(manana에 없는 번호)
       번호 없음: filled_rule(규칙 일치 후보 하나, kysing 안 감) / candidate(후보 있음) / no_candidate(끝)
  └─ out/ky-audit/plan-summary.json                  # 집계와 2단계 예상 시간
  2단계 (오래 걸림, kysing 페이지당 약 4초, 동시 2)
  └─ suspect·not_in_catalog → checkKYNumber()        # 맞음이면 apply 때 verify_ky_songs 기록. 틀림은 리포트만(지우지 않음)
  └─ candidate → findKyNumber() (YouTube 없이)        # 확인되면 apply 때 songs.num_ky 저장
  └─ out/ky-audit/results.tsv, done.txt             # done.txt에 있는 곡은 다음 실행이 건너뛴다
```

- **kysing은 분당 약 30회를 넘으면 HTTP 429 + Retry-After 600초로 막는다**(2026-12-30 실측, 1초 간격에서 30~40번째 요청). 요청 간격 기본값을
  `KY_MIN_INTERVAL_MS`=2500(분당 24회)으로 둔다. 이 간격이 동시 작업자 수와 상관없이 전체 속도를 정한다.
- **2단계도 기본은 manana 값으로 판정한다(`KY_AUDIT_SOURCE=manana`, 워크플로 `source`).** 간격 2.5초에서도 kysing이 20번쯤마다 600초씩 막아
  (2026-12-30 3회차: 150분에 211곡, 429 25회) 1.5만 곡이면 150시간이 넘는다. 애매한 기존 번호와 빈 번호 후보는 manana 목록의 제목·가수로
  규칙/AI 판정하고(`mananaLookup` → `judgeKyLookup`), manana에 없는 번호(not_in_catalog)만 kysing으로 본다(`kysing_interval_ms` 30000 권장).
  매주 크롤링(ky-youtube)은 그대로 kysing을 연다.
- **빈 번호도 규칙 일치면 kysing을 열지 않는다(`filled_rule`).** manana 후보 중 규칙 일치·feat 같음·다른 곡이 안 가진 번호가 딱 하나면
  결과에 "저장 예정"으로 바로 남기고, 저장은 `ky-fix fill`이 한다. 둘 이상이면(같은 곡의 여러 반주 번호) kysing으로 가린다.
- **규칙으로 일치한 번호는 kysing을 다시 열지 않는다.** manana 목록은 금영 자체 데이터를 옮긴 것이라, 제목·가수가 규칙으로 같으면 확인 끝이다.
  그래야 8만 곡이 며칠이 아니라 몇 시간에 끝난다. 애매한 곡만 kysing(공식)과 AI가 본다.
- manana는 가수 이름을 표시 폭에서 잘라 보낸다("이찬원" → "이찬", "Lewis Capaldi" → "Lewis Capald", 점이 없을 때도 있음).
  `untruncateMananaSong`이 TJ 주 가수(괄호·feat 뗀 것)로 시작하면 TJ 이름으로 본다. kysing 값은 잘리지 않는다.
- 2026-12 인기곡 544곡 표본: 규칙 일치 346, 애매 29, 목록에 없는 번호 13, 후보 있음 131, 후보 없음 25. 애매한 곡은 대부분
  한글·영문 표기 차이(데이식스 ↔ DAY6)이고 kysing은 "DAY6(데이식스)"처럼 병기해 규칙으로 풀린다.
- **틀린 기존 번호는 점검이 지우지 않는다.** 고치기는 `pnpm ky-fix`(아래)를 따로 켜야 한다(ky-verify의 자동 삭제와 다르다).
- 이어 하기: Actions 캐시(`ky-audit-<preview|apply>-*`)에 `out/ky-audit/`을 저장한다. 미리보기와 저장은 캐시가 따로다. 캐시는 7일 쓰지 않으면 지워진다.
- 한 탭으로 수천 페이지를 열면 Chrome 메모리가 늘어 실행 서버가 통째로 멈출 수 있다. `KY_AUDIT_TASKS_PER_PAGE`(200)곡마다 탭을 새로 열고, 100곡마다 로그에 여유 메모리를 찍는다.
  서버가 죽으면 저장 단계(캐시)까지 못 가 그 회차 진행분을 잃으므로, 길게 돌리기보다 `max_minutes`를 줄여 여러 번 돌리는 편이 안전하다.
- 환경변수: `KY_AUDIT_APPLY`, `KY_AUDIT_TASKS_PER_PAGE`, `KY_AUDIT_PLAN_ONLY`, `KY_AUDIT_KINDS`, `KY_AUDIT_MAX_MINUTES`(330), `KY_AUDIT_LIMIT`, `KY_AUDIT_CONCURRENCY`(2, 최대 4), `KY_AUDIT_OUT_DIR`.

**틀린 기존 번호 고치기** (`pnpm ky-fix`, 수동 `ky_fix.yml`)

```
fixKyNumbers.ts
  plan (기본, DB 안 바뀜)
  └─ out/ky-audit/results.tsv의 "틀림 의심" → pickAuditMismatches()   # utils/kyFixPlan.ts
  └─ findKyNumber(manana → YouTube, exclude=틀린 옛 번호)
       찾음 → 교체 / 후보 없음·모두 탈락 → 비움 / 확인 실패 → 보류(다음 plan이 다시 봄)
  └─ out/ky-fix/fix-plan.tsv                     # 사람이 보고 apply를 정한다
  apply (DB 수정)
  └─ DB 값 다시 읽기 → planKyFix()               # 점검 때 번호와 다르면 손대지 않음
  └─ 1. 바꿀·비울 곡의 옛 번호를 모두 null → 2. 새 번호 넣기   # num_ky unique라 뒤바뀐 번호는 이 순서여야 한다
  └─ DB 작업마다 out/ky-fix/fix-log.tsv에 옛 번호·바꾼 뒤 번호
  └─ 교체한 곡 → verify_ky_songs / 비운 곡 → invalid_ky_songs 기록 + verify_ky_songs에서 뺌
  revert (DB 수정)
  └─ fix-log.tsv → planKyRevert()                 # 지금 값이 수정 때 넣은 값인 곡만 옛 번호로
```

- plan도 점검처럼 **manana 목록에 있는 번호는 manana 값으로 판정**하고, 없는 번호(YouTube 후보 등)만 kysing을 연다(`kysing_interval_ms` 기본 30000).
- `KY_FIX_SKIP_SAME_TITLE`(워크플로 `skip_same_title`, 기본 켬): 금영 제목이 TJ 제목과 같은 틀림 의심은 plan에서 뺀다(`isSameTitleMismatch`).
  2027-01-01 점검의 틀림 의심 835곡 중 약 350곡이 manana 가수 잘림("염따" → "염")으로 생긴 오탐이었다. 같은 제목·다른 가수 곡은 이 때문에 놓칠 수 있다.
- 새 번호를 **계획 밖의 곡**이 가지고 있으면 보류한다. 보류가 되면 그 곡의 옛 번호가 안 비워지므로, 그 번호를 받으려던 곡도 보류로 번진다(고정점까지 반복).
- plan은 틀림 의심 곡끼리 가진 번호를 "풀릴 수 있는 번호"로 보고 후보로 확인한다(뒤바뀐 번호를 찾기 위해). 실제로 풀리는지는 apply가 정한다.
- **비운 곡에 매주 크롤링이 같은 번호를 다시 넣지 않는 이유**: 매주 크롤링도 kysing에서 같은 곡으로 확인된 번호만 저장하고, 비운 곡은 invalid_ky_songs에 들어가
  생성 90일이 지난 곡은 다시 대상이 되지 않는다. 쌍(곡, 틀린 번호)을 따로 기억하는 표는 없다 — AI 판정이 뒤집히는 것까지 막으려면 스키마가 필요하다.
- 되돌리기는 `num_ky`만 되돌린다(invalid·verify 기록은 그대로).
- **빈 번호 저장은 `KY_FIX_STEP=fill`** 이다. 점검 미리보기 결과의 "저장 예정"(번호 없던 곡)을 kysing을 다시 열지 않고 저장한다(점검 때 확인 끝).
  저장 직전 DB를 다시 읽어 그 사이 채워진 곡·남이 가진 번호는 건너뛴다(`planKyFill`). 기록 `fill-log.tsv`, 되돌리기 `fill-revert`.
  점검을 apply로 다시 돌리면 17시간을 또 써야 해서 따로 뒀다. 2026-12-30 사용자 결정: 빈 번호는 점검이 끝나면 자동 저장, 틀린 번호 수정은 목록 확인 뒤.
- Actions: 세 단계가 캐시 `ky-fix-*`로 파일을 이어 받는다. 점검 결과는 `ky-audit-<preview|apply>-*` 캐시에서 읽기만 한다. `fix-log.tsv`는 아티팩트로 90일 남는다.
- 환경변수: `KY_FIX_STEP`, `KY_FIX_SKIP_IDS`(apply에서 뺄 곡 id), `KY_FIX_MAX_MINUTES`(120), `KY_FIX_AUDIT_DIR`, `KY_FIX_OUT_DIR`, `KY_YOUTUBE_RESULTS`.

**곡 일치 판정** (이슈 `20261217-2353` 2단계)

- 1차는 규칙(`utils/songMatchPrecheck.ts`, 순수 함수·단위 테스트). 보이지 않는 문자 제거 → NFKC → 소문자 → 따옴표 통일 →
  괄호 속·괄호 밖 `feat.` 꼬리 제거 → 글자·숫자만 남긴 **핵심 제목**으로 비교한다.
  - 제목 관계: `equal`(핵심 같음) / `alt`(괄호 속 부제가 다른 쪽 제목과 같음, OST·feat·Remix 같은 표기는 부제로 안 봄) /
    `partial`(한쪽이 다른 쪽에 들어 있고 괄호 밖 단어가 더 있음, "우리" ↔ "내일의 우리") / `different`.
  - 가수 관계: 정규화 후 같거나 이름 ↔ 괄호 속 별칭이 같으면(`도경수(D.O.)` ↔ `D.O.`) `equal`. 괄호 속끼리만 같은 건(`디오(EXO)` ↔ `카이(EXO)`) 인정 안 함.
- **규칙은 "일치"만 확정한다.** 제목 `equal`/`alt` + 가수 `equal` + 괄호 속 버전 표기(Remix·Live·Inst·MR·ver 등)가 같으면 AI 없이 일치.
  버전 표기가 한쪽에만 있으면("Song" ↔ "Song (Remix)") 반주 번호가 다를 수 있어 AI로 넘긴다. "불일치"는 규칙으로 내지 않는다 —
  번역·음차 제목(일본어 ↔ 한국어, BTS ↔ 방탄소년단)을 문자열로 못 맞추는데, 검증 배치는 불일치면 번호를 지운다.
- 나머지는 AI가 본다. 규칙이 본 관계를 `Hints`로 함께 넘긴다(`partial`이면 "다른 곡으로 보라"는 WARNING).
  프롬프트 요지: 단어만 겹치는 다른 곡은 다르다 / 괄호 속 영문·한글 병기는 같을 수 있다 / 가수는 별칭·본명·그룹 표기까지 같은 사람이어야 한다.
  응답은 `{"same": boolean, "reason": string}`(json_object). 비었거나 형식이 틀리면 예외(→ `error`, DB 안 건드림).
- 로그 한 줄에 판정 경로와 근거가 남는다: `곡 일치 판정 : ❌ 불일치 [AI | 제목 partial, 가수 different] <AI 근거>`.
  오판정이 보이면 이 줄로 규칙과 AI 중 어디서 틀렸는지 본다.
- 검증 배치는 `verify_ky_songs`에 없는 곡만 보므로 **이미 검증 완료된 번호는 새 기준으로 다시 판정되지 않는다.**
  기존 오답 규모는 `apps/web/ky-match-audit.sql`(조회 전용: 규모, 생성 월별 분포, kysing.kr 확인용 무작위 표본, 같은 가수 제목 포함 관계 후보)로 추정한다.
  DB에 금영 쪽 제목이 없어 SQL만으로 오답을 가려낼 수는 없다.

### 핵심 패턴: 진행 상태 저장 (체크포인트)

장시간 실행되는 스크립트가 중단됐을 때 재시작하면 처음부터 다시 하지 않도록, `src/assets/`에 텍스트 파일로 진행 상태를 기록한다.

| 파일                                      | 용도                           |
| ----------------------------------------- | ------------------------------ |
| `src/assets/crawlKYValidList.txt`         | 검증 완료된 (제목-아티스트) 쌍 |
| `src/assets/crawlKYYoutubeFailedList.txt` | YouTube 크롤링 실패 목록       |

`logData.ts`의 `save*` / `load*` 함수로 관리. 스크립트 시작 시 로드해 `Set`으로 변환 후 O(1) 검색으로 스킵 처리.

### Path Alias

`@/` → `src/` (tsconfig의 paths 설정)

### Supabase 테이블

| 테이블                | 용도                                                        |
| --------------------- | ----------------------------------------------------------- |
| `songs`               | 메인 곡 데이터 (TJ/KY 번호 포함)                            |
| `invalid_ky_songs`    | KY 번호 수집 실패 목록 (재시도 기록 포함)                   |
| `verify_ky_songs`     | KY 번호 검증 완료 목록                                      |
| `chart_rankings`      | TJ 공식 차트 월별/장르별 순위                               |
| `artists`             | 아티스트 마스터 (name, name_ko, image_url)                  |
| `image_assets`        | Storage `song-images`에 올린 곡 이미지 파일 (출처·키당 1개) |
| `song_images`         | 곡 → 이미지 파일 (곡당 1개)                                 |
| `song_cover_searches` | 외부 출처에서 표지를 못 찾은·오류 난 곡 (재시도 기록)       |

### AI 유틸

- `utils/openai.ts` — OpenAI 호출 공통부. **모델 이름은 여기 `OPENAI_MODELS`에만 둔다**(판정 `gpt-6-luna`, 번역 `gpt-6.1-terra`).
  `requestJsonCompletion()`이 JSON 모드·`reasoning_effort: 'low'`로 한 번 묻고 본문 문자열을 돌려준다. 응답 검증은 호출하는 쪽이 한다.
  - gpt-6 계열은 reasoning이 켜져 있으면 `temperature`를 1 외의 값으로 주면 400이다. 그래서 요청에 넣지 않는다.
    `reasoning_effort: 'none'`이면 받지만 openai SDK v4 타입에 `'none'`이 없다(SDK 메이저 업그레이드 때 다시 볼 것).
  - `finish_reason: 'length'`(reasoning 토큰이 한도를 다 씀)는 HTTP 200이라도 예외로 던진다.
- `utils/validateSongMatch.ts` — 두 (제목, 아티스트) 쌍이 같은 곡인지 판단. 규칙 1차 판정(`songMatchPrecheck.ts`)으로 일치가 확정되면 API 호출 생략, 애매하면 AI(`{same, reason}` JSON). AI 함수는 주입 가능해 테스트가 키 없이 돈다.
- `utils/translateJpnToKo.ts` — 일본곡 제목·가수의 한국어 표기. 응답은 `parseTranslationResponse()`(단위 테스트 있음)가 검사한다 — 두 필드가 비어 있지 않은 문자열이 아니면 실패로 세고 DB에 쓰지 않는다.

### TJ 공식 차트 파이프라인

TJ미디어 공식 API(`legacy/api/topAndHot100`)에서 월별/장르별 TOP100을 수집해 `chart_rankings`에 적재한다. `songs` 테이블의 `num_tj`로 곡을 매칭하며, 매칭되지 않은 곡은 저장하지 않고 로그 파일에만 남긴다.

```
crawlTjChart.ts (매달 1일, 전월 1개월분)
  └─ getSongsAllWithTjDB()        # num_tj 보유 곡 전체 조회
  └─ buildSongIdByNumTjMap()      # num_tj → song_id Map 구성
  └─ fetchTjChart(strType, ...)   # StrType 전체(12종) 순회 조회
  └─ matchChartRows()             # num_tj 매칭 → insert row / 미매칭 라인 분리
  └─ postTjChartRankingsDB()      # chart_rankings upsert (chart_month,type,rank 기준)
  └─ 미매칭은 src/assets/tjChartUnmatched.txt 에 append
```

조회·매칭·로깅 로직은 `utils/tjChart.ts`에 있다. 과거 월 일괄 백필(`crawlTjChartBackfill.ts`, 2025-01~2026-07)은 끝나서 지웠다. `StrType` enum은 웹앱(`apps/web/src/types/tjChart.ts`)과 의도적으로 중복 정의되어 있으므로 장르를 추가·변경할 때 양쪽을 함께 수정해야 한다.

### TJ 최신곡 파이프라인

TJ 최신곡 페이지가 내부적으로 부르는 월별 신곡 API(`POST legacy/api/newSongOfMonth`, 폼 인자 `searchYm=YYYYMM`)를 직접 호출한다.
**인자로 준 달의 1일부터 오늘까지**의 신곡을 한 번에 준다. Puppeteer·Chrome은 쓰지 않는다.

```
crawlRecentTJ.ts (pnpm recent-tj)
  └─ resolveSearchYm()      # RECENT_TJ_SEARCH_YM 검증. 비면 KST 이번 달, 매달 1~3일은 지난달
  └─ fetchTjNewSongs()      # 15초 타임아웃 + 3회 재시도, resultCode "99"·items 배열 검증
  └─ mapTjNewSongItem()     # 항목 검증(pro 정수, publishdate YYYY-MM-DD 등) → parseText → normalizeInvisible
  └─ postSongsDB()          # num_tj 선조회로 기존 곡 제외 → 한 건씩 insert
```

- 조회·검증·매핑은 `utils/tjNewSong.ts`(단위 테스트 있음)에 있다. 비공식 API라 응답 형태를 손으로 검증한다.
  형식이 틀린 `searchYm`에는 `resultCode "98"`과 문자열 `resultData`가 온다.
- `num_tj` = `String(pro)`, `release` = `publishdate`(TJ 발매일 — 스크립트를 돌린 날이 아니다). 인스타그램 신곡 이미지가 `release`로 기간을 고른다.
- TJ는 제목·가수 앞뒤에 U+FE0F를 붙여 보내는 일이 잦다(2026-11~12 실측 386곡 중 365곡). 새로 넣는 곡은 `normalizeInvisible`로 지운 값을 저장한다.
  예전에 들어간 곡의 DB 값은 그대로다(`apps/web/ky-invisible-chars-check.sql`로 규모 확인).
- `icongubun`은 비어 오므로 뱃지는 계속 `tj-badges`가 채운다.
- **`postSongsDB` 결과는 `success` / `duplicate` / `failed`로 나뉜다.** 저장소에 `songs` 스키마가 없어 `num_tj` unique 제약을 증명할 수 없으므로
  `upsert(onConflict: 'num_tj')`에 기대지 않고 num_tj로 먼저 조회해 거른다. insert의 23505도 `duplicate`다. 선조회가 실패한 묶음은 넣지 않고 `failed`로 돌린다.
- **exit code 1**: `RECENT_TJ_SEARCH_YM` 형식 오류·미래 달, API 오류·응답 형식 불일치, 유효 곡 0곡, insert 시도가 모두 실패. 중복만 있는 날은 정상이다.
- `RECENT_TJ_DRY_RUN=true`면 넣을 곡만 출력하고 DB에 쓰지 않는다(Supabase 환경변수 없이 돈다).
- 놓친 기간 복구: Actions `crawl_recent_tj.yml`을 수동 실행하며 `search_ym`에 시작 월(예: `202611`)을 넣는다. 그 달부터 오늘까지를 다시 넣고 이미 있는 곡은 건너뛴다.

### 곡 이미지 (앨범 표지)

이슈 `20261227-2150-song-album-images`. 스키마는 `apps/web/song-images-schema.sql`.

```
backfillSongImages.ts (pnpm song-images)
  └─ fetchTjNewSongs(SONG_IMAGE_SEARCH_YM, 기본 201401)  # 그 달~오늘 전부. 200801은 실패(resultCode 04)
  └─ planSongImages()       # utils/songImagePlan.ts — (source, key)당 파일 하나, 이미 올린 파일·이미지 붙은 곡 건너뜀
  └─ downloadImage()        # utils/songImageFile.ts — content-type이 image/*가 아니면 not_image
  └─ encodeWebp()           # 360px 유지, 품질 70
  └─ Storage 업로드 → image_assets upsert → song_images upsert
```

- `thumbnailImg` 폴더: `SONG_MATCH`(곡 표지)·`ALBUM`(앨범 표지) → `kind=album`, `SINGER` → `kind=artist`, `GENRE`(장르 공용 그림)는 버린다.
  분류는 `utils/tjAlbumImage.ts`. 모르는 경로 형식은 버리고 드라이런의 "모르는 형식" 수로 드러난다.
- **TJ는 없는 이미지에도 HTTP 200 + text/html을 준다.** content-type을 꼭 보고, 번호로 URL을 지어내지 않는다.
- Storage 경로에 내용 해시가 붙는다(`tj/song/071868-1a2b3c4d.webp`). 같은 경로의 내용이 바뀌지 않으므로 cache-control 1년.
- 기본 드라이런이고 Supabase 환경변수 없이도 돈다(매칭 생략, 표본 `SONG_IMAGE_SAMPLE`장을 받아 `out/song-images-sample/`에 저장하고 예상 용량 출력).
  `SONG_IMAGE_APPLY=true`는 service_role 키 필요, 한 번에 `SONG_IMAGE_LIMIT`장(기본 500), 요청 간격 `SONG_IMAGE_INTERVAL_MS`(기본 1000).
- **매일**: `crawl_recent_tj.yml`이 `tj-badges` 다음에 `SONG_IMAGE_SEARCH_YM=current`·`SONG_IMAGE_APPLY=true`로 돈다(실패해도 워크플로는 성공).
  `current`는 recent-tj와 같은 기본 월이다. 이미 이미지가 붙은 곡은 건너뛰므로, 가수 사진이 붙은 곡에 나중에 표지가 생겨도 바꾸지 않는다.
- 과거분(2014~)은 2026-12-27에 `song_images.yml`로 모두 채웠다(11,421장, 12,765곡).
- **Deezer(2순위, 드라이런 단계)**: `pnpm song-images-deezer`가 표지 없는 신곡과 금영 곡 표본을 Deezer 트랙 검색으로 찾아 매칭률을 센다(`utils/deezerCover.ts`).
  제목 `equal`/`alt` + 가수 `equal`(artist_ko·`artistAlias` 별칭 포함)일 때만 받는다.
  Deezer는 한국 가수를 로마자로 등록해서(스탠딩에그 ↔ Standing Egg), 한글 음절만으로 된 가수명은 `utils/hangulRomanize.ts`가 음절별 표기 후보로 한 번 더 비교한다.
  곡 제목에 없는 버전 표기(MR·Inst·Karaoke·Remix·Live 등)가 트랙 제목이나 앨범명 괄호 속에 있으면 다른 음원(`other_version`)으로 뺀다. 저장은 아직 없다 — "못 찾음" 재시도 기록용 스키마와 함께 붙인다.
  `song_images.yml`을 `source=deezer`로 수동 실행하면 Actions에서 돈다.
  - **Deezer 저장은 약관 위험을 알고 한 사용자 결정이다(2026-12-31).** Deezer API 약관(developers.deezer.com/termsofuse III-4)이 로컬 사본과 별도 DB 추출을 금지하고,
    III-1이 비상업 용도로 묶는다(2026-12-29 확인·보고). 사용자가 CAA로 돌렸다가 매칭률 때문에 Deezer를 2순위로 되돌렸다. 문제가 되면 `SONG_IMAGE_PURGE_SOURCE=deezer pnpm song-images-purge`로 지운다.
    Apple Search API(홍보용·구매 배지 필수)와 Discogs(6시간 넘게 보관 금지)는 넣지 않았다.
  - **Cover Art Archive(`source=caa`)는 Deezer 다음 출처다.** MusicBrainz 녹음 검색(`utils/musicBrainzCover.ts`, 한국 곡도 한글로 등록돼 있다) →
    release-group 표지(`coverartarchive.org/release-group/<id>/front-500`, 없으면 404). 판정은 Deezer와 같은 `pickDeezerCover`를 거친다.
    MusicBrainz는 초당 1회 한도와 연락처 있는 User-Agent를 요구한다. Actions는 공용 IP라 503이 잦아(2026-12-29 첫 실행에서 100곡 중 79곡 실패)
    요청 간격을 2초로 두고, 503이면 Retry-After만큼(없으면 5·15·30·60초) 쉬고 다시 묻는다. `SONG_IMAGE_COVER_MAX_MINUTES`(75)가 지나면 남은 곡은 건너뛴다.
- **외부 출처 저장** (`pnpm song-images-covers`, `song_images.yml` `source=covers-save`, 스키마 `apps/web/song-cover-search-schema.sql` + `song-cover-deezer-schema.sql`):
  표지 없는 곡(기본 금영 번호 있는 곡, `SONG_IMAGE_COVER_SCOPE=all`이면 전체)을 `SONG_IMAGE_COVER_LIMIT`(300)곡씩, 곡마다 `SONG_IMAGE_COVER_CHAIN`(기본 `deezer`. 2026-12-31 사용자 결정으로 Deezer만, CAA는 `deezer,caa`로 켤 수 있다) 순서로 찾아
  처음 찾은 출처의 표지를 저장한다. 검색·판정은 드라이런과 같은 `crawling/coverSources.ts`다. 같은 앨범은 파일 하나(`deezer/album/<id>-<hash>.webp`, `caa/release-group/<MBID>-<hash>.webp`)를 여러 곡이 쓴다.
  - 찾기 기록 `song_cover_searches`는 **출처별**이다(pk song_id+source). 못 찾음은 `not_found`, 503·받기 실패는 `error`. 재시도 규칙(`utils/coverSearchRetry.ts`)도 출처마다 따로 본다:
    오류는 1일 뒤, 못 찾음은 60일 뒤 최대 3회. 쉬는 출처는 건너뛰고 다음 출처를 본다. 표지를 붙이면 그 곡의 기록을 모두 지운다.
  - 대상 조회는 `song_images` 반조인 + 찾기 기록 임베드라 1,000행 페이지로 넘기며 메모리에서 거른다.
  - 드라이런은 기록도 남기지 않는다. **매일** `song_covers_daily.yml`이 Deezer만 1,000곡씩 저장한다(2027-01-01 사용자 결정, 45분 예산). 수동 `song_images.yml`과 concurrency 그룹 `song-images-storage`를 함께 쓴다. CAA만 쓰던 2026-12-30 시험(300곡)에서 63곡을 저장했다(`source=caa`).
- 삭제는 `pnpm song-images-purge`로 Storage 파일 → `image_assets` 순으로 한다(`song_images`는 cascade). SQL로 행만 지우면 파일이 고아로 남는다.

### TJ 반주 버전 뱃지 파이프라인

TJ는 한 곡에 반주 번호를 여러 개 등록한다(일반 / MR / 라이브 / 60이상 전용). 곡 검색 페이지의 아이콘을 파싱해 `songs.badges`(`text[]`)에 저장한다.

| 저장값 | DOM 클래스        | 차트 API             |
| ------ | ----------------- | -------------------- |
| `MV`   | `p.ico.mv`        | `mv_yn === 'Y'`      |
| `MR`   | `p.ico.mr`        | `icongubun === 'MR'` |
| `LV`   | `p.ico.live`      | `icongubun === 'LV'` |
| `60`   | `p.ico.exclusive` | `icongubun === '60'` |

`badges`가 `null`이면 미수집, `[]`면 수집했으나 뱃지 없음이다. **이 구분이 재개 지점 역할을 하므로 컬럼에 `not null default '{}'`를 걸면 안 된다.**

```
crawlTjBadges.ts (pnpm tj-badges)
  └─ getSongsBadgeNullDB()        # badges is null 인 곡을 청크(500)로 조회
  └─ buildBadgeSearchUrl()        # strType=16 번호 검색
  └─ parseBadgeRow()              # ok / not_found / num_mismatch 구분 반환
  └─ not_found면 메들리 재확인     # buildMedleySearchUrl(strType=32, 제목) → parseMedleyRow()
  └─ updateSongBadgesDB()         # 뱃지 조합별로 묶어 in(id) 갱신 (id 100개씩)
  └─ 이상 항목은 src/assets/tjBadgeErrors.txt 에 유형별로 append
```

환경변수로 조절한다: `BADGE_MAX_SONGS`(0=제한 없음), `BADGE_CONCURRENCY`(기본 5), `BADGE_DRY_RUN`.

`utils/tjBadge.ts`의 `sortBadges()`를 반드시 거쳐야 검색 페이지 경로와 차트 API 경로(`badgesFromChartItem`)가 같은 배열을 만든다.

**곡번호 검색(`strType=16`)은 메들리를 돌려주지 않는다.** 메들리는 검색 결과의 별도 목록(`p.ico.medley`)에만 나오고,
번호로는 메들리 검색(`strType=32`)도 안 되어 제목으로 찾는다(공백·보이지 않는 문자를 지워야 잡힌다: "댄스메들리 55"는 0건, "댄스메들리55"는 1건).
그래서 `fetchBadgeRow(numTj, title)`는 번호 검색이 not_found면 메들리 검색으로 한 번 더 확인하고, 찾으면 `badges: []`·`isMedley: true`로 돌려준다.
메들리 재확인 요청이 실패하면 not_found가 아니라 `fetch_failed`다. 메들리는 artist 칸이 참여 가수 목록이라 `TITLE_MISMATCH` 비교에서 뺀다.
(2026-12 실측: 매일 NOT_FOUND로 남던 27곡 중 메들리 4곡이 이 경로로 살아 있는 곡이 됐다. 나머지 23곡은 TJ에서 실제로 내려간 번호이고 모두 `num_ky`가 있다.)

`crawlRecentTJ`가 넣는 신곡도 `badges`가 `null`이므로, **`badges is null`만 보고 "TJ에서 사라진 곡"으로 판단하면 안 된다.** `crawl_recent_tj.yml`이 `recent-tj` 직후 `tj-badges`를 돌려 신곡 뱃지를 채운다.

`_archive/removeDeadTjSongs.ts`(보관)는 후보를 `badges is null`로 추리되 **삭제 직전에 TJ로 다시 조회**한다. 살아 있으면 지우지 않고 뱃지를 채워주고, 조회 자체가 실패하면 건드리지 않는다. 재확인은 `fetchBadgeRow`에 제목을 함께 넘겨 메들리도 확인한다. 재확인 전에 **차트에 오른 곡**(번호 검색에는 없어도 차트에는 오른다)과 **`num_ky` 보유 곡**(금영으로는 부를 수 있다)은 아예 제외한다.

`songs`를 참조하는 `invalid_ky_songs` · `verify_ky_songs`를 먼저 지워야 FK 제약에 걸리지 않는다. `invalid_ky_songs`와 `verify_ky_songs`는 별도 `song_id` 컬럼 없이 PK인 `id`가 곧 `songs.id`다.

### 인스타그램 신곡 이미지

지난 한 주(일~토) `songs.release`가 들어 있는 곡(= TJ 발매일 기준 신곡. `crawlRecentTJ`가 `release`에 TJ `publishdate`를 넣는다)으로 1080x1350 JPEG를 만든다. 인스타그램 API는 JPEG만 받는다. 게시는 `ig-publish`가 Buffer를 거쳐 한다(아래 **Buffer 게시**).

```
cron/makeInstagramRecentImages.ts (pnpm ig-recent-images)
  └─ isPostingDay() / getPeriod()  # instagram/schedule.ts — 주 1회(일요일) 게시일 판정, 신곡 기간 계산
  └─ 번호 종류(TJ, KY)마다 songs 조회 (release가 기간 안, 해당 번호 not null)
  └─ buildRecentSongPosts()   # instagram/recentSongPosts.ts — 일본곡/그 외 분리, 장 나누기 (단위 테스트 있음)
  └─ renderSlideJpeg()        # instagram/renderSlide.ts — satori로 SVG → sharp로 JPEG
  └─ out/instagram/YYYY-MM-DD/{TJ|KY}-{jpop|general}-N.jpg + manifest.json (out/은 gitignore)
```

- **매주 일요일 한 번, TJ용과 KY용을 같은 날 함께 올린다(2026-12까지는 3일 주기였다).** 신곡 기간은 게시일 전날부터 7일 전까지(일~토)다(게시일 당일 신곡은 그날 밤 크롤링이 돌아야 들어오므로 넣지 않는다). 연속한 두 게시일의 기간은 겹치지도 비지도 않는다. 이미지 상단에는 `12월 4주차`가 크게 나온다(`formatPeriodTitle`). 주차는 그 주의 목요일이 속한 달의 몇 번째 목요일인지로 센다(ISO 주 번호와 같은 규칙, 12/27~1/2는 12월 5주차). 한 주 단위가 아닌 기간(`IG_CYCLE_DAYS`를 바꾼 경우)은 `10.6–8`처럼 날짜 범위로 나온다.
- **게시일은 스크립트가 한 번 더 확인한다.** 워크플로는 주 1회 cron이지만 `IG_ENFORCE_CYCLE=true`로 기준일(`IG_CYCLE_ANCHOR`, 기본 2026-10-18 일요일)부터 7일 배수인 날에만 동작한다. cron이 몇 시간 늦어도 KST 일요일 안이면 그대로 돈다. 번역은 주 2회(월·목 KST 19:23)라, 금·토에 들어온 일본곡은 원어만 나오고 한국어 줄이 빠질 수 있다.
- **TJ용과 KY용은 따로 만든다.** 이미지 상단에는 판 표시 뱃지를 두지 않는다(2026-12-28 사용자 요청으로 제거, 판은 파일명·캡션으로 구분). 곡 행에는 판과 상관없이 **TJ 번호를 위, 금영 번호를 아래**에 함께 쓰고, 없는 번호는 `-`다(2026-12-28 사용자 결정. 12월 4주차 실측 49곡 중 금영 번호는 5곡). KY용은 그날 신곡 중 `num_ky`가 채워진 곡만 담는다(신곡은 TJ 기준이라 KY 번호는 나중에 채워지고, 최근 신곡의 약 10%만 있다).
- **일본곡과 그 외는 서로 다른 게시물**이다. 같은 이미지에 섞지 않고, "그 외" 같은 구분 라벨도 쓰지 않는다. 일본곡 게시물만 요약 줄에 "J-POP 신곡"이라고 쓴다.
- 해당 번호의 신곡이 없으면 그 번호는 건너뛴다. 모두 없으면 아무것도 만들지 않는다.
- 한 장에 최대 5곡, 게시물당 최대 10장(50곡, 인스타그램 API 캐러셀 한도)이다. 한 주 신곡은 일본곡 외 40~65곡이다(2026-10~12 실측). 장 수를 먼저 정해 곡을 고르게 나눠서 마지막 장에 1~2곡만 남지 않게 한다. 넘치는 곡은 마지막 장 하단에 "외 N곡"으로 표시한다.
- 곡 한 줄의 높이는 곡 수와 상관없이 고정이다(`ROW_HEIGHT`). 일본곡 원어 줄이 들어가는 높이이고 5곡이 한 장에 꼭 맞는다. 값을 바꾸면 한 장 최대 곡 수도 함께 확인한다.
- 번역된 일본곡은 한국어 제목·가수 아래에 원어 줄을 덧붙인다. 한국어로 바뀐 항목만 원문을 보여준다.
- 일본곡 판별(`isJapaneseSong`): 제목·아티스트에 가나가 있거나 `title_ko`·`artist_ko`가 채워진 곡. 한자만 있는 곡은 번역 배치가 돈 뒤에 잡힌다.
- **곡마다 왼쪽에 표지(124px)를 넣는다.** 표지는 `song_images`(Storage `song-images`)에서만 읽는다(`instagram/songCover.ts`). 출처 순서(TJ → Deezer → Apple …)는 그 표를 채우는 배치가 지키고, 게시 단계에서 외부 사이트를 다시 뒤지지 않는다 — 곡 카드와 같은 그림이 나오고, 게시가 외부 API 상태에 묶이지 않는다. 토요일 신곡도 매일 23:17 크롤링이 표지를 붙인 뒤라 일요일 01:37 생성 때 들어 있다.
  - satori는 WebP를 못 읽어 PNG(248px, 흰 바탕)로 바꿔 data URI로 넣는다. 여러 곡이 같은 파일(TJ 앨범·가수 사진)을 쓰면 한 번만 받는다.
  - 표지가 없거나 받기·변환에 실패한 곡은 잉크 사각형에 제목 첫 글자(번역된 일본곡은 한국어 제목)를 넣은 타일로 그린다. 실패는 `::warning::`으로 남기고 게시는 계속한다.
  - 조회는 `songs`에 `song_images(asset_path)`를 임베드한다. 경로는 manifest의 `cover_path`에 남아 재생성 때 같은 표지를 다시 받는다.
- 디자인은 라임 배경과 잉크(검정) 두 색에 굵은 구분선만 쓴다. 상자·둥근 모서리·알약 라벨·번호별 색 구분은 쓰지 않는다.
- 폰트는 `pretendard-jp`(한글·가나·한자 모두 포함)를 `node_modules`에서 읽는다. 저장소에 폰트 파일을 넣지 않는다.
- satori는 `box-sizing`이 content-box처럼 동작해, 루트에 padding을 주면 `boxSizing: 'border-box'`가 없을 때 오른쪽·아래가 잘린다.

**데이터 기록과 재생성.** 이미지를 만들 때마다 같은 폴더에 `manifest.json`이 남는다. 이미지에 실제로 그려진 곡 정보(id, 제목, 가수, 번역, TJ·KY 번호)를 장별로, 조회 조건과 생성 시각과 함께 담는다. 곡 정보를 JSON에서 고친 뒤 DB 조회 없이 같은 파일명으로 이미지를 다시 만들 수 있다.

```bash
IG_FROM_MANIFEST=out/instagram/2026-10-08/manifest.json pnpm ig-recent-images
```

환경변수: `IG_POST_DATE`(게시일, 기본은 오늘 KST 기준 가장 최근 일요일 — `resolvePostDate`, 생성과 게시가 같은 값을 쓴다. 월요일에 수동 실행해도 지난 일~토 게시물이 나온다), `IG_ENFORCE_CYCLE`, `IG_CYCLE_DAYS`(기본 7), `IG_CYCLE_ANCHOR`, `IG_EDITIONS`(기본 `TJ,KY`), `IG_OUT_DIR`, `IG_FROM_MANIFEST`. `out/`은 로컬 임시 폴더라서, `publish_instagram.yml`은 이미지·`manifest.json`·`publish.json`을 실행 아티팩트(30일 보관)로 남긴다.

**인스타그램 인기곡 이미지** (`cron/makeInstagramChartImages.ts` + `cron/publishInstagramChartToBuffer.ts`)

```
makeInstagramChartImages.ts (pnpm ig-chart-images)
  └─ resolveChartPostDate() / getChartPeriod()  # 게시일은 수요일, 기간은 그 직전 일~토, 제목 "12월 4주차"
  └─ 장르마다 fetchTjChart(장르, 그 주)  # chart_rankings가 아니라 TJ 차트 API를 그 주 날짜로 직접 부른다
  └─ getSongsByNumTjDB()               # TJ 번호로 songs 조회 → 한국어 표기·금영 번호
  └─ buildChartSongs()                 # instagram/chartPosts.ts — 1~10위, DB 값 우선 (단위 테스트 있음)
  └─ fetchCoverDataUri()               # instagram/chartCover.ts — 차트 응답의 TJ 표지(360px), content-type 확인
  └─ renderChartSlideJpeg()            # instagram/renderChartSlide.ts
  └─ out/instagram-chart/YYYY-MM-DD/chart-<장르>.jpg + chart-manifest.json
publishInstagramChartToBuffer.ts (pnpm ig-chart-publish)
  └─ buildChartCaption() / buildChartAltText()  # instagram/chartCaption.ts (단위 테스트 있음)
  └─ publishDrafts()                            # instagram/bufferPublish.ts — 신곡 게시와 같은 Buffer 단계
```

- **매주 수요일에 올린다**(2026-12-28 사용자 결정). 일요일 신곡 게시물과 날을 나눴다. 순위는 게시일 직전 일~토라 수요일 게시면 나흘 전 토요일까지다. 기준일 `CHART_CYCLE_ANCHOR`(2026-10-21 수요일).
- 장르별 이미지 전부를 **캐러셀 하나**로 올린다(장르 순서 = 장 순서). 캡션 첫 줄 `🏆 노래방 인기곡 | 12월 4주차 (12.20–26)`이 중복 판별 기준이고, 신곡 게시물 첫 줄과 겹치지 않는다. 제목·본문에 "TJ"를 쓰지 않는다(종합 순위로 보이게 하려는 사용자 의도, 2026-12-30). 다만 "TJ·금영 통합"처럼 사실과 다른 말도 쓰지 않는다.
- 캡션은 장르별 **1~5위만**(`CHART_CAPTION_TOP_N`, 이미지는 1~10위) `순위. 제목 - 가수 · TJ 11111 / KY 22222` 형식으로 쓴다(신곡과 같은 `formatSongLine`, 금영 번호가 없으면 `/ KY` 부분을 뺀다). 2,200자를 넘으면 모든 장르에서 같은 수만큼 아래 순위부터 줄인다.
- 신곡 이미지와 폴더를 나눈다(`out/instagram-chart`). 같은 폴더면 게시 단계가 서로의 매니페스트를 집을 수 있다.

- **`chart_rankings`를 쓰지 않는다.** 그 표는 매달 1일에 지난달 것만 저장해 주간 순위를 줄 수 없다. 차트 API는 시작·종료일을 마음대로 받는다.
- 한 장 = 장르 하나의 1~10위. 기본 장르는 종합·발라드·JPOP·POP·락/메탈·랩/힙합 6개(`IG_CHART_GENRES`로 바꾼다, 12개 중 고름). 종합과 가요는 상위 10곡이 같아(2026-12 실측 완전 일치) 가요를 뺐다. 락/메탈·랩/힙합은 2026-12-30 사용자 요청.
- 번호는 TJ·KY를 한 행에 나란히 두고 목록 위에 `TJ` `KY` 열 제목을 단다. 없는 번호는 `-`. 일본곡은 신곡 이미지처럼 한국어 제목 → 원제 → `한국어 가수 · 원어 가수` 순서다.
- 줄 높이(`ROW_HEIGHT` 101)는 10줄이 꼭 맞는 값이라 집계 기간 소제목을 넣지 않는다(2026-12-28 사용자 요청). 기간은 캡션이 맡을 자리다.
- **KY 번호는 DB에 빠진 곡이 많다.** 2026-12-20~26 실측: POP 10곡 중 7곡, JPOP 4곡이 `num_ky` 없음(공개 금영 검색에는 있는 곡들). 이미지는 DB 값만 쓴다.
- 한 장르가 실패해도 나머지는 만들고 exit code 1로 끝난다(그러면 워크플로가 게시 단계로 가지 않는다).

**인스타그램 이달의 아티스트** (`cron/makeInstagramArtistImage.ts` + `cron/publishInstagramArtistToBuffer.ts`)

```
publish_instagram_artist.yml (workflow_run: Finalize Artist of the Month 성공 직후)
  └─ makeInstagramArtistImage.ts (pnpm ig-artist-images)
       └─ resolveArtistPostPlan()   # instagram/artistOfMonth.ts — 지난달, 게시 달 1일 18:00 KST
       └─ getArtistOfMonthDB()      # monthly_artist_rankings rank 1 + artists(name_ko, image_url)
       └─ prepareArtistPhoto()      # 사진을 티켓 칸(710x560의 2배)으로 잘라 JPEG data URI
       └─ renderArtistSlideJpeg()   # instagram/renderArtistSlide.ts — 라임 배경 + 기운 티켓(시안 B)
       └─ out/instagram-artist/YYYY-MM/artist-YYYY-MM.jpg + artist-manifest.json
  └─ publishInstagramArtistToBuffer.ts (pnpm ig-artist-publish)
       └─ buildArtistCaption()      # 첫 줄 "🏆 이달의 아티스트 | 2026년 12월"이 중복 판별 기준
       └─ publishDrafts()           # PublishDraft.dueAt → planPostSchedule()
```

- **매달 1일 18:00 KST에 지난달 1위를 올린다**(2027-01-01 사용자 결정). 디자인은 시안 B(라임 티켓)이고 "투표 1위 · N P"·"우승 N회" 문구는 없다(2027-01-01 사용자 요청). 제목은 `2026년 12월 / 이달의 아티스트` 두 줄.
- 시각은 cron이 아니라 **Buffer 예약(`customScheduled` + dueAt)** 으로 맞춘다. 확정 워크플로가 6~7시간 늦게 돌아도 1일 18시 전이면 그 시각에 올라간다. 18시가 지난 뒤에 돌면 바로 올리고 `::warning::`을 남긴다(`planPostSchedule`, 단위 테스트).
- 확정 워크플로가 매일 돌아서 이 워크플로도 매일 깨어나지만, 이미지는 **1~3일(KST)에만** 만든다(`IG_ENFORCE_WINDOW`, `isArtistPostingWindow`). 1일 실행을 놓쳐도 2·3일에 따라잡고, 중복 판별(최근 4일)이 이미 올린 달을 건너뛴다. 확정이 실패한 날(conclusion ≠ success)은 돌지 않는다.
- 자동 실행 모드는 저장소 변수 `IG_ARTIST_PUBLISH_MODE`(없으면 **queue**)다. 신곡·인기곡과 달리 기본이 queue인 건 시각이 정해진 게시물이라 초안으로 두면 18시에 못 올라가기 때문이다. 먼저 보려면 변수를 `draft`로 둔다.
- 사진은 `artists.image_url`(확정 워크플로 마지막 단계가 시상대 사진을 채운다)을 받아 쓴다. 없거나 못 받으면 잉크 바탕에 이름 첫 글자로 그리고 경고만 남긴다.
- 캡션은 원어를 병기하지 않는다(괄호 뒤 조사가 어색하다). 조사는 한글 받침으로 고르고, 영문으로 끝나면 "입니다"(`withCopula`). 해시태그는 `#이달의아티스트` + 이름(한국어·원어) + `#노래방 #싱코드`로 5개 이내.
- 2026년 12월분은 루틴이 생기기 전이라 사용자가 Buffer에 직접 올렸다(2027-01-01).

**Buffer 게시** (`cron/publishInstagramToBuffer.ts`, `instagram/buffer.ts`, `instagram/bufferPublish.ts`, `instagram/caption.ts`)

```
publishInstagramToBuffer.ts (pnpm ig-publish)
  └─ out/instagram/<게시일>/manifest.json 읽기 (없으면 게시할 것 없음, 정상 종료)
  └─ buildCaption() / buildAltText()   # instagram/caption.ts (단위 테스트 있음)
  └─ publishDrafts()     # instagram/bufferPublish.ts — 아래 단계. 인기곡 게시(ig-chart-publish)도 같은 함수를 쓴다
  └─ listInstagramChannels() → pickChannel()   # 인스타 채널 하나. 여러 개면 BUFFER_CHANNEL_ID
  └─ listRecentPosts()   # 최근 4일 게시물 첫 줄과 비교해 중복이면 건너뜀
  └─ uploadImage()       # uploads.buffer.com (tus 한 번 요청) → 자산 ID
  └─ createInstagramPost()   # 게시물 = 캐러셀 하나, 결과는 publish.json
```

- **Meta Graph API를 직접 쓰지 않는다.** Meta 앱·토큰 발급·공개 이미지 저장소가 필요 없도록 Buffer에 연결한 인스타 계정으로 올린다. 키는 `BUFFER_API_KEY` 하나다. Buffer 키는 만료가 있어(7일~1년 중 선택) 만료되면 401로 실패한다. 업로드에는 `assets:read`·`assets:write` 권한이 필요하다(2026-12-03 이전 키에는 없다).
- **캐러셀은 `type: post`에 이미지를 여러 장 붙인다.** `PostType`에 `carousel`이 있지만 인스타그램은 post·story·reel만 받는다. 첫 장 비율이 3:4~1.91:1 안이어야 자동 게시된다(우리는 4:5).
- **모드**: `preview`(Buffer 호출 없음, 캡션 출력) / `check`(Buffer 읽기만: 최근 4일 게시물 목록과 중복 판정 출력, 아무것도 안 만듦) / `draft`(Buffer 초안, 사람이 예약해야 올라감) / `queue`(Buffer 게시 시간표 다음 칸) / `now`. 키가 없으면 어떤 모드든 preview로 돈다(경고만).
- **신곡 게시물은 스토리로도 함께 올린다**(2026-12-30 사용자 결정, 인기곡은 제외). `ig-recent-images`가 장마다 9:16(1080x1920) 스토리 이미지(`TJ-general-1-story.jpg`, manifest의 `storyFiles`)를 같이 만든다. 카드는 피드와 같고 위아래 여백(인스타 UI가 덮는 자리)에 배경을 채운 뒤, 아래에 "구글에서 singcode를 검색하세요"를 적는다(2026-12-31 사용자 결정) — 자동 게시 스토리에는 링크 스티커를 못 붙인다. 끄려면 저장소 변수 `IG_STORY=false`.
  - 스토리는 별도 Buffer 게시물(`metadata.instagram.type: story`, `shouldShareToFeed: false`, 이미지 10장까지)이다. **queue 모드에서는 포스트가 받은 `dueAt`으로 `customScheduled` 예약**해 같은 시각에 올라간다(둘 다 대기열에 넣으면 스토리가 다음 칸으로 밀린다). 포스트 시각을 모르면 대기열에 넣고 경고한다. draft는 둘 다 초안, now는 둘 다 바로 게시다. 규칙은 `planStorySchedule`(단위 테스트).
  - 스토리 본문은 `노래방 신곡 | 12월 4주차` 한 줄이다(`buildStoryHeadline`, 2026-12-31 사용자 결정, 금영판은 앞에 `금영(KY) `). 이모지·날짜 범위가 없어 포스트 첫 줄과 겹치지 않는다. 본문은 인스타에 안 보이지만 중복 판별에 쓴다. 포스트가 이미 있어도 스토리는 따로 확인해서, 스토리에서 실패한 실행을 다시 돌리면 스토리만 채운다.
  - 무료 요금제는 채널당 동시 예약 10개라, 신곡 포스트 2 + 스토리 2 + 인기곡 1이 한 주에 예약된다.
- 캡션 첫 줄(`🎤 노래방 신곡 | 12월 4주차 (12.20–26)`, 일본곡은 `노래방 J-POP 신곡`)이 중복 판별 기준이다(앞뒤 공백·`\r\n`·NFC를 맞춰 비교, `findDuplicate`). 곡 줄은 `제목 - 가수 · TJ 11111 / KY 22222`(없는 번호는 줄에서 뺀다. 이미지만 칸이 있어 `-`)라 TJ판도 제목에 "TJ"를 쓰지 않는다(2026-12-30 사용자 결정). KY판만 `금영(KY) 노래방 신곡`으로 구분한다. 형식을 바꾸면 바꾼 직후 한 번은 중복 판별이 안 된다.
- 해시태그는 5개까지다(인스타그램이 2025-12부터 게시물당 5개로 제한). 캡션은 2,200자(줄바꿈은 2자로 셈)를 넘으면 뒤쪽 곡부터 줄이고 "외 N곡"으로 적는다.
- Buffer 무료 요금제 API 한도는 24시간 600회·30일 1,000회(채널당)다. 한 번 게시에 GraphQL 요청 5회 안팎이고, 이미지 업로드는 이 한도에 세지 않는다(분당 30·시간당 300 별도).

### GitHub Actions 워크플로우

| 워크플로우 파일                | 스케줄 (UTC)     | 스케줄 (KST)     | 타임아웃 | 실행 스크립트                                            |
| ------------------------------ | ---------------- | ---------------- | -------- | -------------------------------------------------------- |
| `crawl_recent_tj.yml`          | 매일 14:17       | 매일 23:17       | 45분     | `pnpm recent-tj` + `pnpm tj-badges` + `pnpm song-images` |
| `translation_jpn.yml`          | 월·목 10:23      | 월·목 19:23      | 60분     | `pnpm trans-jpn`                                         |
| `update_ky_youtube.yml`        | 목 14:43         | 목 23:43         | 60분     | `pnpm ky-youtube`                                        |
| `verify_ky_youtube.yml`        | 월 14:37         | 월 23:37         | 60분     | `pnpm ky-verify`                                         |
| `finalize_artist_of_month.yml` | 매일 15:13       | 매일 00:13       | 20분     | `pnpm finalize-artist` + `pnpm backfill-artist-images`   |
| `publish_instagram.yml`        | 토 16:37         | 일 01:37         | 20분     | `pnpm ig-recent-images` + `pnpm ig-publish` (TJ판만)     |
| `publish_instagram_chart.yml`  | 화 15:43         | 수 00:43         | 20분     | `pnpm ig-chart-images` + `pnpm ig-chart-publish`         |
| `crawl_tj_chart.yml`           | 매달 1일 01:27   | 매달 1일 10:27   | 30분     | `pnpm tj-chart`                                          |
| `backfill_artists.yml`         | 매달 1일 01:47   | 매달 1일 10:47   | 120분    | `pnpm backfill-artists` (스케줄은 최근 35일치만)         |
| `crawl_tj_all_number.yml`      | 없음 (수동 전용) | 없음 (수동 전용) | 360분    | `pnpm tj-all-number` (1만 단위 10구간 matrix)            |
| `song_covers_daily.yml`        | 매일 17:53       | 매일 02:53       | 60분     | `pnpm song-images-covers` (Deezer, 1,000곡, 저장)        |
| `song_images.yml`              | 없음 (수동 전용) | 없음 (수동 전용) | 90분     | `pnpm song-images` (기본 드라이런, `apply` 체크 시 저장) |
| `ky_manana_backfill.yml`       | 없음 (수동 전용) | 없음 (수동 전용) | 150분    | `pnpm ky-manana` (기본 미리보기, `apply` 체크 시 저장)   |
| `ky_audit.yml`                 | 없음 (수동 전용) | 없음 (수동 전용) | 355분    | `pnpm ky-audit` (기본 미리보기, 캐시로 이어 하기)        |
| `ky_fix.yml`                   | 없음 (수동 전용) | 없음 (수동 전용) | 150분    | `pnpm ky-fix` (기본 plan, apply·revert는 직접 골라야 함) |

모든 워크플로우는 `workflow_dispatch`(수동)로도 실행할 수 있다.

- **예약 시각은 정각을 피한다.** 정각 예약은 GitHub 쪽 혼잡으로 몇 시간씩 늦게 시작하는 일이 잦다(2026-12 실측 4~8시간). 새 워크플로도 17·23·37·43분처럼 겹치지 않는 분을 고른다.
- **공통 설정은 composite action `.github/actions/setup-crawling`이다.** 체크아웃 다음에 이 액션 하나로 pnpm·Node 22(pnpm 캐시)·의존성 설치·`.env` 작성을 한다. 설치는 `pnpm install --frozen-lockfile --filter '@repo/crawling...'`라 crawling과 `@repo/constants`만 받는다(Next.js 등 웹앱 의존성 제외). 비밀값은 `with:` 입력으로 넘긴다.
- **Puppeteer Chrome은 `puppeteer: "true"`인 워크플로만 받는다** — 지금은 `update_ky_youtube`·`verify_ky_youtube`·`ky_manana_backfill`·`ky_audit`·`ky_fix`(plan만)뿐이다(`crawlYoutube*.ts`·`backfillKyByManana.ts`·`auditKyNumbers.ts`·`fixKyNumbers.ts` → `crawling/isValidKYExistNumber.ts`). 나머지는 `PUPPETEER_SKIP_DOWNLOAD=true`로 건너뛴다. 새 스크립트가 Puppeteer를 쓰면 그 워크플로에서 입력을 켠다.
- pnpm 버전은 루트 `packageManager`(9.0.0)가 아니라 pnpm 9 최신판이다. 9.0.0은 lockfile이 최신이면 `--filter`를 무시하고 전체를 설치한다. 자세한 이유는 액션 파일 주석에 있다.
- 모든 워크플로는 `permissions: contents: read`(push하지 않는다), `concurrency: ${{ github.workflow }}`(겹치면 대기, 취소 안 함), `timeout-minutes`를 둔다.

`crawl_tj_all_number.yml`은 **수동 전용**이다(`pnpm tj-all-number`, 1만 단위 10구간 matrix). Actions가 멈췄던 기간의 신곡은 먼저 `crawl_recent_tj.yml`을 `search_ym`(시작 월)으로 수동 실행해 메운다. 월별 신곡 API에 잡히지 않는 오래된 누락은 이 워크플로로 번호를 전수 훑는다. 진행 파일은 러너에만 남아 매 실행이 구간 처음부터 돈다.

`publish_instagram.yml`은 주 1회 돌고, 실제 인스타 게시 시각은 Buffer 게시 시간표(일요일 칸)가 정한다. 예약 실행의 게시 모드는 저장소 변수 `IG_PUBLISH_MODE`(없으면 `draft`)로 정하고, 수동 실행은 `mode` 입력(기본 `preview`)과 `post_date`를 받는다. 금영판은 이슈 `20261027-1001`이 정해질 때까지 `IG_EDITIONS=TJ`로 뺀다.

`publish_instagram_chart.yml`은 같은 Buffer 키·채널을 쓰고, 예약 실행 모드는 따로 저장소 변수 `IG_CHART_PUBLISH_MODE`(없으면 `draft`)로 정한다. 신곡을 queue로 바꿔도 인기곡 첫 게시물은 초안으로 확인하기 위해서다. queue로 돌리려면 Buffer 게시 시간표에 수요일 칸이 있어야 한다(없으면 다음 빈 칸, 예컨대 일요일 칸으로 밀린다).

`finalize_artist_of_month.yml`이 매일 도는 건 의도한 것이다. 확정이 멱등이라 여러 번 돌아도 결과가 같고, 1일 실행이 밀리거나 빠져도 다음 날 실행이 메운다.
