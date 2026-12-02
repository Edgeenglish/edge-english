'use client';

// 일회성 수업 운영자 화면 (H26(233)): PC = 왼쪽 목록 · 오른쪽 등록, 휴대폰 = 목록 먼저 → [+ 수업 등록]
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AdminHeader, BottomNav } from '../ui';
import DateInput from '../DateInput';
import TimeInput from '../TimeInput';
import { supabaseBrowser } from '@/lms/auth/client';
import { loadStudents } from '@/lms/admin/students-live';
import {
  conflictText, createButtonText, kstShort, PURPOSE_KO, resizeSlots, slotInstant, SPECIAL_MINUTES, specialLive, statusText, tutorsFor,
  type SpecialActions, type SpecialPurpose, type SpecialRow, type Slot, type TutorOpt,
} from '@/lms/admin/special';
import { instantToKstDate, formatInZone, type KstDate } from '@/lms/rules/dates';

type Stu = { id: string; code: string; name: string };
type Data = { rows: SpecialRow[]; tutors: TutorOpt[]; students: Stu[] };

const card = 'rounded-[14px] border border-[#e6e3ef] bg-white';
const btn = 'min-h-[40px] rounded-[10px] border border-[#d9d5e8] bg-white px-3 text-[14px] font-semibold disabled:opacity-40';
const main = 'min-h-[48px] w-full rounded-[12px] bg-[#5b3df0] px-4 text-[15px] font-bold text-white disabled:opacity-40';
const chip = (on: boolean) => `min-h-[44px] flex-1 rounded-[10px] border text-[15px] font-semibold ${on ? 'border-[#5b3df0] bg-[#5b3df0] text-white' : 'border-[#d9d5e8] bg-white'}`;
const label = 'mb-1 mt-4 block text-[13px] font-semibold text-[#55526a]';
const field = 'min-h-[44px] w-full rounded-[10px] border border-[#d9d5e8] bg-white px-3 text-[16px]';

/** ?demo=1 가상 데이터 (저장 안 됨) */
function fakeData(): { data: Data; actions: SpecialActions } {
  const now = Date.now(), H = 3_600_000;
  const at = (h: number) => new Date(Math.ceil((now + h * H) / H) * H);
  const tutors: TutorOpt[] = [{ id: 't1', name: 'Emma', active: true, trial: false }, { id: 't2', name: 'Benny', active: true, trial: false }, { id: 't3', name: 'Chloe', active: true, trial: true }];
  const students: Stu[] = [{ id: 's1', code: 'STU-0013', name: '이O민' }, { id: 's2', code: 'STU-0015', name: '이O솔' }, { id: 's3', code: 'STU-0041', name: '박서연' }];
  const row = (id: string, p: SpecialPurpose, h: number, t: TutorOpt, s: Stu, state: SpecialRow['state'] = 'scheduled', cs: string | null = null): SpecialRow =>
    ({ id, passId: `p-${id}`, purpose: p, startsAt: at(h), endsAt: new Date(at(h).getTime() + 20 * 60000), state, classStatus: cs, cancelReason: state === 'canceled' ? 'student' : null,
       tutorId: t.id, tutor: t.name, studentId: s.id, studentCode: s.code, student: s.name, creditsLeft: cs === 'Student canceled in advance' ? 0 : 1 });
  let rows = [row('a', 'promo', 30, tutors[0], students[1]), row('b', 'demo', 54, tutors[2], students[1]), row('c', 'promo', 100, tutors[1], students[0]),
    row('d', 'promo', -50, tutors[0], students[0], 'done', 'Normal'), row('e', 'promo', 80, tutors[1], students[2], 'canceled', 'Student canceled in advance')];
  const ok = async () => ({ ok: true });
  const actions = {
    list: async () => rows,
    tutors: async () => tutors,
    create: async (_r: string, _s: string, _t: string, _p: SpecialPurpose, starts: Date[], dry: boolean) =>
      ({ ok: true, rows: starts.map((d, i) => ({ n: i + 1, conflict: d.getTime() < now ? '지난 시각' : null })), ...(dry ? {} : { pass_id: 'new' }) }),
    add: ok, move: ok,
    cancel: async (id: string, reason: string) => { rows = rows.map((r) => (r.id === id ? { ...r, state: 'canceled' as const, cancelReason: reason } : r)); return {}; },
    restore: async (id: string) => { rows = rows.map((r) => (r.id === id ? { ...r, state: 'scheduled' as const, classStatus: null, cancelReason: null } : r)); return { ok: true }; },
  } as unknown as SpecialActions;
  return { data: { rows, tutors, students }, actions };
}

export default function SpecialLessons({ demo }: { demo: boolean }) {
  const [actions, setActions] = useState<SpecialActions | null>(null);
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<'list' | 'form'>('list');
  const sb = supabaseBrowser();
  useEffect(() => {
    if (demo) { const f = fakeData(); setActions(f.actions); setData(f.data); return; }
    if (!sb) return setError('Supabase 설정이 없어요 (환경 변수).');
    (async () => {
      const { data: session } = await sb.auth.getSession();
      if (!session.session) return window.location.replace('/lms/login');
      const [{ data: aal }, { data: admin }] = await Promise.all([sb.auth.mfa.getAuthenticatorAssuranceLevel(), sb.rpc('is_admin')]);
      if (aal?.currentLevel !== 'aal2' || admin !== true) return window.location.replace('/lms/login');
      const a = specialLive(sb);
      try {
        const [rows, tutors, studs] = await Promise.all([a.list(), a.tutors(), loadStudents(sb)]);
        setActions(a);
        setData({ rows, tutors, students: studs.map((s) => ({ id: s.id, code: s.code, name: s.nameKo })) });
      } catch (e) { setError(e instanceof Error ? e.message : '데이터를 읽지 못했어요.'); }
    })();
  }, [demo]); // eslint-disable-line react-hooks/exhaustive-deps
  const reload = useCallback(async () => {
    if (!actions || !data) return;
    const rows = await actions.list();
    setData({ ...data, rows: [...rows] });
  }, [actions, data]);

  return (
    <div className="mx-auto min-h-dvh max-w-[1280px] pb-24 lg:pb-8">
      <AdminHeader active="special" demo={demo} />
      <div className="px-4 pt-3 lg:px-7 lg:pt-5">
        {error ? <p className="py-16 text-center text-[15px] text-[#b3261e]">{error}</p>
          : !data || !actions ? <p className="py-16 text-center text-[15px] text-[#6b6880]">불러오는 중…</p>
          : (
            <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-start">
              <div className={view === 'form' ? 'hidden lg:block' : ''}>
                <List rows={data.rows} actions={actions} onChanged={reload} onNew={() => setView('form')} />
              </div>
              <div className={view === 'list' ? 'hidden lg:block' : ''}>
                <CreateForm data={data} actions={actions} onBack={() => setView('list')} onCreated={async () => { await reload(); setView('list'); }} />
              </div>
            </div>
          )}
      </div>
      <BottomNav active="special" demo={demo} />
    </div>
  );
}

function List({ rows, actions, onChanged, onNew }: { rows: SpecialRow[]; actions: SpecialActions; onChanged: () => Promise<void>; onNew: () => void }) {
  const [tab, setTab] = useState<'up' | 'past'>('up');
  const now = new Date();
  const up = rows.filter((r) => r.state === 'scheduled' && r.endsAt > now).sort((a, b) => +a.startsAt - +b.startsAt);
  const past = rows.filter((r) => !(r.state === 'scheduled' && r.endsAt > now));
  const shown = tab === 'up' ? up : past;
  return (
    <section className={`${card} p-4`}>
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-[18px] font-bold">일회성 수업</h1>
        <button type="button" onClick={onNew} className="text-[15px] font-semibold text-[#5b3df0] lg:hidden">+ 수업 등록</button>
      </div>
      <div className="mt-3 flex gap-2">
        <button type="button" className={chip(tab === 'up')} onClick={() => setTab('up')}>예정</button>
        <button type="button" className={chip(tab === 'past')} onClick={() => setTab('past')}>지난·취소</button>
      </div>
      {shown.length === 0 ? <p className="py-10 text-center text-[14px] text-[#6b6880]">없어요</p>
        : shown.map((r) => <Row key={r.id} r={r} actions={actions} onChanged={onChanged} now={now} />)}
    </section>
  );
}

function Row({ r, actions, onChanged, now }: { r: SpecialRow; actions: SpecialActions; onChanged: () => Promise<void>; now: Date }) {
  const [mode, setMode] = useState<null | 'move' | 'add' | 'cancel'>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const upcoming = r.state === 'scheduled' && r.startsAt > now;
  const restorable = r.state === 'canceled' && r.startsAt > now;
  const run = async (f: () => Promise<unknown>, done: string) => {
    setBusy(true); setMsg(null);
    try { await f(); await onChanged(); setMode(null); setMsg(done); } catch (e) { setMsg(e instanceof Error ? e.message : '저장하지 못했어요.'); } finally { setBusy(false); }
  };
  return (
    <div className="border-b border-[#eeecf4] py-3 last:border-b-0">
      <div className="flex items-start justify-between gap-2">
        <span className="text-[13px] font-semibold text-[#5b3df0]">{PURPOSE_KO[r.purpose]}</span>
        <span className="shrink-0 text-[13px] text-[#6b6880]">{statusText(r, now)}</span>
      </div>
      <p className="text-[15px] font-bold">{kstShort(r.startsAt)} 한국 시간</p>
      <p className="text-[13.5px] text-[#55526a]">{r.tutor} · {r.student} {r.studentCode} · {SPECIAL_MINUTES}분{r.purpose === 'promo' ? ` · 남은 변경권 ${r.creditsLeft}개` : ''}</p>
      <div className="mt-2 flex flex-wrap gap-2">
        {upcoming && <button type="button" className={btn} disabled={busy} onClick={() => setMode(mode === 'move' ? null : 'move')}>일정 변경</button>}
        {upcoming && <button type="button" className={btn} disabled={busy} onClick={() => setMode(mode === 'cancel' ? null : 'cancel')}>수업 취소</button>}
        {r.purpose === 'promo' && <button type="button" className={btn} disabled={busy} onClick={() => setMode(mode === 'add' ? null : 'add')}>회차 추가</button>}
        {restorable && <button type="button" className={btn} disabled={busy} onClick={() => void run(async () => { const x = await actions.restore(r.id); if (!x.ok) throw new Error(conflictText(x.conflict, r.tutor) ?? '되돌리지 못했어요.'); }, '되돌렸어요.')}>취소 되돌리기</button>}
      </div>
      {mode === 'cancel' && (
        <div className="mt-2 flex flex-col gap-2 rounded-[10px] bg-[#f7f6fb] p-3">
          <p className="text-[14px] font-semibold">이 수업을 취소할까요?</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={btn} disabled={busy} onClick={() => void run(() => actions.cancel(r.id, 'admin'), '취소했어요.')}>운영진 사정으로 취소</button>
            <button type="button" className={btn} disabled={busy} onClick={() => void run(() => actions.cancel(r.id, 'tutor'), '취소했어요.')}>강사 사정으로 취소</button>
            <button type="button" className={btn} onClick={() => setMode(null)}>돌아가기</button>
          </div>
        </div>
      )}
      {(mode === 'move' || mode === 'add') && (
        <OneSlot tutor={r.tutor} busy={busy} initial={mode === 'move' ? r.startsAt : null}
          check={(d) => (mode === 'move' ? actions.move(r.id, d, true) : actions.add(r.passId, d, true))}
          save={(d) => run(async () => { const x = mode === 'move' ? await actions.move(r.id, d, false) : await actions.add(r.passId, d, false); if (!x.ok) throw new Error(conflictText(x.conflict, r.tutor) ?? '저장하지 못했어요.'); }, mode === 'move' ? '옮겼어요.' : '회차를 추가했어요.')}
          onClose={() => setMode(null)} />
      )}
      {msg && <p className="mt-1 text-[13px] font-semibold text-[#55526a]">{msg}</p>}
    </div>
  );
}

function OneSlot({ tutor, busy, initial, check, save, onClose }: {
  tutor: string; busy: boolean; initial: Date | null;
  check: (d: Date) => Promise<{ ok: boolean; conflict?: string | null }>; save: (d: Date) => Promise<void>; onClose: () => void;
}) {
  const [slot, setSlot] = useState<Slot>(() => (initial ? { date: instantToKstDate(initial), time: formatInZone(initial, 'Asia/Seoul').time } : { date: '', time: '' }));
  const [conflict, setConflict] = useState<string | null>(null);
  const at = slotInstant(slot);
  const atMs = at?.getTime() ?? null;
  useEffect(() => {
    if (atMs === null) return setConflict(null);
    let live = true;
    check(new Date(atMs)).then((x) => { if (live) setConflict(x.ok ? null : conflictText(x.conflict, tutor)); }, () => {});
    return () => { live = false; };
  }, [atMs]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="mt-2 rounded-[10px] bg-[#f7f6fb] p-3">
      <p className="mb-1 text-[13px] font-semibold text-[#55526a]">한국 시간</p>
      <div className="flex flex-wrap gap-2">
        <DateInput value={slot.date} onChange={(v) => setSlot({ ...slot, date: v })} className={`${field} min-w-0 flex-1 basis-[10rem] ${conflict ? 'border-[#b3261e]' : ''}`} aria-label="날짜" />
        <TimeInput value={slot.time} onChange={(v) => setSlot({ ...slot, time: v })} aria-label="시각" />
      </div>
      {conflict && <p className="mt-1 text-[13px] font-semibold text-[#b3261e]">{conflict}</p>}
      <div className="mt-2 flex gap-2">
        <button type="button" className={btn} disabled={busy || !at || !!conflict} onClick={() => at && void save(at)}>{at ? `저장 · ${kstShort(at)}` : '저장'}</button>
        <button type="button" className={btn} onClick={onClose}>닫기</button>
      </div>
    </div>
  );
}

function CreateForm({ data, actions, onBack, onCreated }: { data: Data; actions: SpecialActions; onBack: () => void; onCreated: () => Promise<void> }) {
  const [purpose, setPurpose] = useState<SpecialPurpose>('promo');
  const tutors = useMemo(() => tutorsFor(purpose, data.tutors), [purpose, data.tutors]);
  const [tutorId, setTutorId] = useState('');
  const [q, setQ] = useState('');
  const [student, setStudent] = useState<Stu | null>(null);
  const [slots, setSlots] = useState<Slot[]>([{ date: '', time: '' }]);
  const [countText, setCountText] = useState('1');
  const [conflicts, setConflicts] = useState<(string | null)[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const request = useRef(crypto.randomUUID());
  const tutor = tutors.find((t) => t.id === tutorId) ?? null;
  useEffect(() => { if (!tutors.some((t) => t.id === tutorId)) setTutorId(''); }, [tutors, tutorId]);
  const matches = q.trim() ? data.students.filter((s) => s.name.includes(q.trim()) || s.code.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 8) : [];
  const setCount = (n: number) => { const c = Math.max(1, Math.min(99, n)); setCountText(String(c)); setSlots((x) => resizeSlots(x, c)); };
  const starts = slots.map(slotInstant);
  const allReady = starts.every((d) => d !== null);
  const key = JSON.stringify([purpose, tutorId, student?.id, starts.map((d) => d?.getTime() ?? null)]);
  useEffect(() => {
    if (!tutor || !student || !allReady) return setConflicts([]);
    let live = true;
    actions.create(request.current, student.id, tutor.id, purpose, starts as Date[], true)
      .then((x) => { if (live) setConflicts((x.rows ?? []).map((r) => conflictText(r.conflict, tutor.name))); }, () => {});
    return () => { live = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const hasConflict = conflicts.some(Boolean);
  const ready = !!tutor && !!student && allReady && !hasConflict && conflicts.length === slots.length;
  async function submit() {
    if (!ready || busy) return;
    setBusy(true); setMsg(null);
    try {
      const x = await actions.create(request.current, student!.id, tutor!.id, purpose, starts as Date[], false);
      if (x.rows && !x.ok) { setConflicts(x.rows.map((r) => conflictText(r.conflict, tutor!.name))); return; }
      request.current = crypto.randomUUID();
      setSlots([{ date: '', time: '' }]); setCountText('1'); setStudent(null); setQ('');
      setMsg('등록했어요.');
      await onCreated();
    } catch (e) { setMsg(e instanceof Error ? e.message : '등록하지 못했어요.'); } finally { setBusy(false); }
  }
  return (
    <section className={`${card} p-4`}>
      <div className="flex items-center justify-between">
        <h2 className="text-[18px] font-bold">수업 등록</h2>
        <button type="button" onClick={onBack} className="text-[14px] font-semibold text-[#55526a] lg:hidden">목록</button>
      </div>
      <span className={label}>수업 유형</span>
      <div className="flex gap-2">
        {(['promo', 'demo'] as const).map((p) => <button key={p} type="button" className={chip(purpose === p)} onClick={() => setPurpose(p)}>{PURPOSE_KO[p]}</button>)}
      </div>
      <label className={label} htmlFor="sp-tutor">강사</label>
      <select id="sp-tutor" className={field} value={tutorId} onChange={(e) => setTutorId(e.target.value)}>
        <option value="">고르기</option>
        {tutors.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
      </select>
      <label className={label} htmlFor="sp-student">학생</label>
      {student ? (
        <div className={`${field} flex items-center justify-between`}>
          <span>{student.name} {student.code}</span>
          <button type="button" className="text-[14px] font-semibold text-[#5b3df0]" onClick={() => setStudent(null)}>바꾸기</button>
        </div>
      ) : (
        <>
          <input id="sp-student" className={field} value={q} onChange={(e) => setQ(e.target.value)} placeholder="이름 또는 학생 번호" />
          {matches.map((s) => (
            <button key={s.id} type="button" className="mt-1 block w-full rounded-[10px] border border-[#eeecf4] px-3 py-2 text-left text-[15px]" onClick={() => { setStudent(s); setQ(''); }}>
              {s.name} {s.code}
            </button>
          ))}
        </>
      )}
      <span className={label}>수업 시간</span>
      <p className="text-[15px] font-semibold">{SPECIAL_MINUTES}분</p>
      <label className={label} htmlFor="sp-count">수업 횟수</label>
      <div className="flex items-center gap-2">
        <button type="button" className={btn} disabled={slots.length <= 1} onClick={() => setCount(slots.length - 1)} aria-label="한 회 빼기">−</button>
        <input id="sp-count" inputMode="numeric" className="min-h-[44px] w-[5em] rounded-[10px] border border-[#d9d5e8] bg-white px-3 text-center text-[16px]" value={countText}
          onChange={(e) => { const v = e.target.value.replace(/\D/g, ''); setCountText(v); if (v) setCount(Number(v)); }} onBlur={() => setCountText(String(slots.length))} />
        <span className="text-[15px]">회</span>
        <button type="button" className={btn} onClick={() => setCount(slots.length + 1)} aria-label="한 회 더하기">+</button>
      </div>
      <span className={label}>날짜·시간 (한국 시간)</span>
      {slots.map((s, i) => (
        <div key={i} className="mb-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="w-full text-[13px] font-semibold text-[#6b6880] sm:w-[3em] sm:shrink-0">{i + 1}회</span>
            <DateInput value={s.date} onChange={(v) => setSlots((x) => x.map((y, j) => (j === i ? { ...y, date: v as KstDate | '' } : y)))} className={`${field} min-w-0 flex-1 basis-[10rem] ${conflicts[i] ? 'border-[#b3261e]' : ''}`} aria-label={`${i + 1}회 날짜`} />
            <TimeInput value={s.time} onChange={(v) => setSlots((x) => x.map((y, j) => (j === i ? { ...y, time: v } : y)))} aria-label={`${i + 1}회 시각`} />
          </div>
          {conflicts[i] && <p className="mt-1 sm:ml-[3.5em] text-[13px] font-semibold text-[#b3261e]">{conflicts[i]}</p>}
        </div>
      ))}
      <button type="button" className={`${main} mt-3`} disabled={!ready || busy} onClick={() => void submit()}>{createButtonText(slots)}</button>
      {msg && <p className="mt-2 text-[14px] font-semibold text-[#55526a]">{msg}</p>}
    </section>
  );
}
