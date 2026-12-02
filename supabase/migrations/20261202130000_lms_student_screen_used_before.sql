-- =====================================================================
-- 학생 홈 '내 수강 정보' 수업 진행 현황 (대표 12/2): 사용한 수업 = 시트에서 쓴 수 + LMS 완료 + 차감
--  - student_screen.enrollment 에 lessons_used_before (시트에서 옮긴 수강권이 옮기기 전에 쓴 수 = import_checks.sheet_used, 없으면 0)
--  읽기 화면 값만 더함. 데이터·메일 변화 없음. 다시 실행해도 같은 결과
-- =====================================================================
do $$
declare
  d text;
  d2 text;
begin
  d := pg_get_functiondef('student_screen(uuid)'::regprocedure);
  if position('lessons_used_before' in d) > 0 then return; end if;
  d2 := replace(d, '''lessons_total'', coalesce((select c.sheet_total from import_checks c where c.enrollment_id = e.id), e.lessons_purchased + e.lessons_carried_in),',
    '''lessons_total'', coalesce((select c.sheet_total from import_checks c where c.enrollment_id = e.id), e.lessons_purchased + e.lessons_carried_in),
      ''lessons_used_before'', coalesce((select c.sheet_used from import_checks c where c.enrollment_id = e.id), 0),');
  if d2 = d then raise exception 'student_screen 패치 실패'; end if;
  execute d2;
end $$;
