-- 학생 홈 '나의 누적 학습 시간' 달성 축하 (대표 12/2)
--  - 달성 구간·메시지는 화면 코드(src/lms/student/learned-milestones.ts)에서 누적 시간으로 계산 → 새 표 없음
--  - 꽃가루 1회 재생용으로 '축하를 이미 보여 준 누적 분'만 학생 한 줄에 저장 (learned_celebrated_min)
--  - 기능 도입 전 이미 달성한 구간은 애니메이션 없이 기록에만: 지금 있는 학생은 지금 누적 분으로 채움
--    (계산식은 student_my_info 의 learned_min 과 같음). 새 학생은 0
--  - 누적 시간 집계(student_my_info)는 바꾸지 않음. 다시 실행해도 같은 결과(이미 채운 값은 그대로)
alter table students add column if not exists learned_celebrated_min integer;

-- 새 칸만 채움: 수정 시각(updated_at)·변경 기록이 학생 전원에 찍히지 않게 이 채우기 동안만 트리거 끔
alter table students disable trigger students_touch;
alter table students disable trigger students_audit;
update students s set learned_celebrated_min = coalesce(lg.minutes, 0) + coalesce((
    select sum(extract(epoch from (l.ends_at - l.starts_at)) / 60)::int
    from lessons l join class_status_rules r on r.status = l.class_status
    where l.student_id = s.id and l.voided_at is null and l.state = 'done' and r.outcome = 'held'
      and (lg.through_date is null or (l.starts_at at time zone 'Asia/Seoul')::date >= lg.through_date)), 0)
from students s2 left join legacy_learned_minutes lg on lg.student_id = s2.id
where s2.id = s.id and s.learned_celebrated_min is null;
alter table students enable trigger students_touch;
alter table students enable trigger students_audit;

alter table students alter column learned_celebrated_min set default 0;
alter table students alter column learned_celebrated_min set not null;

-- 축하를 보여 준 누적 분 (학생 본인 또는 운영자 보기)
create or replace function student_learned_celebrated(p_student uuid) returns integer
language sql stable security definer set search_path = public as $$
  select learned_celebrated_min from students where id = lms_screen_student(p_student)
$$;
revoke all on function student_learned_celebrated(uuid) from public, anon;
grant execute on function student_learned_celebrated(uuid) to authenticated;

-- 꽃가루를 보여 준 뒤 기록 (줄어들지 않음). 운영자 보기에서는 저장 안 함 → 학생 본인 축하가 그대로 남음
create or replace function student_learned_celebrated_set(p_student uuid, p_min integer) returns void
language plpgsql security definer set search_path = public as $$
declare v_student uuid := lms_screen_student(p_student);
begin
  if is_admin() then return; end if;
  update students set learned_celebrated_min = greatest(learned_celebrated_min, coalesce(p_min, 0))
  where id = v_student and learned_celebrated_min < coalesce(p_min, 0);
end $$;
revoke all on function student_learned_celebrated_set(uuid, integer) from public, anon;
grant execute on function student_learned_celebrated_set(uuid, integer) to authenticated;
