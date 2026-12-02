'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { supabaseBrowser } from '@/lms/auth/client';
import { LOGIN_PATH, myLmsHome } from '@/lms/auth/home';
import { forgetOwnView, ownViewCache, prefetchOwnView } from '@/lms/student/prefetch';
import BubbleTopTail from './common/bubble/BubbleTopTail';

export default function Header() {
  const pathName = usePathname();
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);

  const closeDrawer = () => setIsDrawerOpen(false);
  // H26(146)(150) 로그인돼 있으면 '내 수업' (로그인 화면이 권한별 홈으로 넘김)
  const [loggedIn, setLoggedIn] = useState(false);
  // 학생은 [내 수업]이 학생 홈으로 바로 (로그인 화면·'이동하는 중'을 거치지 않음, 11/17 대표). 그 밖은 로그인 화면이 넘김
  const [accountHref, setAccountHref] = useState(LOGIN_PATH);
  const router = useRouter();
  // 학생 자료를 아직 받는 중에 누르면 지금 화면을 그대로 두고, 다 받은 뒤 학생 홈으로 넘김 ('불러오는 중' 화면으로 끊기지 않게, 11/17 대표)
  // 역할을 아직 확인하는 중에 눌러도(홈페이지를 막 연 직후) 로그인 화면으로 가지 않고 확인을 기다림
  const homeP = useRef<Promise<string | null> | null>(null);
  const openAccount = (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey) return;
    const waitHome = loggedIn && accountHref === LOGIN_PATH ? homeP.current : null;
    const pending = accountHref === '/lms/student' ? ownViewCache()?.pending : undefined;
    if (!waitHome && !pending) return;
    e.preventDefault();
    void (async () => {
      const to = waitHome ? await waitHome.catch(() => null) : '/lms/student';
      if (to === '/lms/student') await ownViewCache()?.pending?.catch(() => undefined);
      router.push(to ?? LOGIN_PATH);
    })();
  };
  // 로그인·로그아웃이 바뀌면 바로 [로그인]↔[내 수업] (11/17 대표: 로그인 뒤에도 새로고침 전까지 '로그인'으로 남음)
  useEffect(() => {
    const sb = supabaseBrowser();
    if (!sb) return;
    let lastUid: string | null | undefined;
    const apply = (uid: string | null) => {
      if (uid === lastUid) return;
      lastUid = uid;
      setLoggedIn(!!uid);
      if (!uid) {
        homeP.current = null;
        setAccountHref(LOGIN_PATH);
        forgetOwnView();
        return;
      }
      // 학생 화면 자료를 역할 확인과 함께 미리 불러 둠 → [내 수업] 누르면 '불러오는 중' 없이 바로 보임. 학생이 아니면 버림
      prefetchOwnView(sb, uid);
      const p = myLmsHome(sb);
      homeP.current = p;
      void p.then((to) => {
        if (lastUid !== uid) return;
        setAccountHref(to ?? LOGIN_PATH);
        if (to !== '/lms/student') forgetOwnView();
      }).catch(() => {});
    };
    // 알림 안에서 바로 DB 를 부르면 막힐 수 있어(Supabase 안내) 한 박자 뒤에 처리
    const { data } = sb.auth.onAuthStateChange((_e, session) => {
      const uid = session?.user.id ?? null;
      setTimeout(() => apply(uid), 0);
    });
    return () => data.subscription.unsubscribe();
  }, []);
  const accountLabel = loggedIn ? '내 수업' : '로그인';
  // 로그인·내 수업 화면에 있으면 다른 메뉴처럼 굵게 (11/17 학생 화면 홈페이지 틀 통합)
  const accountOn = pathName.startsWith('/lms') ? 'font-bold' : 'font-semibold';
  // 로그인돼 있으면 오른쪽 위에 로그아웃 (11/17 대표) — 로그아웃 뒤 홈페이지 첫 화면
  const logout = async () => {
    await supabaseBrowser()?.auth.signOut();
    forgetOwnView();
    setLoggedIn(false);
    setAccountHref(LOGIN_PATH);
    window.location.assign('/');
  };
  const logoutBtn = (cls: string) =>
    loggedIn ? (
      <button type="button" onClick={logout} className={`text-nowrap text-sm font-semibold text-[#555] ${cls}`}>
        로그아웃
      </button>
    ) : null;

  return (
    <header className="flex-center sticky top-0 z-20 min-h-[70px] bg-white px-4 py-4">
      <div className="flex w-full items-center gap-12 max-xl:gap-8 max-lg:gap-4">
        <Link href="/">
          <img
            src="/images/logo.svg"
            alt="logo"
            className="min-w-20"
            width={80}
            height={24}
          />
        </Link>

        <div className="flex w-full items-center justify-between">
          <div className="flex items-center gap-11 max-xl:gap-6 max-lg:hidden">
            {/* 무료 레벨테스트 입구 (대표 11/25, H26(219)) */}
            <Link
              href="/level-test"
              className={`text-nowrap rounded-full border-2 border-[#5b3df0] px-3.5 py-0.5 font-bold text-[#5b3df0] ${pathName.startsWith('/level-test') ? 'bg-[#eeeaff]' : ''}`}
            >
              무료 레벨테스트
            </Link>

            <Link
              href="/events"
              className={`text-nowrap ${pathName.startsWith('/events') ? 'font-bold' : 'font-medium text-edge-light'}`}
            >
              이벤트
            </Link>

            <Link
              href="/reviews"
              className={`text-nowrap ${pathName.startsWith('/reviews') ? 'font-bold' : 'font-medium text-edge-light'}`}
            >
              수강후기
            </Link>

            <Link
              href="/notice"
              className={`text-nowrap ${pathName.startsWith('/notice') ? 'font-bold' : 'font-medium text-edge-light'}`}
            >
              공지사항
            </Link>

            <Link
              href="/tutors"
              className={`text-nowrap ${pathName.startsWith('/tutors') ? 'font-bold' : 'font-medium text-edge-light'}`}
            >
              강사진
            </Link>

            <Link
              href="/books"
              className={`text-nowrap ${pathName.startsWith('/books') ? 'font-bold' : 'font-medium text-edge-light'}`}
            >
              교재
            </Link>

            <Link
              href="/faq"
              className={`text-nowrap ${pathName.startsWith('/faq') ? 'font-bold' : 'font-medium text-edge-light'}`}
            >
              자주 묻는 질문
            </Link>

            <Link
              href="/price"
              className={`text-nowrap ${pathName.startsWith('/price') ? 'font-bold' : 'font-medium text-edge-light'}`}
            >
              수업료
            </Link>
          </div>

          {/* 순서: [내 수업] [수강신청] [로그아웃] — 로그아웃은 맨 오른쪽 (11/17 대표). 1024px 아래는 ☰ 메뉴(로그아웃 생긴 뒤 768~1023 에서 머리글이 화면 밖으로 넘침) */}
          <div className="flex shrink-0 items-center gap-5 max-xl:gap-4 max-lg:hidden">
            <Link href={accountHref} onClick={openAccount} className={`text-nowrap text-sm ${accountOn} text-[#333]`}>
              {accountLabel}
            </Link>
            <Link
              href="https://forms.gle/arWZ6uzK3BFgaxM39"
              target="_blank"
              className="btn rounded-lg border-none bg-edge-yellow text-sm font-semibold text-[#333]"
            >
              수강신청
            </Link>
            {logoutBtn('')}
          </div>
        </div>
        <div className="flex items-center gap-3 lg:hidden">
          <Link href="/level-test" className="text-nowrap rounded-full border-2 border-[#5b3df0] px-2.5 py-0.5 text-[13px] font-bold text-[#5b3df0]">
            무료 레벨테스트
          </Link>
          <Link href={accountHref} onClick={openAccount} className={`text-nowrap text-sm ${accountOn} text-[#333]`}>
            {accountLabel}
          </Link>
          {logoutBtn('')}
        </div>
        {/* 모바일 햄버거 메뉴 */}
        <div className="drawer drawer-end min-h-8 w-auto min-w-8 lg:hidden">
          <input
            id="hamburger-menu"
            type="checkbox"
            className="drawer-toggle"
            checked={isDrawerOpen}
            onChange={() => setIsDrawerOpen(!isDrawerOpen)}
          />
          <div className="drawer-content">
            <label htmlFor="hamburger-menu">
              <img
                alt="mobile hamburger menu icon"
                src="/icons/mobile-menu.svg"
                className="cursor-pointer"
                width={32}
                height={32}
              />
            </label>
          </div>
          <div className="drawer-side z-30">
            <label
              htmlFor="hamburger-menu"
              aria-label="close sidebar"
              className="drawer-overlay"
            />
            <ul className="menu min-h-full w-80 bg-white p-4 text-base-content">
              {/* 헤더 */}
              <li>
                <div className="flex justify-between hover:bg-white">
                  <Link href="/">
                    <img src="/images/logo.svg" alt="logo" width={80} height={24} />
                  </Link>
                  <img
                    alt="x icon"
                    src="/icons/x-btn.svg"
                    onClick={() => closeDrawer()}
                    width={32}
                    height={32}
                  />
                </div>
              </li>

              <li>
                <Link
                  href="/level-test"
                  className={`active:bg-white! text-nowrap py-4 text-[22px] font-bold ${pathName.startsWith('/level-test') ? 'text-edge-yellow' : ''}`}
                  onClick={() => closeDrawer()}
                >
                  무료 레벨테스트
                </Link>
              </li>

              <li>
                <Link
                  href="/events"
                  className={`active:bg-white! text-nowrap py-4 text-[22px] font-bold ${pathName.startsWith('/events') ? 'text-edge-yellow' : ''}`}
                  onClick={() => closeDrawer()}
                >
                  이벤트
                </Link>
              </li>

              <li>
                <Link
                  href="/reviews"
                  className={`text-nowrap py-4 text-[22px] font-bold ${pathName.startsWith('/reviews') ? 'text-edge-yellow' : ''}`}
                  onClick={() => closeDrawer()}
                >
                  수강후기
                </Link>
              </li>

              <li>
                <Link
                  href="/notice"
                  className={`text-nowrap py-4 text-[22px] font-bold ${pathName.startsWith('/notice') ? 'text-edge-yellow' : ''}`}
                  onClick={() => closeDrawer()}
                >
                  공지사항
                </Link>
              </li>

              <li>
                <Link
                  href="/tutors"
                  className={`text-nowrap py-4 text-[22px] font-bold ${pathName.startsWith('/tutors') ? 'text-edge-yellow' : ']'}`}
                  onClick={() => closeDrawer()}
                >
                  강사진
                </Link>
              </li>

              <li>
                <Link
                  href="/books"
                  className={`text-nowrap py-4 text-[22px] font-bold ${pathName.startsWith('/books') ? 'text-edge-yellow' : ''}`}
                  onClick={() => closeDrawer()}
                >
                  교재
                </Link>
              </li>

              <li>
                <Link
                  href="/faq"
                  className={`text-nowrap py-4 text-[22px] font-bold ${pathName.startsWith('/faq') ? 'text-edge-yellow' : ''}`}
                  onClick={() => closeDrawer()}
                >
                  자주 묻는 질문
                </Link>
              </li>

              <li>
                <Link
                  href="/price"
                  className={`text-nowrap py-4 text-[22px] font-bold ${pathName.startsWith('/price') ? 'text-edge-yellow' : ''}`}
                  onClick={() => closeDrawer()}
                >
                  수업료
                </Link>
              </li>

              <li className="flex flex-row gap-2 py-8">
                <Link
                  href="https://forms.gle/arWZ6uzK3BFgaxM39"
                  target="_blank"
                  className="btn flex-1 rounded-lg border-none bg-edge-yellow text-sm font-semibold text-[#333]"
                >
                  수강신청
                </Link>
                <BubbleTopTail
                  text="회원가입 없이 30초 만에 신청하기!"
                  bg="#1A1A1A"
                  left={3}
                  top={84}
                  textClassName="text-white text-xs font-semibold"
                />
              </li>
            </ul>
          </div>
        </div>
      </div>
    </header>
  );
}
