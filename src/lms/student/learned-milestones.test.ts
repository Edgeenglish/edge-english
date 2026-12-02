import { describe, expect, it } from 'vitest';
import { hm, learnedView, MILESTONES, shouldCelebrate, START_MESSAGE } from './learned-milestones';

describe('누적 학습 시간 달성 구간', () => {
  it('1시간 미만: 기존 문구, 달성 없음, 다음 목표 1시간', () => {
    const v = learnedView(59);
    expect(v.message).toBe(START_MESSAGE);
    expect(v.achieved).toEqual([]);
    expect(v.next).toEqual({ hours: 1, leftMin: 1 });
  });
  it('0분', () => expect(learnedView(0)).toMatchObject({ progress: 0, next: { hours: 1, leftMin: 60 } }));
  it('정확히 1시간: 1시간 달성, 다음 3시간 2시간 남음', () => {
    const v = learnedView(60);
    expect(v.achieved.map((x) => x.hours)).toEqual([1]);
    expect(v.message).toBe(MILESTONES[0].message);
    expect(v.next).toEqual({ hours: 3, leftMin: 120 });
  });
  it('초과 (2시간 40분): 다음 3시간 · 20분, 진행률 160/180', () => {
    const v = learnedView(160);
    expect(v.next).toEqual({ hours: 3, leftMin: 20 });
    expect(v.progress).toBeCloseTo(160 / 180);
    expect(hm(v.next!.leftMin)).toBe('20분');
  });
  it('여러 구간 한 번에: 최신 구간 메시지, 기록은 최신부터', () => {
    const v = learnedView(10 * 60 + 5);
    expect(v.achieved.map((x) => x.hours)).toEqual([10, 5, 3, 1]);
    expect(v.message).toBe(MILESTONES[3].message);
  });
  it('30시간 이후: 다음 목표 35시간', () => expect(learnedView(32 * 60 + 30).next).toEqual({ hours: 35, leftMin: 150 }));
  it('45시간 30분: 45시간 메시지, 다음 목표 50시간', () => {
    const v = learnedView(45 * 60 + 30);
    expect(v.achieved[0].hours).toBe(45);
    expect(v.next).toEqual({ hours: 50, leftMin: 270 });
    expect(hm(v.next!.leftMin)).toBe('4시간 30분');
  });
  it('50시간 뒤: 다음 목표 70시간(10% 단위), 315시간 뒤 350시간', () => {
    expect(learnedView(60 * 60).next).toEqual({ hours: 70, leftMin: 600 });
    expect(learnedView(320 * 60).next).toEqual({ hours: 350, leftMin: 1800 });
  });
  it('350시간 이상: 다음 목표 없음, 진행률 1', () => expect(learnedView(350 * 60)).toMatchObject({ next: null, progress: 1 }));
  it('남은 시간 글자', () => {
    expect(hm(120)).toBe('2시간');
    expect(hm(80)).toBe('1시간 20분');
    expect(hm(0, true)).toBe('0시간 0분');
  });
  it('꽃가루: 새로 넘은 구간만, 도입 전 달성·같은 구간 반복 없음', () => {
    expect(shouldCelebrate(59, 0)).toBe(false);
    expect(shouldCelebrate(60, 0)).toBe(true);
    expect(shouldCelebrate(170, 160)).toBe(false); // 2:40 → 2:50 새 구간 없음
    expect(shouldCelebrate(185, 160)).toBe(true); // 3시간 넘음
    expect(shouldCelebrate(185, 185)).toBe(false); // 이미 보여 줌 (새로고침·재로그인)
    expect(shouldCelebrate(11 * 60, 2 * 60)).toBe(true); // 한 수업으로 여러 구간 → 1회
    expect(shouldCelebrate(36 * 60, 30 * 60)).toBe(true); // 35시간 구간
    expect(shouldCelebrate(400 * 60, 350 * 60)).toBe(false); // 350시간 뒤 구간 없음
    expect(shouldCelebrate(400 * 60, 349 * 60)).toBe(true); // 350시간 달성
  });
});
