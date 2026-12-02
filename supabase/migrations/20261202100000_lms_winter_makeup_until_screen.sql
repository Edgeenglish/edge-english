-- =====================================================================
-- 겨울 특별 변경권 보강 기한을 학생 화면에도 그대로 (대표 12/2: 날짜 고르기 창 '기한: 12/3'인데 달력은 12/10까지 열림)
--  - student_screen.makeup_rights 에 season_until (겨울 무료 변경으로 취소한 수업만, = 보강 날짜 찾기와 같은 lms_makeup_until(e, 수업))
--  - student_season_credits 에 makeup_until (지금 수강권 기준 겨울 보강 기한 — 취소 확인 창 '보강 ~까지 가능'용)
--  메일 없음. 다시 실행해도 같은 결과
-- =====================================================================
do $$
declare
  d text;
  d2 text;
begin
  d := pg_get_functiondef('student_screen(uuid)'::regprocedure);
  if position('season_until' in d) > 0 then return; end if;
  d2 := replace(d, '''carry_in'', (e.id is not null and l.enrollment_id <> e.id)) as r',
    '''carry_in'', (e.id is not null and l.enrollment_id <> e.id),
                 ''season_until'', case when lms_season_of_lesson(l.id) is not null then lms_makeup_until(l.enrollment_id, l.id) end) as r');
  if d2 = d then raise exception 'student_screen 패치 실패'; end if;
  execute d2;
end $$;

create or replace function student_season_credits(p_student uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_student uuid := lms_screen_student(p_student);
  v_today date := (now() at time zone 'Asia/Seoul')::date;
  v_enr uuid;
  b season_benefits;
  v_used integer;
begin
  select s.* into b from season_benefits s
  where s.ends_on >= v_today
    and exists (select 1 from enrollments e where e.student_id = v_student and e.status not in ('canceled', 'completed')
                and e.start_date <= s.ends_on and e.final_end_date >= s.starts_on)
  order by s.starts_on limit 1;
  if b.key is null then return null; end if;
  v_used := lms_season_used(v_student, b.key);
  v_enr := lms_student_enrollment(v_student);
  return jsonb_build_object('key', b.key, 'name', b.name, 'starts_on', b.starts_on, 'ends_on', b.ends_on,
                            'granted', b.free_changes, 'used', v_used, 'left', greatest(b.free_changes - v_used, 0),
                            'makeup_until', case when v_enr is not null then greatest(lms_makeup_until(v_enr), lms_season_cap(lms_season_target(v_enr), b.key)) end);
end $$;
revoke all on function student_season_credits(uuid) from public, anon;
grant execute on function student_season_credits(uuid) to authenticated;
