-- 대표 12/3 지시 2가지
-- ① 일회성 수업(홍보용·데모)과 데모 레슨(데모 강사(채용 전 지원자, tutors.is_trial_account) 또는 데모용 학생 계정(students.is_trial_account)이 들어간 수업)은 누가 취소하든 노쇼하든
--    무료 보상수업(compensations)·보강권(보강 신청·보강 수업)이 절대 생기지 않게 — 모든 경로를 표에서 막음
--    (계기: 11/30 Sabrina 데모에서 강사 'Tutor no-show' 기록으로 보상수업이 생겨 12/3 수동 무효)
-- ② 데모 강사(채용 전 지원자)에게는 자동 메일 중 '첫 수업 팔로우업 쓰기' 안내(first_lesson_followup_nudge)와
--    '새 수업 안내'(special_pass_created, 대표 12/3 '새 수업 안내는 메일 가도록')만 감.
--    그 밖의 강사 자동 메일(수업 알림·기록·취소·변경·노쇼·보강 등)은 만들어져도 보내지 않음(status canceled)
--    로그인 코드 메일(Supabase Auth)은 이 표를 거치지 않아 그대로 감
-- 다시 실행해도 같은 결과

create or replace function lms_no_comp_lesson(p_lesson uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select l.kind = 'special' or t.is_trial_account or s.is_trial_account
                   from lessons l join tutors t on t.id = l.tutor_id join students s on s.id = l.student_id
                   where l.id = p_lesson), false)
$$;
revoke all on function lms_no_comp_lesson(uuid) from public, anon, authenticated;

-- ① 보상수업: 만들어지려 하면 조용히 건너뜀 (강사 노쇼 기록 등 원래 동작은 그대로)
create or replace function lms_compensations_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if lms_no_comp_lesson(new.source_lesson_id) then return null; end if;
  return new;
end $$;
drop trigger if exists compensations_no_comp_guard on compensations;
create trigger compensations_no_comp_guard before insert on compensations
  for each row execute function lms_compensations_guard();

-- ① 보강 신청: 막음 (화면에서도 보강권이 안 보이게 아래 student_screen 에서 뺌)
create or replace function lms_makeup_requests_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.source_lesson_id is not null and lms_no_comp_lesson(new.source_lesson_id) then
    raise exception '홍보용 수업·데모 레슨은 보강이 없어요.' using hint = 'no_makeup';
  end if;
  return new;
end $$;
drop trigger if exists makeup_requests_no_comp_guard on makeup_requests;
create trigger makeup_requests_no_comp_guard before insert on makeup_requests
  for each row execute function lms_makeup_requests_guard();

-- ① 보강 수업을 직접 넣는 경로(운영자 바로 확정 등)도 막음
create or replace function lms_makeup_lesson_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.makeup_of is not null and lms_no_comp_lesson(new.makeup_of) then
    raise exception '홍보용 수업·데모 레슨은 보강이 없어요.' using hint = 'no_makeup';
  end if;
  return new;
end $$;
drop trigger if exists lessons_no_comp_makeup_guard on lessons;
create trigger lessons_no_comp_makeup_guard before insert on lessons
  for each row when (new.makeup_of is not null) execute function lms_makeup_lesson_guard();

-- ① 학생 화면 보강권 목록에서 뺌
do $p$
declare
  def text := pg_get_functiondef('student_screen(uuid)'::regprocedure);
  s text := $s$where l.enrollment_id = any(v_open) and l.voided_at is null and (lms_grants_makeup(l.class_status) or l.class_status = 'Tutor long-term leave')$s$;
begin
  if position('lms_no_comp_lesson' in def) > 0 then return; end if;
  if position(s in def) = 0 then raise exception 'student_screen 모양이 달라 바꾸지 못했어요'; end if;
  execute replace(def, s, s || ' and not lms_no_comp_lesson(l.id)');
end $p$;

-- ② 데모 강사 메일: 팔로우업 안내·새 수업 안내만
create or replace function lms_notifications_trial_tutor_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.recipient_kind = 'tutor' and coalesce(new.template, '') not in ('first_lesson_followup_nudge', 'special_pass_created')
     and exists (select 1 from tutors t where t.id = new.recipient_id and t.is_trial_account) then
    new.status := 'canceled';
    new.last_error := '데모 강사(채용 전 지원자): 팔로우업·새 수업 안내 말고는 자동 메일 보내지 않음 (대표 12/3)';
  end if;
  return new;
end $$;
drop trigger if exists notifications_trial_tutor_guard on notifications;
create trigger notifications_trial_tutor_guard before insert on notifications
  for each row execute function lms_notifications_trial_tutor_guard();
