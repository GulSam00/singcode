import { describe, expect, it } from 'vitest';

import { extractKaraokeNumber } from './youtubeKySearch';

describe('extractKaraokeNumber', () => {
  it('영상 제목 끝의 (KY.번호)를 뽑는다', () => {
    expect(extractKaraokeNumber('Creep - Radiohead (KY.8270) / KY Karaoke')).toBe('8270');
    expect(
      extractKaraokeNumber(
        "Let It Go (영화'겨울 왕국') - 효린(씨스타) (KY. 87876) [KY 금영노래방]",
      ),
    ).toBe('87876');
  });

  it('번호가 없으면 null', () => {
    expect(extractKaraokeNumber('레몬 (드라마 언내추럴)')).toBeNull();
  });
});
