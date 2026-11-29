-- 자기소개 할 일·메일·처리할 일은 수강 중이거나 수강 예정인 학생만 (수강이 끝난 옛 학생에게 '첫 수업 전 자기소개 쓰기'가 뜨지 않게)
create or replace function lms_intro_needed(s students) returns boolean
language sql stable security definer set search_path = public as $$
  select s.intro_submitted_at is null and nullif(trim(coalesce(s.job, '')), '') is null
     and not exists (select 1 from lessons l where l.student_id = s.id and l.voided_at is null and l.state = 'done')
     and exists (select 1 from enrollments e where e.student_id = s.id and e.status not in ('completed', 'canceled'))
$$;
revoke all on function lms_intro_needed(students) from public, anon, authenticated;
