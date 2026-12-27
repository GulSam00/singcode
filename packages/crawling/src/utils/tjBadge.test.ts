import { describe, expect, it } from 'vitest';

import { parseBadgeRow, parseMedleyRow, toMedleySearchTxt } from './tjBadge';

// 2026-12-27 실측: strType=32&searchTxt=댄스메들리55 응답의 목록 부분 (DB 제목처럼 앞에 U+FE0F가 붙어 있다)
const medleyHtml = `
<ul class="grid-container top ">
  <li class="grid-item pc center"><div><button>곡 번호</button></div></li>
</ul>
<li>
  <ul class="grid-container list ico">
    <li class="grid-item center pos-type"><p class="count"><span class="mo-title">곡번호</span><span class="num2">64983</span></p></li>
    <li class="grid-item group"><div class="flex-box ico-flex">
      <ul><li><p class="ico medley">메들리</p></li></ul>
      <p><span class="medley-str">\uFE0F댄스메들리 55</span></p>
    </div></li>
    <li class="grid-item title">여자친구,시크릿,오렌지캬라멜</li>
  </ul>
</li>`;

// 2026-12-27 실측: 곡번호 검색(strType=16)으로 메들리 번호를 찾으면 나오는 빈 결과
const emptyHtml = `<div class="no-data"><p>검색 결과를 찾을 수 없습니다.</p></div>`;

describe('toMedleySearchTxt', () => {
  it('보이지 않는 문자와 공백을 모두 지운다 (TJ 검색창이 공백을 지우고 보낸다)', () => {
    expect(toMedleySearchTxt('\uFE0F댄스메들리 56\uFE0F')).toBe('댄스메들리56');
    expect(toMedleySearchTxt('임영웅메들리')).toBe('임영웅메들리');
  });
});

describe('parseMedleyRow', () => {
  it('번호가 일치하는 메들리 행을 살아 있는 곡으로 돌려준다', () => {
    const result = parseMedleyRow(medleyHtml, '64983');

    expect(result).toEqual({
      status: 'ok',
      unknownBadges: [],
      row: {
        numTj: '64983',
        title: '\uFE0F댄스메들리 55',
        artist: '여자친구,시크릿,오렌지캬라멜',
        badges: [],
        isMedley: true,
      },
    });
  });

  it('같은 검색 결과에 다른 번호만 있으면 not_found', () => {
    expect(parseMedleyRow(medleyHtml, '64985')).toEqual({ status: 'not_found' });
  });

  it('메들리 표시가 없는 행은 메들리로 인정하지 않는다', () => {
    const plainRow = medleyHtml.replace('<p class="ico medley">메들리</p>', '');
    expect(parseMedleyRow(plainRow, '64983')).toEqual({ status: 'not_found' });
  });

  it('빈 결과는 not_found', () => {
    expect(parseMedleyRow(emptyHtml, '64983')).toEqual({ status: 'not_found' });
  });
});

describe('parseBadgeRow', () => {
  it('곡번호 검색의 빈 결과는 not_found (메들리 재확인이 필요한 이유)', () => {
    expect(parseBadgeRow(emptyHtml, '64983')).toEqual({ status: 'not_found' });
  });
});
