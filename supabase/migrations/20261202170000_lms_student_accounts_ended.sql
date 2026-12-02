-- 운영자 보기 수강생 검색: 수강 종료 학생(수강권이 모두 종료·취소) 표시용 ended 열 추가 (대표 12/2, STU-0006)
-- 수강권이 하나도 없는 학생(막 만든 학생)은 '수강 종료'가 아님
drop function if exists admin_student_accounts();
create function admin_student_accounts()
returns table(id uuid, code text, name_ko text, name_en text, tutors text, has_login boolean, ended boolean)
language plpgsql stable security definer set search_path to 'public'
as $function$
begin
  if not is_admin() then raise exception '운영자(추가 인증 완료)만 볼 수 있습니다.' using errcode = '42501'; end if;
  return query select s.id, s.code, s.name_ko, s.name_en,
    (select string_agg(distinct t.name, ', ') from lessons l join tutors t on t.id = l.tutor_id
     where l.student_id = s.id and l.state = 'scheduled' and l.voided_at is null),
    exists (select 1 from app_users u where u.student_id = s.id),
    (exists (select 1 from enrollments e where e.student_id = s.id)
     and not exists (select 1 from enrollments e where e.student_id = s.id and e.status not in ('completed', 'canceled')))
  from students s order by s.code;
end $function$;
revoke all on function admin_student_accounts() from public, anon;
grant execute on function admin_student_accounts() to authenticated;
