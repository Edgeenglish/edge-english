// 운영진 '수강생' 메뉴 실제 데이터 (migration 4300). 읽기·쓰기 모두 DB 함수 — 권한(운영자 aal2)·검사·기록은 DB
import { loadTutorTravel, tutorZoneFn } from './tutor-zone';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { KstDate } from '../rules/dates';
import { parseDetail, parsePreview, parseStudentRows, type RegularPreview, type Slot, type StudentDetailData, type StudentRow } from './students';

const NOT_APPLIED = '수강생 관리 기능이 아직 이 DB에 적용되지 않았어요 (migration 4300).';
function check<T>(r: { data: T | null; error: { code?: string; message: string; hint?: string; details?: string } | null }): T {
  if (r.error) {
    if (r.error.code === 'PGRST202' || r.error.code === '42883' || r.error.code === '42703' || r.error.code === '42P01') throw new Error(NOT_APPLIED);
    if (r.error.code === '42501') throw new Error('운영자 추가 인증(TOTP)이 필요해요. 다시 로그인해 주세요.');
    throw new Error(r.error.message);
  }
  return r.data as T;
}

export async function loadStudents(sb: SupabaseClient): Promise<StudentRow[]> {
  const j = check(await sb.rpc('admin_students'));
  if (j === null) throw new Error('운영자 추가 인증(TOTP)이 필요해요. 다시 로그인해 주세요.');
  return parseStudentRows(j);
}
export async function loadStudentDetail(sb: SupabaseClient, studentId: string): Promise<StudentDetailData> {
  const [detail, pending, intro] = await Promise.all([sb.rpc('admin_student_detail', { p_student: studentId }), sb.rpc('student_pending_times', { p_student: studentId }),
    sb.rpc('student_intro_status', { p_student: studentId })]);
  const d = parseDetail(check(detail));
  // 학생이 직접 쓴 자기소개 (20261129120000). 함수 없는 옛 DB 면 표시만 없음
  if (!intro.error && intro.data) {
    const x = intro.data as { needed: boolean; untranslated: boolean; ko: Record<string, string> | null };
    d.intro = { needed: x.needed, untranslated: x.untranslated, ko: x.ko ?? {} };
  }
  // 시간 협의 필요 회차 (20261122130000). 함수 없는 옛 DB 면 표시만 없음
  d.pendingTimes = pending.error ? [] : ((pending.data ?? []) as { seq: number; starts_at: string }[]).map((x) => ({ seq: x.seq, startsAt: new Date(x.starts_at) }));
  // 강사 현지 시각 = 그 시각의 지역 (해외 이동 기간, H26(176)): 수업마다 시간대를 다시 정함
  const names = new Map<string, { id: string; home: string }>();
  for (const x of [...d.slots, ...d.upcoming]) names.set(x.tutor, { id: x.tutorId, home: x.tutorTz });
  const travel = await loadTutorTravel(sb, [...names.values()].map((x) => x.id));
  if (travel.size === 0) return d;
  const byName: Record<string, (t: Date) => string> = {};
  for (const [name, x] of names) if (travel.has(x.id)) byName[name] = tutorZoneFn(travel.get(x.id), x.home);
  for (const sl of d.slots) if (byName[sl.tutor]) sl.tutorZoneAt = byName[sl.tutor];
  for (const u of d.upcoming) if (byName[u.tutor]) u.tutorTz = byName[u.tutor](u.startsAt);
  for (const k of d.changes.flatMap((c) => c.kept)) if (byName[k.tutor]) k.tutorTz = byName[k.tutor](k.startsAt);
  for (const r of d.recent) if (byName[r.tutor]) r.tutorTz = byName[r.tutor](r.startsAt);
  return { ...d, tutorZoneByName: byName };
}
/** 수강생 번호(STU-0001)로 id 찾기 — 상세 주소가 번호라서 */
export async function findStudentId(sb: SupabaseClient, code: string): Promise<string | null> {
  const r = await sb.from('students').select('id').eq('code', code).maybeSingle();
  if (r.error) throw new Error(r.error.message);
  return (r.data as { id: string } | null)?.id ?? null;
}
export async function updateStudent(sb: SupabaseClient, studentId: string, fields: Record<string, string | null>): Promise<number> {
  const r = check(await sb.rpc('admin_student_update', { p_student: studentId, p: fields })) as { changed: number };
  // 학생이 쓴 칸이 모두 영어로 채워졌으면 '번역 완료' (20261129120000, 옛 DB 면 그냥 넘어감)
  await sb.rpc('admin_intro_translated', { p_student: studentId });
  return r.changed;
}
export async function previewRegularChange(sb: SupabaseClient, studentId: string, slots: Slot[], from: KstDate): Promise<RegularPreview> {
  const pv = parsePreview(check(await sb.rpc('admin_regular_change', { p_student: studentId, p_slots: slots, p_from: from, p_reason: null, p_dry_run: true })));
  const travel = await loadTutorTravel(sb, [pv.tutor.id]);
  if (travel.has(pv.tutor.id)) pv.tutor.zoneAt = tutorZoneFn(travel.get(pv.tutor.id), pv.tutor.timezone);
  return pv;
}
export async function saveRegularChange(sb: SupabaseClient, studentId: string, slots: Slot[], from: KstDate, reason: string): Promise<{ changeId: string; moved: number }> {
  const r = check(await sb.rpc('admin_regular_change', { p_student: studentId, p_slots: slots, p_from: from, p_reason: reason, p_dry_run: false })) as { change_id: string; moved: number };
  return { changeId: r.change_id, moved: r.moved };
}
export async function markRegularChangeSent(sb: SupabaseClient, changeId: string, who: 'student' | 'tutor', undo = false): Promise<void> {
  check(await sb.rpc('admin_regular_change_sent', { p_change: changeId, p_who: who, p_undo: undo }));
}
/** 첫 수업 시작 전 개별 수업 날짜 변경 — 변경권 차감 없음 (migration 20261106010000). 문제가 있으면 DB 사유 문구로 오류 */
export async function prestartMove(sb: SupabaseClient, lessonId: string, startsAt: string, dryRun = false): Promise<{ seq: number | null; from: string; to: string }> {
  const r = check(await sb.rpc('admin_prestart_move', { p_lesson: lessonId, p_starts_at: startsAt, p_dry_run: dryRun })) as { seq: number | null; from: string; to: string };
  return { seq: r.seq, from: r.from, to: r.to };
}
/** 이미 시작 전 변경으로 옮긴 수업: 수업 id → 처음(원래) 시각. 표가 없는 DB(운영 반영 전)면 빈 값 */
export async function loadPrestartMoved(sb: SupabaseClient, studentId: string): Promise<Record<string, string>> {
  const r = await sb.from('prestart_moves').select('lesson_id, from_starts_at').eq('student_id', studentId).order('created_at', { ascending: true });
  if (r.error) return {};
  const out: Record<string, string> = {};
  for (const x of (r.data ?? []) as { lesson_id: string; from_starts_at: string }[]) out[x.lesson_id] ??= x.from_starts_at;
  return out;
}
export async function extendEnrollment(sb: SupabaseClient, enrollmentId: string, newEnd: KstDate, kind: 'student_long_term_leave' | 'admin_exception' | 'correction', note: string): Promise<{ finalEndDate: KstDate; days: number }> {
  const r = check(await sb.rpc('admin_extend_enrollment', { p_enrollment: enrollmentId, p_new_end: newEnd, p_kind: kind, p_note: note })) as { final_end_date: KstDate; days: number };
  return { finalEndDate: r.final_end_date, days: r.days };
}

// ---- ⑤ 시트 Student Info 비교 (migration 4310) ----
import { parseSheetRows, type SheetRow } from './sheet-compare';
export async function loadSheetRows(sb: SupabaseClient): Promise<SheetRow[]> {
  const r = await sb.rpc('admin_sheet_rows');
  if (r.error?.code === 'PGRST202' || r.error?.code === '42883') throw new Error('시트 비교 기능이 아직 이 DB에 적용되지 않았어요 (migration 4310).');
  const j = check(r);
  if (j === null) throw new Error('운영자 추가 인증(TOTP)이 필요해요. 다시 로그인해 주세요.');
  return parseSheetRows(j);
}
export async function matchSheetRow(sb: SupabaseClient, rowId: string, studentId: string | null): Promise<void> {
  check(await sb.rpc('admin_sheet_row_match', { p_row: rowId, p_student: studentId }));
}
export async function doneSheetRow(sb: SupabaseClient, rowId: string, note: string, undo = false): Promise<void> {
  check(await sb.rpc('admin_sheet_row_done', { p_row: rowId, p_note: note, p_undo: undo }));
}
