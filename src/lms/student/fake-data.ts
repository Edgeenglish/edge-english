// 수강생 홈 미리보기용 가상 데이터 (실제 수강생·강사 아님). 시각은 '지금' 기준으로 만들어
// 오늘 수업(6시간 이내 취소 확인)과 며칠 뒤 수업(6시간 전 취소 확인)을 모두 눌러 볼 수 있게 함

import { addDays, instantToKstDate, kstToInstant, type KstDate, type KstTime } from '../rules/dates';
import type { PaymentSummary, PointsEvent, StudentLesson, StudentRequest } from './home';
import type { ChangeRequests, StudentActions, StudentView } from './live';
import { slotsOf, weekFor2 } from './regular-change';

const H = 60 * 60 * 1000;

export type FakeStudent = {
  name: string;
  product: string;
  weeklyCount: number;
  periodStart: KstDate;
  finalEndDate: KstDate;
  totalLessons: number;
  creditsLeft: number;
  creditsPerPeriod: number;
  makeupsOwed: number;
  textbook: { title: string; lastUnit: number };
  lessons: StudentLesson[];
  requests: StudentRequest[];
  payments: PaymentSummary[];
  points: PointsEvent[];
  pendingConsents: { id: string; title: string }[];
};

export function fakeStudent(now: Date): FakeStudent {
  const today = instantToKstDate(now);
  const at = (days: number, time: KstTime) => kstToInstant(addDays(today, days), time);
  // 오늘 수업은 '지금부터 약 4시간 뒤' 정각 → 6시간 이내 취소 화면을 볼 수 있음
  const soon = new Date(Math.ceil((now.getTime() + 4 * H) / H) * H);
  const lesson = (id: string, startsAt: Date, state: StudentLesson['state'], kind: StudentLesson['kind'] = 'regular'): StudentLesson => ({
    id,
    kind,
    startsAt,
    minutes: 50,
    tutorName: '가상강사 Alex',
    state,
  });
  return {
    name: '가상학생일',
    product: '50분 · 주 2회 · 4주',
    weeklyCount: 2,
    periodStart: addDays(today, -22),
    finalEndDate: addDays(today, 5),
    totalLessons: 8,
    creditsLeft: 1,
    creditsPerPeriod: 2,
    makeupsOwed: 1,
    textbook: { title: 'Speak now 2', lastUnit: 7 },
    lessons: [
      lesson('l1', at(-21, '20:00'), 'done'),
      lesson('l2', at(-19, '20:00'), 'done'),
      lesson('l3', at(-14, '20:00'), 'done'),
      lesson('l4', at(-12, '20:00'), 'done'),
      lesson('l5', at(-7, '20:00'), 'canceled'),
      lesson('l6', at(-5, '20:00'), 'done'),
      lesson('l7', soon, 'scheduled'),
      lesson('l8', at(3, '20:00'), 'scheduled'),
      // 일회성 홍보용 수업 (H26(233)) — 남은 수업 숫자에 안 들어감
      { ...lesson('p1', at(4, '21:00'), 'scheduled'), type: 'promo', minutes: 20, special: 'promo', specialCreditLeft: 1 },
      { ...lesson('p2', at(11, '21:00'), 'scheduled'), type: 'promo', minutes: 20, special: 'promo', specialCreditLeft: 1 },
    ],
    requests: [
      {
        id: 'q1',
        kind: 'makeup',
        title: `보강 신청 · ${md(addDays(today, -7))} 수업분`,
        status: 'tutor_reviewing',
        candidates: [at(4, '19:00'), at(5, '10:00')],
        createdAt: new Date(at(-6, '09:14')),
        note: '변경권 1개 사용',
      },
      {
        id: 'q2',
        kind: 'change',
        title: `수업 변경 · ${md(addDays(today, -7))}`,
        status: 'completed',
        candidates: [],
        createdAt: new Date(at(-8, '11:02')),
        note: '변경권 1개 사용 · 보강 가능',
      },
    ],
    payments: [
      {
        id: 'p2',
        product: '50분 · 주 2회 · 4주 (8회)',
        periodStart: addDays(today, -22),
        periodEnd: addDays(today, 5),
        method: 'card_imweb',
        confirmedOn: addDays(today, -24),
        current: true,
      },
      {
        id: 'p1',
        product: '50분 · 주 2회 · 4주 (8회)',
        periodStart: addDays(today, -50),
        periodEnd: addDays(today, -23),
        method: 'bank_transfer',
        confirmedOn: addDays(today, -52),
        current: false,
      },
    ],
    points: [
      { id: 'r1', on: addDays(today, -37), kind: 'grant', amount: 2000, reason: '강사 사정 취소 보상 (시작 6시간 이내)' },
      { id: 'r2', on: addDays(today, -24), kind: 'use', amount: 2000, reason: '재등록 결제에 사용 (결제 확인 후 확정)' },
      { id: 'r3', on: addDays(today, -9), kind: 'grant', amount: 2000, reason: '강사 사정 취소 보상 (시작 6시간 이내)' },
    ],
    pendingConsents: [{ id: 'g1', title: '새 수업 안내' }],
  };
}

function md(d: KstDate) {
  return `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
}

// ---------------------------------------------------------------------
// 미리보기(?demo=1): 실제 화면과 같은 동작(StudentActions)을 이 브라우저 안에서만 흉내 냄 — 저장·발송 없음
// ---------------------------------------------------------------------
export type PreviewExtras = { textbook: FakeStudent['textbook']; payments: PaymentSummary[]; pendingConsents: FakeStudent['pendingConsents'] };

export function fakeStore(now: Date): { view: StudentView; extras: PreviewExtras; actions: StudentActions } {
  const s = fakeStudent(now);
  const today = instantToKstDate(now);
  const at = (days: number, time: KstTime) => kstToInstant(addDays(today, days), time);
  const offFrom = at(6, '00:00');
  const offTo = at(14, '00:00');
  let view: StudentView = {
    studentId: 'preview',
    name: s.name,
    product: s.product,
    finalEndDate: addDays(today, 20),
    nextRegularFrom: null,
    totalLessons: s.totalLessons,
    creditsLeft: s.creditsLeft,
    creditsPerPeriod: s.creditsPerPeriod,
    renewalPaid: false,
    confirmedOn: s.payments[0].confirmedOn,
    paid: true,
    enrollmentStatus: 'active',
    lessons: [
      ...s.lessons.map((l) => ({ ...l, meetUrl: null, leavePostponed: false, substitute: false })),
      ...[7, 9, 11].map((d, i) => ({ id: `lv${i}`, kind: 'regular' as const, startsAt: at(d, '20:00'), minutes: 50, tutorName: '가상강사 Alex', state: 'scheduled' as const, meetUrl: null, leavePostponed: false, substitute: false })),
    ],
    makeupRights: [
      { lessonId: 'l5', itemId: null, originalAt: s.lessons[4].startsAt, tutorLeave: false, requested: false, tutor: 'Alex', tutorChoices: [{ id: 'alex', name: 'Alex', role: 'assigned' }] },
      { lessonId: 'cover-canceled', itemId: null, originalAt: at(-3, '20:00'), tutorLeave: false, requested: false, tutorCanceled: true, tutor: 'Emma', tutorChoices: [{ id: 'alex', name: 'Alex', role: 'original' }, { id: 'emma', name: 'Emma', role: 'substitute' }] },
      { lessonId: null, itemId: null, compId: 'cover-comp', originalAt: at(-3, '20:00'), tutorLeave: false, requested: false, tutor: 'Emma', tutorChoices: [{ id: 'emma', name: 'Emma', role: 'assigned' }] },
    ],
    requests: [],
    leave: [
      { id: 'x1', startsAt: at(7, '20:00'), choice: 'substitute', stage: 'tutor_ok', subTutor: 'Maria', subMeetUrl: null, lessonId: 'lv0', itemId: null, offFrom, offTo },
      { id: 'x2', startsAt: at(9, '20:00'), choice: 'substitute', stage: 'tutor_ok', subTutor: 'Benny', subMeetUrl: null, lessonId: 'lv1', itemId: null, offFrom, offTo },
      { id: 'x3', startsAt: at(11, '20:00'), choice: 'wait', stage: null, subTutor: null, subMeetUrl: null, lessonId: 'lv2', itemId: null, offFrom, offTo },
    ],
    holidays: [],
    season: { key: 'winter_2026', name: '겨울 특별 변경권', startsOn: '2026-12-01', endsOn: '2027-01-31', granted: 2, used: 0, left: 2 },
    creditPeriod: { start: s.periodStart, end: addDays(s.periodStart, 27) },
    creditPeriods: [{ start: s.periodStart, end: addDays(s.periodStart, 27), granted: s.creditsPerPeriod, left: s.creditsLeft }],
    creditUses: [{ at: s.lessons[4].startsAt, reason: 'student_change', delta: -1, lessonAt: s.lessons[4].startsAt }],
    points: s.points,
  };
  view.lessons = view.lessons.map((l) => (l.id === 'lv2' ? { ...l, state: 'canceled' } : l));
  view.makeupRights.push({ lessonId: 'lv2', itemId: null, originalAt: at(11, '20:00'), tutorLeave: true, requested: false });
  // 강사 노쇼(l6): 원래 수업 보강 + 무료 보상수업 1회가 따로 (4100)
  view.lessons = view.lessons.map((l) => (l.id === 'l6' ? { ...l, tutorNoShow: true } : l));
  const noShowAt = s.lessons[5].startsAt;
  view.makeupRights.push(
    { lessonId: 'l6', itemId: null, originalAt: noShowAt, tutor: '가상강사 Alex', tutorNoShow: true, tutorLeave: false, requested: false },
    { lessonId: null, itemId: null, compId: 'c1', useUntil: addDays(today, 20), originalAt: noShowAt, tutor: '가상강사 Alex', tutorNoShow: true, tutorLeave: false, requested: false },
  );
  // 확정된 보강 예: 상세에 원래 수업·담당 강사·확정 날짜 (11/2 점검 ③)
  view.requests = [{
    id: 'q0', kind: 'makeup', title: `보강 · ${md(addDays(today, -26))} 수업분`, status: 'confirmed', candidates: [at(2, '10:00'), at(4, '10:00')],
    createdAt: at(-25, '09:00'), note: '', originalAt: at(-26, '20:00'), originalTutor: '가상강사 Alex', tutor: '가상강사 Alex', confirmedAt: at(2, '10:00'),
  }];
  const set = (v: StudentView) => (view = v);
  let reminders = { regular: false, makeup: true, hasEmail: true };
  let tz = { timezone: 'Asia/Seoul', kept: null as string | null };
  let noTimeAt: string | null = null;
  // 미리보기: 첫 수업 전 자기소개 아직 (20261129120000)
  let intro: import('./live').StudentIntro = { needed: true, submittedAt: null, ko: {}, correctionStyle: null, classStyle: null };
  const notices = [
    { id: 'n1', title: '크리스마스 시즌 수업 안내', body: '연말 수업 일정과 휴무 안내를 확인해 주세요.', startsOn: '2026-11-10' as KstDate, read: false },
    { id: 'n2', title: '11월 휴무 일정 안내', body: '11월 휴무 일정을 확인해 주세요.', startsOn: '2026-11-03' as KstDate, read: true },
  ];
  const changeReqs: ChangeRequests = { regular: [], tutor: [] };
  const actions: StudentActions = {
    reload: async () => ({ ...view, timezone: tz.timezone }),
    ttl: { items: async () => [], options: async () => ({ rows: [], weekly: [], need: 0, rcPending: false, proposed: false }), submit: async () => { throw new Error('미리보기'); } },
    renewal: { info: async () => null, save: async () => { throw new Error('미리보기'); }, submit: async () => { throw new Error('미리보기'); } },
    prefs: async () => ({}),
    savePref: null,
    reminders: async (change) => (reminders = { ...reminders, ...change }),
    timezone: async (change) => {
      if (change?.set) { tz = { ...tz, timezone: change.set }; view = { ...view, timezone: change.set }; }
      else if (change?.keep) tz = { ...tz, kept: change.keep };
      return tz;
    },
    makeupOptions: async (right) => {
      const back = view.makeupRights.find((m) => m.lessonId === right.lessonId)?.tutorLeave ? 14 : 1;
      return Array.from({ length: 18 }, (_, i) => back + i)
        .filter((d) => d % 2 === 0)
        .flatMap((d) => [{ startsAt: at(d, right.tutorId === 'emma' ? '14:00' : '10:00'), afterEnd: false }, ...(d % 4 === 0 ? [{ startsAt: at(d, '20:00'), afterEnd: false }] : [])]);
    },
    // 미리보기: 휴무·노쇼·보상이 아닌 첫 보강권을 '종료 5일 이내 강사 취소'로 흉내 (실제는 DB 가 강사 취소 기록으로 판정)
    notices: async () => notices.map((n) => ({ ...n })),
    noticeRead: async (id: string) => { const n = notices.find((x) => x.id === id); if (n) n.read = true; },
    history: async () => s.payments.map((p) => ({ ...p, paid: !!p.confirmedOn })),
    myInfo: async () => ({ level: 'Intermediate', goal: 'Speak more confidently at work and improve fluency.', style: '교재 중심 · Speak Now 2', noteUrl: 'https://docs.google.com/document/d/example-preview-doc', learnedMin: 2540, subNotes: [] }),
    levelTest: async () => null,
    learnedCelebrated: async () => null,
    learnedCelebratedSet: async () => {},
    intro: async () => intro,
    saveIntro: async (v: import('./live').IntroInput) => {
      const ko = Object.fromEntries(Object.entries(v).filter(([k, x]) => !['correction_style', 'class_style'].includes(k) && x?.trim()).map(([k, x]) => [k, x!.trim()]));
      intro = { needed: false, submittedAt: new Date().toISOString(), ko, correctionStyle: v.correction_style, classStyle: v.class_style };
    },
    regularSlots: async () => [{ weekday: 1, timeKst: '20:00', minutes: 50, tutor: '가상강사 Alex' }, { weekday: 4, timeKst: '20:00', minutes: 50, tutor: '가상강사 Alex' }],
    noTimeRights: async () => {
      const m = view.makeupRights.find((x) => x.lessonId && !x.compId && !x.tutorLeave && !x.tutorNoShow);
      return new Map(m?.lessonId ? [[m.lessonId, noTimeAt]] : []);
    },
    lateNotice: async (lessonId, minutes, reason) => {
      set({ ...view, lateNotices: [...(view.lateNotices ?? []), { lessonId, minutes, reason }] });
    },
    tutorLateNotices: async () => view.tutorLateNotices ?? [],
    // 정규 시간 변경·강사 변경 상담 (H26(208)): 미리보기 — 가상 강사가 매일 한국 시간 오후 6:00~10:00 가능하다고 흉내 (실제 계산·판정은 DB)
    regularOptions: async () => {
      const today = new Date(Date.now() + 9 * H).toISOString().slice(0, 10) as KstDate;
      const add = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 24 * H).toISOString().slice(0, 10) as KstDate;
      const slots = [{ weekday: 1, time: '20:00' }, { weekday: 4, time: '20:00' }];
      const free = [0, 1, 2, 3, 4, 5, 6].flatMap((w) => ['18:00', '18:30', '19:00', '19:30', '20:00', '20:30', '21:00', '21:30', '22:00']
        .filter((t) => !slots.some((x) => x.weekday === w && x.time === t)).map((t) => ({ weekday: w, time: t })));
      return { state: 'ok' as const, today, finalEnd: add(today, 30), duration: 50, tutor: '가상강사 Alex', slots, free,
        periods: [{ start: add(today, -10), end: add(today, 17), used: false }, { start: add(today, 18), end: add(today, 45), used: false }] };
    },
    regularRequest: async (items, reason, start) => {
      const o = await actions.regularOptions();
      if (o.state !== 'ok') return;
      const cand = (c: { days: number[]; time: string } | null) => {
        if (!c) return null;
        const week = (start ?? weekFor2({ today: o.today, finalEnd: o.finalEnd, periods: o.periods }, o.slots, slotsOf(c.days, c.time)) ?? '') as KstDate;
        return { days: c.days, time: c.time, week, first: '' as KstDate };
      };
      changeReqs.regular = [{ id: `rc${Date.now()}`, status: 'pending', createdAt: new Date(), oldSlots: o.slots, reason: reason || null, chosen: null, effectiveFrom: null,
        items: items.map((i) => ({ c1: cand(i.c1)!, c2: cand(i.c2) })) }, ...changeReqs.regular];
    },
    regularWithdraw: async (id) => { changeReqs.regular = changeReqs.regular.map((r) => (r.id === id ? { ...r, status: 'withdrawn' } : r)); },
    tutorChangeRequest: async (reasons, note) => { changeReqs.tutor = [{ id: `tc${Date.now()}`, status: 'open', createdAt: new Date(), reasons, note: note || null }, ...changeReqs.tutor]; },
    changeRequests: async () => ({ regular: [...changeReqs.regular], tutor: [...changeReqs.tutor] }),
    noTimeRequest: async () => {
      noTimeAt = new Date().toISOString();
      set({ ...view });   // 화면이 다시 읽도록 새 값
    },
    specialCancel: async (lessonId, dryRun) => {
      const l = view.lessons.find((x) => x.id === lessonId)!;
      const used = l.startsAt.getTime() - Date.now() >= 6 * H && (l.specialCreditLeft ?? 0) > 0;
      if (!dryRun) {
        set({ ...view, lessons: view.lessons.map((x) => (x.id === lessonId ? { ...x, state: 'canceled' as const }
          : x.special && used ? { ...x, specialCreditLeft: Math.max(0, (x.specialCreditLeft ?? 0) - 1) } : x)) });
      }
      return { credit_used: used };
    },
    cancel: async (lessonId) => {
      const l = view.lessons.find((x) => x.id === lessonId)!;
      const late = l.startsAt.getTime() - Date.now() < 6 * H;
      const uses = !late && view.creditsLeft > 0;
      set({
        ...view,
        lessons: view.lessons.map((x) => (x.id === lessonId ? { ...x, state: 'canceled' } : x)),
        creditsLeft: view.creditsLeft - (uses ? 1 : 0),
        creditPeriods: view.creditPeriods.map((p, i) => (i === 0 ? { ...p, left: p.left - (uses ? 1 : 0) } : p)),
        makeupRights: uses ? [...view.makeupRights, { lessonId, itemId: null, originalAt: l.startsAt, tutorLeave: false, requested: false }] : view.makeupRights,
      });
      return { status: '', uses_credit: uses, makeup_allowed: uses };
    },
    requestMakeup: async (right, slots) => {
      set({
        ...view,
        makeupRights: view.makeupRights.map((m) => ((m.compId ?? null) === (right.compId ?? null) && m.lessonId === right.lessonId && m.itemId === right.itemId ? { ...m, requested: true } : m)),
        requests: [{ id: `q${Date.now()}`, kind: 'makeup', title: right.compId ? '보상수업' : '보강', compensation: !!right.compId, status: 'tutor_reviewing', candidates: slots, createdAt: new Date(), note: '', lessonId: right.lessonId, itemId: right.itemId, compId: right.compId ?? null }, ...view.requests],
      });
    },
    withdrawMakeup: async (requestId) => {
      const q = view.requests.find((x) => x.id === requestId);
      set({
        ...view,
        requests: view.requests.map((x) => (x.id === requestId ? { ...x, status: 'withdrawn' } : x)),
        makeupRights: view.makeupRights.map((m) => (q && (m.compId ?? null) === (q.compId ?? null) && (m.lessonId ?? null) === (q.lessonId ?? null) && (m.itemId ?? null) === (q.itemId ?? null) ? { ...m, requested: false } : m)),
      });
    },
    pickSuggestion: async (requestId, candidateId) => {
      const q = view.requests.find((x) => x.id === requestId);
      const c = q?.suggested?.find((x) => x.id === candidateId);
      if (!q || !c) return;
      set({ ...view, requests: view.requests.map((x) => (x.id === requestId ? { ...x, status: 'confirmed', confirmedAt: c.startsAt } : x)) });
    },
    declineSuggestion: async (requestId) => {
      set({ ...view, requests: view.requests.map((x) => (x.id === requestId ? { ...x, status: 'rescheduling' } : x)) });
    },
    answerLeave: async (items, answer) => {
      const rows = view.leave.filter((x) => items.includes(x.id));
      set({
        ...view,
        leave: view.leave.map((x) => (!items.includes(x.id) ? x : answer === 'ok' ? { ...x, stage: 'confirmed' } : { ...x, choice: 'wait', stage: null, subTutor: null })),
        lessons: view.lessons.map((l) => (answer === 'makeup' && rows.some((r) => r.lessonId === l.id) ? { ...l, state: 'canceled' } : l)),
        makeupRights: answer === 'makeup' ? [...view.makeupRights, ...rows.map((r) => ({ lessonId: r.lessonId, itemId: null, originalAt: r.startsAt, tutorLeave: true, requested: false }))] : view.makeupRights,
      });
    },
  };
  return { view, extras: { textbook: s.textbook, payments: s.payments, pendingConsents: s.pendingConsents }, actions };
}
