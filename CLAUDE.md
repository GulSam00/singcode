# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Overview

**Singcode** is a Korean karaoke song management service (singcode.kr). This is a pnpm workspace monorepo managed with Turborepo.

## Commands

Run from the **repo root** to target all workspaces:

```bash
pnpm dev          # Start all dev servers via Turbo
pnpm dev-web      # Start only the web app dev server
pnpm build        # Build all packages
pnpm lint         # Lint all packages
pnpm format       # Prettier format all packages
pnpm check-types  # TypeScript type-check all packages
```

Run from **`apps/web/`** for web-only work:

```bash
pnpm dev    # Next.js dev server with Turbopack (http://localhost:3000)
pnpm build  # Production build + next-sitemap postbuild
pnpm lint   # ESLint
pnpm format # Prettier format .ts, .tsx, .md
```

No test suite is configured.

## Monorepo Structure

```
apps/
  web/      — Next.js 15 web app (primary app, see apps/web/CLAUDE.md)
  twa/      — Bubblewrap TWA build workspace for Play Store (see apps/twa/CLAUDE.md)
  mobile/   — [DEPRECATED — frozen, see apps/mobile/README.md] Expo wrapper app, replaced by TWA approach. Excluded from pnpm workspace.
packages/
  open-api/ — Wrapper around the external karaoke open API (@repo/open-api)
  query/    — Shared TanStack Query hooks for open-api (@repo/query)
  api/      — Internal API utilities (@repo/api), built with tsup
  ui/       — Shared UI components (@repo/ui)
  constants/ — Shared domain constants & rules (@repo/constants). 아티스트 별칭(`artistAlias`),
              이름 정규화(`artistName.ts`), 투표 집계 규칙(`rankArtistVotes.ts`), KST 월 계산
              (`kstMonth.ts`)이 있다. 배치(`packages/crawling`)와 웹이 같은 규칙을 써야 해
              여기 둔다 — 한쪽만 고치면 화면에 적힌 순위와 저장된 순위가 어긋난다.
  eslint-config/   — Shared ESLint config (@repo/eslint-config)
  format-config/   — Shared Prettier config (@repo/format-config)
  typescript-config/ — Shared tsconfig bases
  crawling/ — Data crawling & tagging scripts (see packages/crawling/CLAUDE.md)
```

## Web App Architecture

See [apps/web/CLAUDE.md](apps/web/CLAUDE.md) for full detail. Key points:

- **Next.js 15 App Router** + React 19, deployed on Vercel
- **BFF pattern**: client → internal API routes (`/api/*`) → Supabase / external karaoke API. Never call Supabase or external APIs directly from the browser.
- **Supabase** (`@supabase/ssr`) for auth and database; three client variants (browser, server/route handler, middleware)
- **TanStack Query** for server state; **Zustand** for client state
- **Tailwind CSS v4** + **shadcn/ui** in `src/components/ui/` (do not modify directly)
- Path alias `@/` → `src/`

## Workflow Commands

`.claude/commands/` 에 정의된 슬래시 커맨드로 작업을 진행한다.

### 전체 플로우

```
/start → /spsc → /red → /green → /refactor → /verify → /commit
```

| 커맨드          | 설명                                     | 필수 여부 |
| --------------- | ---------------------------------------- | --------- |
| `/start`        | GitHub Issue 생성 + 작업 브랜치 체크아웃 | 권장      |
| `/spsc`         | 이슈 기반 작업 범위 정의                 | 권장      |
| `/red`          | 실패 테스트 먼저 작성 (TDD)              | 생략 가능 |
| `/green`        | 구현 코드 작성                           | 필수      |
| `/refactor`     | 코드 품질 개선 (동작 변경 X)             | 생략 가능 |
| `/verify`       | build, lint, format, test 전체 검증      | **필수**  |
| `/commit`       | 커밋 메시지 생성 및 커밋                 | **필수**  |
| `/pr`           | PR 생성                                  | 권장      |

### 단축 사이클

- 긴급 핫픽스: `/start` → `/spsc` → `/green` → `/verify` → `/commit`
- `/red` ~ `/refactor` 는 상황에 따라 생략 가능하나, `/verify` → `/commit` 은 항상 실행한다.
- PR 생성: `/commit` 후 필요하면 `/pr` 로 PR을 만든다.

이슈 관리는 issues 스킬(`.claude/skills/issues`)을 따른다.

### 이슈 단위 작업 규칙

`docs/issues/`의 이슈 하나를 착수할 때(사용자가 "이 이슈 진행해줘"라고 하거나 `status: doing`으로 바꿀 때)는 아래를 따른다.

1. **fresh 세션 + 서브에이전트로 진행한다.** 이슈 하나당 서브에이전트(Agent 도구) 하나를 새 컨텍스트로 띄워 맡긴다. 현재 세션의 대화 맥락을 넘기지 말고, 프롬프트에는 아래만 담아 자급자족하게 한다.
   - 이슈 파일 경로 (`docs/issues/<id>.md`) — 맥락과 완료 조건은 서브에이전트가 직접 읽는다
   - 이 `CLAUDE.md`와 관련 하위 `CLAUDE.md`를 따를 것
   - 작업 브랜치 이름, 끝났을 때 돌려줄 보고 항목(변경 파일, 검증 결과, 남은 일)
   - 여러 이슈는 서로 파일이 겹치지 않을 때만 병렬로 띄운다. 겹치면 순서대로 한다.
2. **작업 단위마다 자동으로 커밋하고 푸시한다.** 완료 조건 항목 하나(또는 논리적으로 끝난 한 덩어리)가 끝날 때마다 사용자에게 묻지 않고 커밋하고 현재 작업 브랜치에 push한다.
   - 코드를 바꿨다면 커밋 전에 `/verify` 수준(build·lint·format·test)을 통과시킨다. 실패하면 커밋하지 말고 원인을 보고한다.
   - 이슈 파일(체크리스트·상태·로그) 변경은 관련 코드와 같은 커밋에 넣는다. 이슈만 바뀌면 `chore(issues): ...`.
   - 커밋은 작업 종류별로 나눈다(`feat`/`fix`/`chore`/`doc` 등, Git Conventions 형식).
3. **푸시 대상은 작업 브랜치뿐이다.** `develop`·`main`에 직접 push하지 않는다. 브랜치는 `<type>/<이슈 id의 slug>` 형식(예: `chore/twa-rebuild-upload`)으로 `develop`에서 새로 딴다. PR 생성과 머지는 사용자가 요청할 때만 한다.
4. **끝나면 이슈를 갱신한다.** 완료 조건을 모두 채우면 `status: done`과 로그 한 줄을 남기고(파일은 삭제하지 않는다), 서브에이전트의 보고를 사용자에게 요약해 전달한다.
5. **자동 푸시의 예외.** 비밀값이 섞였을 가능성이 있거나(.env, 토큰), 되돌리기 어려운 변경(DB 스키마 변경, 외부 서비스 게시, force push)은 푸시하지 말고 사용자에게 먼저 묻는다. 사용자가 직접 해야 하는 작업(Supabase SQL 실행, Meta 토큰 발급, Play Console 업로드 등)은 이슈 로그에 "사용자 작업 대기"로 남기고 멈춘다.

## Git Conventions

Branch format: `<type>/<issue-number>-<camelCaseName>` — flow: `feat/*` → `develop` → `main`

Types: `feat`, `fix`, `hotfix`, `chore`, `refactor`, `doc`

Branch examples:

```
feat/42-addSearchFilter
fix/57-songCardCss
chore/61-versionBump
```

Commit format: `<type> : <Korean description> (#issue-number)` (space before and after colon)

Examples:

```
feat : MarqueeText 자동 스크롤 텍스트 적용 (#42)
fix : SongCard css 수정 (#57)
chore : 버전 2.3.0 (#61)
```

## 진행 중인 작업

### #307 이달의 아티스트 (포인트 투표)

코드는 완성됐다. 남은 건 배포 설정과 실데이터 QA다.

**완료**

- `apps/web/artist-vote-schema.sql` 실행 — 테이블 3종 + RLS 정책 + `artists.image_url`.
  최초 버전에는 정책이 하나도 없어서 앱(anon 키)에서 모든 조회가 조용히 빈 배열로 돌아왔다.
  파일 전체가 `if not exists` / `drop policy if exists`라 다시 실행해도 안전하다.
- `pnpm backfill-artists`로 `artists` 적재 (13,869명).
- 랭킹 화면: 1~3위 액자(1위 금 / 2·3위 황동) + 카드 위 우승 별(`WinStars`) + 득표 파이(1~10위).
  화면 확인용 목업은 제거했다.

**남은 작업**

1. GitHub Actions repo secret 확인 — `SUPABASE_URL`, `SUPABASE_KEY`(service_role).
   `finalize_artist_of_month.yml`이 확정과 사진 백필 양쪽에 쓴다. 다른 크롤링 워크플로가
   이미 쓰는 값이라 등록돼 있을 가능성이 높지만, 이 워크플로에서는 처음 참조한다.
   **Vercel 쪽에 추가로 넣을 환경변수는 없다.**
2. 실데이터 QA (테스트 스위트 없음)
   - 아티스트 검색 자동완성 — RLS 정책이 실제로 붙었는지 확인하는 가장 빠른 길
   - `artists(name_ko, image_url)` 임베드 첫 조회에서 `PGRST200`이 나면 FK 힌트 문법을 명시해야 한다
   - 투표(포인트 차감) → 월간 확정까지. 카카오 로그인이라 자동 검증이 어렵다
3. 아티스트 사진 — `artists.image_url`
   - `finalize_artist_of_month.yml`의 마지막 단계가 채운다. 확정된 그달 1~3위 중 사진이 없는
     사람만 `ARTIST_IMAGE_PODIUM=3`으로 처리한다. 사진이 쓰이는 자리가 시상대뿐이라
     13,000명을 미리 채우지 않는다.
   - 이름 매칭은 MusicBrainz(별칭 사전) → Deezer(사진) 순이다. 우리 DB는 TJ 표기(한글·원어)인데
     음원 서비스 등록은 로마자라("방탄소년단" ↔ "BTS"), 이 다리가 없으면 사진이 있는데도 못 찾는다.
   - 태연·잔나비·폴킴 3명은 이 다리를 붙이기 전에 채워져 팬 수 20~60짜리 중복 등록에서 온 사진이다.
     정품으로 바꾸려면 `update public.artists set image_url = null where name in (...)` 후 다시 돌려야 한다
     (`image_url is null`인 행만 대상이라 그냥 두면 갱신되지 않는다).

**실시간 투표 현황 (투표 화면 사진 타일)**

- `apps/web/artist-vote-live.sql`을 실행해야 동작한다. 실행 전에는 `/api/artist-vote/live`가 500을 내고
  타일 자리에 "불러오지 못했어요"가 뜬다(투표 자체는 영향 없음).
- 진행 중인 달 1~3위와 합계만 공개한다. `artist_votes` RLS는 그대로이고, 집계는
  `get_artist_vote_live()`(definer)가 스냅샷 표 한 줄을 읽어 돌려준다.
- 그달 마지막 7일은 깜깜이다. 표가 바뀔 때마다 트리거가 스냅샷을 다시 쓰다가 공개 마감
  (다음 달 1일 0시 KST - 7일) 이후로는 멈춘다. 투표는 고치거나 환불할 수 있어서 지나간 시점을
  나중에 다시 계산할 수 없기 때문이다. 마감 규칙은 SQL 한 곳(`artist_vote_live_cutoff`)에만 둔다.
- 타일 사진은 `finalize_artist_of_month.yml`의 사진 백필이 확정 시상대와 함께 실시간 1~3위도 채운다.

**월간 확정이 도는 자리**

`packages/crawling`의 `pnpm finalize-artist`다. 원래는 웹앱 API 라우트
(`/api/artist-vote/finalize`)였는데, 인증 없는 공개 URL이 순위를 지우고 다시 쓰는 구조라
공유 시크릿으로 잠가야 했다. 배치로 옮기면서 그 엔드포인트와 `ARTIST_VOTE_FINALIZE_SECRET`,
Vercel의 `SUPABASE_SERVICE_ROLE_KEY`가 모두 없어졌다. **확정 로직을 웹으로 되돌리지 말 것** —
공개 엔드포인트가 다시 생긴다.

### 수정 요청 승인 보상 (30P 자동 지급)

- 관리자 승인·거부는 DB 함수 `review_song_report`(`apps/web/song-report-review.sql`) 하나가 곡 수정·상태 변경·
  요청자 30P 지급·이전 값(`song_reports.previous_value`) 기록을 한 트랜잭션으로 한다. 라우트에서 update를
  따로 보내는 방식으로 되돌리지 말 것 — 중간 실패 시 곡만 바뀌고 포인트가 빠지거나 두 번 나간다.
- RPC는 누구나 PostgREST로 직접 부를 수 있어 관리자 확인을 DB(`app_admins` 표)에서도 한다. 웹의
  `ADMIN_USER_ID`와 같은 id가 `app_admins`에 있어야 한다.
- **배포 전 사용자 작업**: SQL 파일 실행 + 섹션 1-2의 `app_admins` insert. 안 하면 승인/거부가 실패한다.
- 보상액은 SQL `c_reward`와 웹 `REPORT_REWARD`(`src/constants/point.ts`) 두 곳이다. 함께 바꾼다.

### 태그·추천(thumb) 기능 제거 (완료 — 참고용)

**태그** — 검색 언어 태그 필터가 오작동해 관련 코드를 전부 걷어냈다. 1차로 프론트(`LanguageTagFilter.tsx` 등)와 `api/search`의 `song_tags` 조인, `artists.language_tag_id` 참조를 제거하고 배치 스크립트는 주석처리만 해뒀다가, 2차로 주석 잔재까지 삭제했다: `taggingSongs.ts`와 전용 유틸(`getSongTag.ts`, `getSongFullTag.ts`), DB 헬퍼(`postSongTagsDB`, `deleteSongTagsBySongIdsDB`, `getSongTagSongIdsDB`), `tag-songs` 스크립트, `tagging_song.yml` 워크플로.

**일본곡 번역은 유지한다** — 태그를 걷어낼 때 `translationJpn.ts`도 같이 지웠다가 복구했다. `title_ko`·`artist_ko`는 검색이 함께 훑는 컬럼이라("요네즈 켄시"로 米津玄師가 잡히는 이유) 신규 유입곡에 계속 채워져야 한다. 대상 선정만 바뀌었다: `song_tags.tag_id=101` 조인 대신 **미번역(`title_ko is null`) + 가나·한자 포함**을 PostgREST `match`(정규식) 연산자로 서버에서 거르고, 일본곡 판별은 스크립트가 한 번 더 한다 — ① 한글 있으면 한국곡 스킵 ② 가나 있으면 일본곡 ③ 가나가 없으면 아는 일본 아티스트일 때만(米津玄師처럼 한자뿐인 이름) 번역 — `artistAlias` 사전에 있거나 이미 번역된 곡이 있는 아티스트. ③을 넘기면 안 된다. 한자 범위에 중국곡이 함께 걸려(후보 2,312곡 중 2,120곡이 刘德华·费玉清류다) 일본어 프롬프트에 넣으면 엉뚱한 표기가 DB에 박힌다.

**추천(thumb)** — `#295`에서 검색 화면의 추천 진입점이 사라진 뒤 `ThumbUpModal`이 아무 데서도 import되지 않는 고아 컴포넌트로 남아 있었다. 화면 로직은 이미 없었지만 `api/search`가 여전히 `thumb_logs(*)`를 select 절에 조인하고 있어, 테이블만 지우면 검색 전체가 `PGRST200`으로 깨지는 상태였다. 조인·모달·훅·API 라우트(`/api/songs/thumb-up`)·타입(`Song.thumb`, `ThumbUpSong`)을 모두 제거했다.

**남은 일** — 코드에는 참조가 없으니 Supabase 대시보드에서 `tags` · `song_tags` · `thumb_logs` 테이블과 `artists.language_tag_id` 컬럼을 수동 삭제하면 된다. `thumb_logs` 드롭은 **위 `api/search` 수정이 배포된 뒤에** 해야 한다.

## Self-Maintenance

이 파일(CLAUDE.md)은 프로젝트의 규칙과 구조가 변경될 때 함께 업데이트한다.
별도 요청 없이도 아래 항목에 해당하는 변경이 발생하면 자동으로 반영한다.

- 커맨드(`.claude/commands/`) 추가·수정·삭제 시 → **Workflow Commands** 섹션 반영
- 브랜치·커밋 규칙 변경 시 → **Git Conventions** 섹션 반영
- 패키지 추가·삭제·구조 변경 시 → **Monorepo Structure** 섹션 반영
- 기술 스택·아키텍처 변경 시 → **Web App Architecture** 섹션 반영
- 빌드·린트·포맷 명령어 변경 시 → **Commands** 섹션 반영
