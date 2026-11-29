// 강사 화면 실제 데이터 (migration 2000). 읽기·쓰기 모두 DB 함수 — 본인 강사 확인·검사·이력은 DB

import type { SupabaseClient } from '@supabase/supabase-js';
import { parseHours, type HoursData } from './hours';
import { parseSchedule, type ScheduleAction, type ScheduleData } from './schedule';
import { parseLocation, parseMulti, parsePeriod, type MultiResult, type TravelLocation } from './travel';
import { parseCanceled, parseScreen, withSuggestions, type Late, type TutorCanceled, type TutorResult, type TutorScreen } from './screen';
import { parseTutorProfile, type TutorStudentProfile } from './profile';
import { parseFollowup, parseFollowupTodos, type Followup, type FollowupTodo } from './followup';
import { parseRequests, parseUpdates, type NewStudentRequest, type TutorUpdate } from './updates';
import type { ContactSent } from './contact';
import type { TutorStudentRow } from '@/app/lms/tutor/TutorHome';

const NOT_APPLIED = 'The tutor page is not ready on this database yet (migration 2000).';

function check<T>(r: { data: T | null; error: { code?: string; message: string } | null }): T {
  if (r.error) {
    if (r.error.code === 'PGRST202' || r.error.code === '42883' || r.error.code === '42703') throw new Error(NOT_APPLIED);
    throw new Error(r.error.message);
  }
  return r.data as T;
}

/** tutorId: 운영자가 고른 강사 (강사 본인은 비움) */
export async function loadTutorScreen(sb: SupabaseClient, tutorId: string | null, kstFrom: string, kstTo: string): Promise<TutorScreen> {
  const [screen, sug, travel, late, contact, pending] = await Promise.all([
    sb.rpc('tutor_screen', { p_tutor: tutorId, p_from: kstFrom, p_to: kstTo }),
    sb.rpc('tutor_makeup_suggestions', { p_tutor: tutorId }),
    sb.rpc('tutor_travel_periods', { p_tutor: tutorId }),
    sb.rpc('tutor_late_notices', { p_tutor: tutorId }),
    sb.rpc('tutor_contact_notices', { p_tutor: tutorId }),
    sb.rpc('tutor_pending_times', { p_tutor: tutorId }),
  ]);
  const s = parseScreen(check(screen));
  // 강사 '늦어요' 알림 (20261114200000). 함수 없는 옛 DB 면 표시만 없음
  if (!late.error) {
    const sent = new Map(((late.data as { lesson_id: string; minutes: number; reason: string | null; at: string }[]) ?? [])
      .map((x) => [x.lesson_id, { minutes: x.minutes, reason: x.reason, at: new Date(x.at) }]));
    s.lessons = s.lessons.map((l) => (sent.has(l.id) ? { ...l, lateNotice: sent.get(l.id)! } : l));
  }
  // 강사 [학생에게 연락하기] (20261116140000). 함수 없는 옛 DB 면 표시만 없음
  if (!contact.error) {
    const by = contactsByLesson(contact.data);
    s.lessons = s.lessons.map((l) => (by.has(l.id) ? { ...l, contacts: by.get(l.id)! } : l));
  }
  // 시간 협의 필요 회차 (20261122130000). 함수 없는 옛 DB 면 표시만 없음
  s.pendingTimes = pending.error ? [] : ((pending.data ?? []) as { student: string; student_id: string; seq: number; starts_at: string; minutes: number }[])
    .map((x) => ({ student: x.student, studentId: x.student_id, seq: x.seq, startsAt: new Date(x.starts_at), minutes: x.minutes }));
  // 이동 기간 (H26(176)): 수업 시각을 그 수업 날짜의 지역 시간으로. 함수 없는 옛 DB 면 평소 시간대 그대로
  if (!travel.error) s.locations = ((travel.data as unknown[]) ?? []).map(parsePeriod);
  // 강사 시간 제안 (H26(134), 20261111160000). 함수 없는 옛 DB 면 제안 표시만 없음
  return sug.error ? s : withSuggestions(s, (sug.data as unknown[]) ?? []);
}
/** 결과 + 지각 (4400). 인자 8개를 모두 보내야 DB 함수가 하나로 정해짐 */
export async function recordClass(sb: SupabaseClient, lessonId: string, result: TutorResult, topics: string, remarks: string, late: Late): Promise<void> {
  check(await sb.rpc('tutor_record_class', {
    p_lesson: lessonId, p_result: result, p_topics: topics, p_remarks: remarks,
    p_student_late: late.student, p_student_late_min: late.student ? late.studentMin : null, p_tutor_late: late.tutor, p_tutor_late_min: late.tutor ? late.tutorMin : null,
  }));
}
export type SavedTutorLate = { minutes: number; reason: string | null; at: Date };
/** 강사 '늦어요' 알림 (20261114200000): 학생 메일 + 운영진 메일, 한 수업에 한 번.
 *  돌려주는 값 = DB 에 저장된 기록 (다른 창에서 먼저 보냈으면(repeated) 그때 값 — QA 11/14 ②) */
export async function sendTutorLate(sb: SupabaseClient, tutorId: string | null, lessonId: string, minutes: number, reason: string | null): Promise<SavedTutorLate> {
  check(await sb.rpc('tutor_late_notice', { p_lesson: lessonId, p_minutes: minutes, p_reason: reason, p_tutor: tutorId }));
  const rows = check(await sb.rpc('tutor_late_notices', { p_tutor: tutorId })) as { lesson_id: string; minutes: number; reason: string | null; at: string }[];
  const x = (rows ?? []).find((r) => r.lesson_id === lessonId);
  if (!x) throw new Error('Could not confirm. Please reload the page.');
  return { minutes: x.minutes, reason: x.reason, at: new Date(x.at) };
}
type ContactRow = { lesson_id: string; stage: 1 | 2; at: string; by_admin: boolean };
function contactsByLesson(data: unknown): Map<string, ContactSent[]> {
  const m = new Map<string, ContactSent[]>();
  for (const x of (data as ContactRow[]) ?? []) {
    m.set(x.lesson_id, [...(m.get(x.lesson_id) ?? []), { stage: x.stage, at: new Date(x.at), byAdmin: !!x.by_admin }]);
  }
  return m;
}
/** 강사 [학생에게 연락하기] (20261116140000): 학생 메일 1통, 단계마다 한 번.
 *  돌려주는 값 = DB 에 저장된 이 수업의 기록 (다른 창에서 먼저 보냈으면 그 값) */
export async function sendTutorContact(sb: SupabaseClient, tutorId: string | null, lessonId: string, stage: 1 | 2, note: string): Promise<ContactSent[]> {
  check(await sb.rpc('tutor_contact_student', { p_lesson: lessonId, p_stage: stage, p_note: note.trim() || null, p_tutor: tutorId }));
  const rows = contactsByLesson(check(await sb.rpc('tutor_contact_notices', { p_tutor: tutorId }))).get(lessonId) ?? [];
  if (!rows.some((r) => r.stage === stage)) throw new Error('Could not confirm. Please reload the page.');
  return rows;
}
export async function answerMakeup(sb: SupabaseClient, requestId: string, yes: string[], note: string): Promise<void> {
  check(await sb.rpc('tutor_makeup_answer', { p_request: requestId, p_yes: yes, p_note: note }));
}

/** 보강 확정 (20261108000000, H26(82)): 수강생이 보낸 시간 하나로 바로 보강 수업 */
export async function confirmMakeup(sb: SupabaseClient, requestId: string, slotId: string): Promise<void> {
  check(await sb.rpc('tutor_makeup_confirm', { p_request: requestId, p_candidate: slotId }));
}

/** 강사가 학생에게 제안할 수 있는 시간 (H26(134)): 학생 보강 달력과 같은 검사 */
export async function loadSuggestOptions(sb: SupabaseClient, requestId: string): Promise<{ startsAt: Date; endsAt: Date }[]> {
  const rows = check(await sb.rpc('tutor_makeup_suggest_options', { p_request: requestId })) as { starts_at: string; ends_at: string }[];
  return rows.map((r) => ({ startsAt: new Date(r.starts_at), endsAt: new Date(r.ends_at) }));
}
/** 시간 1~2개 제안 → 학생에게 메일, 학생이 고르면 바로 확정 */
export async function suggestMakeup(sb: SupabaseClient, requestId: string, times: Date[]): Promise<void> {
  check(await sb.rpc('tutor_makeup_suggest', { p_request: requestId, p_times: times.map((t) => t.toISOString()) }));
}

/** 대체 수업 요청 답 (2600): items = 이번에 답하는 수업 전체, yes = 그중 가능한 수업 */
export async function answerCover(sb: SupabaseClient, items: string[], yes: string[]): Promise<void> {
  check(await sb.rpc('tutor_sub_answer', { p_items: items, p_yes: yes }));
}

export type TutorAccount = { id: string; name: string; timezone: string; active: boolean; hasLogin: boolean };
/** 운영자: 강사 화면을 열 강사 목록 */
export async function loadTutorAccounts(sb: SupabaseClient): Promise<TutorAccount[]> {
  const rows = check(await sb.rpc('admin_tutor_accounts')) as { tutor_id: string; name: string; timezone: string; active: boolean; has_login: boolean }[];
  return rows.map((r) => ({ id: r.tutor_id, name: r.name, timezone: r.timezone, active: r.active, hasLogin: r.has_login }));
}

export type MissingRecord = { lessonId: string; tutorId: string; tutorName: string; studentName: string; studentCode: string; startsAt: Date };
/** 운영자 대시보드: 강사 LMS 계정이 있는 강사의 Class Record 미기록 (끝나고 10분 지남, POL-TU-06). 2000 적용 전 DB면 null */
export async function loadMissingRecords(sb: SupabaseClient): Promise<MissingRecord[] | null> {
  const r = await sb.rpc('admin_class_record_missing');
  if (r.error) return null;
  return (r.data as { lesson_id: string; tutor_id: string; tutor_name: string; student_name: string; student_code: string; starts_at: string }[]).map((x) => ({
    lessonId: x.lesson_id, tutorId: x.tutor_id, tutorName: x.tutor_name, studentName: x.student_name, studentCode: x.student_code, startsAt: new Date(x.starts_at),
  }));
}

/** 대표: 강사 로그인 계정 만들기 + 강사 연결 (migration 2100). 이미 같은 이메일로 연결돼 있으면 그대로 */
export async function createTutorLogin(sb: SupabaseClient, tutorId: string, email: string): Promise<{ created: boolean }> {
  const rows = check(await sb.rpc('admin_tutor_login', { p_tutor: tutorId, p_email: email })) as { created: boolean }[];
  return { created: rows[0]?.created ?? false };
}

const HOURS_NOT_APPLIED = 'My hours is not ready on this database yet (migration 3100).';
/** 가능 시간 고치기 (3100). tutorId: 운영자가 고른 강사 (강사 본인은 비움) */
export async function loadHours(sb: SupabaseClient, tutorId: string | null): Promise<HoursData> {
  const r = await sb.rpc('tutor_hours', { p_tutor: tutorId });
  if (r.error?.code === 'PGRST202' || r.error?.code === '42883') throw new Error(HOURS_NOT_APPLIED);
  return parseHours(check(r));
}
/** weekly = 바꾼 뒤 매주 열린 칸 전체 (안 바꾸면 null), close·open = 그 주만 닫을·다시 열 칸 */
export async function saveHours(sb: SupabaseClient, tutorId: string | null, weekly: string[] | null, close: string[], open: string[]): Promise<void> {
  check(await sb.rpc('tutor_hours_save', { p_tutor: tutorId, p_weekly: weekly, p_close: close, p_open: open }));
}

/** 이동 기간 추가(id 없음) · 종료일 넣기(id) — H26(173), migration 20261114120000 */
export async function saveLocation(sb: SupabaseClient, tutorId: string | null, id: string | null, city: string | null, country: string | null, timezone: string | null, from: string | null, to: string | null): Promise<TravelLocation> {
  return parseLocation(check(await sb.rpc('tutor_location_save', { p_tutor: tutorId, p_location: id, p_city: city, p_country: country, p_timezone: timezone, p_from: from, p_to: to })));
}
/** 이동 기간 매주 시간 저장 ('요일:HH:MM', 그 지역 현지) */
export async function saveLocationHours(sb: SupabaseClient, tutorId: string | null, id: string, weekly: string[]): Promise<void> {
  check(await sb.rpc('tutor_location_hours_save', { p_tutor: tutorId, p_location: id, p_weekly: weekly }));
}
/** [Set Multiple Days] 미리보기(apply=false)·적용 — 날짜·시각은 그 날짜에 있는 지역 현지 */
export async function scheduleMulti(sb: SupabaseClient, tutorId: string | null, from: string, to: string, start: string, end: string, apply: boolean): Promise<MultiResult> {
  return parseMulti(check(await sb.rpc('tutor_schedule_multi', { p_tutor: tutorId, p_from: from, p_to: to, p_start: start, p_end: end, p_apply: apply })));
}

/** 수강생 프로필 (4300): 담당 정규 강사·대체강사(열람만)·운영자. 자격은 DB 함수가 확인 (담당 아니면 42501) */
export async function loadStudentProfile(sb: SupabaseClient, studentId: string, tutorId: string | null = null): Promise<TutorStudentProfile> {
  // tutorId: 운영자가 고른 강사 (강사 본인은 비움) — 운영자 보기에서 그 강사의 시간대로 보이게 (QA-07, 4500). 4500 전 DB 는 한 인자 판으로
  let r = await sb.rpc('tutor_student_profile', tutorId ? { p_student: studentId, p_tutor: tutorId } : { p_student: studentId });
  if (tutorId && r.error?.code === 'PGRST202') r = await sb.rpc('tutor_student_profile', { p_student: studentId });
  if (r.error?.code === 'PGRST202' || r.error?.code === '42883') throw new Error('Student profiles are not ready on this database yet (migration 4300).');
  if (r.error?.code === '42501') throw new Error(r.error.message || 'This student is not assigned to you.');
  const prof = parseTutorProfile(check(r));
  // 학생 자기소개 번역 대기 (20261129120000). 함수 없는 옛 DB 면 그대로
  const st = await sb.rpc('student_intro_status', { p_student: studentId });
  return st.error ? prof : { ...prof, introPending: (st.data as { untranslated?: boolean } | null)?.untranslated === true };
}
/** 정규 담당 강사만: 레벨·자기소개·선호 (대체강사는 DB 가 거절) */
export async function updateStudentProfile(sb: SupabaseClient, studentId: string, fields: Record<string, string | null>): Promise<void> {
  const r = await sb.rpc('tutor_student_update', { p_student: studentId, p: fields });
  if (r.error?.code === '42501') throw new Error(r.error.message || "Only the student's regular tutor can edit this.");
  check(r);
}

/** Students 메뉴 (4402 tutor_students_list): 정규 담당 수강생 + 확정된 대체수업 수강생(수업 끝 24시간까지). 누가 보이는지는 DB 가 정함. tutorId: 운영자가 고른 강사 (강사 본인은 비움) */
export async function loadMyStudents(sb: SupabaseClient, tutorId: string | null): Promise<TutorStudentRow[]> {
  const rows = check(await sb.rpc('tutor_students_list', { p_tutor: tutorId })) as { student_id: string; display_name: string; level: string | null; class_type: string | null; timezone: string | null; class_note_url: string | null }[];
  // 대체 수업을 맡은 학생: 담당 강사 노트(보기만) — 마지막 대체 수업이 끝나면 DB 가 빼서 줌 (migration 20261125090000). 함수 없는 옛 DB 면 없음
  const main = await sb.rpc('tutor_main_notes', { p_tutor: tutorId });
  const mainNotes = (main.error ? {} : (main.data ?? {})) as Record<string, string>;
  return rows.map((r) => ({ id: r.student_id, name: r.display_name, level: r.level, classType: r.class_type, timezone: r.timezone, noteUrl: r.class_note_url, mainNoteUrl: mainNotes[r.student_id] ?? null }));
}

/** 취소된 수업 To-do (migration 20261108140000): 수강생이 취소한 앞으로의 수업. 옛 DB 면 빈 목록 */
export async function loadCanceledClasses(sb: SupabaseClient, tutorId: string | null): Promise<TutorCanceled[]> {
  const r = await sb.rpc('tutor_canceled_classes', { p_tutor: tutorId });
  if (r.error?.code === 'PGRST202' || r.error?.code === '42883') return [];
  return parseCanceled(check(r));
}
/** 첫 수업 후 To-do (4600): Home 목록. tutorId: 운영자가 고른 강사 (강사 본인은 비움). 4600 전 DB 는 빈 목록 */
export async function loadFollowupTodos(sb: SupabaseClient, tutorId: string | null): Promise<FollowupTodo[]> {
  const r = await sb.rpc('tutor_first_lesson_todos', { p_tutor: tutorId });
  if (r.error?.code === 'PGRST202' || r.error?.code === '42883') return [];
  return parseFollowupTodos(check(r));
}
/** 첫 수업 후 입력 저장 (4600): level · improve · class_style · class_style_mix · textbook · materials_note. 완료 판정은 DB 가 돌려줌 */
export async function saveFollowup(sb: SupabaseClient, studentId: string, fields: Record<string, string | string[] | null>, tutorId: string | null): Promise<Followup | null> {
  const r = await sb.rpc('tutor_first_lesson_save', { p_student: studentId, p: fields, p_tutor: tutorId });
  if (r.error?.code === '42501') throw new Error(r.error.message || "Only the student's regular tutor can edit this.");
  return parseFollowup(check(r));
}

const SCHEDULE_NOT_APPLIED = 'Schedule is not ready on this database yet (migration 4403).';
/** Schedule (4403): 강사 현지 날짜 from~to, cells = Week 칸 판정도. tutorId: 운영자가 고른 강사 (강사 본인은 비움) */
export async function loadSchedule(sb: SupabaseClient, tutorId: string | null, from: string, to: string, cells: boolean): Promise<ScheduleData> {
  const r = await sb.rpc('tutor_schedule', { p_tutor: tutorId, p_from: from, p_to: to, p_cells: cells });
  if (r.error?.code === 'PGRST202' || r.error?.code === '42883') throw new Error(SCHEDULE_NOT_APPLIED);
  return parseSchedule(check(r));
}
/** 막기·그날만 열기(cells = 강사 현지 칸 키) · 메모 고치기·막기 풀기(blockId). 검사는 DB */
export async function saveSchedule(sb: SupabaseClient, tutorId: string | null, action: ScheduleAction, cells: string[] | null, note: string | null, blockId: string | null): Promise<void> {
  check(await sb.rpc('tutor_schedule_save', { p_tutor: tutorId, p_action: action, p_cells: cells, p_note: note, p_block: blockId }));
}

/** 강사 Home Updates (H26(127)): 이 마이그레이션 전 DB 는 빈 목록 */
export async function loadTutorUpdates(sb: SupabaseClient, tutorId: string | null): Promise<TutorUpdate[] | null> {
  const r = await sb.rpc('tutor_updates_feed', { p_tutor: tutorId });
  if (r.error?.code === 'PGRST202' || r.error?.code === '42883') return null;
  return parseUpdates(check(r));
}
/** To do '신규 수강생 문의' */
export async function loadNewRequests(sb: SupabaseClient, tutorId: string | null): Promise<NewStudentRequest[]> {
  const r = await sb.rpc('tutor_new_requests', { p_tutor: tutorId });
  if (r.error?.code === 'PGRST202' || r.error?.code === '42883') return [];
  return parseRequests(check(r));
}
/** [I can take it] / [I can't] (운영자 대신도 같은 함수) */
export async function answerNewRequest(sb: SupabaseClient, planId: string, yes: boolean, tutorId: string | null): Promise<void> {
  check(await sb.rpc('tutor_plan_answer', { p_plan: planId, p_yes: yes, p_tutor: tutorId }));
}
