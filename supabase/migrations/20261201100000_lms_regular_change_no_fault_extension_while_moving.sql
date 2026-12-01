-- =====================================================================
-- 정규 일정 수정(admin_regular_change) 중 '200년 뒤로 비켜 두기' 순간에 강사 귀책 자동 연장이 돌아
-- 수강 종료일이 200년 뒤로 늘어나는 오류 막기 (대표 12/1 긴급)
--  계기: 운영 STU-0007 11/23 정규 일정 수정 2번 → 연장 기록 10건(73,013일 등), 종료일 2227-01-01.
--        lessons 트리거(lessons_zz_fault_extension)가 비켜 둔 수업(2226년)을 '마지막 수업'으로 읽고, 줄이지 않는 규칙 때문에 그대로 남음
--  고침: 수업을 옮기는 동안(lms.lessons_moving = on) 자동 연장 트리거 두 개는 건너뛰고,
--        옮기기가 끝난 뒤 그 수강권만 한 번 다시 맞춤(lms_leave_sync_extension → lms_fault_sync_extension)
-- 지우는 문장 없음 (함수 본문 일부 바꾸기 — 바꿀 글이 없으면 멈춤)
-- =====================================================================
create or replace function public.lessons_fault_extension()
 returns trigger language plpgsql security definer set search_path to 'public'
as $function$
begin
  if coalesce(current_setting('lms.lessons_moving', true), 'off') = 'on' then return null; end if;   -- 수업 옮기는 중: 끝나고 한 번 맞춤
  perform lms_fault_sync_extension(new.enrollment_id);
  if tg_op = 'UPDATE' and old.enrollment_id is distinct from new.enrollment_id then
    perform lms_fault_sync_extension(old.enrollment_id);
  end if;
  return null;
end $function$;

create or replace function public.lessons_leave_extension()
 returns trigger language plpgsql security definer set search_path to 'public'
as $function$
begin
  if coalesce(current_setting('lms.lessons_moving', true), 'off') = 'on' then return null; end if;   -- 수업 옮기는 중: 끝나고 한 번 맞춤
  if new.kind in ('makeup', 'migrated_makeup') then
    perform lms_leave_sync_extension(new.enrollment_id);
  end if;
  return null;
end $function$;

do $$
declare
  d text := pg_get_functiondef('public.admin_regular_change(uuid,jsonb,date,text,boolean)'::regprocedure);
  a1 text := $q$  perform set_config('app.actor_via', 'admin_regular_change', true);
$q$;
  b1 text := a1 || $q$  perform set_config('lms.lessons_moving', 'on', true);
$q$;
  a2 text := $q$    update lessons set starts_at = (s ->> 'to')::timestamptz, ends_at = (s ->> 'to_end')::timestamptz where id = (s ->> 'lesson_id')::uuid;
  end loop;
$q$;
  b2 text := a2 || $q$  perform set_config('lms.lessons_moving', 'off', true);
  -- 옮기기가 끝난 뒤 자동 연장(휴무 보강·강사 귀책)을 한 번만 맞춤
  perform lms_leave_sync_extension(x.eid)
  from (select distinct ml.enrollment_id as eid from lessons ml
        where ml.id in (select (m ->> 'lesson_id')::uuid from jsonb_array_elements(v_moved) m) and ml.enrollment_id is not null) x;
$q$;
begin
  if (length(d) - length(replace(d, a1, ''))) / length(a1) <> 1
     or (length(d) - length(replace(d, a2, ''))) / length(a2) <> 1 then
    raise exception 'admin_regular_change 본문이 예상과 달라 바꾸지 않았습니다.';
  end if;
  execute replace(replace(d, a1, b1), a2, b2);
end $$;
