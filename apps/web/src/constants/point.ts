/** 출석 체크 적립 포인트. 실제 적립액은 DB 함수 daily_check_in(point-integrity.sql)이 정한다 — 바꿀 때 함께 바꾼다. */
export const CHECK_IN_REWARD = 30;

/** 곡 홍보 하루 비용. 실제 차감·환불액은 DB 함수 create_song_promotion / cancel_song_promotion(point-integrity.sql)이 정한다 — 바꿀 때 함께 바꾼다. */
export const PROMOTION_COST_PER_DAY = 15;
