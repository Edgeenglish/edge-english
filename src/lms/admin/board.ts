// 운영자 대시보드 A안 '처리할 일' 목록 만들기 (POL-OP-13·14, POL-LV-01, POL-TU-02)
// DB의 admin_tasks·long_leave_requests·no_show_reports 행을 화면 항목으로 바꾸고 급한 순서로 정렬한다.
// 화면 문구는 여기 한 곳에서 만든다.
// 표시 원칙 POL-OP-20: 대표 승인·판단 / 자동 처리 실패 / 일정 조율 실패 / 기한 임박 미해결만 올린다.
// 자동 처리로 완료가 확인된 업무는 목록에서 빠진다 (사람이 닫지 않아도 됨). 단순 정보는 여기 넣지 않는다.

import { ampmKo, formatInZone, hoursBetween } from '../rules/dates';
import { renewalPlans } from './renewal-price';
import { firstLessonAt, planAlert, type PlanView } from './confirm';

/** 수업 변경 안내 종류 → 카드 맨 위 '무슨 일' (lesson_notices.event, migration 1700) */
const CHANGE_EVENT_TEXT: Record<string, string> = {
  makeup_requested: '보강 신청 접수',
  change: '수업 취소', makeup_ask: '보강 강사에게 묻기', makeup_confirmed: '보강 확정', makeup_voided: '보강 취소', revert: '취소 되돌림', makeup_rescheduled: '보강 시간 변경', makeup_tutor_removed: '보강 강사 바뀜', makeup_expired: '보강 신청 만료',
};
const LESSON_KIND_TEXT: Record<string, string> = { regular: '정규 ', makeup: '보강 ', migrated_makeup: '보강 ', migrated_extra: '정규 ', compensation: '보상' };
const CANCEL_BY_TEXT: Record<string, string> = { student_cancel: '수강생 취소', tutor_cancel: '강사 취소', admin_cancel: '운영진 취소' };
/** '10/28(수) 오전 9시' · '11/2(월) 오후 8시 30분' 한국 시각 */
function koShort(at: Date): string {
  const f = formatInZone(at, 'Asia/Seoul');
  const [h, m] = f.time.split(':').map(Number);
  const wd = ['일', '월', '화', '수', '목', '금', '토'][new Date(`${f.date}T00:00:00Z`).getUTCDay()];
  return `${Number(f.date.slice(5, 7))}/${Number(f.date.slice(8))}(${wd}) ${h < 12 ? '오전' : '오후'} ${h % 12 || 12}시${m ? ` ${m}분` : ''}`;
}
const noticeWho = (to: ('student' | 'tutor')[] = []) =>
  to.includes('student') && to.includes('tutor') ? '수강생·강사' : to.includes('tutor') ? '강사' : to.includes('student') ? '수강생' : '안내';

export type MatchingTask = {
  kind: 'new_student_matching';
  id: string;
  studentName: string;
  studentCode: string;
  product: string; // 예: '50분 주2회 4주'
  dueAt: Date;
  tutorName: string | null;
  tutorAssignedAt: Date | null;
  studentNotifiedAt: Date | null;
  /** 강사 답 대기·확정 일정안 (H22). 없으면 아직 강사·시간을 안 고름 */
  plan?: PlanView | null;
  /** 강사·시간 고르기 화면으로 갈 때 쓰는 수강등록 번호 */
  enrollmentId?: string;
};

export type RenewalTask = {
  kind: 'renewal_tutor_notice';
  id: string;
  studentName: string;
  studentCode: string;
  product: string;
  newPeriod: string; // 예: '10/20(화)–11/16(월)' (기한 안 재등록은 이전 종료 뒤 첫 정규 수업일부터, A25)
  tutorName: string | null;
  tutorChangePlanned: boolean;
  /** 새 수강권 일정 확정됨 (수업 만들어짐) — 확정돼 있으면 [강사에게 통보] 한 번으로 끝 (11/9 A안) */
  scheduleConfirmed: boolean;
  enrollmentId?: string;
  tutorNotifiedAt: Date | null;
  tutorAcknowledgedAt: Date | null;
  scheduleCheckedAt: Date | null;
  createdAt: Date;
};

export type LongLeaveTask = {
  kind: 'long_leave_request';
  id: string;
  studentName: string;
  studentCode: string;
  from: string;
  to: string;
  days: number;
  reason: 'health' | 'family_emergency' | 'business_trip' | 'other_special';
  createdAt: Date;
};

export type NoShowTask = {
  kind: 'no_show_report';
  id: string;
  studentName: string;
  tutorName: string;
  lessonStartsAt: Date;
  reportedAt: Date;
};

/** 종료 임박: 남은 정규 수업 2회 이하인데 재등록 결제 확인 전 (수강생 화면 재등록 안내와 같은 기준, POL-RN-08) */
export type EndingSoonTask = {
  kind: 'ending_soon';
  id: string;
  studentName: string;
  studentCode: string;
  product: string;
  lessonsLeft: number;
  endsAt: Date; // 최종 종료일 23:59 KST (이월·고정 시간 마감, POL-RN-01·02)
  tutorName: string | null;
  durationMin: number;
  weeklyCount: number;
  /** 재등록 안내 문자 [보냄] 기록 (migration 1900). 없으면 안 보냄 */
  noticeSentAt: Date | null;
};

/** 보강 미신청: 보강을 받을 수 있는 취소 수업이 있는데 수강생이 아직 보강을 신청하지 않음. 기한 = 최종 종료일 (POL-PER-06) */
export type MakeupUnrequestedTask = {
  kind: 'makeup_unrequested';
  id: string;
  studentName: string;
  studentCode: string;
  canceledLesson: string; // 예: '10/13(화) 20:00'
  deadline: Date;
  tutorName: string | null;
};

/** 자동 처리 실패 (POL-OP-20 ②): 캘린더 반영 실패, 메일 반송, 결제 ↔ 수강등록 불일치 */
export type AutoFailureTask = {
  kind: 'auto_failure';
  id: string;
  what: 'calendar_sync' | 'email_bounce' | 'payment_mismatch';
  studentName: string;
  detail: string;
  occurredAt: Date;
};

/** 기존 수강생 입력 뒤 시트 대조 전 · 보강 원래 날짜 확인 필요 (D-52 확대판, 2026-10-24 대표 결정 ②④⑤). 확인하면 사라짐 */
export type ImportCheckTask = {
  kind: 'import_check';
  id: string; // 수강등록 번호
  studentName: string;
  studentCode: string;
  /** 시트 대조 전이면 LMS·시트 남은 수업 (대조 완료면 null) */
  counts: { lmsLeft: number; sheetLeft: number } | null;
  /** 원래 수업 날짜를 아직 확인하지 못한 보강 */
  unknownOrigins: { id: string; label: string }[];
  /** 종료일이 기간 계산과 다른데 이유를 안 고름 (대조 완료와 따로, 이유를 정해야 사라짐) */
  endReason?: { days: number; weeks: number | null } | null;
  createdAt: Date;
};

/** 수업 변경·보강: 안 보낸 안내 · 강사 답을 기다리는 보강 신청 (migration 1700). 수강생마다 한 줄, [보냄]·확정하면 사라짐 */
export type LessonChangeTask = {
  kind: 'lesson_change';
  id: string; // 수강생 번호(id)
  studentName: string;
  studentCode: string;
  pendingNotices: number;
  /** 안 보낸 안내의 종류(change·makeup_ask·…)와 받는 사람·수업 시각 — 카드에 '무슨 일 · 안내 보내기'로 (2026-10-28 대표) */
  noticeEvents?: string[];
  noticeTo?: ('student' | 'tutor')[];
  noticeLessonAt?: Date | null;
  /** 그 수업의 종류(regular·makeup…)와 누가 취소했는지(change_requests.type) */
  noticeLessonKind?: string | null;
  noticeChangeType?: string | null;
  openMakeups: number;
  /** 그중 강사가 강사 LMS에서 가능 여부를 답한 보강 신청 (운영진 확정 차례, migration 2000) */
  answeredMakeups?: number;
  /** 답한 것 중 모든 후보 불가 → 재조율 (수강생에게 다른 날짜 받기 또는 강사 메모 시간으로 확정, QA-08) */
  declinedMakeups?: number;
  /** 강사가 제안한 시간을 수강생이 모두 안 된다고 했거나 제안 시간이 다 지남 → 보강 조율 필요 (H26(134)) */
  suggestFailed?: number;
  /** 안 보낸 변경 안내가 있는 가장 가까운 수업 (지나기 전에 보내야 함) */
  lessonAt: Date | null;
  /** 강사 답을 기다리는 보강 신청 중 가장 오래된 신청 시각 */
  makeupWaitingSince?: Date | null;
  /** 자동 메일을 못 보낸 안내(보강 확정·수업 취소) (실패·주소 없음, 20261108010000) → 운영진이 카톡·WhatsApp 으로 직접 */
  emailFailed?: number;
  emailFailedTo?: ('student' | 'tutor')[];
  createdAt: Date;
};

/** 강사 휴무 처리 (migration 1800·2500): 휴무 화면 단계(1 대체 강사에게 묻기 · 2 수강생에게 휴무 안내 · 대체 강사 제안 · 3 수강생 답 입력 · 4 확정 안내 보내기). 휴무 1건당 한 줄, 다 처리하면 사라짐 */
export type TutorLeaveTask = {
  kind: 'tutor_leave';
  id: string; // 휴무 번호
  tutorName: string;
  from: string; // KST 날짜
  to: string;
  undecidedStudents: number;
  /** 대체 강사를 아직 안 고른 수업 수 */
  undecidedLessons?: number;
  tutorReply: number;
  studentReply: number;
  pendingNotices: number;
  /** 안 보낸 안내를 휴무 화면 단계별로: 1 대체강사 묻기(sub_ask) · 2 수강생 글(leave_options·sub_student, 수강생 수) · 4 확정 안내(sub_confirmed) */
  noticeSteps?: { notify: number; tutor: number; confirm: number; proposeStudents?: string[]; proposeLessons?: number };
  /** 아직 처리 안 된 가장 가까운 수업 (지나기 전에 정해야 함) */
  firstOpenAt: Date | null;
  createdAt: Date;
};

/** Class Record 미기록 (migration 2000): 강사 LMS 계정이 있는 강사의 수업이 끝나고 10분 지나도 기록 없음 (POL-TU-06). 강사마다 한 줄, 기록하면 사라짐 */
export type ClassRecordMissingTask = {
  kind: 'class_record_missing';
  id: string; // 강사 번호
  tutorName: string;
  lessons: { studentName: string; startsAt: Date }[];
  createdAt: Date;
};

/**
 * 예외 연장 검토 (H26(92) ⑤, migration 20261108020000): 수강 종료 5일 이내에 강사가 알린 사전·늦은 취소의 보강에서
 * 수강생이 [맞는 시간이 없어요]를 누름. 운영진이 취소 기록(알린 시각·수업 시각·종료일)을 보고 [종료일 연장] 또는 카드 닫기.
 * 그 수강권에 운영진 예외 연장을 넣으면 사라짐. 수업마다 한 줄
 */
export type ExtensionReviewTask = {
  kind: 'extension_review';
  id: string; // 강사가 취소한 수업 번호
  studentName: string;
  studentCode: string;
  lessonAt: Date;
  late: boolean;
  noticeAt: Date | null;
  endDate: string; // 수강 종료일 (한국 날짜)
  createdAt: Date; // 수강생이 누른 시각
};

/** 강사 휴무 신청 (H26(137)): 강사가 Home 'Time off' 에서 신청, 대기 중만. [휴무 화면 열기]로 저장하면 자동 승인 · [반려] 사유 필수 */
export type TimeOffRequestTask = {
  kind: 'time_off_request';
  id: string; // 신청 번호
  tutorName: string;
  tutorTimezone: string;
  first: string; // 강사 현지 날짜
  last: string;
  kstFrom: string; // 휴무 화면에 채울 한국 날짜
  kstTo: string;
  planned: boolean;
  reason: string;
  late: boolean;
  classes: number;
  createdAt: Date;
};

/** 학생 정규 시간 변경 신청 (H26(208)) — 운영진이 1·2순위 중 골라 확정 (확정 순간 충돌 검사 다시) */
export type RcSlot = { weekday: number; time: string };
export type RcCand = { days: number[]; time: string; week: string };
export type RegularChangeRequestTask = {
  kind: 'regular_change_request';
  id: string;
  studentName: string;
  studentCode: string;
  tutorName: string;
  oldSlots: RcSlot[];
  items: { c1: RcCand; c2: RcCand | null }[];
  reason: string | null;
  createdAt: Date;
};
/** 학생 강사 변경 상담 (H26(208)) — 운영진만 봄, [상담 완료] */
export type TutorChangeRequestTask = {
  kind: 'tutor_change_request';
  id: string;
  studentName: string;
  studentCode: string;
  tutorName: string | null;
  reasons: string[];
  note: string | null;
  createdAt: Date;
};

/** 학생 자기소개 (20261129120000): 번역할 자기소개 · 첫 수업 24시간 안인데 아직 안 씀 */
export type StudentIntroTask = {
  kind: 'student_intro';
  id: string; // 학생 번호 + 종류
  mode: 'translate' | 'missing';
  studentCode: string;
  studentName: string;
  firstAt: Date | null;
  createdAt: Date;
};

export type TaskSource = StudentIntroTask | RegularChangeRequestTask | TutorChangeRequestTask | MatchingTask | RenewalTask | LongLeaveTask | NoShowTask | EndingSoonTask | MakeupUnrequestedTask | AutoFailureTask | ImportCheckTask | LessonChangeTask | TutorLeaveTask | ClassRecordMissingTask | ExtensionReviewTask | TimeOffRequestTask;

/** 요약 카드 5개 = 처리할 일을 나누는 칸. 한 업무는 정확히 한 칸에만 들어감 (중복 없음) */
export type Category = 'matching' | 'tutor_ack' | 'time_off' | 'ending' | 'issue';

/** 대시보드 5차 (대표 11/9): 보강 미신청 칸 없앰 — 운영진이 직접 풀 일만 */
export const CATEGORY_LABEL: Record<Category, string> = {
  matching: '신규 수강생 매칭',
  tutor_ack: '강사 확인 대기',
  time_off: '강사 휴무 신청',
  ending: '수강기간 종료 임박',
  issue: '오류·조치 필요',
};

export function categoryOf(kind: TaskSource['kind']): Category {
  switch (kind) {
    case 'new_student_matching':
    case 'student_intro':
      return 'matching';
    case 'renewal_tutor_notice':
      return 'tutor_ack';
    case 'time_off_request':
      return 'time_off';
    case 'ending_soon':
      return 'ending';
    default:
      return 'issue'; // 노쇼 신고·자동 처리 실패·장기 연기 승인
  }
}

/** '오류만' 필터: 실제로 문제가 생긴 건 (노쇼 신고, 자동 처리 실패). 승인 대기는 오류가 아님 */
export function isError(kind: TaskSource['kind']): boolean {
  return kind === 'no_show_report' || kind === 'auto_failure';
}

export type Severity = 'urgent' | 'overdue' | 'due_soon' | 'open';
export type StepKey = 'assign_tutor' | 'notify_student' | 'notify_tutor' | 'tutor_ack' | 'check_schedule';

export type BoardItem = {
  id: string;
  kind: TaskSource['kind'];
  category: Category;
  error: boolean;
  /** 수강생 상세로 가는 연결 (수강생과 관계된 업무만) */
  studentCode: string | null;
  /** 검색용 글자 (수강생·강사 이름, 번호, 내용) */
  searchText: string;
  severity: Severity;
  tag: string;
  title: string;
  detail: string;
  due: string | null;
  steps: { key: StepKey; label: string; done: boolean }[];
  /** done: 끝난 단계(회색 ✓, 못 누름) · disabled: 앞 단계가 안 끝나 아직 못 누름 */
  actions: { key: string; label: string; primary?: boolean; danger?: boolean; href?: string; done?: boolean; disabled?: boolean }[];
  /** 신규 매칭의 일정안 — 화면이 PlanCard(확정·안내 복사)로 그림 */
  plan?: PlanView;
  /** 정규 시간 변경 신청: 화면이 순위 고르기·확정으로 그림 */
  regularChange?: { slotText: string[]; items: { c: ({ text: string; week: string } | null)[] }[] };
  /** 첫 수업 24시간 안인데 안내 미완료 → 목록 맨 위 (D-51-3) */
  top?: boolean;
  /** 기존 수강생 입력: 원래 날짜 확인 필요 보강 — 화면이 날짜 입력칸으로 그림 */
  unknownOrigins?: { id: string; label: string }[];
  /** 기존 수강생 입력: 종료일 이유 확인 — 화면이 이유 고르기로 그림 */
  endReason?: { days: number; weeks: number | null } | null;
  /** 종료 임박: 재등록 안내 문자 (복사) + [보냄] 기록 — 화면이 RenewalNotice로 그림 */
  renewal?: { text: string; sentAt: Date | null };
  /** 요약 칸에 보이는 실제 정보 한 줄 (대기 시간·남은 수업·종료일). '여유' 같은 판단 글은 안 씀 (C7, 대표 10/30) */
  brief: string;
};

const KST = 'Asia/Seoul';
const SEVERITY_RANK: Record<Severity, number> = { urgent: 0, overdue: 1, due_soon: 2, open: 3 };
const REASON_KO = { health: '건강', family_emergency: '가족 긴급 사정', business_trip: '출장', other_special: '기타 특별 사유' } as const;
const WD: Record<string, string> = { Sun: '일', Mon: '월', Tue: '화', Wed: '수', Thu: '목', Fri: '금', Sat: '토' };

/** 정규 시각(한국 요일·시각) → '수 오후 6:00 한국 시간' */
function rcText(s: RcSlot): string {
  const h = Number(s.time.slice(0, 2));
  return `${'일월화수목금토'[s.weekday]} ${h < 12 ? '오전' : '오후'} ${h % 12 === 0 ? 12 : h % 12}:${s.time.slice(3, 5)} 한국 시간`;
}

/** 일정 전체 '월·수 오후 12:30 한국 시간' */
function rcSetText(c: RcCand): string {
  const h = Number(c.time.slice(0, 2));
  return `${[...c.days].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map((d) => '일월화수목금토'[d]).join('·')} ${h < 12 ? '오전' : '오후'} ${h % 12 === 0 ? 12 : h % 12}:${c.time.slice(3, 5)} 한국 시간`;
}
/** 지금 정규 일정: 시간이 모두 같으면 '화·금 오후 1:00 한국 시간', 다르면 요일마다 */
function rcNowText(slots: RcSlot[]): string {
  const times = [...new Set(slots.map((s) => s.time))];
  return times.length === 1 ? rcSetText({ days: slots.map((s) => s.weekday), time: times[0], week: '' }) : slots.map(rcText).join(' · ');
}

function kstLabel(d: Date): string {
  const f = formatInZone(d, KST);
  return `${Number(f.date.slice(5, 7))}/${Number(f.date.slice(8, 10))}(${WD[f.weekday] ?? f.weekday}) ${ampmKo(f.time)}`;
}

/** 기한 상태: 초과 / 24시간 안 / 그 밖 (DB 뷰 admin_task_board 와 같은 기준) */
export function dueSeverity(dueAt: Date | null, now: Date): Severity {
  if (!dueAt) return 'open';
  if (now.getTime() > dueAt.getTime()) return 'overdue';
  if (hoursBetween(now, dueAt) <= 24) return 'due_soon';
  return 'open';
}

/**
 * 재등록 안내 문자 (2026-10-28 대표: 당분간 문자로 안내 → 복사해서 보냄). 마감 = 종료일 23:59 KST (POL-RN-01 이월 · POL-RN-02 고정 시간)
 * 남은 수업이 없으면 이월 문장은 뺌
 */
export function renewalMessage(name: string, lessonsLeft: number, endsAt: Date, course?: { durationMin: number; weeklyCount: number }): string {
  const f = formatInZone(endsAt, KST);
  const day = `${Number(f.date.slice(5, 7))}월 ${Number(f.date.slice(8, 10))}일(${WD[f.weekday] ?? f.weekday})`;
  const won = (n: number) => `${n.toLocaleString('en-US')}원`;
  const plans = course ? renewalPlans(course.durationMin, course.weeklyCount) : null;
  // 가격표에 없는 코스는 코스·가격 부분을 빼고 보냄 (가격을 짐작하지 않음)
  const priceBlocks = course && plans
    ? [
        `**현재 수강 코스: ${course.durationMin}분 주 ${course.weeklyCount}회 (월 ${course.weeklyCount * 4}회)**`,
        `📍 1개월 (4주): ${won(plans.monthly)}`,
        `💜 **3개월 (12주) | 5% 할인**\n${won(plans.three.total)} (월 ${won(plans.three.perMonth)})\n→ ${won(plans.three.save)} 절약!`,
        `🔥 **6개월 (24주) | 최대 혜택**\n${won(plans.six.total)} (월 약 ${won(plans.six.perMonth)})\n→ ${won(plans.six.save)} 절약 + Ebook 패키지 무료!`,
      ]
    : [];
  return [
    `안녕하세요 ${name}님☺️\n엣지영어 ${lessonsLeft > 0 ? `수업이 ${lessonsLeft}회 남았어요!` : '수강기간 수업이 모두 끝나 가요!'} (종료일: ${day})`,
    '지금 재등록하시면\n잔여 수업이 있다면 다음 수강 기간으로 이월되고, 기존 수업 요일·시간도 그대로 유지돼요.',
    ...priceBlocks,
    '💳 결제 안내\n계좌이체\n카카오뱅크 3333-27-7626253\n이진솔(탠저린 영어)\n\n카드결제\nhttps://tangerineenglish.imweb.me/?idx=11',
    '문의사항 있으시면 편하게 답장 주세요! ☺️',
  ].join('\n\n');
}

/** 기다린 시간 '5시간째' · '2일째'(24~48시간) — 하루 넘으면 일 단위 */
export function waitText(since: Date, now: Date): string {
  const h = Math.max(0, hoursBetween(since, now));
  return h < 24 ? `${Math.max(1, Math.floor(h))}시간째` : `${Math.floor(h / 24) + 1}일째`;
}

/** '11/3(화)' 한국 날짜 */
function kstDay(d: Date): string {
  return kstLabel(d).split(' ')[0];
}

export function dueText(dueAt: Date, now: Date): string {
  const h = hoursBetween(now, dueAt);
  if (h < 0) {
    const late = -h;
    return `기한 ${late >= 24 ? `${Math.floor(late / 24)}일` : `${Math.max(1, Math.floor(late))}시간`} 지남 · ${kstLabel(dueAt)}까지였음`;
  }
  if (h <= 24) return `${Math.max(1, Math.floor(h))}시간 남음 · ${kstLabel(dueAt)}까지`;
  return `${kstLabel(dueAt)}까지`;
}

type ItemBase = Omit<BoardItem, 'category' | 'error' | 'studentCode' | 'searchText' | 'brief'>;

/** 요약 칸 한 줄: 그 칸에서 가장 급한 일의 실제 정보 */
function briefOf(t: TaskSource, now: Date): string {
  switch (t.kind) {
    case 'student_intro':
      return t.mode === 'translate' ? '번역 전' : t.firstAt ? `첫 수업 ${kstLabel(t.firstAt)} 한국 시간` : '자기소개 아직';
    case 'new_student_matching':
      if (t.plan?.state === 'proposed' && t.plan.proposalSentAt) return `강사 문의 후 ${waitText(t.plan.proposalSentAt, now)}`;
      if (t.plan) { const first = firstLessonAt(t.plan); return first ? `첫 수업 ${kstDay(first)}` : '안내 전'; }
      return `기한 ${kstDay(t.dueAt)}`;
    case 'renewal_tutor_notice':
      return t.scheduleConfirmed ? '강사 통보 전' : '일정 확정 전';
    case 'long_leave_request':
      return `신청 후 ${waitText(t.createdAt, now)}`;
    case 'no_show_report':
      return `신고 후 ${waitText(t.reportedAt, now)}`;
    case 'ending_soon':
      return `잔여 ${t.lessonsLeft}회 · ${kstDay(t.endsAt)} 종료`;
    case 'makeup_unrequested':
      return `기한 ${kstDay(t.deadline)}`;
    case 'import_check':
      return t.studentName;
    case 'lesson_change':
      if (t.pendingNotices > 0) return `안내 안 보냄 ${t.pendingNotices}건`;
      if ((t.emailFailed ?? 0) > 0) return `${noticeWho(t.emailFailedTo)} ${t.emailFailed}건`;
      return t.makeupWaitingSince ? `보강 신청 후 ${waitText(t.makeupWaitingSince, now)}` : `보강 강사 답 대기 ${t.openMakeups}건`;
    case 'tutor_leave':
      return t.firstOpenAt ? `첫 수업 ${kstDay(t.firstOpenAt)}` : `${t.tutorName} 휴무`;
    case 'class_record_missing':
      return `미기록 ${t.lessons.length}회`;
    case 'extension_review':
      return `종료 ${Number(t.endDate.slice(5, 7))}/${Number(t.endDate.slice(8, 10))}`;
    case 'time_off_request':
      return `수업 ${t.classes}회`;
    case 'regular_change_request':
    case 'tutor_change_request':
      return `신청 후 ${waitText(t.createdAt, now)}`;
    case 'auto_failure':
      return `발생 후 ${waitText(t.occurredAt, now)}`;
  }
}

function toItem(t: TaskSource, now: Date): ItemBase {
  switch (t.kind) {
    case 'student_intro':
      return {
        id: t.id,
        kind: t.kind,
        severity: t.mode === 'missing' ? 'due_soon' : 'open',
        tag: t.mode === 'translate' ? '자기소개 번역' : '자기소개 아직',
        title: t.studentName,
        detail: t.firstAt ? `첫 수업 ${kstLabel(t.firstAt)} 한국 시간` : '',
        due: null,
        steps: [],
        actions: [{ key: 'open_student', label: t.mode === 'translate' ? '번역' : '학생 상세', primary: true, href: `/lms/admin/students/${encodeURIComponent(t.studentCode)}` }],
      };
    case 'new_student_matching': {
      if (t.plan) return planItem(t, t.plan, now);
      // 할 일 목록(○ 강사 배정 · ○ 수강생 안내)은 버튼과 같은 말이라 안 보임 — 지금 할 일은 버튼 하나로 (2026-10-28 대표)
      return {
        id: t.id,
        kind: t.kind,
        severity: dueSeverity(t.dueAt, now),
        tag: '신규 매칭',
        title: `${t.studentName} · ${t.product}`,
        detail: t.tutorName ? `${t.studentCode} · ${t.tutorName}` : t.studentCode,
        due: dueText(t.dueAt, now),
        steps: [],
        // 두 단계 버튼을 늘 같이 보임. 끝난 단계는 회색 ✓, 앞 단계가 안 끝난 버튼은 못 누름 (2026-10-28 대표)
        actions: [
          t.tutorAssignedAt
            ? { key: 'assign_tutor', label: '강사 배정', done: true }
            : t.enrollmentId
              ? { key: 'pick_schedule', label: '강사 배정', primary: true, href: `/lms/admin/assign?e=${t.enrollmentId}` }
              : { key: 'assign_tutor', label: '강사 배정', primary: true },
          t.studentNotifiedAt
            ? { key: 'notify_student', label: '수업 컨펌 완료', done: true }
            // 실제 확정·안내 저장은 신규 배정 화면(일정안 확정 → 양쪽 안내 [보냄])에서만 — 여기서는 그 화면으로 바로 (QA-10: 서버 저장 없는 완료 버튼 금지)
            : t.enrollmentId
              ? { key: 'notify_student', label: '수업 컨펌 완료', primary: !!t.tutorAssignedAt, disabled: !t.tutorAssignedAt, href: `/lms/admin/assign?e=${t.enrollmentId}` }
              : { key: 'notify_student', label: '수업 컨펌 완료', primary: !!t.tutorAssignedAt, disabled: !t.tutorAssignedAt },
        ],
      };
    }
    case 'renewal_tutor_notice': {
      // 11/9 A안: 강사 확인·일정 조치 단계 없음. 새 기간 일정이 확정돼 있으면 [강사에게 통보] 한 번으로 끝(카드 빠짐),
      // 강사 변경·일정 조정이 필요하면 일정 확정까지 카드 유지
      const steps = [
        { key: 'check_schedule' as const, label: '새 기간 일정 확정', done: t.scheduleConfirmed },
        { key: 'notify_tutor' as const, label: '강사에게 통보', done: !!t.tutorNotifiedAt },
      ];
      const actions: BoardItem['actions'] = t.scheduleConfirmed
        ? [{ key: 'notify_tutor', label: '강사에게 통보', primary: true }]
        : [
            // 새 기간 일정을 확정하면 강사 메일·Updates 가 자동으로 가고 카드가 저절로 끝남 (H26(116)(127)).
            // 확정 뒤에도 남아 있으면(강사 메일 주소 없음·강사 변경 예정) [강사에게 통보]로 직접 알린 것을 기록
            t.enrollmentId
              ? { key: 'pick_schedule', label: '새 기간 일정 확정', primary: true, href: `/lms/admin/assign?e=${t.enrollmentId}` }
              : { key: 'pick_schedule', label: '새 기간 일정 확정', primary: true, disabled: true },
          ];
      return {
        id: t.id,
        kind: t.kind,
        severity: 'open',
        tag: t.tutorChangePlanned ? '재등록 · 강사 변경' : '재등록 강사 확인',
        title: `${t.studentName} · ${t.tutorName ?? '담당 강사 미정'}`,
        detail: `${t.studentCode} · ${t.product} · 새 기간 ${t.newPeriod}${t.tutorChangePlanned ? ' · 강사 변경 예정이라 새 강사 배정 필요' : ''}`,
        due: null,
        steps,
        actions,
      };
    }
    case 'long_leave_request':
      return {
        id: t.id,
        kind: t.kind,
        severity: 'open',
        tag: '장기 연기 승인',
        title: `${t.studentName} · ${t.days}일`,
        detail: `${t.studentCode} · ${t.from} ~ ${t.to} · 사유: ${REASON_KO[t.reason]}`,
        due: null,
        steps: [],
        actions: [
          { key: 'reject_leave', label: '거절' },
          { key: 'approve_leave', label: '증빙 확인 · 승인', primary: true },
        ],
      };
    case 'no_show_report':
      return {
        id: t.id,
        kind: t.kind,
        severity: 'urgent',
        tag: '노쇼 신고',
        title: `${t.studentName} · ${kstLabel(t.lessonStartsAt).split(' ').slice(1).join(' ')} · ${t.tutorName}`,
        detail: `수강생이 ${Math.max(1, Math.round(hoursBetween(t.reportedAt, now) * 60))}분 전에 '강사가 안 들어왔어요'를 눌렀어요.`,
        due: null,
        steps: [],
        actions: [
          { key: 'tutor_arrived', label: '강사 들어옴(지각)' },
          { key: 'confirm_no_show', label: '노쇼 확정', danger: true },
        ],
      };
    case 'ending_soon':
      return {
        id: t.id,
        kind: t.kind,
        severity: dueSeverity(t.endsAt, now),
        tag: '수강기간 종료 임박',
        title: `${t.studentName} · 수업 ${t.lessonsLeft}회 남음`,
        detail: `${t.studentCode} · ${t.product}${t.tutorName ? ` · ${t.tutorName}` : ''}`,
        due: `종료 ${dueText(t.endsAt, now)}`,
        steps: [],
        actions: [],
        renewal: { text: renewalMessage(t.studentName, t.lessonsLeft, t.endsAt, { durationMin: t.durationMin, weeklyCount: t.weeklyCount }), sentAt: t.noticeSentAt },
      };
    case 'makeup_unrequested':
      return {
        id: t.id,
        kind: t.kind,
        severity: dueSeverity(t.deadline, now),
        tag: '보강 미신청',
        title: `${t.studentName} · ${t.canceledLesson} 수업분`,
        detail: `${t.studentCode}${t.tutorName ? ` · ${t.tutorName}` : ''}`,
        due: `보강 기한 ${dueText(t.deadline, now)}`,
        steps: [],
        actions: [{ key: 'makeup_nudged', label: '수강생에게 보강 신청 안내함', primary: true }],
      };
    case 'import_check': {
      const diff = t.counts ? t.counts.lmsLeft - t.counts.sheetLeft : 0;
      const parts = [
        t.counts && (diff === 0 ? `남은 수업 ${t.counts.lmsLeft}회 (시트와 같음) · 입력 내용을 시트와 한 번 대조해 주세요` : `남은 수업 LMS ${t.counts.lmsLeft}회 · 시트 ${t.counts.sheetLeft}회 (${diff > 0 ? '+' : ''}${diff}) · 차이 원인을 확인해 주세요`),
        t.unknownOrigins.length > 0 && `보강 원래 수업 날짜 확인 필요 ${t.unknownOrigins.length}건`,
        t.endReason && `종료일이 기간 계산보다 ${Math.abs(t.endReason.days)}일 ${t.endReason.days > 0 ? '늦은' : '빠른'} 이유 확인 필요`,
      ].filter(Boolean);
      return {
        id: t.id,
        kind: t.kind,
        severity: 'open',
        tag: t.counts ? (diff === 0 ? '시트 대조' : `시트 대조 · ${Math.abs(diff)}회 차이`) : t.endReason ? '종료일 이유 확인' : '보강 날짜 확인',
        title: t.studentName,
        detail: `${t.studentCode} · ${parts.join(' · ')}`,
        due: null,
        steps: [],
        actions: t.counts ? [{ key: 'import_checked', label: '대조 완료', primary: true }] : [],
        unknownOrigins: t.unknownOrigins,
        endReason: t.endReason ?? null,
      };
    }
    case 'lesson_change':
      return {
        id: t.id,
        kind: t.kind,
        severity: t.lessonAt ? dueSeverity(t.lessonAt, now) : 'open',
        tag: t.pendingNotices > 0 ? `${CHANGE_EVENT_TEXT[t.noticeEvents?.[0] ?? ''] ?? '수업 변경'} 안내 보내기`
          : (t.emailFailed ?? 0) > 0 ? '자동 메일 못 보냄'
          : (t.declinedMakeups ?? 0) > 0 ? '보강 강사 불가 · 재조율'
          : (t.suggestFailed ?? 0) > 0 ? '보강 조율 필요'
          : (t.answeredMakeups ?? 0) > 0 ? '보강 강사 답 옴 · 확정' : '보강 강사 답 대기',
        title: t.studentName,
        detail: [
          // 예: '10/28(수) 오전 9시 정규 수업 수강생측 취소' (2026-10-28 대표 안)
          t.pendingNotices > 0 && (t.noticeLessonAt ?? t.lessonAt) && [
            koShort((t.noticeLessonAt ?? t.lessonAt)!),
            `${LESSON_KIND_TEXT[t.noticeLessonKind ?? ''] ?? ''}수업`,
            CANCEL_BY_TEXT[t.noticeChangeType ?? ''],
          ].filter(Boolean).join(' '),
          t.pendingNotices > 0 && `${noticeWho(t.noticeTo)} ${t.pendingNotices}건`,
          t.pendingNotices === 0 && t.lessonAt && `${kstLabel(t.lessonAt)} 수업`,
          (t.emailFailed ?? 0) > 0 && `자동 메일 못 보냄 ${noticeWho(t.emailFailedTo)} ${t.emailFailed}건 — 직접 보내기`,
          (t.declinedMakeups ?? 0) > 0 && `강사가 모든 날짜 불가 ${t.declinedMakeups}건 — 수강생에게 다른 날짜 받기`,
          (t.suggestFailed ?? 0) > 0 && `강사 제안 시간 수강생 불가·지남 ${t.suggestFailed}건 — 다른 일정 조율`,
          t.pendingNotices > 0 && (t.answeredMakeups ?? 0) - (t.declinedMakeups ?? 0) - (t.suggestFailed ?? 0) > 0 && `보강 강사 답 옴 ${(t.answeredMakeups ?? 0) - (t.declinedMakeups ?? 0) - (t.suggestFailed ?? 0)}건`,
          t.pendingNotices > 0 && t.openMakeups - (t.answeredMakeups ?? 0) > 0 && `보강 강사 답 대기 ${t.openMakeups - (t.answeredMakeups ?? 0)}건`,
          t.pendingNotices === 0 && (t.answeredMakeups ?? 0) > 0 && t.openMakeups > (t.answeredMakeups ?? 0) && `보강 강사 답 대기 ${t.openMakeups - (t.answeredMakeups ?? 0)}건`,
        ].filter(Boolean).join(' · '),
        due: t.openMakeups > (t.answeredMakeups ?? 0) && t.makeupWaitingSince ? `보강 신청 후 ${waitText(t.makeupWaitingSince, now)}` : null,
        steps: [],
        actions: [{ key: 'open_change', label: '열기', primary: true, href: `/lms/admin/change?student=${encodeURIComponent(t.studentCode)}` }],
      };
    case 'tutor_leave': {
      // 휴무 화면 단계 이름 그대로 (같은 것은 어디서나 같은 이름 — 2026-10-28 대표)
      const ns = t.noticeSteps ?? { notify: 0, tutor: 0, confirm: 0 };
      const other = t.pendingNotices - ns.notify - ns.tutor - ns.confirm;
      // 1 = 대체강사 안 고른 수업 + 강사 답 대기 · 2 = 수강생 글 안 보낸 수강생(대체강사를 다 고른 수강생만) · 3 = 글 보낸 뒤 수강생 답 대기 · 4 = 확정 안내
      const step1 = (t.undecidedLessons ?? 0) + t.tutorReply;
      const proposeStudents = ns.proposeStudents?.length ?? 0;
      const answer = Math.max(0, t.studentReply - (ns.proposeLessons ?? 0));
      const parts = [
        step1 > 0 && `수업별 대체 강사 찾기 ${step1}회`,
        proposeStudents > 0 && `수강생한테 기존 강사 휴무 안내하기 ${proposeStudents}명`,
        answer > 0 && `수강생 답변 기록 ${answer}회`,
        ns.confirm > 0 && `확정 안내 보내기 ${ns.confirm}건`,
        other > 0 && `안내 보내기 ${other}건`,
      ].filter(Boolean) as string[];
      const day = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
      return {
        id: t.id,
        kind: t.kind,
        severity: t.firstOpenAt ? dueSeverity(t.firstOpenAt, now) : 'open',
        tag: `강사 휴무 · ${parts[0] ?? '처리 중'}`,
        title: `${t.tutorName} 휴무 ${day(t.from)}~${day(t.to)}`,
        detail: parts.join(' · '),
        due: t.firstOpenAt ? `첫 수업 ${kstLabel(t.firstOpenAt)}` : null,
        steps: [],
        actions: [{ key: 'open_leave', label: '열기', primary: true, href: `/lms/admin/leave?off=${encodeURIComponent(t.id)}` }],
      };
    }
    case 'class_record_missing':
      return {
        id: t.id,
        kind: t.kind,
        severity: 'overdue',
        tag: `Class Record 미기록 ${t.lessons.length}회`,
        title: t.tutorName,
        detail: t.lessons.map((l) => `${kstLabel(l.startsAt)} ${l.studentName}`).join(' · '),
        due: null,
        steps: [],
        actions: [{ key: 'open_tutor', label: '열기', primary: true, href: `/lms/tutor?tutor=${encodeURIComponent(t.id)}` }],
      };
    case 'extension_review': {
      const end = `${Number(t.endDate.slice(5, 7))}/${Number(t.endDate.slice(8, 10))}(${WD[formatInZone(new Date(`${t.endDate}T12:00:00+09:00`), KST).weekday] ?? ''})`;
      const left = t.noticeAt ? Math.round((new Date(`${t.endDate}T00:00:00+09:00`).getTime() - new Date(`${formatInZone(t.noticeAt, KST).date}T00:00:00+09:00`).getTime()) / 86_400_000) : null;
      return {
        id: t.id,
        kind: t.kind,
        severity: 'due_soon',
        tag: '예외 연장 검토',
        title: `${t.studentName} · ${kstLabel(t.lessonAt)} 수업 강사 ${t.late ? '늦은' : '사전'} 취소`,
        detail: [
          t.noticeAt ? `강사가 알린 시각 ${kstLabel(t.noticeAt)}` : '',
          `수업 시작 ${kstLabel(t.lessonAt)}`,
          `수강 종료 ${end}${left !== null ? ` · 알린 날부터 ${left}일 남음` : ''}`,
          '모두 한국 시간',
        ].filter(Boolean).join(' · '),
        due: null,
        steps: [],
        actions: [{ key: 'open_student', label: '종료일 연장', primary: true, href: `/lms/admin/students/${encodeURIComponent(t.studentCode)}` }],
      };
    }
    case 'time_off_request': {
      const day = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}(${WD[formatInZone(new Date(`${d}T12:00:00Z`), 'UTC').weekday] ?? ''})`;
      const sameDates = t.kstFrom === t.first && t.kstTo === t.last;
      return {
        id: t.id,
        kind: t.kind,
        severity: 'open',
        tag: t.late ? '강사 휴무 신청 · 기한 지남' : '강사 휴무 신청',
        title: `${t.tutorName} · ${day(t.first)}~${day(t.last)} 휴무`,
        detail: [
          t.planned ? '계획된 휴무' : '급한 일',
          `수업 ${t.classes}회`,
          `사유: ${t.reason}`,
          `신청 ${kstLabel(t.createdAt)} 한국 시간`,
          sameDates ? null : `날짜는 ${t.tutorName} 현지(${t.tutorTimezone.split('/').at(-1)?.replaceAll('_', ' ')}) 날짜 · 한국 날짜 ${day(t.kstFrom)}~${day(t.kstTo)}`,
        ].filter(Boolean).join(' · '),
        due: null,
        steps: [],
        actions: [
          { key: 'open_leave', label: '휴무 화면 열기', primary: true, href: `/lms/admin/leave?new=1&req=${encodeURIComponent(t.id)}` },
          { key: 'reject_time_off', label: '반려' },
        ],
      };
    }
    case 'regular_change_request': {
      return {
        id: t.id,
        kind: t.kind,
        severity: 'open',
        tag: '정규 시간 변경 신청',
        title: `${t.studentName} · ${t.tutorName}`,
        detail: [`지금 ${rcNowText(t.oldSlots)}`, t.reason ? `변경 사유: ${t.reason}` : null, `신청 ${kstLabel(t.createdAt)} 한국 시간`].filter(Boolean).join(' · '),
        due: null,
        steps: [],
        actions: [],
        regularChange: {
          slotText: t.oldSlots.map(rcText),
          items: t.items.map((it) => ({ c: [it.c1, it.c2].map((c) => (c ? { text: rcSetText(c), week: c.week } : null)) })),
        },
      };
    }
    case 'tutor_change_request': {
      const label: Record<string, string> = { style: '다른 수업 스타일을 경험해 보고 싶어요', time: '수업 시간이 잘 맞지 않아요', other_tutor: '다른 강사님과 수업하고 싶어요', consult: '먼저 상담받고 싶어요' };
      return {
        id: t.id,
        kind: t.kind,
        severity: 'open',
        tag: '강사 변경 상담',
        title: `${t.studentName}${t.tutorName ? ` · 담당 ${t.tutorName}` : ''}`,
        detail: [t.reasons.length ? `상담 내용: ${t.reasons.map((r) => label[r] ?? r).join(' / ')}` : '상담 내용: 고르지 않음', t.note ? `전하고 싶은 말: ${t.note}` : null,
          `요청 ${kstLabel(t.createdAt)} 한국 시간`].filter(Boolean).join(' · '),
        due: null,
        steps: [],
        actions: [{ key: 'tutor_change_done', label: '상담 완료', primary: true }],
      };
    }
    case 'auto_failure': {
      const what = { calendar_sync: '캘린더 반영 실패', email_bounce: '메일 반송', payment_mismatch: '결제 금액 불일치' }[t.what];
      const action = {
        calendar_sync: { key: 'retry_calendar', label: '다시 반영' },
        email_bounce: { key: 'fix_email', label: '이메일 확인' },
        payment_mismatch: { key: 'check_payment', label: '결제 확인' },
      }[t.what];
      return {
        id: t.id,
        kind: t.kind,
        severity: 'overdue',
        tag: `오류 · ${what}`,
        title: t.studentName,
        detail: t.detail,
        due: `발생 ${kstLabel(t.occurredAt)}`,
        steps: [],
        actions: [{ ...action, primary: true }],
      };
    }
  }
}

/** 일정안이 있는 신규 매칭 (D-51-3 경고 시각). 버튼은 PlanCard 가 그림 */
function planItem(t: MatchingTask, p: PlanView, now: Date): ItemBase {
  const alert = planAlert(p, now);
  const tutorUnsent = p.tutorNotice?.status !== 'sent';
  const studentUnsent = p.studentNotice?.status !== 'sent';
  const tag =
    p.state === 'proposed'
      ? p.tutorAnswer === 'yes' ? '강사 가능' : p.tutorAnswer === 'no' ? '강사 불가' : !p.proposalSentAt ? '강사에게 제안 안 보냄' : alert === 'no_reply' ? '강사 답 확인 필요' : '강사 답 대기'
      : tutorUnsent && studentUnsent ? '양쪽 안내 안 함' : tutorUnsent ? '강사 안내 안 함' : '수강생 안내 안 함';
  const first = firstLessonAt(p);
  return {
    id: t.id,
    kind: t.kind,
    severity: alert === 'top' || alert === 'urgent' || alert === 'check' ? 'urgent' : alert === 'no_reply' ? 'due_soon' : p.state === 'proposed' ? dueSeverity(t.dueAt, now) : 'open',
    tag,
    title: `${t.studentName}${p.studentPlace ? ` · ${p.studentPlace.split(' ')[0]}` : ''}`,
    detail: `${p.tutorName}${first ? ` · 첫 수업 ${kstLabel(first)}` : ''}${p.state === 'proposed' && p.proposalSentAt ? ` · 문의 후 ${waitText(p.proposalSentAt, now)}` : ''}`,
    due: p.state === 'proposed' ? dueText(t.dueAt, now) : alert === 'top' ? '첫 수업 24시간 안 — 지금 보내 주세요' : null,
    steps: [],
    actions: [],
    plan: p,
    top: alert === 'top',
  };
}

function sortKey(t: TaskSource): number {
  switch (t.kind) {
    case 'new_student_matching':
      return t.dueAt.getTime();
    case 'no_show_report':
      return t.reportedAt.getTime();
    case 'ending_soon':
      return t.endsAt.getTime();
    case 'makeup_unrequested':
      return t.deadline.getTime();
    case 'auto_failure':
      return t.occurredAt.getTime();
    default:
      return t.createdAt.getTime();
  }
}

/** 급한 순서: 노쇼 신고 → 기한 초과 → 24시간 안 → 나머지(기한 빠른 순, 오래된 순) */
export function buildBoard(tasks: TaskSource[], now: Date): BoardItem[] {
  return tasks
    .map((t) => {
      const base = toItem(t, now);
      const studentCode = 'studentCode' in t && t.studentCode ? t.studentCode : null;
      const searchText = [base.tag, base.title, base.detail, studentCode, 'tutorName' in t ? t.tutorName : null].filter(Boolean).join(' ').toLowerCase();
      return { t, item: { ...base, category: categoryOf(t.kind), error: isError(t.kind), studentCode, searchText, brief: briefOf(t, now) } };
    })
    .sort((a, b) => Number(!!b.item.top) - Number(!!a.item.top) || SEVERITY_RANK[a.item.severity] - SEVERITY_RANK[b.item.severity] || sortKey(a.t) - sortKey(b.t))
    .map((x) => x.item);
}

/** 필터: 전체 / 칸 하나 (긴급만·오류만 필터 없앰, 대표 11/9) */
export type BoardFilter = 'all' | Category;

export function isUrgent(i: BoardItem): boolean {
  return i.severity !== 'open';
}

/** 검색: 수강생·강사 이름, 수강생 번호, 내용 (띄어쓰기 무시) */
export function searchBoard(items: BoardItem[], q: string): BoardItem[] {
  const k = q.trim().toLowerCase().replace(/\s+/g, '');
  if (!k) return items;
  return items.filter((i) => i.searchText.replace(/\s+/g, '').includes(k));
}

export function filterBoard(items: BoardItem[], f: BoardFilter): BoardItem[] {
  if (f === 'all') return items;
  return items.filter((i) => i.category === f);
}

/** 칸별 숫자 (칸별 개수 + 그중 긴급 개수). 합계 = 전체 개수 */
export function categoryCounts(items: BoardItem[]): Record<Category, { n: number; urgent: number }> {
  const out = Object.fromEntries((Object.keys(CATEGORY_LABEL) as Category[]).map((c) => [c, { n: 0, urgent: 0 }])) as Record<Category, { n: number; urgent: number }>;
  for (const i of items) {
    out[i.category].n++;
    if (isUrgent(i)) out[i.category].urgent++;
  }
  return out;
}
