---
id: 20261217-2144-crawling-leftover-cleanup
title: 크롤링 패키지 잔여 정리 (커밋된 로그·안 쓰는 의존성·export)
status: done
priority: low
created: 2026-12-17
external:
---

## 맥락

`20261124-0104` 정리 후 남은 자잘한 것들이다. 동작은 바뀌지 않는다.

- `packages/crawling/src/assets/`의 `artistBackfillLog.txt`, `artistFinalizeLog.txt`, `artistImageBackfillLog.txt`가 아직 git에 커밋돼 있다.
  0104에서 다른 실행 로그를 뺀 것과 같은 이유로 `.gitignore` 대상이다.
  워크플로는 이 파일을 커밋하지 않으므로 지금 저장소의 내용은 로컬 실행 때 남은 낡은 기록이다.
  지우기 전에 어떤 워크플로가 artifact로 올리는지 확인한다.
- 안 쓰는 devDependency: `ts-node`, `tsup` (스크립트는 모두 `tsx`로 돈다)
- 안 쓰는 export: `getSongsJpnDB`, `getSongsAllDB`, `updateSongsJpnDB`, `parseJapaneseText`, `ArgList`, `ArtistNameSet`
  (`src/_archive/removeDeadTjSongs.ts`가 쓰는 헬퍼는 남긴다)

## 완료 조건

- [x] `artist*Log.txt` 3개 삭제 후 루트 `.gitignore` `# Crawling` 섹션에 추가
- [x] `ts-node`·`tsup` 제거 (lockfile 갱신, 무관한 패키지가 함께 올라가지 않게 확인)
- [x] 안 쓰는 export 제거 전 저장소 전체 참조 재확인
- [x] `pnpm --filter crawling lint`, `tsc --noEmit`, `test` 통과

## 로그

- 2026-12-17: 등록 (크롤링 검토 결과 묶음 4)
- 2026-12-18: 착수 (브랜치 `chore/crawling-leftover-cleanup`)
- 2026-12-18: `artist*Log.txt` 3개 삭제·`.gitignore` 추가. 세 스크립트는 `appendFileSync`로 쓰기만 하고 읽지 않는다. 아티팩트 업로드는 `backfill_artists.yml`뿐이며 `if-no-files-found: ignore`라 영향 없다
- 2026-12-18: `ts-node`·`tsup` 제거. 크롤링 스크립트·설정 어디에서도 호출하지 않는다(모두 `tsx`). 다른 패키지(`open-api`·`constants`)가 계속 써서 lockfile은 crawling importer 항목 6줄만 빠졌다. `--frozen-lockfile` 통과
- 2026-12-18: 안 쓰는 export 제거 — `getSongsJpnDB`·`getSongsAllDB`·`updateSongsJpnDB`·`parseJapaneseText`·`ArgList`. 이걸 지우며 참조가 0이 된 `TransSong`·`containsJapanese`도 함께 뺐다. `ArtistNameSet`은 `types.ts`가 아니라 `utils/musicbrainz.ts`에 있고 `getArtistNameSet`의 반환 타입이라 남겼다. `_archive/removeDeadTjSongs.ts`는 임시 include로 `tsc` 통과
- 2026-12-18: 완료. lint 0 errors, `tsc --noEmit`, `test`(26) 통과
