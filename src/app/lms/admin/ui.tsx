// 운영자 화면 공통: 아이콘, 위쪽 메뉴(PC), 아래 탭(휴대폰)
// ?demo=1(가상 데이터 미리보기)을 메뉴 이동 때도 유지한다

import Link from 'next/link';
import PendingSavesBanner from './PendingSavesBanner';
import { ProdBand } from '@/components/ProdBand';

const PATHS = {
  home: 'M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
  calendar: 'M5 4h14a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM8 2v4M16 2v4M3 10h18',
  users: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75',
  userPlus: 'M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M8.5 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM20 8v6M23 11h-6',
  clock: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 6v6l4 2',
  hourglass: 'M6 2h12M6 22h12M7 2v4l5 6-5 6v4M17 2v4l-5 6 5 6v4',
  repeat: 'M17 1l4 4-4 4M3 11V9a4 4 0 0 1 4-4h14M7 23l-4-4 4-4M21 13v2a4 4 0 0 1-4 4H3',
  alert: 'M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0zM12 9v4M12 17h.01',
  search: 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM21 21l-4.35-4.35',
  chart: 'M3 3v18h18M7 15l4-4 3 3 5-6',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  chevron: 'M9 18l6-6-6-6',
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, className = 'h-5 w-5' }: { name: IconName; className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={className}>
      {/* globals.css 의 '* { color }' 때문에 path 가 부모 색을 잃지 않도록 */}
      <path d={PATHS[name]} style={{ color: 'inherit' }} />
    </svg>
  );
}

export type AdminTab = 'home' | 'schedule' | 'students' | 'special' | 'stats';

// 대시보드 5차 (대표 11/9): 홈 · 수강생 · 통계
const TABS: { key: AdminTab; label: string; href: string; icon: IconName; demoOnly?: boolean }[] = [
  { key: 'home', label: '홈', href: '/lms/admin', icon: 'home' },
  { key: 'students', label: '수강생 관리', href: '/lms/admin/students', icon: 'users' },
  // 일회성 수업(홍보용·데모, H26(233))
  { key: 'special', label: '일회성 수업', href: '/lms/admin/special', icon: 'calendar' },
  { key: 'stats', label: '통계', href: '/lms/admin/stats', icon: 'chart' },
];

const withDemo = (href: string, demo: boolean) => (demo ? `${href}?demo=1` : href);

/** PC 위쪽 메뉴 (휴대폰에서는 숨김 — 아래 탭 사용) */
export function TopNav({ active, demo }: { active: AdminTab; demo: boolean }) {
  return (
    <nav aria-label="운영 메뉴" className="hidden gap-1 lg:flex">
      {TABS.filter((t) => demo || !t.demoOnly).map((t) => (
        <Link
          key={t.key}
          href={withDemo(t.href, demo)}
          aria-current={active === t.key ? 'page' : undefined}
          className={`relative flex min-h-[38px] items-center gap-1.5 rounded-[10px] px-3 text-[13.5px] font-semibold ${
            active === t.key
              ? "bg-[#efebff] text-[#5b3fe0] after:absolute after:inset-x-2.5 after:-bottom-[15px] after:h-[3px] after:rounded-full after:bg-[#27230e] after:content-['']"
              : 'text-[#6b6880]'
          }`}
        >
          <Icon name={t.icon} className="h-[18px] w-[18px]" />
          {t.label}
        </Link>
      ))}
    </nav>
  );
}

/** 휴대폰 아래 탭 */
export function BottomNav({ active, demo }: { active: AdminTab; demo: boolean }) {
  return (
    <nav aria-label="메뉴" className="fixed inset-x-0 bottom-0 z-10 grid grid-cols-4 border-t border-[#e6e3ef] bg-white lg:hidden">
      {TABS.filter((t) => demo || !t.demoOnly).map((t) => (
        <Link
          key={t.key}
          href={withDemo(t.href, demo)}
          aria-current={active === t.key ? 'page' : undefined}
          className={`relative flex min-h-[54px] flex-col items-center justify-center gap-0.5 text-[12px] font-semibold ${
            active === t.key
              ? "text-[#7d5ffb] before:absolute before:inset-x-[30%] before:top-0 before:h-[3px] before:rounded-b-[3px] before:bg-[#ffd401] before:content-['']"
              : 'text-[#6b6880]'
          }`}
        >
          <Icon name={t.icon} />
          {t.label}
        </Link>
      ))}
    </nav>
  );
}

/** 운영자 화면 위쪽 막대 */
export function AdminHeader({ active, demo, right, rightInline }: { active: AdminTab; demo: boolean; right?: React.ReactNode; rightInline?: boolean }) {
  return (
    <>
    <ProdBand />
    <header className="sticky top-0 z-10 flex flex-wrap items-center gap-2 lg:gap-3 border-b-[3px] border-[#ffd401] bg-white px-4 py-3 lg:flex-nowrap lg:px-7">
      {/* 로고 = 대시보드 새로고침. Link 는 같은 주소면 다시 불러오지 않아서 일반 a 로 페이지 전체를 다시 연다 */}
      <a href={withDemo('/lms/admin', demo)} title="대시보드 새로고침" className="flex shrink-0 items-center gap-1.5">
        <img src="/images/brand/edge-english-logo.svg" alt="엣지영어" className="h-[22px] w-auto" />
        <span className="rounded-[6px] bg-[#27230e] px-[7px] py-[3px] text-[12px] font-extrabold text-[#ffd401]">운영</span>
      </a>
      {/* 화면 보기 2개는 로고 옆 (대시보드 5차) */}
      {!demo && (
        <div className="flex items-center gap-1 lg:gap-1.5">
          <Link href="/lms/tutor" className="flex min-h-[36px] items-center rounded-[10px] border border-[#7d5ffb] px-2 text-[12px] font-semibold text-[#5b3fe0] lg:px-3 lg:text-[13px]">튜터 화면 보러가기</Link>
          <Link href="/lms/student" className="flex min-h-[36px] items-center rounded-[10px] border border-[#7d5ffb] px-2 text-[12px] font-semibold text-[#5b3fe0] lg:px-3 lg:text-[13px]">수강생 화면 보러가기</Link>
          {/* 홈페이지로 돌아가기 (대표 11/25) */}
          <Link href="/" className="flex min-h-[36px] items-center rounded-[10px] border border-[#7d5ffb] px-2 text-[12px] font-semibold text-[#5b3fe0] lg:px-3 lg:text-[13px]">홈페이지</Link>
          <span className="mx-1 hidden h-6 w-px bg-[#e6e3ef] lg:block" />
        </div>
      )}
      <TopNav active={active} demo={demo} />
      <span className="flex-1" />
      {/* 휴대폰: 버튼이 많으면 다음 줄로 (글자가 세로로 깨지지 않게) */}
      {right && <div className={`flex flex-wrap items-center justify-end gap-2 whitespace-nowrap lg:w-auto lg:flex-nowrap ${rightInline ? 'ml-auto' : 'w-full'}`}>{right}</div>}
    </header>
    {/* 저장 중에 화면을 떠난 저장의 결과 (R-20) — 운영자 화면 어디서나, 막대 바로 아래 */}
    <PendingSavesBanner />
    </>
  );
}
