import { describe, expect, it } from 'vitest';
import { conflictText, createButtonText, kstShort, resizeSlots, statusText, tutorsFor, type SpecialRow } from './special';

describe('일회성 수업 (H26(233))', () => {
  it('회차 늘리면 1주 뒤 같은 시각, 줄이면 앞에서부터 남김', () => {
    const s = resizeSlots([{ date: '2026-12-09', time: '20:00' }], 3);
    expect(s).toEqual([{ date: '2026-12-09', time: '20:00' }, { date: '2026-12-16', time: '20:00' }, { date: '2026-12-23', time: '20:00' }]);
    expect(resizeSlots(s, 1)).toEqual([{ date: '2026-12-09', time: '20:00' }]);
  });
  it('등록 버튼 글', () => {
    expect(createButtonText([{ date: '2026-12-09', time: '20:00' }])).toBe('등록 · 1회 12/9(수) 오후 8:00');
    expect(createButtonText([{ date: '2026-12-16', time: '20:00' }, { date: '2026-12-09', time: '20:00' }])).toBe('등록 · 2회 12/9(수)~12/16(수)');
    expect(createButtonText([{ date: '', time: '20:00' }])).toBe('날짜·시간을 모두 넣어 주세요');
  });
  it('한국 시간 표기', () => {
    expect(kstShort(new Date('2026-12-09T11:00:00Z'))).toBe('12/9(수) 오후 8:00');
  });
  it('겹침 글에 다른 학생 정보 없음', () => {
    expect(conflictText('강사 다른 수업(휴식 10분 포함)', 'Emma')).toBe('Emma 기존 수업과 겹쳐요');
    expect(conflictText(null, 'Emma')).toBeNull();
  });
  it('강사 목록: 홍보용 = 채용된 강사, 데모 = 채용 전 강사', () => {
    const t = [{ id: '1', name: 'A', active: true, trial: false }, { id: '2', name: 'B', active: true, trial: true }, { id: '3', name: 'C', active: false, trial: false }];
    expect(tutorsFor('promo', t).map((x) => x.name)).toEqual(['A']);
    expect(tutorsFor('demo', t).map((x) => x.name)).toEqual(['B']);
  });
  it('상태 글', () => {
    const base = { state: 'canceled', classStatus: 'Student canceled in advance', cancelReason: 'student', startsAt: new Date() } as SpecialRow;
    expect(statusText(base, new Date())).toBe('취소 (학생 · 변경권 사용)');
    expect(statusText({ ...base, cancelReason: 'admin' }, new Date())).toBe('취소 (운영진 사정)');
  });
});
