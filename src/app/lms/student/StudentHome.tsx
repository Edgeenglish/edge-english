'use client';

// 수강생 마이페이지 A-1 (카드 쌓기형) — 휴대폰: 카드 순서대로 + 아래 탭 / PC: 왼쪽 메뉴 + 가운데 카드 + 오른쪽 현황·결제
// 판정은 src/lms/student/home.ts (6시간 규칙은 rules/change.ts), 저장은 DB 함수(migration 2800, StudentActions).
// ③ 수강생 LMS (2026-10-28 대표): 휴무 안내에 한 번에 답(A안) · 보강 날짜는 달력에서 고르기 · 직접 취소
// 미리보기(?demo=1)는 같은 화면에 브라우저 안에서만 흉내 내는 동작(fakeStore)을 넣음 — 저장·발송 없음

import { asClassType, isSpecialType, typeKo, typeKoLong } from '@/lms/class-type';
import { googleCalendarUrl, icsUrl, type CalendarEvent } from '@/lms/calendar/add';
import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState } from 'react';
import { TtlPickSheet, TtlReviewSheet, type TtlView } from '@/app/lms/TtlSheet';
import { ttlStatus, type TtlItem } from '@/lms/ttl';
import books from '@/data/books.json';
import Link from 'next/link';
import ProcessingHistory from './ProcessingHistory';
import { creditEntry, type CreditItem, type CreditPeriodHistory } from '@/lms/student/credit-history';
import { ChangeRequestRows, RegularChangeSheet, TutorChangeSheet } from './ChangeRequests';
import type { ChangeRequests, StudentExtras } from '@/lms/student/live';
import { homepageProfile } from '@/lms/admin/homepage-tutor';
import { leaveButtonOk, leaveButtonWait, leaveRecommendLines, leaveSorryText } from '@/lms/student/leave-notice';
import { koZoneCity, ZONE_ROWS, zoneName } from '@/lms/admin/places';
import { MAKEUP_SLOTS_MAX } from '@/lms/admin/lesson-change';
import { CONFIRMED } from '@/lms/rules/policy';
import { diffDays, formatInZone, hoursBetween, instantToKstDate, type KstDate } from '@/lms/rules/dates';
import { MEET_MISSING_KO, meetRoomUrl } from '@/lms/rules/meet';
import type { PreviewExtras } from '@/lms/student/fake-data';
import type { IntroInput, StudentIntro, LeaveRow, MakeupOption, MakeupRight, MyInfo, RegularSlot, StudentNotice, Reminders, StudentActions, StudentView, TimezoneState, SeasonCredits } from '@/lms/student/live';
import {
  cancelManySummary,
  cancelPreview,
  creditPeriodFor,
  creditsForDate,
  LATE_NOTICE,
  lateMinutesLabel,
  lateNoticeOpen,
  lessonsLeft,
  passProgress,
  nextLesson,
  PAYMENT_METHOD_LABEL,
  pointsHistory,
  regularLessonsLeft,
  planCancelMany,
  renewalPrompt,
  REQUEST_STATUS_LABEL,
  studentTodos,
  type CancelResult,
  type CreditPeriod,
  type LateMinutes,
  type LateReason,
  type PaymentSummary,
  nextPass,
  currentPassLessons,
  passKind,
  type RenewalState,
  type RequestStatus,
  type StudentLesson,
  type StudentRequest,
} from '@/lms/student/home';
import { tutorLateBand } from '@/lms/tutor/late';
import { makeupTutorText, type RightRef } from '@/lms/student/live';
import { KAKAO_CHANNEL, renewalStage, type RenewalInfo } from '@/lms/student/renewal-apply';
import RenewalApply from './RenewalApply';
import { hm, learnedView, shouldCelebrate } from '@/lms/student/learned-milestones';

type Tab = 'home' | 'schedule' | 'requests' | 'materials' | 'me';
type Right = RightRef;
type Overlay =
  | null
  | { kind: 'request'; id: string }
  | { kind: 'payments' }
  | { kind: 'notices' }
  | { kind: 'notice'; id: string }
  | { kind: 'points' }
  | { kind: 'consent' }
  /** 첫 수업 자기소개 쓰기·고치기 (20261129120000) */
  | { kind: 'intro' }
  | { kind: 'cancel'; lessonId: string | null }
  /** 일회성 홍보용 수업 취소 (H26(233)) */
  | { kind: 'special_cancel'; lessonId: string }
  | { kind: 'leave' }
  /** 강사 임시 근무 지역 변경 대체 수업 확인 (H26(218) 보충3) */
  | { kind: 'ttl_cover' }
  | { kind: 'profile'; name: string; back?: 'leave' | 'ttl_cover' }
  | { kind: 'makeup'; right: Right | null; canceled?: boolean }
  | { kind: 'credits' }
  | { kind: 'rights' }
  | { kind: 'regular' }
  | { kind: 'tutor_change' }
  | { kind: 'late'; lessonId: string }
  | { kind: 'renew' }
  | { kind: 'learned' }
  | { kind: 'ttl'; tutorId: string; review: boolean };

const TABS: { key: Tab; label: string; icon: string }[] = [
  { key: 'home', label: '홈', icon: 'M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z' },
  { key: 'schedule', label: '일정', icon: 'M5 4h14a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM8 2v4M16 2v4M3 10h18' },
  { key: 'requests', label: '처리 내역', icon: 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01' },
  { key: 'materials', label: '학습자료', icon: 'M4 19V5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z' },
  { key: 'me', label: '내 정보', icon: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c1.5-4 4.5-6 8-6s6.5 2 8 6' },
];

const STATUS_STYLE: Record<RequestStatus, string> = {
  tutor_reviewing: 'bg-[#fff1d6] text-[#8a5300]',
  admin_reviewing: 'bg-[#fff1d6] text-[#8a5300]',
  choosing: 'bg-[#fff1d6] text-[#8a5300]',
  rescheduling: 'bg-[#fdecea] text-[#7a1d12]',
  confirmed: 'bg-[#e3f5ea] text-[#13623a]',
  canceled: 'bg-[#eeecf4] text-[#55526a]',
  completed: 'bg-[#e3f5ea] text-[#13623a]',
  expired: 'bg-[#eeecf4] text-[#55526a]',
  withdrawn: 'bg-[#eeecf4] text-[#55526a]',
};

const card = 'rounded-[16px] border border-[#e6e3ef] bg-white';

// 수강생 화면 시각은 수강생이 사는 곳 시간대로 (11/3 대표: 해외 수강생은 본인 나라 시간으로 캘린더). 국내 수강생은 한국 시간 그대로.
// 화면 하나에 수강생 한 명이라 렌더할 때 정해 둠. 판정(6시간 규칙·수강 종료일 23:59 KST)은 그대로
let VIEW_TZ = 'Asia/Seoul';
/** 기준 이름: '시드니 시간' / '한국 시간' (도시 이름 한국어, 11/8 대표) */
const zoneCity = () => `${koZoneCity(VIEW_TZ)} 시간`;
const zoneText = zoneCity;
/** '20:00' → '오후 8:00', '00:30' → '오전 12:30' */
const ampm = (hhmm: string) => {
  const h = Number(hhmm.slice(0, 2));
  return `${h < 12 ? '오전' : '오후'} ${h % 12 === 0 ? 12 : h % 12}:${hhmm.slice(3, 5)}`;
};
/** '오후 8:30–9:20' (오전·오후가 바뀌면 '오전 11:30–오후 12:20') */
const ampmRange = (a: string, b: string) => {
  const x = ampm(a), y = ampm(b);
  return x.slice(0, 2) === y.slice(0, 2) ? `${x}–${y.slice(3)}` : `${x}–${y}`;
};
/** 이름은 예전 그대로(kst) — 보여 주는 시간대는 VIEW_TZ. time = '오후 8:00' */
function kst(d: Date) {
  const f = formatInZone(d, VIEW_TZ);
  return { md: `${Number(f.date.slice(5, 7))}/${Number(f.date.slice(8, 10))}`, wd: wdOf(f.date), time: ampm(f.time), date: f.date };
}
/** 'YYYY-MM-DD' 의 요일 (그 날짜 글자 그대로 — 시간대 바꿈 없음) */
const wdOf = (date: string) => '일월화수목금토'[new Date(`${date.slice(0, 10)}T00:00:00Z`).getUTCDay()];
const fmtDate = (d: KstDate) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;

/*
 * 시각 표기 원칙 (2026-11-03 대표: '어디 기준 시간인지 빠지면 절대 안 됨', H26(93) 11/7: 수강생은 거주지 시간만,
 * 11/8 대표 확정: 표기 통일): 수강생 화면의 모든 날짜·요일·시각·신청 기한 = 수강생 거주지 시간 '11/2(월) 오후 8:00'.
 * 기준 시간대는 줄마다 붙이지 않고 화면·팝업 맨 위 띠 '모든 날짜·시간은 시드니 시간 기준' (ZoneBar, 11/8 대표 시안).
 * 운영자 보기에서만 '수강생 시간 | 한국 시간 (KST)' 전환 (이 브라우저에 기억). 한국 시간이면 주황 띠 '한국 시간 (KST)으로 보는 중'.
 */
const overseas = () => VIEW_TZ !== 'Asia/Seoul';
/*
 * 시간대 기준은 화면·팝업 맨 위 띠(ZoneBar) 한 곳에만 (11/8 대표 시안: 날짜마다 시간대 글을 반복하지 않음).
 * 아래 시각 글에는 시간대 이름을 붙이지 않는다. 예외: 수강생 시간대가 아닌 날짜(시트 이관 보강의 '한국 날짜')만 따로 적음
 */
/**
 * 시간 기준 배지 (11/8 대표 시안: 큰 띠 대신 작은 배지 하나, 화면·팝업 같은 모양).
 * 수강생 시간 = 보라 '모든 날짜·시간은 시드니 시간 기준', 운영자가 한국 시간으로 보는 중 = 주황 '한국 시간(KST) 기준으로 보는 중'.
 * 색만이 아니라 글자로 구별. globals.css 의 '* { color }' 때문에 글자에 색 직접 지정
 */
/**
 * 시간대 띠 하나 (모든 학생 같은 자리·같은 모양). 학생: '모든 날짜·시간은 ○○ 시간 기준 · 변경 ›'(누르면 시간대 목록, 학생 저장값).
 * 운영자 보기 + 해외 학생만 같은 띠 안 끝에 '· 한국 시간으로 보기' 글자 버튼 — 화면 표시만 바뀌고 학생 시간대 저장값은 그대로 (11/11 대표: 따로 줄 금지)
 */
const KstCtx = createContext<{ admin: boolean; studentTz: string; on: boolean; set: (v: boolean) => void }>({ admin: false, studentTz: 'Asia/Seoul', on: false, set: () => {} });
function ZoneBar({ change }: { change?: { value: string; options: string[]; disabled: boolean; onChange: (tz: string) => void } }) {
  const c = useContext(KstCtx);
  // 색·모양은 늘 같은 보라색 띠 하나 (11/11 대표: 운영자 한국 시간 보기여도 노란색 금지). 글자만 지금 보이는 기준 시간
  const tone = 'bg-[#efeaff] text-[#3a22b0]';
  const ink = 'text-[#3a22b0]';
  const text = `모든 날짜·시간은 ${zoneText()} 기준`;
  const kst = c.admin && c.studentTz !== 'Asia/Seoul' && (
    // 11/11 대표 시안: PC = 같은 줄 오른쪽 끝 작은 글자 + 얇은 구분선, 휴대폰 = 같은 보라색 영역 둘째 줄
    <button type="button" onClick={() => c.set(!c.on)}
      className="basis-full whitespace-nowrap pl-[22px] text-left text-[12.5px] font-semibold text-[#55526a] lg:basis-auto lg:border-l lg:border-[#d9d0ff] lg:pl-3">
      {c.on ? `${koZoneCity(c.studentTz)} 시간으로 보기 ›` : '한국 시간으로 보기 ›'}
    </button>
  );
  const icon = <Icon d="M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 6v6l4 2" className="h-4 w-4 shrink-0" />;
  return (
    <p role="note" className={`inline-flex w-fit flex-wrap items-center gap-x-1.5 gap-y-1 px-3 py-1.5 text-[13.5px] font-bold leading-snug ${kst ? 'rounded-[14px] lg:flex lg:w-full lg:max-w-[760px] lg:justify-between lg:rounded-full' : 'rounded-full'} ${tone}`}>
      {/* 화면 맨 위 배지만: 누르면 바로 시간대 목록 (H26(122) A안 — 배지 글자 위에 투명한 고르기 칸을 겹침) */}
      {change ? (
        <label className="relative inline-flex items-center gap-1.5">
          {icon}
          <span className={ink}>{text} · <span className={ink}><span className="underline">변경</span> ›</span></span>
          <select aria-label="시간대 변경" value={change.value} disabled={change.disabled}
            onChange={(e) => e.target.value !== change.value && change.onChange(e.target.value)}
            className="absolute inset-0 h-full w-full cursor-pointer opacity-0">
            {change.options.map((z) => <option key={z} value={z}>{tzLabel(z)}</option>)}
          </select>
        </label>
      ) : (
        <span className="inline-flex items-center gap-1.5">{icon}<span className={ink}>{text}</span></span>
      )}
      {kst}
    </p>
  );
}
/**
 * PC 왼쪽 메뉴의 시간대 줄 (12/2 대표: 수강생 이름 바로 아래 '🕒 한국 시간 기준 · 변경 ›'). 휴대폰은 위 ZoneBar 그대로.
 * 글자·바꾸기·운영자 '한국 시간으로 보기'는 ZoneBar 와 같음
 */
function SideZone({ change, top }: { change: { value: string; options: string[]; disabled: boolean; onChange: (tz: string) => void }; top?: boolean }) {
  const c = useContext(KstCtx);
  return (
    // top = 휴대폰 화면 맨 위 (12/2 대표: 보라 띠 대신 작은 글자, '변경 ›'은 문구 바로 뒤)
    <div className={`grid gap-1 ${top ? '' : 'px-3 pt-1.5'}`}>
      <label className={`relative flex items-center gap-2 text-[13px] text-[#55526a] ${top ? 'w-fit' : 'justify-between'}`}>
        <span className="inline-flex items-center gap-1.5 text-[#55526a]">
          <Icon d="M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 6v6l4 2" className="h-3.5 w-3.5 shrink-0 text-[#55526a]" />
          {zoneText()} 기준
        </span>
        <span className="shrink-0 text-[#3a22b0]">변경 ›</span>
        <select aria-label="시간대 변경" value={change.value} disabled={change.disabled}
          onChange={(e) => e.target.value !== change.value && change.onChange(e.target.value)}
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0">
          {change.options.map((z) => <option key={z} value={z}>{tzLabel(z)}</option>)}
        </select>
      </label>
      {c.admin && c.studentTz !== 'Asia/Seoul' && (
        <button type="button" onClick={() => c.set(!c.on)} className="text-left text-[12.5px] font-semibold text-[#55526a]">
          {c.on ? `${koZoneCity(c.studentTz)} 시간으로 보기 ›` : '한국 시간으로 보기 ›'}
        </button>
      )}
    </div>
  );
}
/**
 * 수강 종료(재등록 마감) 시각: 기준은 한국 종료일 23:59 (POL-RN-01). 보이는 시간대로 바꿔
 * 국내 '11/30(월) 오후 11:59', 시드니 '12/1(화) 오전 1:59' (11/3 대표·ChatGPT: 종료 시각도 현지로 정확히)
 */
const endText = (d: KstDate) => whenText(new Date(`${d}T23:59:00+09:00`));
/** 수강 종료일을 보이는 시간대 날짜만으로 '12/1(화)' (취소 창 보강 마감, 대표 11/8: 시각은 빼고 날짜만) */
const endDay = (d: KstDate) => {
  const k = kst(new Date(`${d}T23:59:00+09:00`));
  return `${k.md}(${k.wd})`;
};
const won = (n: number) => `${n.toLocaleString('ko-KR')}원`;

function Icon({ d, className = 'h-5 w-5' }: { d: string; className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={className}>
      {/* globals.css 의 '* { color }' 때문에 path 가 부모 색을 잃지 않도록 */}
      <path d={d} style={{ color: 'inherit' }} />
    </svg>
  );
}


// 같은 노쇼 수업이라도 원래 수업 보강과 무료 보상수업은 다른 권리 (4100)
const sameRight = (a: Right, b: Right) =>
  a.compId || b.compId ? !!a.compId && a.compId === b.compId : (a.lessonId !== null && a.lessonId === b.lessonId) || (a.itemId !== null && a.itemId === b.itemId);
/** 신청 제목 '보강 · 11/2 수업분': 원래 수업 날짜를 지금 보이는 시간대로 다시 씀 (운영자 한국 시간 전환에도 맞게). 시각 모르는 시트 수업은 한국 날짜 */
function reqTitle(r: StudentRequest) {
  if (!r.originalAt || r.kind !== 'makeup') return r.title;
  const day = r.originalTimeKnown === false
    ? `${fmtDate(formatInZone(r.originalAt, 'Asia/Seoul').date as KstDate)}${overseas() ? '(한국 날짜)' : ''}`
    : kst(r.originalAt).md;
  return `${r.compensation ? '보상수업' : '보강'} · ${day} 수업분`;
}
function whenText(d: Date) {
  const k = kst(d);
  return `${k.md}(${k.wd}) ${k.time}`;
}
/** 보강 권리의 원래 수업: 시트에서 옮긴 보강은 날짜만 (00:00 으로 보이지 않게, 3700) */
const rightText = (m: { originalAt: Date; timeKnown?: boolean }) => {
  if (m.timeKnown !== false) return whenText(m.originalAt);
  return kstDateOnly(m.originalAt);
};
/** 시트에서 옮긴 수업(시각 모름): 한국 날짜만 — 해외 수강생 날짜로 바꾸면 하루 어긋날 수 있음 */
function kstDateOnly(d: Date) {
  const k = formatInZone(d, 'Asia/Seoul').date;
  return `${fmtDate(k as KstDate)}(${wdOf(k)})${overseas() ? ' 한국 날짜' : ''}`;
}
/*
 * 보강 권리 카드 (2026-11-07 대표: 수강생에게는 어떤 수업인지·사유 한 줄·신청 기한·날짜 선택만. 노쇼·보상 처리 같은 내부 사유는 안 보임)
 * 제목: 원래 수업 날짜 (수강생 시간대). withTime = 같은 날 수업이 둘일 때만 시각까지
 */
// 11/12 대표 확정: 제목 '보강 수업'·'이월된 수업', 날짜는 '원래 수업 날짜: 11/9(월)' 한 줄, 사유는 '사유: …'
const rightTitle = (m: MakeupRight) => (m.compId ? '보상수업 1회' : m.carryIn ? '이월된 수업' : '보강 수업');
/** 원래 수업 날짜 줄 (이월·보상수업은 없음). withTime = 같은 날 수업이 둘일 때만 시각까지 */
const rightDate = (m: MakeupRight, withTime = false) => {
  if (m.compId || m.carryIn) return null;
  if (m.timeKnown === false) return `원래 수업 날짜: ${kstDateOnly(m.originalAt)}`;
  const k = kst(m.originalAt);
  return `원래 수업 날짜: ${k.md}(${k.wd})${withTime ? ` ${k.time}` : ''}`;
};
/** 제목 아래 사유 한 줄 — 무료 보상수업은 원래 수업과 헷갈리지 않게 '추가' 수업으로만 */
const rightReason = (m: MakeupRight) =>
  m.compId ? '추가 비용 없이 신청할 수 있어요'
    : m.carryIn ? '지난 수강 기간에서 이월된 수업'
    : m.tutorLeave ? '사유: 강사 휴무로 취소'
    : m.tutorCanceled ? '사유: 강사가 취소'
    : m.tutorFault || m.tutorNoShow ? '사유: 강사 사정으로 취소'
    : m.seasonUntil ? '사유: 수강생 취소 (겨울 특별 변경권)'
    : '사유: 수강생 취소';
/**
 * 신청 기한 = 수강 종료일 하나 (H26(93): 정규·수강생 취소 보강·강사 귀책 보강·무료 보상수업 모두 같은 종료일. 보상수업 사용 기한도 이 날을 따라감).
 * 예외: 시행 전 시트에서 넘어온 강사 휴무 보강(이관 보강권)은 예전처럼 보강 날짜에 따라 종료일이 늘어나 기한을 적지 않음.
 * 보이는 시간대로 바꾼 시각까지 '기한: 11/21(토) 오전 1:59까지' (종료 기준은 한국 23:59)
 */
const rightUntil = (m: MakeupRight, endDate: KstDate | null) => {
  const d = m.compId ? m.useUntil : m.tutorLeave && m.itemId && !m.carryIn ? null : m.seasonUntil ?? endDate; // 겨울 특별 변경권은 겨울 보강 기한 (12/2 대표) // 이월된 수업은 지금 수강권 종료일까지 (11/12 대표)
  if (!d) return null;
  return `기한: ${endText(d)}까지`;
};
/** 같은 날 수업이 둘 이상이면 제목에 시각까지 */
const needsTime = (m: MakeupRight, all: MakeupRight[]) =>
  !m.compId && all.some((o) => o !== m && !o.compId && kst(o.originalAt).date === kst(m.originalAt).date);
/**
 * 수업까지 남은 때 (홈 '다음 수업', 11/2 점검 ④): 1시간 안이면 'n분 후'(12/3 대표), 24시간 안이면 'n시간 후', 아니면 한국 날짜 차이로 '내일'·'n일 후'.
 * 판정(6시간 규칙 등) 계산은 그대로 — 화면 글만 하나로
 */
function untilText(now: Date, at: Date): string {
  const hours = hoursBetween(now, at);
  if (hours < 1) return `${Math.max(1, Math.floor(hours * 60))}분 후`;
  if (hours < 24) return `${Math.floor(hours)}시간 후`;
  const days = diffDays(formatInZone(now, VIEW_TZ).date, kst(at).date);
  return days === 1 ? '내일' : `${days}일 후`;
}

export default function StudentHome(props: {
  nowIso: string;
  initial: StudentView;
  /** 미리 불러 둔 자료로 먼저 보여 준 뒤 새로 불러온 자료 (StudentLive) */
  refreshed?: StudentView;
  /** 홈 칸 자료를 미리 읽어 둔 것 — 처음부터 한 번에 그림 (StudentLive) */
  preloaded?: StudentExtras;
  actions: StudentActions;
  /** 미리보기에만: 교재·결제 내역·동의 할 일 (실제 데이터 연결 전 항목) */
  extras?: PreviewExtras;
  preview: boolean;
  adminBar?: React.ReactNode;
  onLogout?: () => void;
  /** 톡 바로가기 ?makeup=수업(시트 보강·보상권)id → 그 '보강 날짜 고르기'를 바로 엶 (11/8 대표 시안) */
  openMakeup?: string;
  /** 메일 바로가기 ?late=수업id → 그 수업 '늦게 참여해요' 창을 바로 엶 (대표 11/18) */
  openLate?: string;
  /** 재등록 메일 링크 /lms/student/renew → 재등록 신청 창을 바로 엶 (대표 11/21) */
  openRenew?: boolean;
  /** 메일 바로가기 ?tab=me → '내 정보' 탭으로 바로 엶 (첫 학습 정보 등록 메일) */
  openTab?: string;
  /** 메일 [자기소개 쓰기] ?intro=1 → 자기소개 창을 바로 엶 (20261129120000) */
  openIntro?: boolean;
}) {
  const { actions, extras, preview } = props;
  const now = useMemo(() => new Date(props.nowIso), [props.nowIso]);
  const [s, setView] = useState<StudentView>(props.initial);
  useEffect(() => { if (props.refreshed) setView(props.refreshed); }, [props.refreshed]);
  const studentTz = s.timezone || props.initial.timezone || 'Asia/Seoul';
  // 운영자 보기에서만 한국 시간으로 바꿔 볼 수 있음 (H26(93)). 수강생 본인 화면은 항상 수강생 시간
  const isAdminView = !!props.adminBar;
  const [adminKst, setAdminKstState] = useState(false);
  useEffect(() => {
    if (!isAdminView) return;
    try { if (localStorage.getItem('lms_admin_student_view_kst') === '1') setAdminKstState(true); } catch { /* 저장 안 되는 브라우저 */ }
  }, [isAdminView]);
  const setAdminKst = (v: boolean) => {
    setAdminKstState(v);
    try { localStorage.setItem('lms_admin_student_view_kst', v ? '1' : '0'); } catch { /* 저장 안 되는 브라우저 */ }
  };
  VIEW_TZ = isAdminView && adminKst ? 'Asia/Seoul' : studentTz;
  const [renewal, setRenewal] = useState<RenewalState>(props.initial.renewalPaid ? 'payment_confirmed' : 'not_requested');
  const [consents, setConsents] = useState(extras?.pendingConsents ?? []);
  const [tab, setTab] = useState<Tab>(props.openTab === 'me' ? 'me' : 'home');
  const [overlay, setOverlay] = useState<Overlay>(null);
  // 새 수업 시간 고르기 (H26(218)): 강사 임시 근무 지역 변경으로 옮길 수업. 모두 확정되면 DB 가 목록에서 뺌
  const [ttlItems, setTtlItems] = useState<TtlItem[]>([]);
  const refreshTtl = useCallback(() => { actions.ttl.items().then(setTtlItems, () => {}); }, [actions]);
  useEffect(() => { refreshTtl(); }, [refreshTtl, s]);
  // 창이 열리면 history 에 한 칸 → 휴대폰 뒤로가기(제스처 포함)는 창만 닫고 수강생 화면에 머묾 (Work QA 11/7: 수업 변경 창에서 뒤로가기 → 화면 이탈)
  const overlayOpen = overlay !== null;
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);   // 화면을 떠날 때(다른 페이지)는 아래에서 history 를 건드리지 않게
  useEffect(() => {
    if (!overlayOpen) return;
    if (!window.history.state?.studentSheet) window.history.pushState({ ...(window.history.state ?? {}), studentSheet: true }, '');
    const onPop = () => setOverlay(null);
    window.addEventListener('popstate', onPop);
    return () => {
      window.removeEventListener('popstate', onPop);
      // ✕·바깥 누름 등 화면에서 닫았으면 넣어 둔 칸을 빼서, 다음 뒤로가기가 한 번에 이전 화면으로 가게
      if (mounted.current && window.history.state?.studentSheet) window.history.back();
    };
  }, [overlayOpen]);
  const [toast, setToast] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // 정규 시간 변경 신청·강사 변경 상담 (H26(208))
  const [changeReqs, setChangeReqs] = useState<ChangeRequests>(props.preloaded?.changeReqs ?? { regular: [], tutor: [] });
  const reloadChangeReqs = () => actions.changeRequests().then(setChangeReqs).catch(() => {});
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { void reloadChangeReqs(); }, []);
  const [reminders, setReminders] = useState<Reminders | null>(props.preloaded?.reminders ?? null);
  // 화면 보기 설정(처리 내역 순서 등): 미리 읽은 값을 쓰고, 바꾸면 여기에도 기억 (탭을 다시 열어도 순서가 튀지 않게)
  const [prefs, setPrefs] = useState(props.preloaded?.prefs);
  const savePref = actions.savePref && ((key: Parameters<NonNullable<StudentActions['savePref']>>[0], value: string) => {
    setPrefs((p) => (p ? { ...p, [key]: value } : p));
    return actions.savePref!(key, value);
  });
  /** 저장은 됐는데 화면을 다시 읽지 못함 (R-02) → 위에 안내 + [다시 읽기] */
  const [stale, setStale] = useState<string | null>(null);
  /** 여러 수업 취소가 중간에 멈춤 → 남은 수업만 다시 고른 상태로 창 유지 (R-02) */
  const [retry, setRetry] = useState<{ ids: string[]; notice: string } | null>(null);

  const lessons = s.lessons;
  // 강사 휴무로 못 들은 수업도 수강생 화면에서는 '보강' (2026-10-28 대표). DB 구분(lms_is_leave_postponed)은 그대로
  const openRights = s.makeupRights.filter((m) => !m.requested);
  // 휴무 처리 중인 시트 휴가 수업(수업 줄 없음)도 남은 수업 — 보강 신청 목록에서만 빠짐 (3700, 대시보드와 같은 수)
  const makeupsOwed = s.makeupRights.length + (s.leavePending?.length ?? 0);
  // 시간 협의 필요 회차도 남은 정규 수업 (수업 줄은 아직 없음, 기존 일정 기준)
  const pendingCount = s.pendingTimes?.length ?? 0;
  // 임시 근무 지역 대체 수업은 휴무 안내와 따로 (H26(218) 보충3: 휴무·사과 문구 없이 [좋아요]만)
  const leaveRows = s.leave.filter((x) => !x.ttl);
  const leaveAsk = leaveRows.filter((x) => x.choice === 'substitute' && x.stage === 'tutor_ok');
  // 강사 휴무로 '보강'이 된 수업의 아직 안 잡은 보강권: 할 일에서는 휴무 안내 창(사과 문구 포함) 안에서 고르게 함 (대표 12/3)
  const isLeaveRight = (m: (typeof openRights)[number]) => leaveRows.some((x) => x.choice === 'wait' && ((x.lessonId && x.lessonId === m.lessonId) || (x.itemId && x.itemId === m.itemId)));
  const leaveRights = openRights.filter(isLeaveRight);
  const otherRights = openRights.filter((m) => !isLeaveRight(m));
  const leaveTodo = leaveAsk.length + leaveRights.length;
  const ttlCoverAsk = s.leave.filter((x) => x.ttl && x.choice === 'substitute' && x.stage === 'tutor_ok');
  // 원래 강사 이름 (확정 전이라 수업 줄의 강사 = 원래 강사)
  const ttlCoverTutor = s.lessons.find((l) => l.id === ttlCoverAsk[0]?.lessonId)?.tutorName ?? '';
  const todos = studentTodos({ pendingConsents: consents });
  const next = nextLesson(lessons, now);
  // 남은 수업 = 지금 수강권만 (다음 수강권 수업은 '다음 수강권' 줄로, 대표 11/13)
  const left0 = lessonsLeft(currentPassLessons(lessons, s.finalEndDate), now, makeupsOwed);
  const left = { ...left0, total: left0.total + pendingCount, regular: left0.regular + pendingCount };
  // 결제 확인 전·강사 배정 전(수업이 아직 없음)에는 '수업이 0회 남았어요' 재등록 안내를 띄우지 않음 (QA-05)
  const notStarted = !s.paid || (s.enrollmentStatus != null && s.enrollmentStatus !== 'active' && lessons.length === 0);
  const prompt = notStarted ? null : renewalPrompt(lessons, renewal, now, makeupsOwed + pendingCount, studentTz);
  const endDate = s.finalEndDate;
  // 바로가기 링크: 고를 수 있으면 날짜 고르기를 바로 열고, 아니면 수강생 홈 맨 위 한 줄로 이유 (신청 중·확정·기한 지남·열 수 없음)
  const [linkNote, setLinkNote] = useState<string | null>(null);
  useEffect(() => {
    const id = props.openMakeup;
    if (!id) return;
    try {
      // 새로고침·뒤로가기로 다시 열리지 않게 주소에서 뺌 (운영자 보기 ?student= 는 그대로)
      const u = new URL(window.location.href);
      u.searchParams.delete('makeup');
      window.history.replaceState(window.history.state, '', u.pathname + u.search);
    } catch { /* 주소를 못 바꿔도 화면은 그대로 */ }
    // 메일 바로가기 ?makeup=신청id (강사 시간 제안 메일, H26(134)) → 그 신청 화면
    if (s.requests.some((q) => q.id === id)) return setOverlay({ kind: 'request', id });
    const hit = (x: { lessonId?: string | null; itemId?: string | null; compId?: string | null }) => x.lessonId === id || x.itemId === id || x.compId === id;
    const right = s.makeupRights.find((m) => !m.requested && hit(m));
    if (right) return setOverlay({ kind: 'makeup', right });
    const req = s.requests.filter((q) => q.kind === 'makeup' && q.status !== 'canceled' && hit(q)).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];
    if (req && (req.status === 'confirmed' || req.status === 'completed'))
      setLinkNote(`이 수업의 보강이 확정됐어요${req.confirmedAt ? `: ${whenText(req.confirmedAt)}` : '.'}`);
    else if (req) setLinkNote('이 수업은 보강을 이미 신청했어요. 강사님 확인을 기다리는 중이에요. 처리 내역에서 확인할 수 있어요.');
    else if (s.lessons.some((l) => l.id === id))
      setLinkNote(endDate && now.getTime() > new Date(`${endDate}T23:59:59+09:00`).getTime()
        ? `이 수업은 보강 신청 기한(${endText(endDate)})이 지났어요. 카카오톡으로 문의해 주세요.`
        : '이 수업은 지금 보강을 신청할 수 없어요. 카카오톡으로 문의해 주세요.');
    else setLinkNote('열 수 없는 링크예요. 카카오톡으로 문의해 주세요.');
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // 메일 [강사님께 늦는다고 알리기] (대표 11/18): 지금 알릴 수 있으면 창을 바로 열고, 아니면 맨 위 한 줄로 이유. 보내기 막기는 DB(student_late_notice)가 그대로 함
  const [lateAuto, setLateAuto] = useState<string | null>(null);
  useEffect(() => {
    const id = props.openLate;
    if (!id) return;
    try {
      const u = new URL(window.location.href);
      u.searchParams.delete('late');
      window.history.replaceState(window.history.state, '', u.pathname + u.search);
    } catch { /* 주소를 못 바꿔도 화면은 그대로 */ }
    const l = s.lessons.find((x) => x.id === id);
    const ended = l && now.getTime() >= l.startsAt.getTime() + l.minutes * 60_000;
    if (!l) setLinkNote(LATE_LINK_NOTE.unknown);
    else if (l.state === 'canceled') setLinkNote(LATE_LINK_NOTE.canceled);
    else if (ended || l.state !== 'scheduled') setLinkNote(LATE_LINK_NOTE.ended);
    else if ((s.lateNotices ?? []).some((n) => n.lessonId === id)) setLinkNote(LATE_LINK_NOTE.sent);
    else if (l.leaveOpen || !lateNoticeOpen(l, now)) setLinkNote(LATE_LINK_NOTE.notYet);
    else if (next?.id === id) setLateAuto(id);
    // 앞 수업이 진행 중이라 '다음 수업'이 다른 수업이어도, 링크의 수업 창을 따로 엶 (Work QA 11/18)
    else setOverlay({ kind: 'late', lessonId: id });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const points = pointsHistory(s.points);
  // 가상 화면은 extras(지난 Unit 포함), 실제 화면은 강사가 정한 교재 이름만 (QA C-04)
  const textbook: { title: string; lastUnit?: number | null } | null = extras?.textbook ?? (s.textbook ? { title: s.textbook, lastUnit: null } : null);
  const book = textbook && books.find((b) => b.title.replace(/\s/g, '') === textbook.title.replace(/\s/g, ''));
  const holidays = useMemo(() => new Set(s.holidays), [s.holidays]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    actions.reminders().then(setReminders, () => setReminders(null));
  }, [actions]);

  // 시간대 자동 확인 (H26(119)): 기기 시간대가 프로필과 다르고, 그 기기 시간대에 [그대로]를 누른 적이 없으면 맨 위에서 물음. 운영자 보기에서는 안 물음
  const [tzState, setTzState] = useState<TimezoneState | null>(props.preloaded?.tz ?? null);
  const [deviceTz] = useState<string | null>(() => {
    try {
      const d = Intl.DateTimeFormat().resolvedOptions().timeZone;
      // 'UTC'·'Etc/…' 는 기기 설정이 없는 경우라 묻지 않음
      return d && d.includes('/') && !d.startsWith('Etc/') ? d : null;
    } catch { return null; /* 시간대를 못 읽는 브라우저 */ }
  });
  useEffect(() => {
    actions.timezone().then(setTzState, () => setTzState(null));
  }, [actions]);
  const askTz = !isAdminView && tzState && deviceTz && deviceTz !== studentTz && deviceTz !== tzState.kept ? deviceTz : null;

  async function saveTimezone(change: { set?: string; keep?: string }) {
    setBusy(true);
    try {
      setTzState(await actions.timezone(change));
      if (change.set) {
        setView(await actions.reload());
        say('저장했어요.');
      }
    } catch (e) {
      setToast(e instanceof Error ? e.message : '저장하지 못했어요.');
    } finally {
      setBusy(false);
    }
  }

  async function saveReminder(change: { regular?: boolean; makeup?: boolean }) {
    setBusy(true);
    try {
      setReminders(await actions.reminders(change));
      say('저장했어요.');
    } catch (e) {
      setToast(e instanceof Error ? e.message : '저장하지 못했어요.');
    } finally {
      setBusy(false);
    }
  }

  function say(msg: string) {
    if (!msg) return; // 화면 안에 결과가 이미 보이는 동작(정규 시간 변경·강사 변경 상담)은 알림 안 띄움
    setToast(`${msg}${preview ? ' (미리보기: 실제로 저장되지 않아요)' : ''}`);
  }

  /** 저장 → 화면 다시 읽기. 실패하면 DB 오류 문구 그대로 */
  async function run(work: () => Promise<unknown>, done: string): Promise<StudentView | null> {
    setBusy(true);
    try {
      await work();
      const v = await actions.reload();
      setView(v);
      say(done);
      return v;
    } catch (e) {
      setToast(e instanceof Error ? e.message : '저장하지 못했어요.');
      return null;
    } finally {
      setBusy(false);
    }
  }

  // 강사 제안 시간 확정 (H26(134)): 실패해도(그 사이 막힘) 화면을 다시 읽어 고를 수 없는 시간을 바로 보여 줌. 오류는 버튼 아래
  async function pickSuggestion(requestId: string, candidateId: string): Promise<string | null> {
    setBusy(true);
    try {
      await actions.pickSuggestion(requestId, candidateId);
      setView(await actions.reload());
      say('보강이 확정됐어요.');
      return null;
    } catch (e) {
      try { setView(await actions.reload()); } catch { /* 다시 읽기 실패: 오류 글만 */ }
      return e instanceof Error ? e.message : '확정하지 못했어요.';
    } finally {
      setBusy(false);
    }
  }

  // 수업 시간 (H26(95) ②): 매주 정규 요일·시각 — 수강생 거주지 시간으로 (운영자 보기에서 KST 전환 시 한국 시간)
  const [slots, setSlots] = useState<RegularSlot[]>(props.preloaded?.slots ?? []);
  useEffect(() => {
    let alive = true;
    actions.regularSlots().then((x) => { if (alive) setSlots(x); }, () => {});
    return () => { alive = false; };
  }, [actions, s]);
  const slotText = regularSlotText(slots, now);

  // 재등록 신청 (대표 11/21, migration 20261121100000): 신청 상태로 홈 카드를 바꾸고, 메일 링크면 창을 바로 엶
  const [rInfo, setRInfo] = useState<RenewalInfo | null>(null);
  useEffect(() => {
    if (preview) return;
    let alive = true;
    actions.renewal.info().then((x) => { if (alive) setRInfo(x); }, () => {});
    return () => { alive = false; };
  }, [actions, s, preview]);
  useEffect(() => {
    if (preview || !rInfo) return;
    const st = renewalStage(rInfo);
    setRenewal(props.initial.renewalPaid || st === 'renewed' ? 'payment_confirmed' : st === 'submitted' ? 'requested' : 'not_requested');
  }, [rInfo, preview, props.initial.renewalPaid]);
  const renewOpened = useRef(false);
  useEffect(() => {
    if (!props.openRenew || renewOpened.current || !rInfo) return;
    renewOpened.current = true;
    setOverlay({ kind: 'renew' });
  }, [props.openRenew, rInfo]);

  // 나의 학습 정보(강사 작성)·누적 학습 시간 (11/11 대표 시안, migration 20261111010000)
  const [info, setInfo] = useState<MyInfo | null>(props.preloaded?.info ?? null);
  const [otherNotesOpen, setOtherNotesOpen] = useState(false);
  // 내 레벨테스트 결과 (홈페이지 /level-test 에서 가입·로그인 뒤 저장한 것, H26(219)) — 있을 때만 카드
  const [levelTest, setLevelTest] = useState<{ score: number; level: string; takenAt: string } | null>(null);
  useEffect(() => {
    let alive = true;
    actions.levelTest().then((x) => { if (alive) setLevelTest(x); }, () => {});
    return () => { alive = false; };
  }, [actions]);
  useEffect(() => {
    let alive = true;
    actions.myInfo().then((x) => { if (alive) setInfo(x); }, () => {});
    return () => { alive = false; };
  }, [actions, s]);
  // 누적 학습 시간 새 구간 달성 → 홈에서 꽃가루 1회 (대표 12/2, 20261202120000). 학생: DB 에 본 분을 저장해 새로고침·재로그인·다른 기기에서도 반복 안 함
  // 운영자 보기: 학생 기록은 건드리지 않고 이 브라우저 탭에서 한 번만
  const [confetti, setConfetti] = useState(false);
  const celebrateChecked = useRef(false);
  useEffect(() => {
    if (tab !== 'home' || !info || celebrateChecked.current) return;
    celebrateChecked.current = true;
    const min = info.learnedMin;
    const key = `edge-learned-celebrated:${location.search}:${min}`;
    actions.learnedCelebrated().then((seen) => {
      if (seen === null || !shouldCelebrate(min, seen)) return;
      if (isAdminView) {
        try { if (sessionStorage.getItem(key)) return; sessionStorage.setItem(key, '1'); } catch { /* 저장 못 해도 한 번은 보임 */ }
      } else {
        actions.learnedCelebratedSet(min).catch(() => {});
      }
      if (!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) setConfetti(true);
    }, () => {});
  }, [tab, info, actions, isAdminView]);
  // 첫 수업 자기소개 (20261129120000): 등록하자마자 할 일, 쓴 뒤에는 내 정보에서 보고 고침
  const [intro, setIntro] = useState<StudentIntro | null>(null);
  useEffect(() => {
    let alive = true;
    actions.intro().then((x) => {
      if (!alive) return;
      setIntro(x);
      if (props.openIntro && x) {
        setOverlay({ kind: 'intro' });
        try {
          const u = new URL(window.location.href);
          u.searchParams.delete('intro');
          window.history.replaceState(window.history.state, '', u.pathname + u.search);
        } catch { /* 주소를 못 바꿔도 화면은 그대로 */ }
      }
    }, () => {});
    return () => { alive = false; };
  }, [actions]); // eslint-disable-line react-hooks/exhaustive-deps

  // 공지 (최신 2건 + 전체보기, 학생이 열면 확인함 — 11/11 대표) · 수강권 / 결제 내역
  const [notices, setNotices] = useState<StudentNotice[]>(props.preloaded?.notices ?? []);
  // 강사 '늦어요' 알림 (QA 11/14): 다음 수업 2시간 전~끝날 때까지 열어 둔 홈도 새로고침 없이 노란 띠가 나오게 30초마다(+ 화면으로 돌아올 때) 다시 읽음
  const [liveTutorLate, setLiveTutorLate] = useState<{ lessonId: string; minutes: number; reason: string | null }[] | null>(null);
  const watchStart = next?.startsAt.getTime() ?? null;
  const watchEnd = next ? next.startsAt.getTime() + next.minutes * 60_000 : null;
  useEffect(() => {
    if (watchStart === null || watchEnd === null) return;
    let alive = true;
    const tick = () => {
      const t = Date.now();
      if (t < watchStart - 2 * 3_600_000 || t >= watchEnd) return;
      actions.tutorLateNotices().then((x) => { if (alive) setLiveTutorLate(x); }, () => {});
    };
    const id = setInterval(tick, 30_000);
    const onShow = () => { if (document.visibilityState === 'visible') tick(); };
    document.addEventListener('visibilitychange', onShow);
    return () => { alive = false; clearInterval(id); document.removeEventListener('visibilitychange', onShow); };
  }, [actions, watchStart, watchEnd]);
  const [history, setHistory] = useState<PaymentSummary[] | null>(props.preloaded?.history ?? null);
  useEffect(() => {
    let alive = true;
    actions.notices().then((x) => { if (alive) setNotices(x); }, () => {});
    actions.history().then((x) => { if (alive) setHistory(x); }, () => {});
    return () => { alive = false; };
  }, [actions]);
  function openNotice(id: string) {
    setOverlay({ kind: 'notice', id });
    if (isAdminView) return; // 운영자 보기로 연 것은 학생 확인이 아님
    setNotices((l) => l.map((n) => (n.id === id ? { ...n, read: true } : n)));
    void actions.noticeRead(id).catch(() => {});
  }

  // [맞는 시간이 없어요] 보일 보강권 (H26(92) ⑤): 수업 번호 → 누른 시각. 화면을 다시 읽을 때마다 같이
  const [noTime, setNoTime] = useState<Map<string, string | null>>(() => props.preloaded?.noTime ?? new Map());
  useEffect(() => {
    let alive = true;
    actions.noTimeRights().then((m) => { if (alive) setNoTime(m); }, () => {});
    return () => { alive = false; };
  }, [actions, s]);

  async function confirmSpecialCancel(lesson: StudentLesson) {
    const v = await run(async () => { await actions.specialCancel(lesson.id, false); }, '수업을 취소했어요.');
    if (v) setOverlay(null);
  }
  async function confirmCancel(lesson: StudentLesson) {
    let allowed = false;
    const v = await run(async () => {
      allowed = (await actions.cancel(lesson.id)).makeup_allowed;
    }, '수업을 취소했어요.');
    if (!v) return;
    const right = v.makeupRights.find((m) => m.lessonId === lesson.id && !m.requested);
    setOverlay(allowed && right ? { kind: 'makeup', right, canceled: true } : null);
  }
  /**
   * 여러 수업 한 번에 취소 (추가 요청 2): 시간순으로 하나씩 DB 판정 — 미리 보기(기간별 변경권 차례 차감)와 같은 순서.
   * 하나가 실패하면 거기서 멈추되(R-02) 그때까지 저장된 결과를 반드시 다시 읽고, 성공·실패를 나눠 알리고, 남은 수업만 다시 고른 상태로 창을 둔다.
   * 완료 문구는 예상치가 아니라 저장 결과로 (R-01)
   */
  async function confirmCancelMany(ls: StudentLesson[]) {
    const sorted = [...ls].sort((a, b) => +a.startsAt - +b.startsAt);
    const done: { lesson: StudentLesson; r: CancelResult }[] = [];
    let failed: { lesson: StudentLesson; message: string } | null = null;
    setBusy(true);
    setRetry(null);
    try {
      for (const l of sorted) {
        try {
          done.push({ lesson: l, r: await actions.cancel(l.id) });
        } catch (e) {
          failed = { lesson: l, message: e instanceof Error ? e.message : '오류' };
          break;
        }
      }
      // 저장된 것이 있으면(또는 실패했어도) 서버 상태를 다시 읽음 — 재조회가 실패하면 성공으로 보이지 않게 안내 + [다시 읽기]
      let v: StudentView | null = null;
      try {
        v = await actions.reload();
        setView(v);
        setStale(null);
      } catch {
        setStale(`${done.length}회 취소는 저장됐지만 화면을 다시 읽지 못했어요. [다시 읽기]를 눌러 확인해 주세요.`);
      }
      const remaining = v
        ? [...new Map(done.map((d) => { const p = creditPeriodFor(v!.creditPeriods, instantToKstDate(d.lesson.startsAt)); return [p?.start ?? '', { start: p?.start ?? null, left: p ? p.left : v!.creditsLeft }] as const; })).values()]
        : [];
      const summary = done.length > 0 ? cancelManySummary(done.map((d) => d.r), remaining) : '';
      if (!failed) {
        say(summary);
        setOverlay(null);
        return;
      }
      const rest = sorted.slice(sorted.findIndex((l) => l.id === failed!.lesson.id));
      const restLeft = v ? rest.filter((l) => v!.lessons.some((x) => x.id === l.id && x.state === 'scheduled')) : rest;
      const notice = `${done.length > 0 ? `${done.length}회는 취소했어요. ` : ''}${whenText(failed.lesson.startsAt)} 수업은 취소하지 못했어요: ${failed.message}${restLeft.length > 0 ? ` 아래 ${restLeft.length}회는 처리되지 않았어요. 다시 취소하려면 선택을 확인하고 버튼을 눌러 주세요.` : ''}`;
      // 남은 수업이 그새 다른 경로로 처리돼 다시 할 것이 없으면, 성공 요약 뒤에 그 사실만 덧붙임
      setToast(done.length > 0 ? (restLeft.length > 0 ? summary : `${summary} · ${whenText(failed.lesson.startsAt)} 수업은 ${failed.message}`) : notice);
      if (restLeft.length > 0) {
        setRetry({ ids: restLeft.map((l) => l.id), notice });
        setOverlay({ kind: 'cancel', lessonId: null });
      } else {
        setOverlay(null);
      }
    } finally {
      setBusy(false);
    }
  }

  async function answerTtlCover() {
    const v = await run(() => actions.answerLeave(ttlCoverAsk.map((x) => x.id), 'ok'), '확정했어요.');
    if (v) setOverlay(null);
  }

  async function answerLeave(answer: 'ok' | 'makeup') {
    const ids = leaveAsk.map((x) => x.id);
    const v = await run(() => actions.answerLeave(ids, answer), answer === 'ok' ? '확정했어요.' : '기존 강사님과 수업하기로 정했어요.');
    if (!v || answer === 'ok') return;
    const right = v.makeupRights.find((m) => !m.requested && leaveAsk.some((x) => (x.lessonId && x.lessonId === m.lessonId) || (x.itemId && x.itemId === m.itemId)));
    if (right) setOverlay({ kind: 'makeup', right });
  }

  const nextFull = next && s.lessons.find((l) => l.id === next.id);
  // 다음 수업 칸은 수업이 없어도 늘 같은 자리에 (11/11 대표: 학생마다 화면 모양이 달라 보이지 않게)
  const nextCard = !next ? (
    <section aria-label="다음 수업" className="grid gap-2 rounded-[20px] bg-[#1b1442] p-5 text-white lg:rounded-[22px] lg:p-6">
      <span className="text-[13px] font-semibold text-[#c9c0ff]">다음 수업</span>
      <p className="text-[16px] font-bold text-white">예정된 수업이 없어요</p>
    </section>
  ) : (
    <NextLesson
      lesson={next}
      now={now}
      meetUrl={nextFull?.leaveOpen ? null : meetRoomUrl(nextFull?.meetUrl)}
      noteUrl={info?.noteUrl ?? null}
      substitute={nextFull?.substitute ?? false}
      leaveOpen={!!nextFull?.leaveOpen}
      ttlCover={!!nextFull?.ttlCover}
      lateSent={(s.lateNotices ?? []).some((n) => n.lessonId === next.id)}
      tutorLate={(liveTutorLate ?? s.tutorLateNotices ?? []).find((n) => n.lessonId === next.id) ?? null}
      onLate={async (minutes, reason) => { await run(() => actions.lateNotice(next.id, minutes, reason), '강사님께 알렸어요.'); }}
      lateAutoOpen={lateAuto === next.id}
    />
  );

  const renewalCard = prompt && (
    <section aria-label="재등록 안내" className="grid gap-2.5 rounded-[18px] border border-[#f0d27a] bg-[#fff4d6] p-4 lg:flex lg:items-center lg:gap-4">
      <div className="lg:flex-1">
        <h2 className="text-[15px] font-bold text-[#5c3b00]">수업이 {prompt.left}회 남았어요</h2>
        {/* 대표 11/21: 이월 안내는 남은 수업이 있을 때만, 입금 확인 전에는 확정된 것처럼 쓰지 않음 */}
        <p className="mt-1 text-[13px] leading-relaxed text-[#5c3b00]">
          {prompt.mode === 'request'
            ? prompt.left > 0
              ? '지금 재등록하시면 남은 수업은 다음 수강 기간으로 이월되고, 기존 강사님과 수업 일정도 그대로 유지할 수 있어요.'
              : '지금 재등록하시면 기존 강사님과 수업 일정도 그대로 유지할 수 있어요.'
            : '재등록 신청 완료 · 입금 확인 중이에요.'}
        </p>
      </div>
      {(preview || (rInfo && rInfo.state !== 'none')) && (
        <button
          type="button"
          onClick={() => {
            if (!preview) return setOverlay({ kind: 'renew' });
            if (prompt.mode === 'request') { setRenewal('requested'); say('재등록을 신청했어요.'); }
          }}
          className={prompt.mode === 'request'
            ? 'min-h-[46px] rounded-[12px] bg-[#1b1442] px-5 text-[15px] font-bold text-white'
            : 'min-h-[46px] rounded-[12px] border-[1.5px] border-[#5b3df0] bg-white px-5 text-[14px] font-bold text-[#5b3df0]'}
        >
          {prompt.mode === 'request' ? '재등록 신청하기' : '신청 내역 보기'}
        </button>
      )}
    </section>
  );

  // 11/11 대표 콤팩트 시안 + '아이콘 빼고 제목 진하게(운영 화면대로)'
  // 11/11 대표 최종 시안: 두 카드 맨 아래 줄 = 같은 높이·같은 보라색 행동 글자
  // 이미 신청해 강사 확정을 기다리는 보강 (그 보강권은 openRights 에서 빠져 있어 겹쳐 세지 않음)
  const makeupWaiting = s.requests.filter((r) => r.kind === 'makeup' && r.status === 'tutor_reviewing').length;
  const quickTop = 'flex min-h-[48px] w-full items-center justify-between gap-2 rounded-t-[16px] border-b border-[#eeecf4] px-4 text-left transition-colors hover:bg-[#f7f5fd] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#5b3df0]';
  const quickGo = <span className="shrink-0 text-[12.5px] font-semibold text-[#5b3df0]">신청하기 ›</span>;
  // 내 수강 정보 (11/11 대표 시안): 담당 강사 = 정규 일정 강사만 (다음 수업 강사·대체강사로 채우지 않음), 남은 수업 = 재등록 기준과 같은 lessonsLeft.total
  // 미리 재등록한 다음 수강권 (대표 11/13) — 없으면 줄 없음
  const nextP = nextPass(history ?? [], formatInZone(now, 'Asia/Seoul').date as KstDate);
  const regularTutors = [...new Set(slots.map((x) => x.tutor))].join(' · ');
  const summaryItems: [string, string][] = [
    ['이름', s.name],
    ['담당 강사', regularTutors || '-'],
    ['현재 코스', s.product],
    ['수업 시간', slotText ? [...new Set(slotText.map((g) => g.short))].join(' / ') : '-'],
    ['남은 수업', notStarted ? (s.paid ? '수업 일정 준비 중' : '결제 확인 후 시작') : `${left.total}회`],
    ['종료일', endDate ? endDay(endDate) : '-'],
    ...(nextP ? [['다음 수강권', `${fmtDate(nextP.periodStart)}~${fmtDate(nextP.periodEnd)}`] as [string, string]] : []),
  ];
  const progress = passProgress(s.lessons, now, s.finalEndDate, s.usedBefore ?? 0);
  const summary = (
    <section aria-label="내 수강 정보" className={`${card} px-4 py-3`}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-[14px] font-bold">내 수강 정보</h2>
        <button type="button" onClick={() => { setTab('me'); setTimeout(() => document.getElementById('my-pass')?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 80); }}
          className="-my-1.5 min-h-[32px] shrink-0 rounded-[8px] px-1.5 text-[12.5px] font-semibold text-[#5b3df0] hover:bg-[#f7f5fd] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#5b3df0]">
          자세히 보기 ›
        </button>
      </div>
      <p className="mt-1.5 flex flex-wrap gap-x-3.5 gap-y-1 text-[12.5px] leading-snug">
        {summaryItems.map(([k, v]) => (
          <span key={k} className="max-w-full break-keep"><span className="whitespace-nowrap text-[#8b88a0]">{k}</span> <b className="font-semibold text-[#1d1b2b]">{v}</b></span>
        ))}
      </p>
      {/* 수업 진행 현황 (대표 12/2): 전체 = 수강권 등록 횟수(구매+이월), 사용 = 완료+차감, 남은 = 위 '남은 수업'과 같은 수. 진행 막대 없음 */}
      {!notStarted && s.totalLessons > 0 && (
        <div className="mt-2.5 border-t border-[#eeecf4] pt-2.5">
          <dl className="grid grid-cols-3 gap-2">
            {([['전체 수업', s.totalLessons, 'text-[#1d1b2b]'], ['사용한 수업', progress.used, 'text-[#1d1b2b]'], ['남은 수업', left.total, 'text-[#5b3df0]']] as const).map(([k, n, c]) => (
              <div key={k} className="grid gap-0.5">
                <dt className="text-[12px] text-[#8b88a0]">{k}</dt>
                <dd className={`text-[22px] font-extrabold leading-tight ${c}`}>{n}회</dd>
              </div>
            ))}
          </dl>
          <p className="mt-1.5 text-[11.5px] text-[#6b6880]">남은 정규 수업 {left.regular}회 · 보강 수업 {left.other}회</p>
        </div>
      )}
    </section>
  );
  const quick = (
    <section aria-label="빠른 신청" className="grid auto-rows-fr grid-cols-1 gap-2 sm:grid-cols-2">
      <div className={`${card} flex flex-col`}>
        <button type="button" onClick={() => setOverlay({ kind: 'cancel', lessonId: null })} className={quickTop}>
          <span className="text-[15px] font-bold text-[#1d1b2b]">수업 변경·취소</span>{quickGo}
        </button>
        <div className="flex flex-1 flex-col gap-1.5 px-4 pb-3.5 pt-2.5">
          <p className="relative flex flex-wrap items-center gap-x-1 text-[12.5px] text-[#55526a]">
            {/* 누르면 변경권 내역 (대표 11/18) */}
            <button type="button" onClick={() => setOverlay({ kind: 'credits' })}
              className="-mx-1.5 inline-flex min-h-[36px] items-center gap-1 rounded-[8px] px-1.5 text-left hover:bg-[#f7f5fd] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#5b3df0]">
              <span>남은 변경권 <b className="text-[19px] font-extrabold text-[#1d1b2b]">{s.creditsLeft}개</b> / 총 {s.creditsPerPeriod}개</span>
              <span className="text-[12px] font-semibold text-[#5b3df0]">내역 ›</span>
            </button>
            <HelpTip text="변경권은 28일마다 새로 제공돼요." />
          </p>
          {/* 겨울 특별 혜택 (H26(220) 보충 ⑧): 추가 안내 + 남은 횟수 */}
          {/* 대표 11/25: 기존 변경권 줄과 같은 모양 + 아래 작은 글씨로 사용 기간 */}
          {s.season && (
            <p className="relative -mt-1 grid text-[12.5px] text-[#55526a]">
              <span className="inline-flex min-h-[32px] flex-wrap items-center gap-x-1">
                <span>❄️ {s.season.name}&nbsp;<b className="text-[19px] font-extrabold text-[#1d1b2b]">{s.season.left}개</b>&nbsp;/ 총 {s.season.granted}개</span>
                {/* 대표 11/28: 12월이 돼야 쓸 수 있다고 오해 → 지금 바로 사용 가능 + (?) 설명 */}
                <HelpTip text={`수업 일이 ${monthDay(s.season.startsOn)}~${monthDay(s.season.endsOn)}인 수업을 변경할 때 쓸 수 있습니다. 일반 변경권보다 먼저 쓰여요.`} />
              </span>
              <span className="text-[11.5px] text-[#6b6880]">{monthDay(s.season.startsOn)}~{monthDay(s.season.endsOn)} 수업용 · 지금 바로 사용 가능</span>
            </p>
          )}
          <p className="grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5 text-[11.5px] leading-[1.45] text-[#55526a]">
            {/* 대표 11/18 시안 확정 (https://claude.ai/artifact/5eFCzRLSaMq6tKBzSTGWNE) */}
            <b className="font-bold text-[#3d3a52]">6시간 이상 남았을 때</b><span>변경권 1개 사용, 보강 가능</span>
            <b className="font-bold text-[#3d3a52]">6시간 미만 남았을 때</b><span>보강 불가<span className="whitespace-nowrap">(수업 1회 차감)</span></span>
          </p>
        </div>
      </div>
      <div className={`${card} flex flex-col`}>
        <button
          type="button"
          onClick={() => (openRights.length === 0 ? setTab('requests') : setOverlay({ kind: 'makeup', right: openRights.length === 1 ? openRights[0] : null }))}
          className={quickTop}
        >
          <span className="text-[15px] font-bold text-[#1d1b2b]">수업 날짜 고르기</span>{quickGo}
        </button>
        <div className="flex flex-1 flex-col gap-1 px-4 pb-3.5 pt-2.5">
          <p className="text-[12.5px] text-[#55526a]">날짜를 골라야 할 수업</p>
          <p className="text-[27px] font-extrabold leading-tight text-[#1d1b2b]">{openRights.length}회</p>
          <p className="text-[11.5px] text-[#6b6880]">강사 확정 대기 중 {makeupWaiting}회</p>
        </div>
      </div>
    </section>
  );

  // 강사가 다른 보강 시간을 제안한 신청 (H26(134)) — 할 일 '보강 시간 고르기'
  const choosing = s.requests.filter((r) => r.status === 'choosing');
  // 확정된 보강을 캘린더에 (확정 화면, H26(134))
  const calendarOf = (r: StudentRequest): CalendarEvent | null => {
    const l = r.confirmedAt ? s.lessons.find((x) => x.startsAt.getTime() === r.confirmedAt!.getTime() && x.state !== 'canceled') : undefined;
    if (!l || l.startsAt <= now) return null;
    return { title: '엣지영어 보강 수업', start: l.startsAt, end: new Date(l.startsAt.getTime() + l.minutes * 60000), details: meetOf(l.id) };
  };
  // 할 일: 수강생이 직접 해야 하는 것만 (휴무 안내 답 · 날짜 안 잡은 보강 POL-OP-22 · 수업 안내 동의)
  const schedulePending = history?.some((p) => p.schedulePending) ?? false;
  // 학생이 할 수 있는 것만: 강사가 보낸 시간 확인 · 아직 안 고른 회차 (운영진 확인 중만 남으면 빠짐, 정규 시간 변경 신청 중이면 빠짐)
  const ttlTodo = ttlItems.filter((it) => { const st = ttlStatus(it); return st.kind === 'proposed' || (st.open > 0 && !it.rcPending); });
  const todoItems = (
    <>
      {intro?.needed && <TodoBar n={0} text="첫 수업 전 자기소개 쓰기" onClick={() => setOverlay({ kind: 'intro' })} />}
      {schedulePending && <TodoBar n={0} text="수업 요일·시간을 카카오톡으로 알려주세요" onClick={() => window.open('https://pf.kakao.com/_blxgib/friend', '_blank', 'noopener,noreferrer')} />}
      {leaveTodo > 0 && <TodoBar n={leaveTodo} text="담당 강사님 휴무 안내" onClick={() => setOverlay({ kind: 'leave' })} />}
      {ttlCoverAsk.length > 0 && <TodoBar n={ttlCoverAsk.length} text="대체강사 수업을 확정해 주세요" sub={`${ttlCoverTutor} 강사님의 임시 근무 지역 변경`} onClick={() => setOverlay({ kind: 'ttl_cover' })} />}
      {otherRights.length > 0 && <TodoBar n={otherRights.length} text={otherRights.some((m) => m.carryIn) ? '수업 날짜 고르기' : '보강 날짜 고르기'} onClick={() => setOverlay({ kind: 'makeup', right: otherRights.length === 1 ? otherRights[0] : null })} />}
      {choosing.length > 0 && <TodoBar n={choosing.length} text="보강 시간 고르기" onClick={() => (choosing.length === 1 ? setOverlay({ kind: 'request', id: choosing[0].id }) : setTab('requests'))} />}
      {todos.length > 0 && <TodoBar n={todos.length} text={todos.length === 1 ? todos[0].label : `${todos.length}가지 확인이 필요해요`} onClick={() => setOverlay({ kind: 'consent' })} />}
      {ttlTodo.map((it) => {
        const st = ttlStatus(it);
        return st.kind === 'proposed'
          ? <TodoBar key={it.tutorId + it.city} n={st.proposed} text="선생님이 신청한 수업 시간을 확인해 주세요" sub={`${it.tutor} 강사님의 임시 근무 지역 변경`} onClick={() => setOverlay({ kind: 'ttl', tutorId: it.tutorId, review: true })} />
          : <TodoBar key={it.tutorId + it.city} n={st.open} text="수업 시간 변경이 필요해요" sub={`${it.tutor} 강사님의 임시 근무 지역 변경`} onClick={() => setOverlay({ kind: 'ttl', tutorId: it.tutorId, review: false })} />;
      })}
    </>
  );
  const todoCount = (intro?.needed ? 1 : 0) + (schedulePending ? 1 : 0) + (leaveTodo > 0 ? 1 : 0) + (ttlCoverAsk.length > 0 ? 1 : 0) + (otherRights.length > 0 ? 1 : 0) + (choosing.length > 0 ? 1 : 0) + (todos.length > 0 ? 1 : 0) + ttlTodo.length;
  // 할 일: 처리할 일이 있을 때만 (11/11 대표 최신 지시), 제목 옆 전체 숫자 없음
  const todoBars = todoCount > 0 && (
    <section aria-label="할 일" className="overflow-hidden rounded-[18px] border-2 border-[#f0a33a] bg-white">
      <h2 className="flex items-center gap-2 bg-[#fff4d6] px-4 py-2.5 text-[16px] font-bold text-[#5c3b00]">
        할 일
      </h2>
      <div className="divide-y divide-[#f3e6c4]">{todoItems}</div>
    </section>
  );

  const upcoming = lessons.filter((l) => l.state === 'scheduled' && l.startsAt.getTime() > now.getTime()).sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
  const canceledAhead = lessons.filter((l) => l.state === 'canceled' && l.startsAt.getTime() > now.getTime()).sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
  const leaveVisible = leaveRows.length > 0;
  // 휴무 처리 확정 전 수업(일정 조율 중)은 입장 링크 없음 — 휴무 강사 링크로 들어가지 않게
  // 수업 링크는 회의실 주소(meet.google.com/xxx-xxxx-xxx)일 때만 (R-05) — 홈페이지 주소는 링크로 내보내지 않음
  const meetOf = (id: string) => { const x = s.lessons.find((l) => l.id === id); return x && !x.leaveOpen ? meetRoomUrl(x.meetUrl) : null; };
  // 강사마다 수업 링크가 다름 → 앞으로 수업하는 강사별로 (대체강사 포함)
  const meetLinks = [...new Map(upcoming.map((l) => [l.tutorName, meetOf(l.id)] as const).filter(([, u]) => u)).entries()];
  // 내 정보 '담당 강사' = 정규 수업 강사 (없으면 다음 수업 강사)
  const myTutors = [...new Set(slots.map((x) => x.tutor))].join(' · ') || upcoming[0]?.tutorName || '';
  const enrollText = s.enrollmentStatus === 'active' || s.enrollmentStatus === 'confirmed' ? '수강 중' : s.enrollmentStatus === 'completed' ? '수강 종료' : s.enrollmentStatus === 'pending_payment' ? '결제 확인 중' : null;

  const zoneChange = { value: studentTz, options: tzOptions(studentTz, deviceTz), disabled: busy, onChange: (z: string) => saveTimezone({ set: z }) };
  // 로고·수강생용 표시는 없앰 — 위에 홈페이지 머리글(로고·[내 수업])이 있음 (H26(206) 보충, 11/17)
  return (
    <KstCtx.Provider value={{ admin: isAdminView, studentTz, on: adminKst, set: setAdminKst }}>
    <div className="mx-auto max-w-[1200px] text-[#1d1b2b] lg:flex lg:gap-6 lg:px-6 lg:py-8">
      <nav aria-label="메뉴" className="hidden w-[220px] shrink-0 flex-col gap-1 lg:flex">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key)}
            aria-current={tab === t.key ? 'page' : undefined}
            className={`flex min-h-[46px] items-center gap-2.5 rounded-[12px] px-3 text-left text-[15px] ${tab === t.key ? 'bg-[#efeaff] font-bold text-[#3a22b0]' : ''}`}
          >
            <Icon d={t.icon} />
            {t.label}
          </button>
        ))}
        <div className="mx-3 mt-4 border-t border-[#e6e3ef]" />
        <span className="px-3 pt-4 text-[13px] text-[#55526a]">{s.name} 님</span>
        <SideZone change={zoneChange} />
        {/* 로그아웃은 홈페이지 머리글 오른쪽 위 하나만 (11/17 대표) */}
      </nav>

      <div className="min-w-0 flex-1 pb-6 pt-3 lg:pb-0 lg:pt-0">
        {props.adminBar && <div className="grid px-4 pt-3 lg:px-0 lg:pt-0">{props.adminBar}</div>}
        <div className={`grid gap-2 px-4 pb-3 lg:px-0 lg:pb-4 lg:pt-1 ${askTz || linkNote ? '' : 'lg:hidden'}`}>
          {askTz && (
            <section aria-label="시간대 확인" className="grid gap-2.5 rounded-[14px] border border-[#d9d0ff] bg-[#f3f0ff] px-3.5 py-3">
              <p className="text-[15px] font-semibold leading-relaxed text-[#1d1b2b]">
                지금 계신 곳이 {withRo(koZoneCity(askTz))} 보여요. {koZoneCity(askTz)} 시간으로 볼까요?
              </p>
              <div className="flex flex-wrap gap-2">
                <button type="button" disabled={busy} onClick={() => saveTimezone({ set: askTz })}
                  className="min-h-[44px] rounded-[10px] bg-[#5b3df0] px-4 text-[14px] font-semibold text-white disabled:opacity-50">
                  {koZoneCity(askTz)} 시간으로 보기
                </button>
                <button type="button" disabled={busy} onClick={() => saveTimezone({ keep: askTz })}
                  className="min-h-[44px] rounded-[10px] border border-[#d9d5e8] bg-white px-4 text-[14px] font-semibold text-[#1d1b2b] disabled:opacity-50">
                  {koZoneCity(studentTz)} 시간 그대로
                </button>
              </div>
            </section>
          )}
          {/* 시간대 띠는 모든 학생·운영자 보기에서 같은 자리·같은 모양 (11/11 대표: 학생마다 화면이 달라 보이지 않게) */}
          {/* '변경'은 시간대 기억값을 못 읽어도 항상 (배지 모양이 나중에 바뀌지 않게) — 바꾸기는 그대로 저장 함수가 처리 */}
          {/* PC 는 왼쪽 메뉴 이름 아래(SideZone), 휴대폰만 여기 (12/2 대표) */}
          <div className="grid lg:hidden"><SideZone change={zoneChange} top /></div>
          {confetti && <Confetti onDone={() => setConfetti(false)} />}
          {linkNote && (
            <p role="status" className="flex items-start justify-between gap-2 rounded-[12px] border border-[#d9d0ff] bg-[#f3f0ff] px-3.5 py-2.5 text-[14px] font-semibold leading-relaxed text-[#3a22b0]">
              <span>{linkNote}</span>
              <button type="button" aria-label="안내 닫기" onClick={() => setLinkNote(null)} className="-my-1 h-8 w-8 shrink-0 text-[16px] text-[#55526a]">✕</button>
            </p>
          )}
        </div>

        {preview && (
          <div className="mx-4 mb-3 grid gap-2 rounded-[12px] bg-[#fff8d6] px-3 py-2.5 text-[12.5px] text-[#5c4a00] lg:mx-0">
            <p>가상 데이터 미리보기예요. 눌러도 실제로 저장·발송되지 않아요.</p>
            <div className="flex flex-wrap gap-1.5">
              <PreviewChip on={consents.length > 0} onClick={() => setConsents(consents.length ? [] : (extras?.pendingConsents ?? []))}>
                할 일 {consents.length ? '있음' : '없음'}
              </PreviewChip>
              {(['not_requested', 'requested', 'payment_confirmed'] as const).map((r) => (
                <PreviewChip key={r} on={renewal === r} onClick={() => setRenewal(r)}>
                  재등록 {r === 'not_requested' ? '미신청' : r === 'requested' ? '신청함' : '결제 확인'}
                </PreviewChip>
              ))}
            </div>
          </div>
        )}


        {/* 홈 (11/11 대표 최신 시안, 모든 학생 같은 순서): (시간대·누적 학습 시간은 위) → 재등록 안내 → 할 일 → 다음 수업 → 수업 변경·취소/보강 신청 → 공지.
            수강·결제·적립금은 '내 정보'에만 */}
        {tab === 'home' && (
          <div className="grid grid-cols-1 gap-3.5 px-4 lg:max-w-[760px] lg:px-0">
            {info && <LearnedBand minutes={info.learnedMin} onRecord={() => setOverlay({ kind: 'learned' })} />}
            <NoticeBar notices={notices} onAll={() => setOverlay({ kind: 'notices' })} />
            {renewalCard}
            {todoBars}
            {nextCard}
            {summary}
            {quick}
            {slots.length > 0 && !notStarted && (
              <section aria-label="정규 시간·강사 변경" className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <button type="button" onClick={() => setOverlay({ kind: 'regular' })} className={`${card} flex min-h-[52px] items-center justify-between px-4 text-left text-[14px]`}>
                  <span className="font-semibold">정규 시간 변경</span>
                  {changeReqs.regular.some((r) => r.status === 'pending')
                    ? <span className="text-[12.5px] font-semibold text-[#5b3df0]">변경 신청 확인 중 ›</span>
                    : <span className="text-[#8b88a0]">›</span>}
                </button>
                <button type="button" onClick={() => setOverlay({ kind: 'tutor_change' })} className={`${card} flex min-h-[52px] items-center justify-between px-4 text-left text-[14px]`}>
                  <span className="font-semibold">강사 변경 상담</span>
                  {changeReqs.tutor.some((t) => t.status === 'open')
                    ? <span className="text-[12.5px] font-semibold text-[#55526a]">요청함 ›</span>
                    : <span className="text-[#8b88a0]">›</span>}
                </button>
              </section>
            )}
            {leaveVisible && leaveTodo === 0 && (
              <button type="button" onClick={() => setOverlay({ kind: 'leave' })} className={`${card} flex min-h-[52px] items-center justify-between px-4 text-left text-[14px]`}>
                <span className="font-semibold">담당 강사님 휴무 안내</span>
                <span className="text-[#8b88a0]">›</span>
              </button>
            )}
          </div>
        )}

        {tab === 'schedule' && (
          <TabPage title="일정">
            {(() => {
              const past = lessons.filter((l) => l.startsAt.getTime() <= now.getTime()).sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
              if (past.length === 0) return null;
              const row = (l: (typeof past)[number]) => (
                <div key={l.id} className="flex justify-between border-b border-[#eeecf4] px-1 py-2.5 text-[14px]">
                  <span>{whenText(l.startsAt)}</span>
                  <span className="text-[#6b6880]">{l.state === 'done' ? (s.lessons.find((x) => x.id === l.id)?.tutorNoShow ? '강사 사정으로 취소' : s.lessons.find((x) => x.id === l.id)?.studentNoShow ? '결석' : '완료') : l.state === 'canceled' ? '취소' : l.startsAt.getTime() + l.minutes * 60_000 > now.getTime() ? '진행 중' : '기록 전'}</span>
                </div>
              );
              const byMonth = new Map<string, typeof past>();
              for (const l of past) {
                const k = new Intl.DateTimeFormat('en-CA', { timeZone: VIEW_TZ, year: 'numeric', month: '2-digit' }).format(l.startsAt);
                byMonth.set(k, [...(byMonth.get(k) ?? []), l]);
              }
              const months = [...byMonth.entries()];
              const years = new Set(months.map(([k]) => k.slice(0, 4)));
              return (
                <details className="rounded-[14px] border border-[#e6e3ef] bg-white px-4">
                  <summary className="min-h-[44px] cursor-pointer py-3 text-[14px] font-bold text-[#55526a]">지난 수업</summary>
                  <div className="pb-2">
                    {months.length > 1
                      ? months.map(([k, rows]) => (
                          <details key={k} className="border-t border-[#eeecf4]">
                            <summary className="min-h-[44px] cursor-pointer py-3 text-[14px] font-semibold text-[#55526a]">{years.size > 1 ? `${k.slice(0, 4)}년 ` : ''}{Number(k.slice(5))}월</summary>
                            {rows.map(row)}
                          </details>
                        ))
                      : past.map(row)}
                  </div>
                </details>
              );
            })()}
            {[...upcoming.map((l) => ({ at: l.startsAt, l, p: null, q: null })), ...(s.leavePending ?? []).map((p) => ({ at: p.startsAt, l: null, p, q: null })),
              ...(s.pendingTimes ?? []).map((q) => ({ at: q.startsAt, l: null, p: null, q }))]
              .sort((a, b) => a.at.getTime() - b.at.getTime())
              .map(({ l, p, q }) => q ? (
              // 시간 협의 필요 회차 (20261122100000): 수업 아님 — 입장·변경 버튼 없음, 날짜는 기존 일정 기준
              <div key={`pending-${q.seq}`} className={`${card} p-4`}>
                <p className="text-[15px] font-semibold">{whenText(q.startsAt)} <span className="text-[12.5px] font-normal text-[#6b6880]">(기존 일정 기준)</span></p>
                <p className="text-[12.5px] text-[#6b6880]">{q.minutes}분</p>
                <p className="mt-1 text-[13px] font-bold text-[#b3261e]">⚠️ 강사님 근무 시간 변경으로 시간 협의 중</p>
              </div>
            ) : p ? (
              // 휴무 처리 중인데 수업 줄이 아직 없는 수업 (3700, 대표 11/2: 휴무 안내에는 보이는데 일정에 없음)
              <div key={p.id} className={`${card} p-4`}>
                <p className="text-[15px] font-semibold">{whenText(p.startsAt)}</p>
                <p className="text-[12.5px] text-[#6b6880]">{Math.round((p.endsAt.getTime() - p.startsAt.getTime()) / 60000)}분</p>
                <p className="mt-1 text-[13px] font-bold text-[#b3261e]">⚠️ 강사님 휴무로 일정 조율 중</p>
              </div>
            ) : l && (
              <div key={l.id} className={`${card} flex items-center justify-between gap-3 p-4`}>
                <div className="min-w-0">
                  <p className="text-[15px] font-semibold">{whenText(l.startsAt)}</p>
                  <p className="text-[12.5px] text-[#6b6880]">
                    {l.minutes}분{s.lessons.find((x) => x.id === l.id)?.leaveOpen ? '' : ` · ${l.tutorName}`} · {s.lessons.find((x) => x.id === l.id)?.substitute
                      ? <span className="font-bold text-[#b3261e]">대체강사 수업</span> : typeKo(l.type, l.kind)}
                  </p>
                  {s.lessons.find((x) => x.id === l.id)?.leaveOpen && (s.lessons.find((x) => x.id === l.id)?.ttlCover
                    ? <p className="mt-1 text-[13px] font-bold text-[#1d1b2b]">🕒 대체강사 배정 중</p>
                    : <p className="mt-1 text-[13px] font-bold text-[#b3261e]">⚠️ 강사님 휴무로 일정 조율 중</p>
                  )}
                  {/* 정규 시간이 아닌, 따로 잡은 수업(보강·무료 보상수업·이월)은 모두 캘린더 추가 (대표 11/13) */}
                  {(() => {
                    const t = asClassType(l.type, l.kind);
                    if (t !== 'makeup' && t !== 'compensation' && t !== 'carry_in' && t !== 'carry_out' && !isSpecialType(t)) return null;
                    const name = t === 'makeup' ? '보강 수업' : t === 'compensation' ? '보상수업' : isSpecialType(t) ? typeKo(t) : '이월 수업';
                    return <AddToCalendar ev={{ title: `엣지영어 ${name}`, start: l.startsAt, end: new Date(l.startsAt.getTime() + l.minutes * 60000), details: meetOf(l.id) }} google="구글 캘린더에 추가" file="애플·삼성 캘린더에 추가" />;
                  })()}
                </div>
                {l.special === 'demo' ? null : (
                  <button type="button" onClick={() => setOverlay(l.special ? { kind: 'special_cancel', lessonId: l.id } : { kind: 'cancel', lessonId: l.id })} className="min-h-[44px] rounded-[12px] border border-[#d9d5e8] px-3 text-[14px] font-semibold">
                    변경·취소
                  </button>
                )}
              </div>
            ))}
            {/* 앞으로의 취소 수업은 '지난 수업'과 따로 (대표 10/30) */}
            {canceledAhead.length > 0 && <h2 className="pt-2 text-[14px] font-bold text-[#55526a]">취소된 수업</h2>}
            {canceledAhead.map((l) => (
              <div key={l.id} className="flex justify-between border-b border-[#eeecf4] px-1 py-2.5 text-[14px]">
                <span>{whenText(l.startsAt)}</span>
                <span className="text-[#6b6880]">취소</span>
              </div>
            ))}
          </TabPage>
        )}

        {tab === 'requests' && (
          <TabPage title="처리 내역">
            <ChangeRequestRows data={changeReqs} tz={VIEW_TZ} onOpenRegular={() => setOverlay({ kind: 'regular' })} />
            {/* 정규 시간 변경·강사 변경 상담 줄이 있으면 '아직 처리 내역이 없어요' 를 띄우지 않음 */}
            {((s.processingHistory ?? []).length > 0 || s.processingHistoryError || (changeReqs.regular.length + changeReqs.tutor.length) === 0) && <ProcessingHistory events={s.processingHistory ?? []} credits={s.creditHistory ?? []} error={s.processingHistoryError} timezone={VIEW_TZ}
              prefs={prefs} loadPrefs={actions.prefs} savePref={savePref} />}
          </TabPage>
        )}

        {tab === 'materials' && (
          <TabPage title="학습자료">
            {!textbook && <p className={`${card} px-4 py-5 text-center text-[14px] text-[#6b6880]`}>아직 정해진 교재가 없어요.</p>}
            {textbook && (
              <section className={`${card} grid gap-3 p-4`}>
                <p className="text-[13px] font-bold text-[#5b3df0]">지금 수업 교재</p>
                <p className="text-[17px] font-bold">{textbook.title}</p>
                <p className="text-[13px] text-[#55526a]">
                  {[book ? `${book.category} · ${book.level.join('·')}` : '', textbook.lastUnit ? `지난 수업 Unit ${textbook.lastUnit}` : ''].filter(Boolean).join(' · ')}
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {book?.pdf && (
                    <a href={book.pdf} target="_blank" rel="noreferrer" className="flex min-h-[46px] items-center justify-center rounded-[12px] bg-[#5b3df0] text-[14px] font-bold text-white">
                      미리보기 열기
                    </a>
                  )}
                  {book?.buyLink && (
                    <a href={book.buyLink} target="_blank" rel="noreferrer" className="flex min-h-[46px] items-center justify-center rounded-[12px] border border-[#d9d5e8] text-[14px] font-semibold">
                      교재 구매
                    </a>
                  )}
                </div>
              </section>
            )}
            <Link href="/books" className={`${card} flex min-h-[52px] items-center justify-between px-4 text-[15px] font-semibold`}>
              전체 교재 둘러보기 (홈페이지 교재 소개) <span className="text-[#8b88a0]">›</span>
            </Link>
          </TabPage>
        )}

        {/* 내 정보 (11/11 대표 시안 + H26(95) 누락 금지: 알림 메일 켬/끔 · 담당 강사·수업 링크 · 적립금 내역) */}
        {tab === 'me' && (
          <div className="grid gap-3 px-4 lg:px-0">
            <div>
              <h1 className="text-[22px] font-bold">내 정보</h1>
              <p className="mt-0.5 text-[13px] text-[#6b6880]">수강 정보와 강사님이 작성한 학습 정보</p>
            </div>
            <div className="grid gap-3 lg:grid-cols-2 lg:items-start">
              <div className="grid content-start gap-3">
                <section className={`${card} px-4 pb-1.5 pt-4`}>
                  <div className="flex items-center gap-2.5 pb-2">
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[#efecfd] text-[16px] font-extrabold text-[#5034b8]">{s.name.slice(0, 1)}</span>
                    <span className="min-w-0">
                      <span className="block text-[17px] font-extrabold">{s.name}님</span>
                      {myTutors && <span className="block text-[13px] text-[#69667c]">담당 강사 · {myTutors}</span>}
                    </span>
                    {enrollText && <span className="ml-auto shrink-0 rounded-full bg-[#e5f5ed] px-2.5 py-1 text-[12px] font-bold text-[#176c45]">{enrollText}</span>}
                  </div>
                  {tzState && (
                    <div className="flex min-h-[52px] items-center justify-between gap-3 border-t border-[#eeecf4] text-[14px]">
                      <span className="text-[#55526a]">시간대</span>
                      <label className="relative inline-flex items-center gap-2 font-semibold">
                        {tzLabel(studentTz)}
                        <span className="rounded-[8px] border border-[#d7d1ef] bg-white px-2 py-1 text-[12px] font-extrabold text-[#4b30b5]">변경 ›</span>
                        <select aria-label="시간대 변경" value={studentTz} disabled={busy}
                          onChange={(e) => e.target.value !== studentTz && saveTimezone({ set: e.target.value })}
                          className="absolute inset-0 h-full w-full cursor-pointer opacity-0">
                          {tzOptions(studentTz, deviceTz).map((z) => <option key={z} value={z}>{tzLabel(z)}</option>)}
                        </select>
                      </label>
                    </div>
                  )}
                  {meetLinks.map(([name, url]) => (
                    <a key={name} href={url!} target="_blank" rel="noreferrer" className="flex min-h-[52px] items-center justify-between gap-3 border-t border-[#eeecf4] text-[14px]">
                      <span className="text-[#55526a]">수업 링크{meetLinks.length > 1 ? ` · ${name} 강사님` : ''}</span>
                      <span className="font-semibold text-[#4b2fd6]">Google Meet ›</span>
                    </a>
                  ))}
                </section>
                {info && (
                  <section className={`${card} grid p-4`}>
                    <h2 className="mb-1 text-[15px] font-bold">나의 학습 정보 <span className="text-[12px] font-normal text-[#69667c]">· 강사님 작성</span></h2>
                    <InfoBlock label="영어 레벨">{info.level ? <span className="text-[17px] font-extrabold">{info.level}</span> : <NotYet />}</InfoBlock>
                    <InfoBlock label="학습 목표">{info.goal ?? <NotYet />}</InfoBlock>
                    <InfoBlock label="수업 방식 · 교재">{info.style ?? <NotYet />}</InfoBlock>
                    {!info.noteUrl && !info.subNotes.length && <InfoBlock label="수업 노트"><NotYet /></InfoBlock>}
                    {(info.noteUrl || info.subNotes.length > 0) && (
                      <InfoBlock label="수업 노트">
                        {info.noteUrl && (
                          <>
                            매 수업 내용이 이 노트에 계속 쌓여요.
                            <a href={info.noteUrl} target="_blank" rel="noreferrer" className="mt-2.5 flex min-h-[46px] items-center justify-center rounded-[10px] bg-[#5b3df0] text-[14px] font-extrabold text-white">
                              수업 노트 열기 ↗
                            </a>
                          </>
                        )}
                        {info.subNotes.length > 0 && (
                          <>
                            <button type="button" onClick={() => setOtherNotesOpen((x) => !x)} aria-expanded={otherNotesOpen}
                              className="mt-2.5 flex min-h-[46px] w-full items-center justify-center rounded-[10px] bg-[#5b3df0] text-[14px] font-extrabold text-white">
                              이전·대체 수업 노트 열기 {otherNotesOpen ? '▴' : '▾'}
                            </button>
                            {otherNotesOpen && (
                              <ul className="mt-2 overflow-hidden rounded-[10px] border border-[#e6e3ef]">
                                {info.subNotes.map((n) => (
                                  <li key={n.url} className="border-b border-[#e6e3ef] last:border-b-0">
                                    <a href={n.url} target="_blank" rel="noreferrer" className="flex min-h-[44px] items-center justify-between px-3 text-[14px] font-bold text-[#5b3df0]">
                                      <span>{n.tutor ? `${n.tutor}_${s.name}` : s.name}</span><span aria-hidden>↗</span>
                                    </a>
                                  </li>
                                ))}
                              </ul>
                            )}
                          </>
                        )}
                      </InfoBlock>
                    )}
                  </section>
                )}
                {intro?.submittedAt && (
                  <section className={`${card} grid p-4`}>
                    <div className="mb-1 flex items-center justify-between gap-2">
                      <h2 className="text-[15px] font-bold">내 자기소개</h2>
                      <button type="button" onClick={() => setOverlay({ kind: 'intro' })} className="min-h-[38px] rounded-[10px] border border-[#d7d1ef] bg-white px-3 text-[13px] font-extrabold text-[#4b30b5]">수정</button>
                    </div>
                    <InfoBlock label="직업">{intro.ko.job}</InfoBlock>
                    <InfoBlock label="취미">{intro.ko.hobbies}</InfoBlock>
                    <InfoBlock label="관심사">{intro.ko.interests}</InfoBlock>
                    <InfoBlock label="개선하고 싶은 부분">{intro.ko.improve}</InfoBlock>
                    <InfoBlock label="바라는 점·분위기">{intro.ko.hopes}</InfoBlock>
                    <InfoBlock label="교정 방식">{INTRO_CORRECTION.find(([k]) => k === intro.correctionStyle)?.[1]}{intro.ko.correction_note && <span className="block text-[13px] text-[#55526a]">{intro.ko.correction_note}</span>}</InfoBlock>
                    <InfoBlock label="수업 스타일">{INTRO_STYLE.find(([k]) => k === intro.classStyle)?.[1]}{intro.ko.class_style_note && <span className="block text-[13px] text-[#55526a]">{intro.ko.class_style_note}</span>}</InfoBlock>
                  </section>
                )}
                {levelTest && (
                  <section className={`${card} grid p-4`}>
                    <h2 className="mb-1 text-[15px] font-bold">내 레벨테스트 결과</h2>
                    <InfoBlock label="레벨">
                      <span className="text-[17px] font-extrabold">{levelTest.level}</span> <span className="text-[13px] text-[#69667c]">{levelTest.score} / 20 · {new Date(levelTest.takenAt).toLocaleDateString('en-US', { month: 'numeric', day: 'numeric', timeZone: studentTz })}</span>
                      <a href={isAdminView ? `/level-test?student=${encodeURIComponent(s.studentId)}` : '/level-test'} className="mt-2.5 flex min-h-[46px] items-center justify-center rounded-[10px] bg-[#5b3df0] text-[14px] font-extrabold text-white">
                        결과·틀린 문제 복습 보기
                      </a>
                    </InfoBlock>
                  </section>
                )}
              </div>
              <div className="grid content-start gap-3">
                {reminders && (
                  <section className={`${card} grid px-4 pb-3 pt-4`}>
                    <h2 className="mb-1 text-[15px] font-bold">이메일 알림 설정</h2>
                    {!reminders.hasEmail && <p className="text-[13px] font-semibold text-[#c0392b]">등록된 이메일이 없어 메일을 받을 수 없어요.</p>}
                    <Switch label="정규 수업" sub="일반 수업 리마인더" on={reminders.regular} disabled={busy} onChange={(v) => saveReminder({ regular: v })} />
                    <Switch label="보강 수업" sub="보강 수업 리마인더" on={reminders.makeup} disabled={busy} onChange={(v) => saveReminder({ makeup: v })} />
                    <div className="mt-1.5 grid gap-1 rounded-[9px] bg-[#f7f6fa] px-3 py-2.5 text-[12.5px] leading-snug">
                      <p className="text-[#3d3a52]">수업 알림은 수업 24시간 전과 2시간 전에 이메일로 발송돼요.</p>
                      <p className="text-[#69667c]">수업 취소·확정·시간 변경 등 필수 일정 안내는 알림 설정과 관계없이 발송됩니다.</p>
                    </div>
                  </section>
                )}
                <section id="my-pass" className={`${card} scroll-mt-4 px-4 pb-1.5 pt-4`}>
                  <h2 className="mb-1 text-[15px] font-bold">내 수강권</h2>
                  <LinkRow label="현재 코스" value={s.product} />
                  {slotText && (
                    <div className="flex min-h-[52px] w-full items-center justify-between gap-3 border-t border-[#eeecf4] py-2 text-[14px]">
                      <span className="shrink-0 text-[#55526a]">수업 시간</span>
                      <span className="grid min-w-0 gap-0.5 text-right">
                        {slotText.map((g) => (
                          <span key={g.when + g.tutor} className="grid">
                            <span className="font-semibold">{g.when}</span>
                            <span className="text-[13px] text-[#55526a]">{g.tutor}</span>
                          </span>
                        ))}
                      </span>
                    </div>
                  )}
                  <LinkRow label="남은 정규 수업" value={notStarted ? (s.paid ? '수업 일정 준비 중' : '결제 확인 후 시작') : `${left.regular}회`} />
                  <LinkRow label="변경권" value={`${s.creditsLeft}개`} onClick={() => setOverlay({ kind: 'credits' })} />
                  {endDate && <LinkRow label="종료일" value={endDay(endDate)} />}
                  {nextP && <LinkRow label="다음 수강권" value={`${fmtDate(nextP.periodStart)}~${fmtDate(nextP.periodEnd)}`} />}
                  <LinkRow label="수강권 / 결제 내역" value="" onClick={() => setOverlay({ kind: 'payments' })} />
                </section>
                <section className={`${card} px-4 pb-1.5 pt-4`}>
                  <h2 className="mb-1 text-[15px] font-bold">적립금 · 보강권</h2>
                  <LinkRow label="적립금 내역" value={won(points.balance)} valueClass="font-bold" onClick={() => setOverlay({ kind: 'points' })} />
                  <LinkRow label="보강권 확인" value={`${openRights.length}개`} onClick={() => setOverlay({ kind: 'rights' })} />
                </section>
              </div>
            </div>
          </div>
        )}
      </div>

      <nav aria-label="아래 메뉴" className="fixed inset-x-0 bottom-0 z-10 grid grid-cols-5 border-t border-[#e6e3ef] bg-white pb-3 pt-1.5 lg:hidden">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key)}
            aria-current={tab === t.key ? 'page' : undefined}
            className={`flex min-h-[48px] flex-col items-center justify-center gap-0.5 text-[11px] ${tab === t.key ? 'font-bold text-[#5b3df0]' : 'text-[#55526a]'}`}
          >
            <Icon d={t.icon} />
            {t.label}
          </button>
        ))}
      </nav>

      {overlay?.kind === 'ttl' && (() => {
        const it = ttlItems.find((x) => x.tutorId === overlay.tutorId);
        if (!it) return null;
        const v: TtlView = {
          en: false, who: `${it.tutor} 선생님`, badge: `모든 날짜·시간은 ${zoneCity()} 기준`,
          when: whenText,
          date: (t) => { const k = kst(t); return `${k.md}(${k.wd})`; },
          day: (t) => { const k = kst(t); return { key: '일월화수목금토'.indexOf(k.wd), name: k.wd }; },
          slot: (t) => ({ main: kst(t).time }),
        };
        const done = () => { refreshTtl(); void actions.reload().then(setView, () => {}); };
        return overlay.review
          ? <TtlReviewSheet item={it} actions={actions.ttl} v={v} onClose={() => setOverlay(null)} onDone={done} onPick={() => setOverlay({ kind: 'ttl', tutorId: it.tutorId, review: false })} />
          : <TtlPickSheet item={it} actions={actions.ttl} v={v} onClose={() => setOverlay(null)} onDone={done} />;
      })()}
      {overlay && overlay.kind !== 'ttl' && (
        <Sheet onClose={() => setOverlay(null)} wide={overlay.kind === 'makeup' || overlay.kind === 'renew'}>
          {overlay.kind === 'late' && (() => {
            const l = s.lessons.find((x) => x.id === overlay.lessonId);
            if (!l) return null;
            return (
              <NextLesson
                lesson={l}
                now={now}
                meetUrl={l.leaveOpen ? null : meetRoomUrl(l.meetUrl)}
                noteUrl={info?.noteUrl ?? null}
                substitute={l.substitute}
                leaveOpen={!!l.leaveOpen}
                ttlCover={!!l.ttlCover}
                lateSent={(s.lateNotices ?? []).some((n) => n.lessonId === l.id)}
                tutorLate={(liveTutorLate ?? s.tutorLateNotices ?? []).find((n) => n.lessonId === l.id) ?? null}
                onLate={async (minutes, reason) => { await run(() => actions.lateNotice(l.id, minutes, reason), '강사님께 알렸어요.'); }}
                lateAutoOpen
                noLabel
              />
            );
          })()}
          {overlay.kind === 'request' && s.requests.find((r) => r.id === overlay.id) && <RequestDetail r={s.requests.find((r) => r.id === overlay.id)!} busy={busy} calendar={calendarOf(s.requests.find((r) => r.id === overlay.id)!)}
            onWithdraw={async (id) => { await run(() => actions.withdrawMakeup(id), '신청을 취소했어요.'); }}
            onPick={pickSuggestion} onDecline={async (id) => { await run(() => actions.declineSuggestion(id), '운영진에게 다른 일정을 요청했어요.'); }} />}
          {overlay.kind === 'payments' && <Payments payments={history ?? []} todayKst={formatInZone(now, 'Asia/Seoul').date as KstDate} />}
          {overlay.kind === 'notices' && <NoticeList notices={notices} onOpen={openNotice} />}
          {overlay.kind === 'notice' && notices.find((n) => n.id === overlay.id) && <NoticeDetail n={notices.find((n) => n.id === overlay.id)!} />}
          {overlay.kind === 'points' && <Points history={points} />}
          {overlay.kind === 'credits' && <Credits s={s} onAll={() => { setOverlay(null); setTab('requests'); }} />}
          {overlay.kind === 'regular' && (
            <RegularChangeSheet tz={VIEW_TZ} load={actions.regularOptions} busy={busy}
              pending={changeReqs.regular.find((r) => r.status === 'pending') ?? null}
              onSubmit={async (items, reason, start) => { const v = await run(() => actions.regularRequest(items, reason, start), ''); await reloadChangeReqs(); return !!v; }}
              onWithdraw={async (id) => { const v = await run(() => actions.regularWithdraw(id), ''); await reloadChangeReqs(); return !!v; }} />
          )}
          {overlay.kind === 'learned' && info && <LearnedRecord minutes={info.learnedMin} />}
          {overlay.kind === 'renew' && rInfo && (
            <RenewalApply info={rInfo} actions={actions.renewal} onChanged={setRInfo}
              slotsText={slotText ? slotText.map((x) => x.short).join(', ') : null}
              tutors={[...new Set(slots.map((x) => x.tutor))].join(' · ')}
              dateText={(d) => { const k = kst(d); const [m, day] = k.md.split('/'); return `${m}월 ${day}일(${k.wd})`; }}
              kstDayText={(d) => `${fmtDate(d as KstDate)}(${wdOf(d)})`} />
          )}
          {overlay.kind === 'tutor_change' && (
            <TutorChangeSheet busy={busy} open={changeReqs.tutor.find((t) => t.status === 'open') ?? null}
              onSubmit={async (reasons, note) => { const v = await run(() => actions.tutorChangeRequest(reasons, note), ''); await reloadChangeReqs(); return !!v; }} />
          )}
          {overlay.kind === 'rights' && <div className="grid gap-3">
            <h2 className="text-[18px] font-bold">보강권 확인</h2>
            {openRights.length === 0 && <p className="text-[14px] text-[#6b6880]">신청 가능한 보강이 없어요.</p>}
            {openRights.map((m) => <button key={`${m.lessonId}${m.itemId}${m.compId}`} type="button" onClick={() => setOverlay({ kind: 'makeup', right: m })}
              className={`${card} min-h-[64px] p-4 text-left`}>
              <span className="block text-[14px] font-bold">{rightTitle(m)}</span>
              <span className="mt-1 block text-[13px] text-[#6b6880]">보강 강사: <strong>{makeupTutorText(m)}</strong></span>
              {rightDate(m, needsTime(m, openRights)) && <span className="mt-1 block text-[13px] text-[#6b6880]">{rightDate(m, needsTime(m, openRights))}</span>}
              <span className="mt-1 block text-[13px] text-[#6b6880]">{rightReason(m)}</span>
              <span className="mt-2 block text-[14px] font-semibold text-[#5b3df0]">날짜 고르기 ›</span>
            </button>)}
          </div>}

          {overlay.kind === 'intro' && intro && (
            <IntroSheet intro={intro} onSave={async (v) => { await actions.saveIntro(v); setIntro(await actions.intro()); setOverlay(null); }} />
          )}
          {overlay.kind === 'consent' && (
            <div className="grid gap-3">
              <h2 className="text-[18px] font-bold">새 수업 안내 확인</h2>
              <p className="text-[14px] leading-relaxed text-[#55526a]">수업 안내 확인·동의 화면은 시안(previews/consent-drafts) 확정 후 이 자리에 연결해요.</p>
              <button
                type="button"
                onClick={() => {
                  setConsents([]);
                  setOverlay(null);
                  say('동의했어요.');
                }}
                className="min-h-[50px] rounded-[14px] bg-[#5b3df0] text-[16px] font-bold text-white"
              >
                (미리보기) 동의 완료로 표시
              </button>
            </div>
          )}
          {overlay.kind === 'special_cancel' && (() => {
            const l = s.lessons.find((x) => x.id === overlay.lessonId);
            if (!l || l.state !== 'scheduled') return null;
            const early = l.startsAt.getTime() - now.getTime() >= 6 * 3_600_000;
            const useCredit = early && (l.specialCreditLeft ?? 0) > 0;
            return (
              <div className="flex flex-col gap-3">
                <h2 className="text-[18px] font-bold">이 수업을 취소할까요?</h2>
                <p className="text-[15px] font-semibold">{whenText(l.startsAt)} · {typeKo(l.type, l.kind)}</p>
                <p className="text-[14px]">{useCredit ? '홍보용 수업 변경권 1회를 써요.' : !early ? '수업 시작 6시간 이내라 수업 1회가 차감돼요.' : '남은 홍보용 수업 변경권이 없어 수업 1회가 차감돼요.'}</p>
                <button type="button" disabled={busy} onClick={() => void confirmSpecialCancel(l)}
                  className="min-h-[50px] rounded-[14px] bg-[#5b3df0] text-[16px] font-bold text-white disabled:opacity-50">취소하기</button>
                <button type="button" onClick={() => setOverlay(null)} className="min-h-[46px] rounded-[14px] border border-[#d9d5e8] text-[15px] font-semibold">돌아가기</button>
              </div>
            );
          })()}
          {overlay.kind === 'cancel' && (
            <CancelSheet
              key={overlay.lessonId ?? 'pick'}
              lessons={upcoming.filter((l) => !l.special)}
              lessonId={overlay.lessonId}
              onPick={(id) => setOverlay({ kind: 'cancel', lessonId: id })}
              now={now}
              creditsLeft={s.creditsLeft}
              creditPeriods={s.creditPeriods}
              initialMany={retry?.ids}
              notice={retry?.notice ?? null}
              finalEndDate={s.finalEndDate}
              makeupUntil={s.finalEndDate}
              holidays={holidays}
              season={s.season ?? null}
              regularLeft={regularLessonsLeft(lessons, now)}
              totalLeft={left.total}
              busy={busy}
              onConfirm={confirmCancel}
              onConfirmMany={confirmCancelMany}
              onClose={() => { setRetry(null); setOverlay(null); }}
            />
          )}
          {overlay.kind === 'leave' && (
            <LeaveSheet
              rows={leaveRows}
              endDate={endDate}
              rights={s.makeupRights}
              requests={s.requests}
              busy={busy}
              onProfile={(name) => setOverlay({ kind: 'profile', name, back: 'leave' })}
              onAnswer={answerLeave}
              onMakeup={(right) => setOverlay({ kind: 'makeup', right })}
            />
          )}
          {overlay.kind === 'ttl_cover' && (
            <TtlCoverSheet rows={ttlCoverAsk} tutor={ttlCoverTutor} busy={busy} onProfile={(name) => setOverlay({ kind: 'profile', name, back: 'ttl_cover' })} onAnswer={answerTtlCover} />
          )}
          {overlay.kind === 'profile' && <Profile name={overlay.name} onBack={() => setOverlay({ kind: overlay.back ?? 'leave' })} />}
          {overlay.kind === 'makeup' &&
            (overlay.right ? (
              <MakeupPicker
                key={`${overlay.right.lessonId}${overlay.right.itemId}${overlay.right.compId}`}
                right={s.makeupRights.find((m) => sameRight(m, overlay.right!)) ?? null}
                canceled={overlay.canceled ?? false}
                endDate={endDate}
                load={actions.makeupOptions}
                busy={busy}
                tz={VIEW_TZ}
                noTime={overlay.right.lessonId && noTime.has(overlay.right.lessonId) ? { requestedAt: noTime.get(overlay.right.lessonId) ?? null } : null}
                onNoTime={async (lessonId) => { await run(() => actions.noTimeRequest(lessonId), '요청했어요.'); }}
                onLater={() => setOverlay(null)}
                onSubmit={async (right, slots) => {
                  const v = await run(() => actions.requestMakeup(right, slots), '요청했어요. 강사님 확인 후 최종 확정돼요.');
                  if (v) setOverlay(null);
                }}
              />
            ) : (
              <div className="grid gap-3">
                <div>
                  <h2 className="text-[18px] font-bold">수업 날짜 고르기</h2>
                </div>
                {openRights.map((m) => (
                  <RightCard key={`${m.lessonId}${m.itemId}${m.compId}`} right={m} withTime={needsTime(m, openRights)} endDate={endDate} onPick={() => setOverlay({ kind: 'makeup', right: m })} />
                ))}
              </div>
            ))}
        </Sheet>
      )}

      {stale && (
        <div role="alert" className="fixed inset-x-4 top-4 z-30 mx-auto max-w-md rounded-[12px] border border-[#f3c2bb] bg-[#fff1ef] px-4 py-3 shadow-lg lg:bottom-24 lg:top-auto">
          <p className="text-[13.5px] text-[#7a1d12]">{stale}</p>
          <button type="button" disabled={busy} onClick={async () => { setBusy(true); try { setView(await actions.reload()); setStale(null); say('다시 읽었어요.'); } catch { setToast('아직 읽지 못했어요. 잠시 뒤 다시 눌러 주세요.'); } finally { setBusy(false); } }}
            className="mt-1.5 min-h-[40px] rounded-[10px] bg-[#b3261e] px-3 text-[13.5px] font-bold text-white disabled:opacity-40">다시 읽기</button>
        </div>
      )}
      {toast && (
        <div role="status" className="fixed inset-x-4 top-4 z-30 mx-auto max-w-md lg:bottom-6 lg:top-auto rounded-[12px] bg-[#1d1b2b] px-4 py-3 shadow-lg">
          <p className="text-[13.5px] text-white">{toast}</p>
          <button type="button" onClick={() => setToast(null)} className="mt-1 text-[12.5px] font-semibold text-[#c9bcff] underline">
            닫기
          </button>
        </div>
      )}
    </div>
    </KstCtx.Provider>
  );
}

/** 보강할 수업 카드: 제목 · 원래 수업 날짜 · 사유 · 신청 기한 · [날짜 고르기] (2026-11-07 시안, 11/12 문구 확정) */
function RightCard({ right, withTime, endDate, onPick }: { right: MakeupRight; withTime: boolean; endDate: KstDate | null; onPick: () => void }) {
  const until = rightUntil(right, endDate);
  const comp = !!right.compId;
  return (
    <div className={`${card} grid gap-1 px-4 pb-3 pt-3.5 ${comp ? 'border-[#d9d0ff] bg-[#f8f6ff]' : ''}`}>
      <div className="flex items-start justify-between gap-2">
        <p className="text-[16px] font-bold">{rightTitle(right)}</p>
        {comp && <Icon d="M20 12v10H4V12M2 7h20v5H2zM12 22V7M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7zM12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z" className="mt-0.5 h-5 w-5 shrink-0 text-[#5b3df0]" />}
      </div>
      <p className="text-[13.5px] text-[#55526a]">보강 강사: <strong>{makeupTutorText(right)}</strong></p>
      {rightDate(right, withTime) && <p className="text-[13.5px] text-[#55526a]">{rightDate(right, withTime)}</p>}
      <p className="text-[13.5px] text-[#55526a]">{rightReason(right)}</p>
      {until && <p className="text-[13.5px] text-[#55526a]">{until}</p>}
      <button type="button" onClick={onPick} className="mt-1.5 min-h-[44px] rounded-[12px] bg-[#1d1b2b] text-[14.5px] font-bold text-white">
        날짜 고르기
      </button>
    </div>
  );
}

function TodoBar({ n, text, sub, onClick }: { n: number; text: string; /** 이유 한 줄 (작게) */ sub?: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="flex min-h-[54px] w-full items-center gap-3 px-4 py-3 text-left">
      <span className="flex-1 text-[15px] font-semibold leading-snug">{text}{sub && <span className="block text-[13px] font-normal text-[#55526a]">{sub}</span>}</span>
      {n > 0 && <span className="whitespace-nowrap text-[13px] text-[#8a5300]">수업 {n}건</span>}
      <span className="whitespace-nowrap rounded-[10px] bg-[#5b3df0] px-3 py-1.5 text-[13px] font-bold text-white">확인 ›</span>
    </button>
  );
}

/** 강사 임시 근무 지역 변경 대체 수업 확인 (H26(218) 보충3·보충4, 대표 11/25): 학생이 이미 대체강사를 골랐으므로 [좋아요]만 + 운영진 문의, 위에 진행 경위 */
function TtlCoverSheet({ rows, tutor, busy, onProfile, onAnswer }: { rows: LeaveRow[]; tutor: string; busy: boolean; onProfile: (name: string) => void; onAnswer: () => void }) {
  return (
    <div className="grid gap-3.5">
      <div>
        <h2 className="text-[18px] font-bold">대체강사 수업 확인</h2>
        <p className="mt-1.5 text-[14px] leading-relaxed text-[#1d1b2b]">{tutor} 강사님의 임시 근무 지역 변경으로 기존 시간에 수업이 어려워졌어요.</p>
        <p className="mt-1 text-[14px] leading-relaxed text-[#1d1b2b]">이전에 요청하신 대체강사 수업에 가능한 강사님을 배정했어요. 아래 일정을 확인하고 수업을 확정해 주세요.</p>
      </div>
      <section className={`${card} grid gap-1 p-4`}>
        {rows.map((x) => (
          <div key={x.id} className="flex items-center justify-between gap-2 border-b border-[#eeecf4] py-2.5 last:border-0">
            <span>
              <span className="block text-[15px] font-semibold">{whenText(x.startsAt)}</span>
              <span className="block text-[13px] text-[#55526a]">{x.subTutor} 강사님</span>
            </span>
            <button type="button" onClick={() => onProfile(x.subTutor ?? '')} className="min-h-[40px] rounded-[10px] border border-[#d9d5e8] px-3 text-[13px] font-semibold">
              프로필 보기
            </button>
          </div>
        ))}
        <div className="mt-2 grid gap-2">
          <button type="button" disabled={busy || rows.length === 0} onClick={onAnswer} className="min-h-[52px] rounded-[14px] bg-[#5b3df0] text-[16px] font-bold text-white disabled:opacity-50">
            {leaveButtonOk(rows.length)}
          </button>
          <a href={KAKAO_CHANNEL} target="_blank" rel="noopener noreferrer" className="py-1 text-center text-[13.5px] font-semibold text-[#4b2fd6] underline">운영진에게 문의하기</a>
        </div>
      </section>
    </div>
  );
}

// 강사 휴무 안내 (A안 한 번에 답, 2026-10-28 대표). 수강생은 강사를 고르지 않음 — 운영진이 정한 대체강사만 보여 줌
function LeaveSheet(props: {
  rows: LeaveRow[];
  /** 지금 수강권 종료일 (강사 휴무 보강만큼 자동 연장된 날) */
  endDate: KstDate | null;
  rights: MakeupRight[];
  /** 보강 신청 내역 — 신청한 보강의 상태를 신청 내역과 같게 (R-17) */
  requests?: StudentRequest[];
  busy: boolean;
  onProfile: (name: string) => void;
  onAnswer: (a: 'ok' | 'makeup') => void;
  onMakeup: (r: Right) => void;
}) {
  const subs = props.rows.filter((x) => x.choice === 'substitute');
  const waits = props.rows.filter((x) => x.choice === 'wait');
  const ask = subs.filter((x) => x.stage === 'tutor_ok');
  const fixed = subs.filter((x) => x.stage === 'confirmed');
  const off = props.rows[0];
  const wd = (d: KstDate) => `${fmtDate(d)}(${'일월화수목금토'[new Date(`${d}T12:00:00Z`).getUTCDay()]})`;
  const offText = off && `${wd(formatInZone(off.offFrom, VIEW_TZ).date)} ~ ${wd(formatInZone(new Date(off.offTo.getTime() - 1), VIEW_TZ).date)}`;
  const rightOf = (x: LeaveRow) => props.rights.find((m) => (x.lessonId && m.lessonId === x.lessonId) || (x.itemId && m.itemId === x.itemId));
  // 일정 조정 3묶음 (대표 12/3): 대체강사 선택 가능 · 기존 강사님과 보강(아직 확정 전) · 일정 조정 완료(대체 확정 + 보강 확정). 총 횟수는 그대로, 묶음별 횟수만 바뀜
  // 같은 수업의 보강 신청 (신청 내역과 같은 것, R-17) — 신청한 날짜·확정된 보강 날짜를 창 안에서도 보이게 (대표 12/3)
  const reqOf = (x: LeaveRow, done: boolean) => (props.requests ?? []).filter((y) => y.kind === 'makeup' && !y.compId && ((x.lessonId && y.lessonId === x.lessonId) || (x.itemId && y.itemId === x.itemId))
    && (done ? y.status === 'confirmed' : ['tutor_reviewing', 'admin_reviewing', 'choosing', 'rescheduling'].includes(y.status)))
    .sort((a, b) => +b.createdAt - +a.createdAt)[0];
  const waitOpen = waits.filter((x) => rightOf(x));
  const waitDone = waits.filter((x) => !rightOf(x));
  const doneCount = fixed.length + waitDone.length;
  const total = ask.length + waitOpen.length + doneCount;
  const groups = [
    { key: 'ask', label: '대체강사 선택 가능', n: ask.length },
    { key: 'wait', label: '기존 강사님과 보강', n: waitOpen.length },
    { key: 'done', label: '일정 조정 완료', n: doneCount },
  ];
  const shown = groups.filter((g) => g.n > 0);
  const num = (key: string) => '①②③'[shown.findIndex((g) => g.key === key)];
  const secHead = (key: string, label: string, n: number) => (
    <div className="flex items-center justify-between">
      <h3 className="text-[15px] font-bold">{num(key)} {label}</h3>
      <span className="text-[13px] text-[#55526a]">{n}회</span>
    </div>
  );
  const rowBox = 'flex items-center justify-between gap-2 border-b border-[#eeecf4] py-2.5 last:border-0';
  return (
    <div className="grid gap-3.5">
      <div className="grid gap-2">
        <h2 className="text-[18px] font-bold">담당 강사님 휴무 안내</h2>
        {offText && <p className="rounded-[10px] bg-[#f4f2f9] px-3 py-2 text-[14px] font-semibold">📅 휴무 기간: {offText}</p>}
      </div>
      {/* 사과 문구 (대표 11/23·12/3): 휴무가 11~1월과 겹치면 연말연초 문구, 아니면 일반 — 날짜로 자동 */}
      {off && <p className="text-[14px] leading-relaxed text-[#1d1b2b]">{leaveSorryText(off.offFrom, off.offTo, VIEW_TZ)}</p>}
      {/* 수강기간 연장 알림 (대표 12/3): 기존 강사님과 보강하는 수업이 있을 때만, 학생마다 자기 종료일 */}
      {props.endDate && waits.length > 0 && (
        <p className="text-[14px] leading-relaxed text-[#1d1b2b]">강사님 휴무로 못 하는 수업만큼 수강기간이 <b className="text-[#4b2fd6]">{endDay(props.endDate)}까지 연장</b>됩니다.</p>
      )}
      {total > 0 && (() => {
        // 휴무 기간 내 수업 한눈에 (대표 12/3 합친 시안): 날짜 칸마다 아래 묶음 이름 그대로, 많으면 다음 줄로
        // 보강을 신청해 강사 확인을 기다리는 수업은 '강사 확인 중'으로 따로 (대표 12/3) — 강사 확정 전이라 일정 조정 완료에는 안 셈
        const st = (x: LeaveRow) => (ask.includes(x) ? 'ask' : waitOpen.includes(x) ? (rightOf(x)?.requested ? 'req' : 'wait') : 'done');
        const tileStyle: Record<string, string> = {
          ask: 'border-[#5b3df0] bg-[#f4f1ff] text-[#4b2fd6]',
          wait: 'border-dashed border-[#c9c5d8] bg-white text-[#1d1b2b]',
          req: 'border-transparent bg-[#fff1d6] text-[#8a5300]',
          done: 'border-transparent bg-[#e3f5ea] text-[#13623a]',
        };
        const tileText: Record<string, string[]> = { ask: ['대체강사', '선택 가능'], wait: ['기존 강사님과', '보강'], req: ['보강 신청함', '강사 확인 중'], done: ['일정 조정', '완료 ✓'] };
        const all = [...ask, ...waitOpen, ...fixed, ...waitDone].sort((x, y) => +x.startsAt - +y.startsAt);
        return (
          <section className={`${card} grid gap-2.5 p-4`}>
            <div className="flex items-center justify-between">
              <h3 className="text-[15px] font-bold">휴무 기간 내 수업</h3>
              <span className="text-[13px] font-semibold">총 {total}회</span>
            </div>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(78px,1fr))] gap-1.5">
              {all.map((x) => {
                const k = st(x);
                return (
                  <div key={x.id} className={`rounded-[12px] border-[1.5px] px-1 py-2 text-center leading-tight ${tileStyle[k]}`}>
                    <p className="text-[15px] font-bold">{fmtDate(formatInZone(x.startsAt, VIEW_TZ).date)}</p>
                    <p className="mt-1 text-[11.5px]">{tileText[k][0]}<br />{tileText[k][1]}</p>
                  </div>
                );
              })}
            </div>
            <p className="text-[13px] text-[#55526a]">{total}회 중 {doneCount}회 일정 조정 완료</p>
          </section>
        );
      })()}
      {ask.length > 0 && (
        <section className="grid gap-2">
          {secHead('ask', '대체강사 선택 가능', ask.length)}
          <div className={`${card} grid gap-1 border-[#c9bdf7] p-4`}>
            {ask.map((x) => (
              <div key={x.id} className={rowBox}>
                <span>
                  <span className="block text-[15px] font-semibold">{whenText(x.startsAt)}</span>
                  <span className="block text-[13px] text-[#55526a]">{x.subTutor} 강사님</span>
                </span>
                <button type="button" onClick={() => props.onProfile(x.subTutor ?? '')} className="min-h-[40px] rounded-[10px] border border-[#d9d5e8] px-3 text-[13px] font-semibold">
                  프로필 보기
                </button>
              </div>
            ))}
            {(() => {
              // 추천 상자 (대표 12/3 문구)
              const rec = leaveRecommendLines(ask.map((x) => x.subTutor ?? ''));
              return (
                <div className="mt-1 grid gap-1.5 rounded-[12px] bg-[#f4f1ff] px-3 py-3 text-[14px] leading-relaxed">
                  <p className="text-[15px] font-bold">{rec.title}</p>
                  {rec.lines.map((t) => <p key={t}>{t}</p>)}
                </div>
              );
            })()}
            <div className="mt-2 grid gap-2">
              <button type="button" disabled={props.busy} onClick={() => props.onAnswer('ok')} className="min-h-[52px] rounded-[14px] bg-[#5b3df0] text-[16px] font-bold text-white disabled:opacity-50">
                {leaveButtonOk(ask.length)}
              </button>
              <button type="button" disabled={props.busy} onClick={() => props.onAnswer('makeup')} className="min-h-[50px] rounded-[14px] border border-[#5b3df0] text-[15px] font-bold text-[#4b2fd6] disabled:opacity-50">
                {leaveButtonWait(ask.length)}
              </button>
            </div>
          </div>
        </section>
      )}
      {waitOpen.length > 0 && (
        <section className="grid gap-2">
          {secHead('wait', '기존 강사님과 보강', waitOpen.length)}
          <div className={`${card} grid gap-1 p-4`}>
            {waitOpen.map((x) => {
              const r = rightOf(x)!;
              return (
                <div key={x.id} className={rowBox}>
                  <span>
                    <span className="block text-[15px] font-semibold">{whenText(x.startsAt)}</span>
                    {!r.requested && <span className="block text-[13px] text-[#55526a]">보강 일정 미정</span>}
                    {r.requested && (reqOf(x, false)?.candidates.length ?? 0) > 0 && (
                      <span className="mt-1 block text-[13px] text-[#55526a]">
                        신청한 날짜
                        {reqOf(x, false)!.candidates.map((c) => <span key={+c} className="block font-semibold text-[#1d1b2b]">{whenText(c)}</span>)}
                      </span>
                    )}
                  </span>
                  {r.requested ? (() => {
                    // 신청 내역의 같은 신청과 같은 상태로 (R-17)
                    const st: RequestStatus = reqOf(x, false)?.status ?? 'tutor_reviewing';
                    return <span className={`rounded-full px-2.5 py-1 text-[12px] font-semibold ${STATUS_STYLE[st]}`}>신청함 · {REQUEST_STATUS_LABEL[st]}</span>;
                  })() : (
                    <button type="button" onClick={() => props.onMakeup(r)} className="min-h-[40px] rounded-[10px] bg-[#5b3df0] px-3 text-[13px] font-bold text-white">
                      날짜 고르기
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}
      {doneCount > 0 && (
        // 일정 조정 완료: 맨 아래, 접어 둠 (대표 12/3 합친 시안)
        <details className={`${card} group p-4`}>
          <summary className="flex cursor-pointer list-none items-center justify-between">
            <span className="text-[15px] font-bold"><span className="text-[#8b88a0] group-open:hidden">▸ </span><span className="hidden text-[#8b88a0] group-open:inline">▾ </span>{num('done')} 일정 조정 완료</span>
            <span className="text-[13px] text-[#55526a]">{doneCount}회</span>
          </summary>
          <div className="mt-3 grid gap-2">
          {fixed.length > 0 && (() => {
            // R-23: 회의실 링크가 있는 수업만 '아래 링크', 없으면 카톡으로 보냄
            const withLink = fixed.filter((x) => meetRoomUrl(x.subMeetUrl)).length;
            const text = withLink === fixed.length ? '⚠️ 대체강사 수업은 아래 링크에서 진행됩니다.'
              : withLink === 0 ? `⚠️ 대체강사 수업 링크는 수업 전에 카카오톡으로 보내 드려요.`
              : '⚠️ 대체강사 수업은 아래 링크에서 진행됩니다. 링크가 없는 수업은 수업 전에 카카오톡으로 보내 드려요.';
            return <p className="rounded-[14px] bg-[#ffd66b] px-4 py-3 text-[15px] font-bold leading-snug text-[#1b1442]">{text}</p>;
          })()}
          <div className="grid gap-1">
            {[...fixed, ...waitDone].sort((a, b) => +a.startsAt - +b.startsAt).map((x) => (
              <div key={x.id} className={rowBox}>
                <span>
                  {(() => {
                    // 보강 확정: 원래 날짜에 줄 긋고 아래에 확정된 보강 날짜 (대표 12/3)
                    const mk = x.choice === 'wait' ? reqOf(x, true)?.confirmedAt ?? null : null;
                    return mk ? (
                      <>
                        <span className="block text-[14px] text-[#55526a] line-through">{whenText(x.startsAt)}</span>
                        <span className="block text-[15px] font-semibold">↳ {whenText(mk)}</span>
                      </>
                    ) : <span className="block text-[15px] font-semibold">{whenText(x.startsAt)}</span>;
                  })()}
                  <span className="block text-[13px] text-[#55526a]">{x.choice === 'substitute' ? `${x.subTutor} 강사님 대체 수업` : '기존 강사님과 보강'}</span>
                </span>
                <span className="grid justify-items-end gap-1">
                  <span className="rounded-full bg-[#e3f5ea] px-2.5 py-1 text-[12px] font-semibold text-[#13623a]">{x.choice === 'substitute' ? '확정 ✓' : '보강 확정 ✓'}</span>
                  {x.choice === 'substitute' && (meetRoomUrl(x.subMeetUrl) ? (
                    <a href={meetRoomUrl(x.subMeetUrl)!} target="_blank" rel="noreferrer" className="text-[13px] font-bold text-[#4b2fd6] underline">
                      {x.subTutor} 강사님 수업 링크
                    </a>
                  ) : (
                    <span className="text-right text-[12px] text-[#55526a]">{MEET_MISSING_KO}</span>
                  ))}
                </span>
              </div>
            ))}
          </div>
          </div>
        </details>
      )}
    </div>
  );
}

// 대체강사 프로필: 홈페이지 강사 소개(src/data/tutors.json)에 이미 공개된 내용만 (2026-10-28 대표: 홈페이지 보고 가져오기)
function Profile({ name, onBack }: { name: string; onBack: () => void }) {
  const p = homepageProfile(name);
  const video = p?.videoUrl.replace('/embed/', '/watch?v=');
  return (
    <div className="grid gap-3.5">
      <button type="button" onClick={onBack} className="flex min-h-[44px] items-center gap-1 justify-self-start rounded-[12px] border border-[#5b3df0] px-4 text-[15px] font-bold text-[#4b2fd6]">
        ← 휴무 안내로 돌아가기
      </button>
      <h2 className="text-[18px] font-bold">{p?.name ?? name} 강사님</h2>
      {p ? (
        <section className={`${card} grid gap-3 p-4 text-[14px] leading-relaxed`}>
          {p.career && (
            <div>
              <p className="text-[12.5px] font-bold text-[#5b3df0]">이력</p>
              <p className="whitespace-pre-line">{p.career}</p>
            </div>
          )}
          {p.intro && (
            <div>
              <p className="text-[12.5px] font-bold text-[#5b3df0]">소개</p>
              <p className="whitespace-pre-line">{p.intro}</p>
            </div>
          )}
          {video && (
            <a href={video} target="_blank" rel="noreferrer" className="flex min-h-[46px] items-center justify-center gap-2 rounded-[12px] bg-[#efeaff] text-[14px] font-bold text-[#4b2fd6]">
              ▶ 자기소개 영상 보기
            </a>
          )}
        </section>
      ) : (
        <p className="text-[14px] text-[#55526a]">프로필을 찾지 못했어요.</p>
      )}
    </div>
  );
}

// 보강 날짜 고르기 (2026-10-28 대표: 목록 대신 달력 — PC·휴대폰 같은 모양, 스크롤 줄이기)
// 달력에서 날짜 → 그날 가능한 시각 → 고른 날짜 최대 2개 → 신청. 날짜는 DB '보강 가능한 날짜'(강사 일정·휴무·종료일)만
type MakeupPickerProps = {
  right: MakeupRight | null;
  /** 방금 수업을 취소하고 넘어왔으면 맨 위에 결과 표시 */
  canceled: boolean;
  endDate: KstDate;
  load: (r: Right) => Promise<MakeupOption[]>;
  busy: boolean;
  onSubmit: (r: Right, slots: Date[]) => void;
  /** 나중에 고르기 = 창 닫기 */
  onLater: () => void;
  /** 지금 보여 주는 시간대 (운영자 보기 전환 때 달력 날짜를 다시 맞춤) */
  tz: string;
  /** 종료 5일 이내 강사 취소 보강만 (아니면 null → 링크 없음). requestedAt = 이미 누름 */
  noTime?: { requestedAt: string | null } | null;
  onNoTime?: (lessonId: string) => void;
};

function MakeupPicker(props: MakeupPickerProps) {
  const [chosen, setChosen] = useState<string | null>(null);
  const choices = props.right?.tutorChoices;
  const selected = choices?.length === 1 ? choices[0] : choices?.find((t) => t.id === chosen);
  const needsTutor = (choices?.length ?? 0) > 1 && !selected;
  const right = useMemo(() => props.right && selected
    ? { ...props.right, tutor: selected.name, tutorId: selected.id }
    : props.right, [props.right, selected]);
  const tutorPicker = (choices?.length ?? 0) > 1 ? (
    <fieldset className="grid gap-2">
      <legend className="mb-2 text-[14px] font-semibold">보강 강사</legend>
      <div className="grid grid-cols-2 gap-2">
        {choices!.map((t) => (
          <label key={t.id} className={`flex min-h-[48px] cursor-pointer items-center gap-2 rounded-[12px] border px-3 py-2 text-[14px] ${selected?.id === t.id ? 'border-[#5b3df0] bg-[#efeaff]' : 'border-[#d9d5e8]'}`}>
            <input type="radio" name="makeup-tutor" value={t.id} checked={selected?.id === t.id} disabled={props.busy} onChange={() => setChosen(t.id)} className="accent-[#5b3df0]" />
            <span><strong>{t.name}</strong><span className="block text-[12px] text-[#55526a]">{t.role === 'original' ? '원래 강사' : '대체강사'}</span></span>
          </label>
        ))}
      </div>
    </fieldset>
  ) : null;
  // 강사를 바꾸면 달력·선택 날짜를 함께 초기화하고 이전 요청 응답을 버림.
  return <MakeupDatePicker key={`${right?.lessonId}:${right?.itemId}:${right?.compId}:${selected?.id ?? ''}`} {...props} right={right} needsTutor={needsTutor} tutorPicker={tutorPicker} />;
}

function MakeupDatePicker(props: MakeupPickerProps & { needsTutor: boolean; tutorPicker: React.ReactNode }) {
  const [opts, setOpts] = useState<MakeupOption[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [day, setDay] = useState<string | null>(null);
  const [month, setMonth] = useState<string | null>(null);
  const [picked, setPicked] = useState<Date[]>([]);
  // 고른 날짜의 실제 시각 (운영자 보기에서 시간대를 바꾸면 날짜·달을 이 시각 기준으로 다시 맞춤 — QA 11/8)
  const [anchor, setAnchor] = useState<Date | null>(null);
  const { right, load } = props;
  useEffect(() => {
    const a = picked[picked.length - 1] ?? anchor;
    if (!a) return;
    const d = kst(a).date;
    setDay((cur) => (cur ? d : cur));
    setMonth(d.slice(0, 7));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.tz]);

  useEffect(() => {
    if (!right || props.needsTutor) return;
    let current = true;
    load(right)
      .then((o) => {
        if (!current) return;
        const available = right.timeKnown === false ? o : o.filter((slot) => slot.startsAt.getTime() !== right.originalAt.getTime());
        setOpts(available);
        if (available[0]) setMonth(kst(available[0].startsAt).date.slice(0, 7));
      })
      .catch((e) => { if (current) setErr(e instanceof Error ? e.message : '불러오지 못했어요.'); });
    return () => { current = false; };
  }, [right, load, props.needsTutor]);

  if (!right) return <p className="text-[14px]">이미 신청했거나 신청할 수 없는 수업이에요.</p>;
  const byDay = new Map<string, Date[]>();
  for (const o of opts ?? []) {
    const d = kst(o.startsAt).date;
    byDay.set(d, [...(byDay.get(d) ?? []), o.startsAt]);
  }
  const months = [...new Set([...byDay.keys()].map((d) => d.slice(0, 7)))].sort();
  const mi = month ? months.indexOf(month) : -1;
  const isPicked = (t: Date) => picked.some((p) => p.getTime() === t.getTime());
  const toggle = (t: Date) => setPicked(isPicked(t) ? picked.filter((p) => p.getTime() !== t.getTime()) : picked.length < MAKEUP_SLOTS_MAX ? [...picked, t].sort((a, b) => a.getTime() - b.getTime()) : picked);

  const calendar = month && (
    <section className={`${card} grid gap-2 p-3`}>
      <div className="flex items-center justify-between">
        <button type="button" aria-label="이전 달" disabled={mi <= 0} onClick={() => setMonth(months[mi - 1])} className="h-10 w-10 rounded-[10px] text-[18px] disabled:opacity-30">
          ‹
        </button>
        <span className="text-[15px] font-bold">
          {month.slice(0, 4)}년 {Number(month.slice(5))}월
        </span>
        <button type="button" aria-label="다음 달" disabled={mi < 0 || mi >= months.length - 1} onClick={() => setMonth(months[mi + 1])} className="h-10 w-10 rounded-[10px] text-[18px] disabled:opacity-30">
          ›
        </button>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center text-[12px] text-[#6b6880]">
        {'일월화수목금토'.split('').map((w) => (
          <span key={w}>{w}</span>
        ))}
        {monthCells(month).map((d, i) =>
          !d ? (
            <span key={i} />
          ) : (
            <button
              key={d}
              type="button"
              disabled={!byDay.has(d)}
              onClick={() => { setDay(d); setAnchor(byDay.get(d)?.[0] ?? null); }}
              aria-pressed={day === d}
              className={`relative flex h-10 items-center justify-center rounded-full text-[14px] ${
                day === d ? 'bg-[#5b3df0] font-bold text-white' : byDay.has(d) ? 'bg-[#efeaff] font-semibold text-[#3a22b0]' : 'text-[#c4c1d2]'
              }`}
            >
              {Number(d.slice(8))}
              {(byDay.get(d) ?? []).some(isPicked) && day !== d && <span aria-hidden className="absolute bottom-1 h-1 w-1 rounded-full bg-[#5b3df0]" />}
            </button>
          ),
        )}
      </div>
    </section>
  );

  return (
    <div className="grid gap-3.5">
      {props.canceled && <p className="rounded-[12px] bg-[#e3f5ea] px-3.5 py-2.5 text-[15px] font-bold text-[#13623a]">✓ {rightText(right)} 수업을 취소했어요</p>}
      <h2 className="text-[18px] font-bold">날짜 고르기</h2>
      <div className={`${card} grid gap-0.5 px-4 py-3`}>
        {right.compId ? (
          <>
            <p className="text-[15px] font-bold">{rightTitle(right)}</p>
            <p className="text-[13.5px] text-[#55526a]">{rightReason(right)}</p>
          </>
        ) : (
          <>
            <p className="text-[13px] text-[#55526a]">{rightReason(right)}</p>
            <p className="text-[16px] font-bold">{rightText(right)}</p>
          </>
        )}
        {rightUntil(right, props.endDate) && <p className="text-[13.5px] text-[#55526a]">{rightUntil(right, props.endDate)}</p>}
      </div>
      {props.tutorPicker}
      <p className="text-[14px] leading-relaxed text-[#55526a]">이 수업을 대신할 날짜를 최대 {MAKEUP_SLOTS_MAX}개 골라 주세요. 강사님이 확인하면 확정돼요.</p>
      <p className="text-[14px] font-semibold">{props.needsTutor ? '보강 강사를 선택해 주세요.' : right.tutor ? `${right.tutor} 강사님의 가능한 시간입니다.` : '담당 강사님의 가능한 시간입니다.'}</p>
      {err && <p className="text-[14px] text-[#b3261e]">{err}</p>}
      {!opts && !err && !props.needsTutor && <p className="text-[14px] text-[#55526a]">불러오는 중…</p>}
      {opts && opts.length === 0 && <p className="text-[14px]">가능한 날짜가 없어요. 카카오톡으로 문의해 주세요.</p>}
      {opts && opts.length > 0 && (
        <div className="grid gap-3.5 lg:grid-cols-2 lg:items-start">
          {calendar}
          <div className="grid gap-3">
            <section className={`${card} grid gap-2 p-3`}>
              <p className="text-[14px] font-bold">{day ? `${fmtDate(day as KstDate)}(${wdOf(day)})` : '날짜를 골라 주세요'}</p>
              {day && (
                <div className="grid grid-cols-3 gap-2">
                  {(byDay.get(day) ?? []).map((t) => (
                    <button
                      key={t.getTime()}
                      type="button"
                      aria-pressed={isPicked(t)}
                      disabled={!isPicked(t) && picked.length >= MAKEUP_SLOTS_MAX}
                      onClick={() => toggle(t)}
                      className={`min-h-[44px] rounded-[10px] border text-[14px] font-semibold disabled:opacity-40 ${isPicked(t) ? 'border-[#5b3df0] bg-[#5b3df0] text-white' : 'border-[#d9d5e8]'}`}
                    >
                      {kst(t).time}
                      {isPicked(t) ? ' ✓' : ''}
                    </button>
                  ))}
                </div>
              )}
            </section>
            <section className={`${card} sticky bottom-0 z-10 grid gap-2 p-3 shadow-[0_-6px_16px_rgba(27,20,66,0.12)]`}>
              <p className="text-[14px] font-bold">
                고른 날짜 {picked.length}/{MAKEUP_SLOTS_MAX}
              </p>
              <p className="text-[13px] leading-relaxed text-[#55526a]">최대 {MAKEUP_SLOTS_MAX}개 옵션을 고를 수 있어요.</p>
              {picked.map((t) => (
                <div key={t.getTime()} className="flex items-center justify-between rounded-[10px] border border-[#e6e3ef] px-3 py-2 text-[14px]">
                  <span className="font-semibold">{whenText(t)}</span>
                  <button type="button" aria-label="빼기" onClick={() => toggle(t)} className="h-8 w-8 text-[16px] text-[#55526a]">
                    ×
                  </button>
                </div>
              ))}
              {/* 시작까지 6시간 미만 시간을 고르면 경고만, 신청은 그대로 (대표 11/9) */}
              {picked.some((t) => t.getTime() - Date.now() < CONFIRMED.changeNoticeHours * 3600_000) && (
                <p className="text-[13.5px] leading-relaxed text-[#b3261e]">수업 시작까지 6시간 미만 남았습니다. 강사가 요청을 제때 확인하지 못할 수 있으며, 강사가 확정해야 수업이 진행됩니다.</p>
              )}
              <button
                type="button"
                disabled={picked.length === 0 || props.busy}
                onClick={() => props.onSubmit(right, picked)}
                className="min-h-[50px] rounded-[14px] bg-[#5b3df0] text-[16px] font-bold text-white disabled:opacity-40"
              >
                {right.tutor ? `${right.tutor} 강사님께 ` : ''}{right.compId ? '보상수업 신청하기' : '보강 신청하기'}
              </button>
              <LaterButton onLater={props.onLater} />
            </section>
          </div>
        </div>
      )}
      {!(opts && opts.length > 0) && <LaterButton onLater={props.onLater} />}
      {props.noTime && right.lessonId && (
        props.noTime.requestedAt ? (
          <button type="button" disabled className="mx-auto min-h-[40px] rounded-[10px] bg-[#ecebf1] px-4 text-[13.5px] font-semibold text-[#6b6880]">요청함 ✓</button>
        ) : (
          <button type="button" disabled={props.busy} onClick={() => props.onNoTime?.(right.lessonId!)} className="mx-auto min-h-[40px] px-3 text-[13.5px] text-[#55526a] underline">
            맞는 시간이 없어요
          </button>
        )
      )}
    </div>
  );
}

/** 대표 11/3: 취소하면 바로 보강 고르기로 넘어옴 → 지금 안 고르고 창 닫기. 보강 권리는 홈 '할 일'에 그대로 남음 */
function LaterButton({ onLater }: { onLater: () => void }) {
  return (
    <>
      <button type="button" onClick={onLater} className="min-h-[46px] rounded-[14px] border border-[#d9d5e8] bg-white text-[15px] font-semibold text-[#1d1b2b]">
        나중에 고르기
      </button>
      <p className="text-center text-[12px] text-[#6b6880]">나중에 홈 → 수업 날짜 고르기</p>
    </>
  );
}

/** 'YYYY-MM' 달력 칸 (일요일 시작, 앞쪽 빈칸 null) */
function monthCells(month: string): (string | null)[] {
  const first = new Date(`${month}-01T00:00:00Z`);
  const days = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  return [...Array<null>(first.getUTCDay()).fill(null), ...Array.from({ length: days }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`)];
}

/** 보강을 캘린더에 더하기 (2026-10-29 대표, 수강생·강사 화면 같은 버튼) */
export function AddToCalendar({ ev, google, file }: { ev: CalendarEvent; google: string; file: string }) {
  const cls = 'inline-flex min-h-[36px] items-center rounded-[10px] border border-[#d9d5e8] bg-white px-2.5 text-[13px] font-semibold text-[#1b1442]';
  return (
    <span className="mt-1.5 flex flex-wrap gap-1.5">
      <a href={googleCalendarUrl(ev)} target="_blank" rel="noreferrer" className={cls}>{google}</a>
      <a href={icsUrl(ev)} className={cls}>{file}</a>
    </span>
  );
}

function NextLesson({ lesson, now, meetUrl, noteUrl, substitute, leaveOpen, ttlCover, lateSent, tutorLate, onLate, lateAutoOpen, noLabel }: { lesson: StudentLesson; now: Date; meetUrl: string | null; noteUrl: string | null; substitute: boolean; leaveOpen?: boolean; /** 임시 근무 지역 대체 수업 배정 중 (H26(218) 보충3) */ ttlCover?: boolean; lateSent: boolean; tutorLate?: { minutes: number; reason: string | null } | null; onLate: (minutes: LateMinutes, reason: LateReason | null) => Promise<void>; lateAutoOpen?: boolean; /** 메일 링크로 따로 연 뒤 수업 창: '다음 수업' 이름표 없음 (대표 11/18) */ noLabel?: boolean }) {
  // 지각 알림 버튼은 수업 시작 2시간 전부터 끝나기 전까지 (페이지를 열어 둔 채로도 때가 되면 나타나게)
  const [clock, setClock] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setClock(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);
  const lateOpen = !leaveOpen && (lateSent || lateNoticeOpen(lesson, new Date(Math.max(now.getTime(), clock))));
  const k = kst(lesson.startsAt);
  // 남은 시간도 열어 둔 채로 30초마다 다시 셈 (12/3: 'n분 후')
  const tick = new Date(Math.max(now.getTime(), clock));
  const started = tick.getTime() >= lesson.startsAt.getTime();
  const badge = started ? '진행 중' : untilText(tick, lesson.startsAt);
  // 11/11 대표 시안: 교재 링크 없음 · '40분 · Maria 강사님 · 정규 수업' 같은 글씨 크기·두께 · '수업 입장' 버튼만
  const kindText = typeKoLong(lesson.type, lesson.kind, substitute);
  return (
    <section aria-label="다음 수업" className="grid gap-3.5 rounded-[20px] bg-[#1b1442] p-5 text-white lg:rounded-[22px] lg:p-6">
      <div className="flex items-center justify-between">
        {noLabel ? <span /> : <span className="text-[13px] font-semibold text-[#c9c0ff]">다음 수업</span>}
        <span className="rounded-full bg-[#ffd66b] px-2.5 py-1 text-[12px] font-semibold text-[#1b1442]">{badge}</span>
      </div>
      {/* 대체강사 수업은 수업 링크가 다름 — 늘 쓰던 링크로 들어가는 일이 잦음 (대표 10/29) */}
      {/* 휴무 처리 확정 전: 휴무 강사와 정상 수업처럼 보이지 않게 (대표 10/30) */}
      {leaveOpen && (
        <p className="rounded-[12px] bg-[#ffd66b] px-3.5 py-2.5 text-[15px] font-bold leading-snug text-[#1b1442]">{ttlCover ? '🕒 대체강사 배정 중' : '⚠️ 강사님 휴무로 일정 조율 중'}</p>
      )}
      {substitute && (
        <p className="rounded-[12px] bg-[#ffd66b] px-3.5 py-2.5 text-[15px] font-bold leading-snug text-[#1b1442]">
          ⚠️ 대체강사 {lesson.tutorName} 강사님 수업이에요. 아래 &lsquo;수업 입장&rsquo; 링크에서 진행됩니다.
        </p>
      )}
      {/* 강사 '늦어요' 알림 (대표 11/14): 메일을 안 봐도 홈에서 바로 보이게 — 대체강사 띠와 같은 모양 */}
      {tutorLate && !leaveOpen && (
        <p className="rounded-[12px] bg-[#ffd66b] px-3.5 py-2.5 text-[15px] font-bold leading-snug text-[#1b1442]">{tutorLateBand(tutorLate.minutes, tutorLate.reason)}</p>
      )}
      <div>
        <p className="text-[26px] font-bold tracking-tight text-white lg:text-[30px]">
          {Number(k.md.split('/')[0])}월 {Number(k.md.split('/')[1])}일({k.wd}) {k.time}
        </p>
        <p className="mt-1 text-[14px] font-normal text-[#d8d3f5]">
          {lesson.minutes}분{leaveOpen ? '' : ` · ${lesson.tutorName} 강사님`} · {kindText}
        </p>
      </div>
      {meetUrl && (
        <a href={meetUrl} target="_blank" rel="noreferrer" className="flex min-h-[50px] items-center justify-center gap-2 rounded-[14px] bg-white text-[16px] font-bold text-[#1b1442]">
          <Icon d="M4 6h10a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2zM16 10l6-3v10l-6-3z" />
          수업 입장
        </a>
      )}
      {/* 수업 노트 열기 (대표 11/16): 노트 링크가 있는 학생만. 내 정보의 같은 이름 버튼은 그대로 */}
      {noteUrl && (
        <a href={noteUrl} target="_blank" rel="noreferrer" className="flex min-h-[46px] items-center justify-center rounded-[14px] bg-[#2c2263] text-[15px] font-bold text-white">
          수업 노트 열기 ↗
        </a>
      )}
      {lateOpen && <LateNotice sent={lateSent} onSend={onLate} autoOpen={lateAutoOpen} />}
    </section>
  );
}

// 메일 [강사님께 늦는다고 알리기] 링크를 지금 쓸 수 없을 때 맨 위 한 줄 (대표 11/18)
const LATE_LINK_NOTE = {
  unknown: '열 수 없는 링크예요. 카카오톡으로 문의해 주세요.',
  canceled: '이 수업은 취소됐어요.',
  ended: '이 수업은 이미 끝났어요.',
  sent: '이미 강사님께 늦는다고 알렸어요.',
  notYet: '수업 시작 2시간 전부터 알릴 수 있어요.',
} as const;

// 지각 알림 (대표 11/13): 지각 시간 + 이유(선택) → [강사님께 알리기]. 보낸 뒤에는 회색 '알렸어요 ✓'
function LateNotice({ sent, onSend, autoOpen }: { sent: boolean; onSend: (minutes: LateMinutes, reason: LateReason | null) => Promise<void>; autoOpen?: boolean }) {
  const [open, setOpen] = useState(!!autoOpen);
  const box = useRef<HTMLDivElement>(null);
  // 메일 링크로 열렸으면 휴대폰에서도 창이 바로 보이게
  useEffect(() => { if (autoOpen) setOpen(true); }, [autoOpen]);
  useEffect(() => { if (open && autoOpen) box.current?.scrollIntoView({ block: 'center' }); }, [open, autoOpen]);
  const [minutes, setMinutes] = useState<LateMinutes | null>(null);
  const [reason, setReason] = useState<LateReason | null>(null);
  const [busy, setBusy] = useState(false);
  if (sent) return <p className="flex min-h-[46px] items-center justify-center rounded-[14px] bg-white/15 text-[15px] font-semibold text-[#d8d3f5]">강사님께 알렸어요 ✓</p>;
  if (!open) return <button type="button" onClick={() => setOpen(true)} className="min-h-[46px] rounded-[14px] border border-white/35 text-[15px] font-semibold text-white">늦게 참여해요</button>;
  const chip = (on: boolean) => `min-h-[44px] rounded-[12px] px-3.5 text-[14.5px] font-semibold ${on ? 'bg-[#ffd66b] text-[#1b1442]' : 'border border-white/35 text-white'}`;
  return (
    <div ref={box} className="grid gap-3.5 rounded-[16px] bg-white/10 p-4">
      <div className="flex items-center justify-between">
        <p className="text-[16px] font-bold text-white">늦게 참여하시나요?</p>
        <button type="button" onClick={() => setOpen(false)} className="min-h-[36px] px-1 text-[14px] font-semibold text-[#c9c0ff]">닫기</button>
      </div>
      <div className="grid gap-2">
        <p className="text-[13px] font-semibold text-[#c9c0ff]">얼마나 늦나요?</p>
        <div className="flex flex-wrap gap-2">
          {LATE_NOTICE.minutes.map((m) => (
            <button key={m} type="button" aria-pressed={minutes === m} onClick={() => setMinutes(m)} className={chip(minutes === m)}>{lateMinutesLabel(m)}</button>
          ))}
        </div>
      </div>
      <div className="grid gap-2">
        <p className="text-[13px] font-semibold text-[#c9c0ff]">이유 (선택)</p>
        <div className="flex flex-wrap gap-2">
          {LATE_NOTICE.reasons.map((r) => (
            <button key={r.code} type="button" aria-pressed={reason === r.code} onClick={() => setReason(reason === r.code ? null : r.code)} className={chip(reason === r.code)}>{r.label}</button>
          ))}
        </div>
      </div>
      <p className="text-[13.5px] text-[#d8d3f5]">수업은 예정된 시간에 끝나요. 늦은 만큼 연장되지 않아요.</p>
      <button
        type="button"
        disabled={minutes === null || busy}
        onClick={async () => {
          if (minutes === null) return;
          setBusy(true);
          try { await onSend(minutes, reason); } finally { setBusy(false); }
        }}
        className="min-h-[50px] rounded-[14px] bg-white text-[16px] font-bold text-[#1b1442] disabled:opacity-50"
      >
        강사님께 알리기
      </button>
    </div>
  );
}

// 변경권 내역 (대표 11/18): 지금 기간 요약 + 처리 시각 최신순 줄(처리 후 남은 수), 다른 기간은 눌러서 펼침.
// 함수 없는 옛 DB(creditHistory 없음)면 예전 목록.
function Credits({ s, onAll }: { s: StudentView; onAll: () => void }) {
  const [more, setMore] = useState(false);
  if (!s.creditHistory) return <CreditsOld s={s} />;
  const periods = s.creditHistory;
  const current = periods.find((p) => p.current) ?? null;
  const others = periods.filter((p) => p !== current);
  // 기간 날짜는 날짜만 (다른 화면 '이번 기간'과 같은 날짜)
  const day = (d: string) => fmtDate(d as KstDate);
  // 대표 11/18 2차: 처리 내역과 같은 항목명·순서, 흰 박스 없이 얇은 구분선, 본문 14px, 왼쪽 정렬
  const row = (i: CreditItem) => {
    const e = creditEntry(i);
    return (
      <li key={i.id} className="grid gap-0.5 border-b border-[#e6e3ef] py-3 text-[14px] leading-[1.5] text-[#55526a] last:border-0">
        {e.lessonLabel && <span>{e.lessonLabel}: <b className="font-bold text-[#1d1b2b]">{e.lessonAt ? whenText(new Date(e.lessonAt)) : '날짜 미기록'}</b></span>}
        <span>{e.timeLabel}: {whenText(new Date(e.timeAt))}</span>
        {e.timing && <span>{e.timing}</span>}
        {e.note && <span>{e.note}</span>}
        {e.result !== null && <span>변경권: {e.result}{e.bold && <b className="font-bold text-[#1d1b2b]">{e.bold}</b>}</span>}
      </li>
    );
  };
  const list = (p: CreditPeriodHistory) => p.items.length === 0
    ? <p className="py-3 text-[14px] text-[#6b6880]">이 기간에 변경권 기록이 없어요.</p>
    : <ul className="border-t border-[#e6e3ef]">{p.items.map(row)}</ul>;
  return (
    <div className="grid gap-3 text-left">
      <h2 className="text-[18px] font-bold">변경권 내역</h2>
      {current ? (
        <div className="grid gap-0.5 text-[14px] text-[#55526a]">
          <p>남은 변경권 <b className="text-[20px] font-extrabold text-[#1d1b2b]">{current.left}개</b> / 총 {current.granted}개</p>
          <p>변경권 적용 기간: {day(current.start)}~{day(current.end)}</p>
        </div>
      ) : <p className="text-[14px] text-[#6b6880]">지금 변경권 적용 기간이 없어요.</p>}
      {/* 내역이 많으면 목록만 스크롤, 적으면 내용 높이 그대로 */}
      <div className="grid max-h-[55dvh] gap-4 overflow-y-auto">
        {current && list(current)}
        {others.length > 0 && (more ? others.map((p) => (
          <section key={p.start} className="grid gap-1">
            <p className="text-[13px] font-semibold text-[#55526a]">변경권 적용 기간: {day(p.start)}~{day(p.end)} · 남은 {p.left}개 / 총 {p.granted}개</p>
            {list(p)}
          </section>
        )) : (
          <button type="button" onClick={() => setMore(true)} className="min-h-[44px] text-left text-[14px] font-semibold text-[#5b3df0]">다른 기간 보기 ›</button>
        ))}
      </div>
      <button type="button" onClick={onAll} className="min-h-[44px] text-left text-[14px] font-semibold text-[#5b3df0]">처리 내역 전체 보기 ›</button>
    </div>
  );
}

// 예전 변경권 목록 (student_credit_history 없는 DB)
function CreditsOld({ s }: { s: StudentView }) {
  const text = (c: StudentView['creditUses'][number]) =>
    c.reason === 'student_change'
      ? `${c.lessonAt ? `${whenText(c.lessonAt)} 수업 취소` : '수업 취소'}`
      : c.reason === 'admin_restore'
        ? `${c.lessonAt ? `${whenText(c.lessonAt)} 수업 ` : ''}취소 되돌림`
        : c.note
          ? `운영진 조정 · ${c.note}`
          : c.delta > 0 ? '운영진이 돌려드림' : 'LMS 시작 전 사용';
  return (
    <div className="grid gap-3.5">
      <h2 className="text-[18px] font-bold">변경권</h2>
      <section className="flex items-center justify-between rounded-[18px] bg-[#1b1442] p-4 text-white">
        <div>
          <p className="text-[13px] text-[#c9c0ff]">남은 변경권</p>
          <p className="mt-0.5 text-[26px] font-bold text-white">
            {s.creditsLeft}개 <span className="text-[14px] font-medium text-[#d8d3f5]">/ {s.creditsPerPeriod}개</span>
          </p>
        </div>
        {s.creditPeriod && (
          <p className="text-right text-[12.5px] text-[#d8d3f5]">
            이번 기간
            <br />
            {fmtDate(s.creditPeriod.start)} ~ {fmtDate(s.creditPeriod.end)}
          </p>
        )}
      </section>
      <section className={`${card} px-4`}>
        {s.creditUses.length === 0 && <p className="py-4 text-[14px] text-[#6b6880]">이번 기간에 쓴 변경권이 없어요.</p>}
        {s.creditUses.map((c, i) => (
          <div key={i} className="flex items-center justify-between gap-3 border-b border-[#eeecf4] py-3 text-[14px] last:border-0">
            <span>{text(c)}</span>
            <b className={c.delta > 0 ? 'text-[#13623a]' : ''}>{c.delta > 0 ? '+1' : '−1'}</b>
          </div>
        ))}
      </section>
    </div>
  );
}

// 누를 곳이 없으면 버튼 모양(›) 없이 글만 (R8)
/**
 * '매주 월·목 오후 10:30–11:20' + 강사 이름 줄 — 정규 일정(KST 요일·시각)을 다음 실제 날짜로 바꿔 보여 주는 시간대(VIEW_TZ)의 요일·시각으로.
 * 같은 시각·강사끼리 요일을 묶고, 다르면 줄을 나눔
 */
function regularSlotText(slots: RegularSlot[], now: Date): { when: string; tutor: string; short: string }[] | null {
  if (slots.length === 0) return null;
  const today = formatInZone(now, 'Asia/Seoul').date;
  const groups = new Map<string, { days: number[]; text: string; tutor: string; start: string }>();
  for (const x of slots) {
    const base = new Date(`${today}T12:00:00+09:00`);
    const add = (x.weekday - base.getUTCDay() + 7) % 7;
    const d = new Date(base.getTime() + add * 86_400_000);
    const ymd = formatInZone(d, 'Asia/Seoul').date;
    const start = new Date(`${ymd}T${x.timeKst}:00+09:00`);
    const end = new Date(start.getTime() + x.minutes * 60_000);
    const a = formatInZone(start, VIEW_TZ);
    const text = ampmRange(a.time, formatInZone(end, VIEW_TZ).time);
    const key = `${text}|${x.tutor}`;
    const day = new Date(`${a.date}T00:00:00Z`).getUTCDay();
    const g = groups.get(key) ?? { days: [], text, tutor: x.tutor, start: ampm(a.time) };
    g.days.push(day);
    groups.set(key, g);
  }
  const order = (d: number) => (d + 6) % 7;   // 월요일부터
  return [...groups.values()].map((g) => {
    const days = [...new Set(g.days)].sort((p, q) => order(p) - order(q)).map((d) => '일월화수목금토'[d]).join('·');
    return { when: `매주 ${days} ${g.text}`, tutor: g.tutor, short: `${days} ${g.start}` };
  });
}

/** '시드니로' / '런던으로' (받침 있으면 '으로', ㄹ 받침은 '로') */
function withRo(w: string) {
  const c = w.charCodeAt(w.length - 1) - 0xac00;
  if (c < 0 || c > 11171) return `${w}로`;
  const jong = c % 28;
  return `${w}${jong === 0 || jong === 8 ? '로' : '으로'}`;
}
/** '내 정보' 시간대 목록: 지금 시간대 · 기기 시간대 · 수강생이 많은 곳 시간대 (중복 없이) */
const tzOptions = (cur: string, device: string | null) => [...new Set([cur, ...(device ? [device] : []), ...ZONE_ROWS.map((r) => r.timezone)])];
/** 'Australia/Sydney' → '시드니·캔버라 (호주)', 목록에 없으면 '리스본 (Europe/Lisbon)' */
const tzLabel = (tz: string) => {
  const n = zoneName(tz);
  return n === tz ? `${koZoneCity(tz)} (${tz})` : n;
};

/** 홈 '나의 누적 학습 시간' 카드 (대표 12/2 시안: 진행률 바 · 다음 목표 · 최근 달성 구간 메시지 · 달성 기록, 구간은 learned-milestones.ts) */
function LearnedBand({ minutes, onRecord }: { minutes: number; onRecord: () => void }) {
  const v = learnedView(minutes);
  return (
    <section aria-label="나의 누적 학습 시간" className={`${card} px-4 py-4`}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-[13px] font-medium text-[#55526a]">나의 누적 학습 시간</h2>
        <button type="button" onClick={onRecord} disabled={v.achieved.length === 0}
          className="-my-1.5 min-h-[32px] shrink-0 rounded-[8px] px-1.5 text-[12.5px] font-semibold text-[#5b3df0] hover:bg-[#f7f5fd] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#5b3df0] disabled:cursor-default disabled:text-[#c9c6d6] disabled:hover:bg-transparent">
          달성 기록 ›
        </button>
      </div>
      <p className="mt-1 text-[22px] font-extrabold text-[#1d1b2b]">{hm(minutes, true)}</p>
      <p className="mt-1.5 text-[14px] leading-relaxed text-[#1d1b2b]">{v.message}</p>
      <div role="progressbar" aria-label={v.next ? `다음 목표 ${v.next.hours}시간까지 진행률` : '진행률'} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(v.progress * 100)}
        className="mt-2.5 h-[6px] overflow-hidden rounded-full bg-[#e8e7ec]">
        <div className="h-full rounded-full bg-[#8fa98a]" style={{ width: `${Math.min(100, v.progress * 100)}%` }} />
      </div>
      {v.next && <p className="mt-2 text-[13px] text-[#55526a]">다음 목표: {v.next.hours}시간 · {hm(v.next.leftMin)} 남았어요!</p>}
    </section>
  );
}

/** '달성 기록 ›' 팝업: 달성한 구간만, 최신부터 */
function LearnedRecord({ minutes }: { minutes: number }) {
  const { achieved } = learnedView(minutes);
  return (
    <div className="grid gap-3">
      <h2 className="text-[18px] font-bold">달성 기록</h2>
      <ol className="grid gap-2.5">
        {achieved.map((x) => (
          <li key={x.hours} className={`${card} px-4 py-3.5`}>
            <p className="text-[15px] font-extrabold text-[#1d1b2b]">{x.hours}시간 달성</p>
            <p className="mt-1 text-[14px] leading-relaxed text-[#1d1b2b]">{x.message}</p>
          </li>
        ))}
      </ol>
    </div>
  );
}

/** 새 구간 달성 꽃가루 (약 3초, 한 번). 화면 누르기를 막지 않음 */
function Confetti({ onDone }: { onDone: () => void }) {
  const pieces = useMemo(() => Array.from({ length: 70 }, (_, i) => ({
    left: Math.random() * 100, delay: Math.random() * 0.6, dur: 2.2 + Math.random() * 1.2, drift: (Math.random() - 0.5) * 160,
    rot: Math.random() * 720 - 360, w: 6 + Math.random() * 5, round: i % 3 === 0,
    color: ['#8fa98a', '#5b3df0', '#f4b740', '#ef7d8c', '#7cc4f2', '#f6d365'][i % 6],
  })), []);
  useEffect(() => { const t = setTimeout(onDone, 3800); return () => clearTimeout(t); }, [onDone]);
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 z-30 overflow-hidden">
      <style>{`@keyframes edge-confetti{0%{transform:translate3d(0,-20px,0) rotate(0);opacity:1}85%{opacity:1}100%{transform:translate3d(var(--dx),105vh,0) rotate(var(--rot));opacity:0}}`}</style>
      {pieces.map((p, i) => (
        <span key={i} className="absolute top-0 block" style={{
          left: `${p.left}%`, width: p.w, height: p.round ? p.w : p.w * 0.45, background: p.color, borderRadius: p.round ? '50%' : 2,
          animation: `edge-confetti ${p.dur}s ${p.delay}s cubic-bezier(.25,.6,.45,1) forwards`, transform: 'translateY(-20px)',
          ['--dx' as string]: `${p.drift}px`, ['--rot' as string]: `${p.rot}deg`,
        } as React.CSSProperties} />
      ))}
    </div>
  );
}

const NotYet = () => <span className="text-[#8b88a0]">아직 작성 전이에요</span>;

/** 첫 수업 자기소개 7항목 (시안 student-intro-drafts B, 대표 11/29: 7개 모두 필수 · 맨 위 안내 한 줄 · 언제든 고침) */
const INTRO_TEXT: { key: 'job' | 'hobbies' | 'interests' | 'improve' | 'hopes'; label: string; ex: string; tall?: boolean }[] = [
  { key: 'job', label: '1. 직업', ex: '예: 마케팅 회사 다녀요' },
  { key: 'hobbies', label: '2. 취미', ex: '예: 러닝, 넷플릭스 보기' },
  { key: 'interests', label: '3. 관심사', ex: '예: 요즘 좋아하는 것, 빠져 있는 것' },
  { key: 'improve', label: '4. 영어에서 개선하고 싶은 부분', ex: '예: 어휘, 리딩, 리스닝, 스피킹, 라이팅, 발음', tall: true },
  { key: 'hopes', label: '5. 수업에서 바라는 점·분위기', ex: '예: 천천히 진행해 주셨으면 좋겠어요, 발음을 자세히 교정받고 싶어요', tall: true },
];
const INTRO_CORRECTION: [string, string][] = [['immediate', '바로바로 교정'], ['major_only', '큰 실수 위주만']];
const INTRO_STYLE: [string, string][] = [['textbook', '교재'], ['free_talking', '프리토킹'], ['not_sure', '아직 잘 모르겠음']];
function IntroSheet({ intro, onSave }: { intro: StudentIntro; onSave: (v: IntroInput) => Promise<void> }) {
  const [v, setV] = useState<Record<string, string>>(() => ({ ...intro.ko, correction_style: intro.correctionStyle ?? '', class_style: intro.classStyle ?? '' }));
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const empty = (k: string) => !(v[k] ?? '').trim();
  const missing = [...INTRO_TEXT.map((f) => f.key), 'correction_style', 'class_style'].filter(empty);
  const miss = (k: string, msg: string) => tried && empty(k) && <p className="text-[13px] font-semibold text-[#c0392b]">{msg}</p>;
  const field = 'w-full rounded-[10px] border border-[#e6e3ef] bg-white px-3 py-2.5 text-[15px] text-[#1d1b2b] placeholder:text-[#a9a6b8]';
  const chip = (on: boolean) => `min-h-[42px] rounded-[10px] border px-3.5 text-[14px] font-bold ${on ? 'border-[#5b3df0] bg-[#5b3df0] text-white' : 'border-[#e6e3ef] bg-white text-[#1d1b2b]'}`;
  async function submit() {
    setTried(true);
    if (missing.length) return;
    setBusy(true); setErr('');
    try {
      await onSave({ job: v.job, hobbies: v.hobbies, interests: v.interests, improve: v.improve, hopes: v.hopes, correction_style: v.correction_style, class_style: v.class_style,
        correction_note: v.correction_note ?? '', class_style_note: v.class_style_note ?? '' });
    } catch (e) { setErr(e instanceof Error ? e.message : '저장하지 못했어요.'); } finally { setBusy(false); }
  }
  return (
    <div className="grid gap-4">
      <h2 className="text-[19px] font-extrabold">자기소개</h2>
      <p className="rounded-[10px] border border-[#5b3df0] bg-white px-3 py-2.5 text-[14px] font-bold text-[#5b3df0]">한국어로 써 주시면 영어로 옮겨 강사님께 전해 드려요.</p>
      {INTRO_TEXT.map((f) => (
        <div key={f.key} className="grid gap-1.5">
          <label htmlFor={`intro-${f.key}`} className="text-[14px] font-bold">{f.label}</label>
          {f.tall
            ? <textarea id={`intro-${f.key}`} rows={2} maxLength={1000} value={v[f.key] ?? ''} placeholder={f.ex} onChange={(e) => setV({ ...v, [f.key]: e.target.value })} className={field} />
            : <input id={`intro-${f.key}`} maxLength={1000} value={v[f.key] ?? ''} placeholder={f.ex} onChange={(e) => setV({ ...v, [f.key]: e.target.value })} className={field} />}
          {miss(f.key, '이 칸을 써 주세요')}
        </div>
      ))}
      <div className="grid gap-1.5">
        <span className="text-[14px] font-bold">6. 수업 중 교정은 어떻게 받는 게 편하세요?</span>
        <div className="flex flex-wrap gap-1.5">{INTRO_CORRECTION.map(([k, l]) => <button key={k} type="button" aria-pressed={v.correction_style === k} onClick={() => setV({ ...v, correction_style: k })} className={chip(v.correction_style === k)}>{l}</button>)}</div>
        {miss('correction_style', '하나를 골라 주세요')}
        <input id="intro-correction_note" aria-label="교정 방식 더 하고 싶은 말" maxLength={1000} value={v.correction_note ?? ''} placeholder="더 하고 싶은 말 (선택)" onChange={(e) => setV({ ...v, correction_note: e.target.value })} className={field} />
      </div>
      <div className="grid gap-1.5">
        <span className="text-[14px] font-bold">7. 선호하는 수업 스타일</span>
        <div className="flex flex-wrap gap-1.5">{INTRO_STYLE.map(([k, l]) => <button key={k} type="button" aria-pressed={v.class_style === k} onClick={() => setV({ ...v, class_style: k })} className={chip(v.class_style === k)}>{l}</button>)}</div>
        {miss('class_style', '하나를 골라 주세요')}
        <input id="intro-class_style_note" aria-label="수업 스타일 더 하고 싶은 말" maxLength={1000} value={v.class_style_note ?? ''} placeholder="더 하고 싶은 말 (선택)" onChange={(e) => setV({ ...v, class_style_note: e.target.value })} className={field} />
      </div>
      {err && <p className="text-[13px] font-semibold text-[#c0392b]">{err}</p>}
      <button type="button" disabled={busy} onClick={submit} className="min-h-[50px] rounded-[12px] bg-[#5b3df0] text-[15px] font-extrabold text-white disabled:opacity-60">제출</button>
    </div>
  );
}

function InfoBlock({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid border-t border-[#eeecf4] py-2.5 first-of-type:border-0">
      <span className="mb-0.5 text-[12px] font-bold text-[#69667c]">{label}</span>
      <span className="text-[14px]">{children}</span>
    </div>
  );
}

function LinkRow({ label, value, valueClass = 'font-semibold', onClick }: { label: string; value: string; valueClass?: string; onClick?: () => void }) {
  if (!onClick) return (
    <div className="flex min-h-[52px] w-full items-center justify-between border-t border-[#eeecf4] text-[14px] first:border-0">
      <span className="text-[#55526a]">{label}</span>
      <span className={valueClass}>{value}</span>
    </div>
  );
  return (
    <button type="button" onClick={onClick} className="flex min-h-[52px] w-full items-center justify-between border-t border-[#eeecf4] text-left text-[14px] first:border-0">
      <span className="text-[#55526a]">{label}</span>
      <span className={valueClass}>
        {value} <span className="font-normal text-[#8b88a0]">›</span>
      </span>
    </button>
  );
}

function Switch({ label, sub, on, disabled, onChange }: { label: string; sub?: string; on: boolean; disabled: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className="flex min-h-[56px] items-center justify-between border-t border-[#eeecf4] py-2 text-left text-[15px] first-of-type:border-0"
    >
      <span className="grid">
        <span className="text-[14px] font-bold">{label}</span>
        {sub && <span className="text-[12.5px] text-[#69667c]">{sub}</span>}
      </span>
      <span className={`relative h-7 w-[46px] flex-none rounded-full transition-colors ${on ? 'bg-[#5b3df0]' : 'bg-[#dcd8e8]'}`}>
        <span className={`absolute top-[3px] h-[22px] w-[22px] rounded-full bg-white transition-all ${on ? 'right-[3px]' : 'left-[3px]'}`} />
      </span>
    </button>
  );
}

function PreviewChip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} className={`min-h-[32px] rounded-full border px-2.5 text-[12px] font-semibold ${on ? 'border-[#5c4a00] bg-[#5c4a00] text-white' : 'border-[#e0cf8a] bg-white'}`}>
      {children}
    </button>
  );
}

function TabPage({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-3 px-4 lg:max-w-[720px] lg:px-0">
      <h1 className="text-[22px] font-bold">{title}</h1>
      {children}
    </div>
  );
}

function Sheet({ onClose, children, wide }: { onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  return (
    <div className="fixed inset-0 z-20 flex flex-col bg-black/40" onClick={onClose}>
      <div className="flex min-h-0 flex-1 items-end justify-center lg:items-center">
      <div role="dialog" aria-modal className={`max-h-[min(90dvh,100%)] w-full ${wide ? 'max-w-[520px] lg:max-w-[860px]' : 'max-w-[520px]'} overflow-y-auto rounded-t-[22px] bg-[#f6f5fa] p-5 lg:rounded-[22px]`} onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <ZoneBar />
          </div>
          <button type="button" aria-label="닫기" onClick={onClose} className="-mr-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[22px] leading-none text-[#55526a] hover:bg-[#ebe8f5]">
            ✕
          </button>
        </div>
        {children}
      </div>
      </div>
    </div>
  );
}

function RequestDetail({ r, busy, onWithdraw, onPick, onDecline, calendar }: {
  r: StudentRequest; busy?: boolean; onWithdraw?: (id: string) => void;
  /** 강사 제안 시간 확정 (H26(134)). 실패하면 오류 글 */
  onPick?: (requestId: string, candidateId: string) => Promise<string | null>;
  onDecline?: (requestId: string) => void;
  calendar?: CalendarEvent | null;
}) {
  const [asking, setAsking] = useState(false);
  const [declining, setDeclining] = useState(false);
  const [sel, setSel] = useState<string | null>(null);
  const [pickErr, setPickErr] = useState<string | null>(null);
  // 강사 확정 전에만 신청 취소 (대표 11/9)
  const open = r.kind === 'makeup' && (r.status === 'tutor_reviewing' || r.status === 'admin_reviewing' || r.status === 'choosing' || r.status === 'rescheduling');
  const choosing = r.status === 'choosing';
  const picked = choosing ? r.suggested?.find((x) => x.id === sel && x.ok) ?? null : null;
  // 신청 → 강사 확인 → 최종 확정(운영진). 지금 단계는 주황, 끝난 단계는 보라 (11/3 점검 ②: 누가 확인 중인지)
  // 강사가 시간을 제안했으면 신청 → 강사 제안 → 확정 (H26(134))
  const steps = r.suggested ? ['신청', '강사 제안', r.status === 'rescheduling' ? '일정 조율' : '확정']
    : r.status === 'rescheduling' ? ['신청', '강사 확인', '일정 조율'] : ['신청', '강사 확인', '최종 확정'];
  const at = r.status === 'tutor_reviewing' ? 1 : r.status === 'admin_reviewing' || r.status === 'rescheduling' || r.status === 'choosing' ? 2 : 3;
  return (
    <div className="grid gap-3.5">
      <h2 className="text-[18px] font-bold">{reqTitle(r)}</h2>
      <section className={`${card} grid gap-3.5 p-4`}>
        <div className="flex items-center justify-between">
          <span className="text-[13px] text-[#55526a]">지금 상태</span>
          <span className={`rounded-full px-3 py-1 text-[13px] font-semibold ${STATUS_STYLE[r.status]}`}>{REQUEST_STATUS_LABEL[r.status]}</span>
        </div>
        {/* 상황별 안내 (추가 요청 6): 지금 무엇을 기다리는지, 다음에 누가 연락하는지 */}
        {r.status === 'tutor_reviewing' && <p className="text-[13.5px] leading-relaxed text-[#55526a]">강사님이 확인하고 확정하면 일정에 바로 들어가요.</p>}
        {r.status === 'admin_reviewing' && <p className="text-[13.5px] leading-relaxed text-[#55526a]">강사님 확인이 끝났어요. 운영진이 최종 확정하면 일정에 바로 들어가요.</p>}
        {r.status === 'rescheduling' && (r.suggested
          ? <p className="text-[13.5px] leading-relaxed text-[#7a1d12]">운영진이 다른 일정을 조율해서 카카오톡으로 알려 드릴게요.</p>
          : <p className="text-[13.5px] leading-relaxed text-[#7a1d12]">강사님이 고른 날짜에는 어렵다고 했어요. 운영진이 다른 일정을 조율해서 카카오톡으로 알려 드릴게요. 따로 하실 일은 없어요.</p>)}
        {r.status === 'confirmed' && r.confirmedAt && r.suggested && (
          <div className="grid gap-1">
            <p role="status" className="rounded-[12px] bg-[#e3f5ea] px-3.5 py-3 text-[16px] font-bold text-[#13623a]">✓ 보강 확정 · {whenText(r.confirmedAt)}</p>
            {calendar && <AddToCalendar ev={calendar} google="구글 캘린더에 추가" file="애플·삼성 캘린더에 추가" />}
          </div>
        )}
        {r.status === 'canceled' && <p className="text-[13.5px] leading-relaxed text-[#55526a]">확정됐던 보강 수업이 취소됐어요. 취소 때 안내된 규칙(변경권·보강 가능 여부)에 따라 처리됐어요.</p>}
        {r.status !== 'expired' && r.status !== 'withdrawn' && <ol className="flex gap-1.5">
          {steps.map((t, i) => (
            <li key={t} className="flex-1 text-center">
              <div className={`h-1.5 rounded ${i < at ? 'bg-[#5b3df0]' : i === at ? 'bg-[#f0a33a]' : 'bg-[#e6e3ef]'}`} />
              <span className={`mt-1.5 block text-[12px] ${i <= at ? 'font-semibold' : 'text-[#8b88a0]'}`}>{t}</span>
            </li>
          ))}
        </ol>}
      </section>
      {choosing && r.suggested && (
        <section className={`${card} grid gap-2.5 p-4`}>
          <h3 className="text-[15px] font-bold">강사님이 제안한 시간</h3>
          <div role="radiogroup" aria-label="강사님이 제안한 시간" className="grid gap-2">
            {r.suggested.map((x) => {
              const on = sel === x.id && x.ok;
              return (
                <button key={x.id} type="button" role="radio" aria-checked={on} disabled={busy || !x.ok}
                  onClick={() => { setSel(x.id); setPickErr(null); }}
                  className={`flex min-h-[56px] items-center gap-3 rounded-[12px] border px-3.5 py-2.5 text-left disabled:opacity-50 ${on ? 'border-[#5b3df0] bg-[#efeaff]' : 'border-[#e6e3ef] bg-white'}`}>
                  <span aria-hidden className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-[11px] ${on ? 'border-[#5b3df0] bg-[#5b3df0] text-white' : 'border-[#b9b4cc] text-transparent'}`}>●</span>
                  <span className="flex-1">
                    <span className="block text-[16px] font-bold">{whenText(x.startsAt)}</span>
                    {!x.ok && <span className="block text-[12.5px] font-semibold text-[#b3261e]">이 시간은 이제 선택할 수 없어요</span>}
                  </span>
                </button>
              );
            })}
          </div>
          {pickErr && <p role="alert" className="text-[13.5px] font-semibold text-[#b3261e]">{pickErr}</p>}
          <button type="button" disabled={busy || !picked || !onPick}
            onClick={async () => { if (picked && onPick) setPickErr(await onPick(r.id, picked.id)); }}
            className="min-h-[50px] rounded-[14px] bg-[#5b3df0] px-3 text-[15px] font-bold text-white disabled:opacity-40">
            {busy ? '확정하는 중…' : picked ? `이 시간으로 확정 · ${whenText(picked.startsAt)}` : '이 시간으로 확정'}
          </button>
          {onDecline && (declining ? (
            <div className="grid gap-2 rounded-[12px] bg-[#f6f5fa] p-3">
              <p className="text-[14px] font-bold">운영진에게 다른 일정을 요청할까요?</p>
              <button type="button" disabled={busy} onClick={() => onDecline(r.id)} className="min-h-[46px] rounded-[12px] bg-[#5b3df0] text-[14.5px] font-bold text-white disabled:opacity-50">요청하기</button>
              <button type="button" disabled={busy} onClick={() => setDeclining(false)} className="min-h-[42px] rounded-[12px] border border-[#d9d5e8] bg-white text-[14px] font-semibold text-[#55526a]">돌아가기</button>
            </div>
          ) : (
            <button type="button" disabled={busy} onClick={() => setDeclining(true)} className="min-h-[46px] rounded-[14px] border border-[#d9d5e8] bg-white text-[14.5px] font-semibold text-[#1d1b2b] disabled:opacity-50">
              제안한 시간이 모두 안 돼요
            </button>
          ))}
        </section>
      )}
      {r.candidates.length > 0 && !r.suggested && (
        <section className={`${card} grid gap-2.5 p-4`}>
          <h3 className="text-[15px] font-bold">내가 고른 날짜</h3>
          {r.candidates.map((d, i) => (
            <div key={i} className="flex items-center gap-3 rounded-[12px] border border-[#e6e3ef] px-3.5 py-3">
              <span className="text-[12px] font-bold text-[#5b3df0]">{i + 1}</span>
              <span className="text-[16px] font-bold">{whenText(d)}</span>
            </div>
          ))}
        </section>
      )}
      <section className={`${card} grid gap-2 p-4 text-[14px]`}>
        {r.originalAt && (
          <div className="flex justify-between gap-3">
            <span className="shrink-0 text-[#55526a]">원래 수업</span>
            <span className="text-right">
              {r.originalTimeKnown === false ? kstDateOnly(r.originalAt) : whenText(r.originalAt)}
              {r.compensation ? ' · 강사 사정으로 취소' : ''}
            </span>
          </div>
        )}
        {(r.tutor || r.originalTutor) && (
          <div className="flex justify-between gap-3">
            <span className="shrink-0 text-[#55526a]">담당 강사</span>
            <span className="text-right">{r.tutor ?? r.originalTutor}</span>
          </div>
        )}
        {r.status === 'confirmed' && r.confirmedAt && !r.suggested && (
          <div className="flex justify-between gap-3">
            <span className="shrink-0 text-[#55526a]">확정 날짜</span>
            <b className="text-right">{whenText(r.confirmedAt)}</b>
          </div>
        )}
        {r.note && (
          <div className="flex justify-between gap-3">
            <span className="shrink-0 text-[#55526a]">내용</span>
            <span className="text-right">{r.note}</span>
          </div>
        )}
        <div className="flex justify-between">
          <span className="text-[#55526a]">신청한 날</span>
          <span className="text-right">{whenText(r.createdAt)}</span>
        </div>
      </section>
      {open && onWithdraw && (
        asking ? (
          <section className={`${card} grid gap-2 p-4`}>
            <p className="text-[15px] font-bold">신청을 취소할까요?</p>
            <button type="button" disabled={busy} onClick={() => onWithdraw(r.id)} className="min-h-[48px] rounded-[14px] bg-[#5b3df0] text-[15px] font-bold text-white disabled:opacity-50">신청 취소하기</button>
            <button type="button" disabled={busy} onClick={() => setAsking(false)} className="min-h-[44px] rounded-[14px] border border-[#d9d5e8] text-[14px] font-semibold text-[#55526a]">돌아가기</button>
          </section>
        ) : (
          <button type="button" onClick={() => setAsking(true)} className="mx-auto min-h-[40px] px-3 text-[13.5px] text-[#55526a] underline">신청 취소</button>
        )
      )}
    </div>
  );
}

/** 공지 한 줄: 제목 · 날짜 · 미확인/확인함 (새 공지 = 작은 빨간 N) */
function NoticeRow({ n, onOpen }: { n: StudentNotice; onOpen: (id: string) => void }) {
  return (
    <button type="button" onClick={() => onOpen(n.id)} className="flex min-h-[52px] w-full items-center gap-2 border-t border-[#eeecf4] py-2.5 text-left first:border-0">
      {!n.read && <span aria-label="새 공지" className="shrink-0 text-[11px] font-extrabold text-[#d93025]">N</span>}
      <span className="min-w-0 flex-1 break-keep text-[14px] font-semibold">{n.title}</span>
      <span className="shrink-0 text-[12px] text-[#6b6880]">{n.startsOn.replaceAll('-', '.')}</span>
      <span className={`shrink-0 text-[12px] font-semibold ${n.read ? 'text-[#6b6880]' : 'text-[#d93025]'}`}>{n.read ? '확인함' : '미확인'}</span>
    </button>
  );
}
/** 홈 공지 한 줄 (대표 12/2): 안 읽은 공지 중 최신 1개 제목 + '외 N건' + 그 공지 날짜. 다 읽었으면 '새로운 공지가 없어요.' 누르면 전체 목록 (목록만 열어서는 읽음 아님) */
function NoticeBar({ notices, onAll }: { notices: StudentNotice[]; onAll: () => void }) {
  const unread = notices.filter((n) => !n.read); // 이미 최신 등록순 (student_notices)
  const top = unread[0];
  return (
    <button type="button" aria-label="공지사항 전체 보기" onClick={onAll} disabled={notices.length === 0}
      className={`${card} flex min-h-[52px] w-full items-center gap-2 px-4 text-left text-[14px] disabled:cursor-default`}>
      <span className="shrink-0 font-bold">공지사항</span>
      {top ? (
        <>
          <span aria-label="새 공지" className="shrink-0 text-[11px] font-extrabold text-[#d93025]">N</span>
          <span className="min-w-0 flex-1 truncate">{top.title}</span>
          {unread.length > 1 && <span className="shrink-0 text-[12px] text-[#6b6880]">외 {unread.length - 1}건</span>}
          <span className="shrink-0 text-[12px] text-[#6b6880]">{top.startsOn.replaceAll('-', '.')}</span>
          <span className="shrink-0 text-[#8b88a0]">›</span>
        </>
      ) : (
        <>
          <span className="min-w-0 flex-1 truncate text-[#6b6880]">새로운 공지가 없어요.</span>
          {notices.length > 0 && <span className="shrink-0 text-[12.5px] font-semibold text-[#5b3df0]">전체 보기 ›</span>}
        </>
      )}
    </button>
  );
}
function NoticeList({ notices, onOpen }: { notices: StudentNotice[]; onOpen: (id: string) => void }) {
  return (
    <div className="grid gap-2">
      <h2 className="text-[18px] font-bold">공지사항</h2>
      <div>{notices.map((n) => <NoticeRow key={n.id} n={n} onOpen={onOpen} />)}</div>
    </div>
  );
}
function NoticeDetail({ n }: { n: StudentNotice }) {
  return (
    <div className="grid gap-2">
      <p className="text-[12px] text-[#6b6880]">{n.startsOn.replaceAll('-', '.')}</p>
      <h2 className="text-[18px] font-bold">{n.title}</h2>
      <p className="whitespace-pre-line break-keep text-[14px] leading-relaxed text-[#3d3a52]">{n.body}</p>
    </div>
  );
}

function Payments({ payments, todayKst }: { payments: PaymentSummary[]; todayKst: KstDate }) {
  // 금액·카드 정보는 보여 주지 않음 (POL-PAY-11). 카드 영수증은 아임웹 주문조회로
  return (
    <div className="grid gap-3.5">
      <h2 className="text-[18px] font-bold">수강권 / 결제 내역</h2>
      {payments.length === 0 && <p className={`${card} px-4 py-5 text-center text-[14px] text-[#6b6880]`}>수강권 기록이 없어요.</p>}
      {payments.map((p) => (
        <section key={p.id} className={`${card} grid gap-2.5 p-4 text-[14px]`}>
          <div className="flex items-center justify-between">
            <h3 className="text-[15px] font-bold">{{ current: '현재 수강권', next: '다음 수강권', past: '지난 수강권' }[passKind(p, todayKst)]}</h3>
            <span className={`rounded-full px-2.5 py-1 text-[12px] font-semibold ${p.paid ?? p.confirmedOn ? 'bg-[#e3f5ea] text-[#13623a]' : 'bg-[#fff1d6] text-[#8a5300]'}`}>
              {p.paid ?? p.confirmedOn ? '결제 완료' : '결제 확인 중'}
            </span>
          </div>
          <Row k="수강권" v={p.product} />
          <Row k="수강 기간" v={`${fmtDate(p.periodStart)} ~ ${fmtDate(p.periodEnd)}`} />
          {p.method && <Row k="결제 방법" v={PAYMENT_METHOD_LABEL[p.method]} />}
          {p.confirmedOn && <Row k="결제 확인일" v={fmtDate(p.confirmedOn)} />}
        </section>
      ))}
    </div>
  );
}

function Points({ history }: { history: ReturnType<typeof pointsHistory> }) {
  return (
    <div className="grid gap-3.5">
      <h2 className="text-[18px] font-bold">적립금 내역</h2>
      <section className="flex items-center justify-between rounded-[18px] bg-[#1b1442] p-4 text-white">
        <div>
          <p className="text-[13px] text-[#c9c0ff]">사용할 수 있는 적립금</p>
          <p className="mt-0.5 text-[26px] font-bold text-white">{won(history.balance)}</p>
        </div>
        <p className="text-right text-[12px] leading-relaxed text-[#d8d3f5]">
          유효기간 없음
          <br />
          재등록 결제 때 사용
        </p>
      </section>
      <section className={`${card} px-4`}>
        {history.rows.map((r) => (
          <div key={r.id} className="grid grid-cols-[1fr_auto] gap-x-3 border-b border-[#eeecf4] py-3 last:border-0">
            <span className="text-[14px]">{r.reason}</span>
            <b className={`text-right text-[14px] ${r.signed > 0 ? 'text-[#13623a]' : ''}`}>
              {r.signed > 0 ? '+' : '−'}
              {won(Math.abs(r.signed))}
            </b>
            <span className="text-[12px] text-[#6b6880]">{fmtDate(r.on)}</span>
            <span className="text-right text-[12px] text-[#6b6880]">잔액 {won(r.balanceAfter)}</span>
          </div>
        ))}
      </section>
      <p className="text-[12px] leading-relaxed text-[#55526a]">사용 신청은 재등록할 때 해요. 결제가 취소·환불되면 사용한 적립금은 다시 돌아와요.</p>
    </div>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex justify-between gap-3">
      <span className="text-[#55526a]">{k}</span>
      <span className="text-right">{v}</span>
    </div>
  );
}

/** 겨울 특별 변경권 보강 기한과 수강 종료일 중 늦은 날 */
const seasonMax = (season: KstDate | null | undefined, end: KstDate): KstDate => (season && season > end ? season : end);

/** 날짜 '2026-12-01' → '12/1' */
const monthDay = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;

/** 수업 하나를 취소하면 어떻게 되는지 한 줄 (목록 줄 아래 · 여러 수업 요약 공통) */
const outcomeText = (d: { ok: boolean; consumesLesson?: boolean; timing?: string; usesCredit?: boolean; usesSeason?: boolean }) =>
  !d.ok ? '취소 불가' : d.consumesLesson ? (d.timing === 'late' ? '6시간 이내 · 1회 차감 · 보강 없음' : '변경권 없음 · 1회 차감 · 보강 없음')
    : d.usesSeason ? '겨울 특별 변경권 1개 · 보강 가능'
    : d.usesCredit ? '변경권 1개 · 보강 가능' : '변경권 그대로 · 보강 가능';

function CancelSheet(props: {
  lessons: StudentLesson[];
  lessonId: string | null;
  onPick: (id: string) => void;
  now: Date;
  /** 지금 기간 변경권 (기간 목록이 없는 옛 DB 용) */
  creditsLeft: number;
  /** 모든 기간의 변경권 — 수업 날짜가 속한 기간으로 판정 (R-12) */
  creditPeriods?: CreditPeriod[];
  /** 중간에 멈춘 뒤 다시 고른 상태로 열 때 (R-02): 남은 수업 id + 안내 */
  initialMany?: string[];
  notice?: string | null;
  finalEndDate: KstDate;
  /** 보강 기한 = 수강 종료일 */
  makeupUntil: KstDate;
  holidays: ReadonlySet<KstDate>;
  /** 겨울 특별 변경권 (H26(220)) — 없으면 null */
  season: SeasonCredits | null;
  regularLeft: number;
  totalLeft: number;
  busy: boolean;
  onConfirm: (l: StudentLesson) => void;
  /** 여러 수업 한 번에 (추가 요청 2) */
  onConfirmMany?: (ls: StudentLesson[]) => void;
  onClose: () => void;
}) {
  const [checked, setChecked] = useState(false);
  const [many, setMany] = useState<Set<string>>(() => new Set(props.initialMany ?? []));
  // 한 번 누르면 그 수업 하나만 취소, 여러 수업은 '여러 수업 한 번에 취소'를 눌러야 체크 칸이 나옴 (대표 11/8)
  const [multi, setMulti] = useState(() => (props.initialMany?.length ?? 0) > 0);
  const [manyChecked, setManyChecked] = useState(false);
  const lesson = props.lessons.find((l) => l.id === props.lessonId);
  const periods = props.creditPeriods ?? [];
  /** 그 수업 날짜가 속한 기간의 변경권 (R-12) */
  const creditsOf = (l: StudentLesson) => creditsForDate(periods, instantToKstDate(l.startsAt), props.creditsLeft);

  if (!lesson) {
    // 여러 수업 고르기: 시간순으로, 각 수업이 속한 기간의 변경권을 차례로 차감해 미리 계산 (DB 도 같은 순서·같은 기간 규칙, R-12)
    const picked = props.lessons.filter((l) => many.has(l.id));
    const plan = planCancelMany(picked, { now: props.now, finalEndDate: props.finalEndDate, creditsLeft: props.creditsLeft, creditPeriods: periods, holidays: props.holidays, season: props.season });
    const { uses, seasonUses, consumes, makeups } = plan;
    const bad = plan.items.filter((x) => !x.decision.ok);
    const toggleMany = (id: string) => setMany((prev) => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; });
    return (
      <div className="grid gap-3">
        <h2 className="text-[18px] font-bold">{multi ? '취소할 수업을 모두 골라 주세요' : '취소할 수업을 골라 주세요'}</h2>
        {props.lessons.map((l) => {
          const on = many.has(l.id);
          const alone = planCancelMany([l], { now: props.now, finalEndDate: props.finalEndDate, creditsLeft: props.creditsLeft, creditPeriods: periods, holidays: props.holidays, season: props.season }).items[0]?.decision;
          const showCheck = multi && !!props.onConfirmMany && l.kind !== 'compensation';
          return (
            <div key={l.id} className={`${card} flex min-h-[56px] items-center gap-2 pl-3 pr-4 ${on ? 'border-[#5b3df0] bg-[#f6f3ff]' : ''}`}>
              {showCheck && (
                <input type="checkbox" aria-label={`${whenText(l.startsAt)} 함께 취소`} checked={on} onChange={() => toggleMany(l.id)} className="h-5 w-5 shrink-0 accent-[#5b3df0]" />
              )}
              <button type="button" onClick={() => (showCheck ? toggleMany(l.id) : props.onPick(l.id))} className="flex min-h-[56px] min-w-0 flex-1 items-center justify-between gap-2 py-1.5 text-left">
                <span className="min-w-0">
                  <span className="block text-[15px] font-semibold">{whenText(l.startsAt)}</span>
                  {/* 누르면 어떻게 되는지 미리 (설명 문장 대신) */}
                  {alone && <span className={`block text-[12.5px] ${alone.ok && alone.consumesLesson ? 'font-bold text-[#b3261e]' : 'text-[#55526a]'}`}>{outcomeText(alone)}</span>}
                </span>
                {!showCheck && <span className="shrink-0 text-[#6b6880]">›</span>}
              </button>
            </div>
          );
        })}
        {props.onConfirmMany && props.lessons.some((l) => l.kind !== 'compensation') && (
          <button type="button" onClick={() => { setMulti(!multi); if (multi) { setMany(new Set()); setManyChecked(false); } }}
            className="min-h-[44px] text-center text-[14px] font-bold text-[#3a22b0]">
            {multi ? '한 개씩 취소 ›' : '여러 수업 한 번에 취소 ›'}
          </button>
        )}
        {props.notice && <p className="rounded-[12px] border border-[#f3c2bb] bg-[#fff1ef] px-3.5 py-2.5 text-[13.5px] leading-relaxed text-[#7a1d12]">{props.notice}</p>}
        {picked.length > 0 && props.onConfirmMany && (
          <section className={`${card} sticky bottom-0 z-10 grid gap-2 p-3.5 shadow-[0_-6px_16px_rgba(27,20,66,0.12)]`}>
            <p className="text-[15px] font-bold">선택한 수업 {picked.length}회{seasonUses ? ` · 겨울 특별 변경권 ${seasonUses}개` : ''} · 변경권 {uses}개 사용</p>
            {/* 기간별 잔여 (R-12): 수업이 속한 기간마다 차감 전 → 후 */}
            <p className="text-[12.5px] text-[#55526a]">
              {plan.periods.map((p) => `${p.start && p.end ? `${fmtDate(p.start)}~${fmtDate(p.end)} 기간 ` : ''}변경권 ${p.before}개 → ${p.after}개`).join(' · ')}
            </p>
            <ul className="grid gap-1 text-[13px] text-[#1d1b2b]">
              {plan.items.map(({ lesson: l, decision: d }) => (
                <li key={l.id} className="flex justify-between gap-2">
                  <span>{whenText(l.startsAt)}</span>
                  <b className={d.ok && d.consumesLesson ? 'text-[#b3261e]' : ''}>{outcomeText(d)}</b>
                </li>
              ))}
            </ul>
            {/* R-04: 보강 권리가 생기는 수업이 있을 때만 보강 신청 안내 */}
            <p className="text-[12.5px] text-[#55526a]">취소 뒤 남은 수업 {props.totalLeft}회 → {props.totalLeft - consumes}회{makeups ? ` (보강 ${makeups}회 포함). 보강 날짜는 취소 뒤 ‘보강 신청’에서 골라 주세요.` : '.'}</p>
            {consumes > 0 && (
              <label className="flex min-h-[44px] items-start gap-2.5 text-[14px] leading-normal">
                <input type="checkbox" checked={manyChecked} onChange={(e) => setManyChecked(e.target.checked)} className="mt-0.5 h-5 w-5 accent-[#b3261e]" />
                {consumes}회는 보강 없이 수업이 차감된다는 것을 확인했어요
              </label>
            )}
            <button type="button" disabled={props.busy || bad.length > 0 || (consumes > 0 && !manyChecked)} onClick={() => props.onConfirmMany!(picked)}
              className={`min-h-[52px] rounded-[14px] text-[16px] font-bold text-white disabled:opacity-40 ${consumes > 0 ? 'bg-[#b3261e]' : 'bg-[#5b3df0]'}`}>
              {picked.length}회 취소하기
            </button>
            {bad.length > 0 && <p className="text-[12.5px] text-[#b3261e]">취소할 수 없는 수업이 있어요. 체크를 풀어 주세요.</p>}
          </section>
        )}
      </div>
    );
  }

  const creditsNow = creditsOf(lesson);   // 그 수업 날짜가 속한 기간의 변경권 (R-12)
  const d = cancelPreview({ lesson, now: props.now, finalEndDate: props.finalEndDate, creditsLeft: creditsNow, holidays: props.holidays, season: props.season }, null);
  const title = `${whenText(lesson.startsAt)} 수업을 취소할까요?`;

  if (!d.ok) {
    const msg =
      d.reason === 'policy_pending' ? '보상수업 변경·취소는 카카오톡으로 문의해 주세요.' : d.reason === 'already_started' ? '이미 시작한 수업은 취소할 수 없어요.' : '수강기간이 지난 수업이에요.';
    return (
      <div className="grid gap-3">
        <h2 className="text-[18px] font-bold">{title}</h2>
        <p className="text-[14px]">{msg}</p>
      </div>
    );
  }

  const needsCheck = d.consumesLesson; // 수업이 차감되면 한 번 더 확인
  const late = d.timing === 'late';
  // 정보 줄이기 (대표 11/8): 평소와 다른 것만 보여 줌 — 수업이 차감될 때만 '수업 횟수', 변경권을 쓸 때만 '변경권'
  const rows: [string, string][] = [
    ...(d.consumesLesson ? [['수업 횟수', '1회 차감'] as [string, string]] : []),
    ...(d.usesCredit ? [['변경권', `1개 사용 (${creditsNow}개 → ${creditsNow - 1}개)`] as [string, string]] : []),
    ...(d.usesSeason && props.season ? [['겨울 특별 변경권', `1개 사용 (${props.season.left}개 → ${props.season.left - 1}개)`] as [string, string]] : []),
    // 한국 공휴일 수업 (H26(138)): 변경권 줄이 아예 안 보이던 것 → 차감 안 된다는 한 줄
    ...(d.status === 'Student canceled in advance (public holiday)' ? [['변경권', '차감 안 됨 (공휴일 취소)'] as [string, string]] : []),
    ['보강', d.makeupAllowed ? `~${endDay(seasonMax(d.usesSeason ? props.season?.makeupUntil : null, lesson.finalEndDate ?? props.makeupUntil))}까지 가능` : '불가'],
    ...(d.consumesLesson ? [['변경권', late ? '그대로 (차감 안 됨)' : '없음'] as [string, string]] : []),
  ];

  return (
    <div className="grid gap-3.5">
      <h2 className="text-[19px] font-bold">{late ? '수업 시작까지 6시간 이내예요. 그래도 취소할까요?' : title}</h2>
      <section className={`grid gap-2 rounded-[14px] p-3.5 text-[14px] leading-normal ${needsCheck ? 'border border-[#f3c2bb] bg-[#fff1ef] text-[#7a1d12]' : 'bg-[#f1eefc]'}`}>
        {rows.map(([a, b]) => (
          <div key={a} className="flex justify-between gap-3">
            <span className={`shrink-0 ${needsCheck ? 'text-[#7a1d12]' : ''}`}>{a}</span>
            <b className={`text-right ${needsCheck ? 'text-[#7a1d12]' : ''}`}>{b}</b>
          </div>
        ))}
      </section>
      {late && <p className="text-[14px] leading-relaxed">그래도 미리 알려주시면 강사님이 기다리지 않아도 돼요.</p>}
      {needsCheck && !late && (
        <label className="flex min-h-[44px] items-start gap-2.5 text-[14px] leading-normal">
          <input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} className="mt-0.5 h-5 w-5 accent-[#b3261e]" />
          수업 1회가 차감되고 보강이 없다는 것을 확인했어요
        </label>
      )}
      <button
        type="button"
        disabled={(needsCheck && !late && !checked) || props.busy}
        onClick={() => props.onConfirm(lesson)}
        className={`min-h-[52px] rounded-[14px] text-[16px] font-bold text-white disabled:opacity-40 ${needsCheck ? 'bg-[#b3261e]' : 'bg-[#5b3df0]'}`}
      >
        {late ? '취소할게요' : needsCheck ? '1회 차감하고 취소' : '취소하고 보강 시간 고르기'}
      </button>
      <button type="button" onClick={props.onClose} className="min-h-[44px] text-[14px] text-[#55526a]">
        {late ? '돌아가기' : '취소 안 함'}
      </button>
    </div>
  );
}

// 작은 회색 ? — 마우스 올리기·클릭·터치·키보드 포커스로 열림, 카드 왼쪽 기준으로 아래에 떠서 카드 밖으로 잘리지 않음
function HelpTip({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [open]);
  return (
    <span ref={box} className="static inline-flex"
      onPointerEnter={(e) => { if (e.pointerType === 'mouse') setOpen(true); }} onPointerLeave={(e) => { if (e.pointerType === 'mouse') setOpen(false); }}>
      <button type="button" aria-label="변경권 안내" aria-describedby={open ? id : undefined} aria-expanded={open}
        onClick={() => setOpen(true)} onFocus={() => setOpen(true)} onBlur={() => setOpen(false)}
        onKeyDown={(e) => { if (e.key === 'Escape') setOpen(false); }}
        className="grid h-[18px] w-[18px] place-items-center rounded-full border border-[#c9c6d6] text-[11px] font-bold leading-none text-[#8b88a0] hover:border-[#8b88a0] hover:text-[#55526a] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#5b3df0]">
        ?
      </button>
      {open && (
        <span role="tooltip" id={id} className="absolute left-0 top-full z-10 mt-1 max-w-full rounded-[8px] bg-[#1d1b2b] px-2.5 py-1.5 text-[12px] font-normal leading-snug text-white shadow-md">
          {text}
        </span>
      )}
    </span>
  );
}

/** 학생 화면을 처음 열 때(메일 링크·새로고침) 자료를 받는 동안: 메뉴는 그대로, 칸 자리만 빈 틀로 (11/17 대표: 화면이 단계별로 조립돼 보이지 않게) */
export function StudentHomeSkeleton() {
  const bar = 'animate-pulse rounded-full bg-[#ebe8f3]';
  const box = `${card} animate-pulse`;
  return (
    <div aria-busy="true" className="mx-auto max-w-[1200px] text-[#1d1b2b] lg:flex lg:gap-6 lg:px-6 lg:py-8">
      <nav aria-label="메뉴" className="hidden w-[220px] shrink-0 flex-col gap-1 lg:flex">
        {TABS.map((t) => (
          <span key={t.key} className={`flex min-h-[46px] items-center gap-2.5 rounded-[12px] px-3 text-left text-[15px] ${t.key === 'home' ? 'bg-[#efeaff] font-bold text-[#3a22b0]' : ''}`}>
            <Icon d={t.icon} />
            {t.label}
          </span>
        ))}
      </nav>
      <div className="min-w-0 flex-1 pb-6 pt-3 lg:pb-0 lg:pt-0">
        <div className="grid gap-2 px-4 pb-3 lg:px-0 lg:pb-4 lg:pt-1">
          <span className={`${bar} h-[32px] w-[280px] max-w-full lg:hidden`} />
          <span className={`${bar} h-[30px] w-[220px] max-w-full`} />
        </div>
        <div className="grid gap-3 px-4 lg:px-0">
          <div className="h-[150px] animate-pulse rounded-[22px] bg-[#e4e0f0]" />
          <div className={`${box} h-[130px]`} />
          <div className={`${box} h-[170px]`} />
        </div>
      </div>
      <nav aria-label="아래 메뉴" className="fixed inset-x-0 bottom-0 z-10 grid grid-cols-5 border-t border-[#e6e3ef] bg-white pb-3 pt-1.5 lg:hidden">
        {TABS.map((t) => (
          <span key={t.key} className={`flex min-h-[48px] flex-col items-center justify-center gap-0.5 text-[11px] ${t.key === 'home' ? 'font-bold text-[#5b3df0]' : 'text-[#55526a]'}`}>
            <Icon d={t.icon} />
            {t.label}
          </span>
        ))}
      </nav>
    </div>
  );
}
