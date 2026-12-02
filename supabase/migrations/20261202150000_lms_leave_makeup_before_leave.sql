-- =====================================================================
-- 강사 휴무로 빠진 수업의 보강: 휴무 '끝난 뒤'만이 아니라 오늘부터(휴무 전 날짜 포함) 고를 수 있게 (대표 12/2 '빨리 처리해')
--  계기: 운영 STU-0007 — Benny 휴무(12/23~1/4)로 빠지는 12/23 수업 보강을 학생·강사가 12/19(토) 11:00 로 정했는데
--        학생 화면에 1/5 부터만 보여 고를 수 없음 → 운영진 대신 확정(H26(230))
--  바꾸는 곳: 보강 가능 시간 목록의 '수강기간 안' 시작일 greatest(오늘, 휴무 끝난 날) → 오늘
--   · lms_makeup_options (학생 신청·강사 제안·신청 검사가 모두 이걸 씀)
--   · lms_makeup_options_for_tutor (대체강사가 진행한 수업의 보강 강사 고르기)
--   · admin_leave_makeup_options (시트에서 옮긴 휴무 보강, 운영자 화면) greatest(내일, 휴무 끝난 날) → 내일
--  휴무 기간 안 시간은 그대로 안 나옴(lms_makeup_conflict 가 강사 휴무·막아 둔 시간 검사). 수강기간 뒤 칸(after_end)은 그대로
-- 지우는 문장 없음 (함수 본문 일부 바꾸기 — 바꿀 글이 없으면 멈춤)
-- =====================================================================
do $$
declare
  f text;
  d text;
  a text;
  b text;
begin
  foreach f in array array['public.lms_makeup_options(uuid,uuid,uuid)', 'public.lms_makeup_options_for_tutor(uuid,uuid,uuid,uuid)'] loop
    d := pg_get_functiondef(f::regprocedure);
    a := $q$from generate_series(greatest(v_today, v_back), v_until, interval '1 day') d$q$;
    b := $q$from generate_series(v_today, v_until, interval '1 day') d$q$;
    if (length(d) - length(replace(d, a, ''))) / length(a) <> 1 then raise exception '% 본문이 예상과 달라 바꾸지 않았습니다.', f; end if;
    execute replace(d, a, b);
  end loop;

  d := pg_get_functiondef('public.admin_leave_makeup_options'::regproc::regprocedure);
  a := $q$from generate_series(greatest(v_today + 1, v_back), e.final_end_date, interval '1 day') d$q$;
  b := $q$from generate_series(v_today + 1, e.final_end_date, interval '1 day') d$q$;
  if (length(d) - length(replace(d, a, ''))) / length(a) <> 1 then raise exception 'admin_leave_makeup_options 본문이 예상과 달라 바꾸지 않았습니다.'; end if;
  execute replace(d, a, b);
end $$;
