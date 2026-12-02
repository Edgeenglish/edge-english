// 일회성 수업(재등록 없는 특수 수강권 — 홍보용 수업·데모 레슨, 정책 원본 H26(233))
// 운영자 화면 글·계산. 저장·겹침 판정은 DB 함수(admin_special_*)가 다시 확인
import type { SupabaseClient } from '@supabase/supabase-js';
import { addDays, ampmKo, formatInZone, kstToInstant, weekdayOf, WEEKDAY_KO, type KstDate, type KstTime } from '../rules/dates';

export type SpecialPurpose = 'promo' | 'demo';
export const PURPOSE_KO: Record<SpecialPurpose, string> = { promo: '홍보용 수업', demo: '데모 레슨' };
/** 홍보용·데모 모두 20분 (H26(233)) — 화면 표시용, 저장값은 DB 가 정함 */
export const SPECIAL_MINUTES = 20;

export type SpecialRow = {
  id: string; passId: string; purpose: SpecialPurpose; startsAt: Date; endsAt: Date;
  state: 'scheduled' | 'done' | 'canceled'; classStatus: string | null; cancelReason: string | null;
  tutorId: string; tutor: string; studentId: string; studentCode: string; student: string; creditsLeft: number;
};
export type TutorOpt = { id: string; name: string; active: boolean; trial: boolean };
export type Slot = { date: KstDate | ''; time: KstTime | '' };

/** '12/9(수) 오후 8:00' (운영자 화면, 한국 시간) */
export function kstShort(d: Date): string {
  const f = formatInZone(d, 'Asia/Seoul');
  return `${Number(f.date.slice(5, 7))}/${Number(f.date.slice(8, 10))}(${WEEKDAY_KO[weekdayOf(f.date as KstDate)]}) ${ampmKo(f.time)}`;
}
/** '12/9(수)' */
export function kstDayShort(date: KstDate): string {
  return `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}(${WEEKDAY_KO[weekdayOf(date)]})`;
}

/** 회차 수를 바꿀 때: 있던 칸은 그대로, 늘어난 칸은 앞 칸의 1주 뒤 같은 시각으로 채움 */
export function resizeSlots(slots: readonly Slot[], n: number): Slot[] {
  const out = slots.slice(0, Math.max(1, n));
  while (out.length < n) {
    const prev = out[out.length - 1];
    out.push(prev && prev.date ? { date: addDays(prev.date, 7), time: prev.time } : { date: '', time: prev?.time ?? '' });
  }
  return out;
}

export const slotReady = (s: Slot): s is { date: KstDate; time: KstTime } => s.date !== '' && s.time !== '';
export const slotInstant = (s: Slot): Date | null => (slotReady(s) ? kstToInstant(s.date, s.time) : null);

/** 등록 버튼 글: '등록 · 2회 12/9(수)~12/16(수)' / 1회면 '등록 · 1회 12/9(수) 오후 8:00' */
export function createButtonText(slots: readonly Slot[]): string {
  const ready = slots.filter(slotReady);
  if (ready.length !== slots.length || ready.length === 0) return '날짜·시간을 모두 넣어 주세요';
  const sorted = [...ready].sort((a, b) => kstToInstant(a.date, a.time).getTime() - kstToInstant(b.date, b.time).getTime());
  if (sorted.length === 1) return `등록 · 1회 ${kstShort(kstToInstant(sorted[0].date, sorted[0].time))}`;
  return `등록 · ${sorted.length}회 ${kstDayShort(sorted[0].date)}~${kstDayShort(sorted[sorted.length - 1].date)}`;
}

/** 목록 상태 글 */
export function statusText(r: SpecialRow, now: Date): string {
  if (r.state === 'canceled') {
    if (r.cancelReason === 'admin') return '취소 (운영진 사정)';
    if (r.cancelReason === 'tutor') return '취소 (강사 사정)';
    return r.classStatus === 'Student canceled in advance' ? '취소 (학생 · 변경권 사용)' : '취소 (학생 · 1회 차감)';
  }
  if (r.state === 'done') {
    if (r.classStatus === 'Student no-show') return '학생 결석';
    if (r.classStatus === 'Tutor no-show') return '강사 노쇼';
    return '완료';
  }
  return r.startsAt.getTime() > now.getTime() ? '예정' : '기록 전';
}

/** 겹침 이유(DB 글)를 화면 글로 — 다른 학생 정보는 보이지 않음 */
export function conflictText(c: string | null | undefined, tutor: string): string | null {
  if (!c) return null;
  if (c.startsWith('강사 다른 수업')) return `${tutor} 기존 수업과 겹쳐요`;
  if (c === '학생 다른 수업') return '학생의 다른 수업과 겹쳐요';
  if (c === '강사 휴무') return `${tutor} 휴무 기간이에요`;
  if (c.startsWith('강사가 열어 둔 시간이 아님')) return `${tutor}가 열어 둔 시간이 아니에요`;
  if (c.startsWith('강사 현지')) return `${tutor} 현지 시간으로 수업할 수 없는 시각이에요`;
  if (c.startsWith('쉬지 않고')) return `${tutor} 연속 수업이 너무 많아요`;
  if (c === '지난 시각') return '지난 시각이에요';
  if (c.endsWith('회차와 겹침')) return c.replace('회차와 겹침', '회차와 겹쳐요');
  return c;
}

/** 강사 목록: 홍보용 = 채용된 활동 중 강사, 데모 = 채용 전 강사 */
export const tutorsFor = (purpose: SpecialPurpose, tutors: readonly TutorOpt[]) =>
  tutors.filter((t) => t.active && (purpose === 'demo' ? t.trial : !t.trial));

/* eslint-disable @typescript-eslint/no-explicit-any -- DB JSON → 화면 모양 */
export function parseSpecialRows(j: any): SpecialRow[] {
  return ((j ?? []) as any[]).map((x) => ({
    id: x.id, passId: x.pass_id, purpose: x.purpose, startsAt: new Date(x.starts_at), endsAt: new Date(x.ends_at),
    state: x.state, classStatus: x.class_status ?? null, cancelReason: x.cancel_reason ?? null,
    tutorId: x.tutor_id, tutor: x.tutor, studentId: x.student_id, studentCode: x.student_code, student: x.student, creditsLeft: Number(x.credits_left ?? 0),
  }));
}
/* eslint-enable @typescript-eslint/no-explicit-any */

function check<T>(r: { data: T | null; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message);
  return r.data as T;
}
export type DryRows = { ok: boolean; rows?: { n: number; conflict: string | null }[]; pass_id?: string };
export type DryOne = { ok: boolean; conflict?: string | null };

export function specialLive(sb: SupabaseClient) {
  return {
    list: async () => parseSpecialRows(check(await sb.rpc('admin_special_list'))),
    tutors: async (): Promise<TutorOpt[]> =>
      (check(await sb.from('tutors').select('id, name, active, is_trial_account').order('name')) as { id: string; name: string; active: boolean; is_trial_account: boolean }[])
        .map((t) => ({ id: t.id, name: t.name, active: t.active, trial: t.is_trial_account })),
    create: async (request: string, student: string, tutor: string, purpose: SpecialPurpose, starts: Date[], dryRun: boolean): Promise<DryRows> =>
      check(await sb.rpc('admin_special_pass_create', { p_request: request, p_student: student, p_tutor: tutor, p_purpose: purpose, p_starts: starts.map((d) => d.toISOString()), p_dry_run: dryRun })),
    add: async (pass: string, start: Date, dryRun: boolean): Promise<DryOne> => check(await sb.rpc('admin_special_lesson_add', { p_pass: pass, p_start: start.toISOString(), p_dry_run: dryRun })),
    move: async (lesson: string, start: Date, dryRun: boolean): Promise<DryOne> => check(await sb.rpc('admin_special_lesson_move', { p_lesson: lesson, p_start: start.toISOString(), p_dry_run: dryRun })),
    cancel: async (lesson: string, reason: 'admin' | 'tutor') => check(await sb.rpc('admin_special_lesson_cancel', { p_lesson: lesson, p_reason: reason })),
    restore: async (lesson: string): Promise<DryOne> => check(await sb.rpc('admin_special_lesson_restore', { p_lesson: lesson })),
  };
}
export type SpecialActions = ReturnType<typeof specialLive>;
