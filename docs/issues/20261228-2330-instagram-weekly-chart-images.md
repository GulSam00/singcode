---
id: 20261228-2330-instagram-weekly-chart-images
title: 인스타그램 주간 TJ 인기곡 이미지
status: doing
priority: medium
created: 2026-12-28
external:
---

## 맥락

신곡 이미지와 별도로, 매주 TJ 인기곡 순위를 장르별로 한 장에 1~10위씩 보여 주는 홍보 이미지를 만든다.
`chart_rankings`는 월 단위(매달 1일 지난달분)라 주간 순위는 TJ 차트 API(`topAndHot100`)에 그 주 날짜를 넣어 직접 받는다.

사용자 결정(2026-12-28): TJ·KY 번호 둘 다 한 행에 가로로(열 제목 TJ → KY), 제목은 "12월 4주차"(신곡 이미지와 통일),
일본곡은 번역 먼저, 집계 기간 소제목은 빼고 본문 높이를 키운다. 장르는 종합·발라드·JPOP·POP(추천안, 바꿀 수 있음).
기간은 그 주(일~토) 순위로 해석했다(월초부터 누적이 아님).

## 완료 조건

- [x] 이미지 생성 스크립트 `pnpm ig-chart-images` (장르 선택 `IG_CHART_GENRES`)
- [x] 캡션·Buffer 게시 연결과 워크플로 (`pnpm ig-chart-publish`, `publish_instagram_chart.yml` 수요일 KST 00:43)
- [ ] 첫 Buffer 초안 확인 후 저장소 변수 `IG_CHART_PUBLISH_MODE=queue`, Buffer 시간표에 수요일 칸 추가 (사용자 작업 대기)
- [ ] DB에 빠진 금영 번호 채우기 검토 (12/20~26 POP 10곡 중 7곡 `num_ky` 없음, 다른 스레드에서 조사)

## 로그

- 2026-12-28: 등록. 초안 3차례 피드백 반영 후 생성 스크립트 작성(#383 머지)
- 2026-12-28: 사용자 결정 "수요일마다 올리기". 직전 일~토 순위를 수요일에 캐러셀 하나(장르별 한 장)로 게시. Buffer 게시 단계를 신곡과 공유(`bufferPublish.ts`)
