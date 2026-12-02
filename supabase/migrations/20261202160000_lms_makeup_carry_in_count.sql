-- =====================================================================
-- 지난 수강권 보강의 이월 수 자동 반영 (대표 12/2 '근본 수정', STU-0003: 전체 8 · 사용 2 · 남은 8 → 전체 10)
--  배경: 20261122120000 lms_makeup_until 로 재등록을 지난 종료일까지 결제했으면 지난 수강권 보강을
--        새 수강권 종료일까지 잡을 수 있게 했지만, 이월 수(lessons_carried_in)는 운영자 [보강 이월]로만 늘었음
--  1) makeup_carry_ins: 새 수강권으로 넘어간 보강 권리 기록(권리 하나당 한 줄, 다시 세지 않음)
--  2) 보강 날짜가 지난 수강권 종료일 뒤이고 그 재등록이 종료일까지 결제됐으면, 보강 수업을 새 수강권에 넣고 이월 +1
--     (lms_makeup_book · admin_makeup_record_past 의 보강 수업 넣는 자리만 교체. 강사 장기 휴무·겨울 특별 혜택 보강은 그대로)
--  3) lms_carry_in_run: 지난 수강권이 끝났는데 아직 날짜를 안 잡은 보강은 새 수강권 이월 +1 (기존 예약 작업 lms-makeup-nudge 에 붙임)
--  메일 변화 없음 (수강권 표에 메일 트리거 없음, 보강 확정 메일은 그대로). 다시 실행해도 같은 결과
-- =====================================================================

create table if not exists makeup_carry_ins (
  id uuid primary key default gen_random_uuid(),
  enrollment_id uuid not null references enrollments(id),
  source_lesson_id uuid unique references lessons(id),
  migrated_item_id uuid unique references migrated_items(id),
  via text not null check (via in ('booked', 'ended')),
  created_at timestamptz not null default now(),
  check ((source_lesson_id is null) <> (migrated_item_id is null))
);
alter table makeup_carry_ins enable row level security;
revoke all on makeup_carry_ins from public, anon, authenticated;

-- 이어지는 재등록(지난 종료일까지 결제, POL-RN-01) — lms_makeup_until 과 같은 기준
create or replace function lms_makeup_carry_next(p_enrollment uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select n.id from enrollments e join enrollments n on n.previous_enrollment_id = e.id
  where e.id = p_enrollment and n.status in ('confirmed', 'active')
    and exists (select 1 from payments x where x.enrollment_id = n.id and x.received_on <= e.final_end_date)
  order by n.seq desc limit 1
$$;
revoke all on function lms_makeup_carry_next(uuid) from public, anon, authenticated;

-- 보강 수업을 넣을 수강권 (넘어간 권리면 새 수강권, 이번에 넘어가면 기록 + 이월 +1)
create or replace function lms_makeup_lesson_enrollment(p_lesson uuid, p_item uuid, p_enrollment uuid, p_tutor_leave boolean, p_starts_at timestamptz)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v uuid;
  v_end date;
begin
  if p_lesson is null and p_item is null then return p_enrollment; end if;
  select c.enrollment_id into v from makeup_carry_ins c
  where (p_lesson is not null and c.source_lesson_id = p_lesson) or (p_item is not null and c.migrated_item_id = p_item);
  if v is not null then return v; end if;
  if coalesce(p_tutor_leave, false) then return p_enrollment; end if;
  if p_lesson is not null and lms_season_of_lesson(p_lesson) is not null then return p_enrollment; end if;   -- 겨울 특별 혜택 보강은 그대로 (H26(220))
  select final_end_date into v_end from enrollments where id = p_enrollment;
  if (p_starts_at at time zone 'Asia/Seoul')::date <= v_end then return p_enrollment; end if;
  v := lms_makeup_carry_next(p_enrollment);
  if v is null then return p_enrollment; end if;
  insert into makeup_carry_ins (enrollment_id, source_lesson_id, migrated_item_id, via)
  values (v, p_lesson, case when p_lesson is null then p_item end, 'booked');
  update enrollments set lessons_carried_in = lessons_carried_in + 1 where id = v;
  return v;
end $$;
revoke all on function lms_makeup_lesson_enrollment(uuid, uuid, uuid, boolean, timestamptz) from public, anon, authenticated;

-- 지난 수강권이 끝났는데 날짜를 안 잡은 보강 → 새 수강권 이월 +1
create or replace function lms_carry_in_run(p_now timestamptz default now())
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  x record;
  v_n int := 0;
  v_today date := (p_now at time zone 'Asia/Seoul')::date;
begin
  perform set_config('app.actor_via', 'lms_carry_in_run', true);
  for x in
    select e.id as prev_id, lms_makeup_carry_next(e.id) as next_id, l.id as lesson_id, null::uuid as item_id
    from enrollments e join lessons l on l.enrollment_id = e.id
    where e.final_end_date < v_today and lms_makeup_carry_next(e.id) is not null
      and l.voided_at is null and lms_grants_makeup(l.class_status) and lms_season_of_lesson(l.id) is null
      and not exists (select 1 from lessons y where y.makeup_of = l.id and y.voided_at is null)
      and not exists (select 1 from makeup_carry_ins c where c.source_lesson_id = l.id)
      and lms_makeup_until(e.id, l.id) >= v_today
    union all
    select e.id, lms_makeup_carry_next(e.id), null, m.id
    from enrollments e join migrated_items m on m.enrollment_id = e.id
    where e.final_end_date < v_today and lms_makeup_carry_next(e.id) is not null
      and m.kind = 'makeup_open' and not coalesce(m.tutor_leave, false)
      and not exists (select 1 from makeup_carry_ins c where c.migrated_item_id = m.id)
      and lms_makeup_until(e.id) >= v_today
  loop
    insert into makeup_carry_ins (enrollment_id, source_lesson_id, migrated_item_id, via)
    values (x.next_id, x.lesson_id, x.item_id, 'ended') on conflict do nothing;
    if found then
      update enrollments set lessons_carried_in = lessons_carried_in + 1 where id = x.next_id;
      v_n := v_n + 1;
    end if;
  end loop;
  return jsonb_build_object('carried', v_n);
end $$;
revoke all on function lms_carry_in_run(timestamptz) from public, anon, authenticated;

-- 보강 수업 넣는 자리 교체
do $$
declare
  d text;
  d2 text;
begin
  d := pg_get_functiondef('lms_makeup_book(uuid,timestamptz,text,boolean)'::regprocedure);
  if position('lms_makeup_lesson_enrollment' in d) = 0 then
    d2 := regexp_replace(d, 'values \(s\.enrollment_id, s\.student_id, r\.tutor_id,(\s+)case when r\.source_lesson_id is null',
      'values (lms_makeup_lesson_enrollment(r.source_lesson_id, r.migrated_item_id, s.enrollment_id, s.tutor_leave, p_starts_at), s.student_id, r.tutor_id,\1case when r.source_lesson_id is null');
    if d2 = d then raise exception 'lms_makeup_book 패치 실패'; end if;
    execute d2;
  end if;

  d := pg_get_functiondef('admin_makeup_record_past(uuid,uuid,timestamptz,text)'::regprocedure);
  if position('lms_makeup_lesson_enrollment' in d) = 0 then
    d2 := regexp_replace(d, 'values \(s\.enrollment_id, s\.student_id, s\.tutor_id,(\s+)case when p_lesson is null',
      'values (lms_makeup_lesson_enrollment(p_lesson, p_item, s.enrollment_id, s.tutor_leave, p_starts_at), s.student_id, s.tutor_id,\1case when p_lesson is null');
    if d2 = d then raise exception 'admin_makeup_record_past 패치 실패'; end if;
    execute d2;
  end if;
end $$;

-- 기존 예약 작업(15분마다)에 붙임 — 새 예약 작업·새 간격 없음
do $$
declare
  j bigint;
  c text;
begin
  select jobid, command into j, c from cron.job where jobname = 'lms-makeup-nudge';
  if j is not null and position('lms_carry_in_run' in c) = 0 then
    perform cron.alter_job(j, command := 'select lms_carry_in_run(); ' || c);
  end if;
end $$;

-- 지금 넘어가 있어야 할 것 반영 (운영: STU-0003 11/9·11/16 취소분 2회)
select lms_carry_in_run();
