import { describe, expect, it } from 'vitest';

import type { BufferPostSummary } from './buffer';
import { findDuplicate, planPostSchedule, planStorySchedule } from './bufferPublish';
import { toStoryFileName } from './manifest';

const post = (id: string, text: string, dueAt: string | null = null): BufferPostSummary => ({
  id,
  text,
  status: 'draft',
  dueAt,
});

const HEADLINE = '🎤 노래방 신곡 | 12월 4주차 (12.20–26)';
const STORY_HEADLINE = '노래방 신곡 | 12월 4주차';

describe('findDuplicate', () => {
  it('본문 첫 줄이 같은 게시물을 찾는다', () => {
    const recent = [post('a', '다른 글'), post('b', `${HEADLINE}\n\n본문`)];
    expect(findDuplicate(recent, HEADLINE)?.id).toBe('b');
  });

  it('앞뒤 공백과 \\r\\n 줄바꿈 차이는 같은 줄로 본다', () => {
    expect(findDuplicate([post('a', `  ${HEADLINE}  \r\n본문`)], HEADLINE)?.id).toBe('a');
  });

  it('유니코드 정규화(NFD로 저장된 한글) 차이도 같은 줄로 본다', () => {
    expect(findDuplicate([post('a', HEADLINE.normalize('NFD'))], HEADLINE)?.id).toBe('a');
  });

  it('포스트와 스토리는 서로를 중복으로 보지 않는다', () => {
    const recent = [post('feed', `${HEADLINE}\n본문`)];
    expect(findDuplicate(recent, STORY_HEADLINE)).toBeUndefined();
    expect(findDuplicate([post('story', STORY_HEADLINE)], HEADLINE)).toBeUndefined();
  });
});

describe('planStorySchedule', () => {
  it('queue: 포스트가 받은 시각으로 직접 예약한다', () => {
    expect(planStorySchedule('queue', '2027-01-03T03:00:00.000Z')).toEqual({
      mode: 'customScheduled',
      saveToDraft: false,
      dueAt: '2027-01-03T03:00:00.000Z',
    });
  });

  it('queue인데 포스트 시각을 모르면 대기열에 넣고 경고한다', () => {
    const plan = planStorySchedule('queue', null);
    expect(plan).toMatchObject({ mode: 'addToQueue', saveToDraft: false });
    expect(plan.warning).toBeTruthy();
  });

  it('draft는 초안, now는 바로 게시한다', () => {
    expect(planStorySchedule('draft', '2027-01-03T03:00:00.000Z')).toEqual({
      mode: 'addToQueue',
      saveToDraft: true,
    });
    expect(planStorySchedule('now', null)).toEqual({ mode: 'shareNow', saveToDraft: false });
  });
});

describe('toStoryFileName', () => {
  it('피드 파일명 뒤에 -story를 붙인다', () => {
    expect(toStoryFileName('TJ-general-1.jpg')).toBe('TJ-general-1-story.jpg');
  });
});

describe('planPostSchedule', () => {
  const NOW = new Date('2027-02-01T00:30:00Z'); // 2/1 09:30 KST
  const DUE = '2027-02-01T09:00:00.000Z'; // 2/1 18:00 KST

  it('queue + 아직 안 지난 시각이면 그 시각으로 예약한다', () => {
    expect(planPostSchedule('queue', DUE, NOW)).toEqual({
      mode: 'customScheduled',
      saveToDraft: false,
      dueAt: DUE,
    });
  });

  it('queue + 지난 시각이면 바로 올리고 경고한다', () => {
    const plan = planPostSchedule('queue', DUE, new Date('2027-02-01T10:00:00Z'));
    expect(plan.mode).toBe('shareNow');
    expect(plan.saveToDraft).toBe(false);
    expect(plan.warning).toContain('지나');
  });

  it('dueAt이 없으면 시간표 다음 칸에 넣는다', () => {
    expect(planPostSchedule('queue', undefined, NOW)).toEqual({
      mode: 'addToQueue',
      saveToDraft: false,
    });
  });

  it('draft는 시각이 있어도 초안으로 둔다', () => {
    expect(planPostSchedule('draft', DUE, NOW)).toEqual({ mode: 'addToQueue', saveToDraft: true });
  });

  it('형식이 잘못된 시각은 예외를 던진다', () => {
    expect(() => planPostSchedule('queue', 'not-a-date', NOW)).toThrow();
  });
});
