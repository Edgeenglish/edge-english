-- 일회성 수업 = 재등록 없는 특수 수강권 (정책 원본 H26(233), 대표 12/2)
--  - 홍보용 수업(promo)·데모 레슨(demo). 운영자가 학생 1명·강사 1명·회차 시각 N개를 넣으면 그 수만큼만 수업이 생김
--  - 수업 줄은 lessons.kind = 'special', enrollment_id 없음 → 수강기간·정규 변경권·재등록·첫 수업 안내·대시보드 통계에 자동으로 안 섞임
--  - 길이 20분, 강사 페이 시급 $11 기준(1회 $3.66, 센트 아래 버림), 인센티브 없음
--  - 변경권: 홍보용 묶음 1건당 1개(보강 기한 없음, 안 써도 됨) / 데모 없음
--  - 누적 학습 시간에서 뺌. 학생 수업 알림 메일은 일반 학생과 같이 학생 설정대로('수업')
--  - 만들거나 회차를 더하면 강사에게 메일 1통 (문구 대표 12/2 승인)
--  - 다시 실행해도 같은 결과

-- ---------- 1. 묶음 표 ----------
create table if not exists special_passes (
  id uuid primary key default gen_random_uuid(),
  request_id uuid unique,
  student_id uuid not null references students(id),
  tutor_id uuid not null references tutors(id),
  purpose text not null check (purpose in ('promo', 'demo')),
  duration_min smallint not null check (duration_min > 0),
  change_credits smallint not null check (change_credits >= 0),
  hourly_usd numeric(6, 2) not null check (hourly_usd >= 0),
  created_by uuid,
  created_at timestamptz not null default now()
);
alter table special_passes enable row level security;
revoke all on special_passes from anon, authenticated;

-- ---------- 2. 수업 줄 ----------
alter table lessons alter column enrollment_id drop not null;
alter table lessons add column if not exists special_pass_id uuid references special_passes(id);
create index if not exists lessons_special_pass on lessons (special_pass_id) where special_pass_id is not null;
do $c$
begin
  alter table lessons drop constraint if exists lessons_kind_check;
  alter table lessons add constraint lessons_kind_check
    check (kind = any (array['regular', 'makeup', 'compensation', 'carryover', 'migrated_makeup', 'migrated_extra', 'special']));
  if not exists (select 1 from pg_constraint where conname = 'lessons_special_pass_check') then
    alter table lessons add constraint lessons_special_pass_check
      check ((kind = 'special') = (special_pass_id is not null) and (kind = 'special') = (enrollment_id is null));
  end if;
end $c$;

-- ---------- 3. 수업 종류 이름: promo / demo ----------
do $p$
declare
  def text := pg_get_functiondef('lms_class_type(lessons,boolean)'::regprocedure);
  s text := E'  select case\n';
begin
  if position('special_passes' in def) > 0 then return; end if;
  if position(s in def) = 0 then raise exception 'lms_class_type 모양이 달라 바꾸지 못했어요'; end if;
  execute replace(def, s, s || E'    when l.kind = ''special'' then (select sp.purpose from special_passes sp where sp.id = l.special_pass_id)\n');
end $p$;

-- 남은 변경권 (홍보용 묶음 1건당, 학생이 6시간 전에 변경권으로 취소한 회차 수만큼 줄어듦)
create or replace function lms_special_credit_left(p_pass uuid) returns integer
language sql stable security definer set search_path = public as $$
  select greatest(sp.change_credits - (select count(*) from lessons l where l.special_pass_id = sp.id and l.voided_at is null
                                       and l.class_status = 'Student canceled in advance')::int, 0)
  from special_passes sp where sp.id = p_pass
$$;
revoke all on function lms_special_credit_left(uuid) from public, anon, authenticated;

-- ---------- 4. 학생 화면: 수강권 없는 학생도 일회성 수업이 보임 ----------
do $p$
declare
  def text := pg_get_functiondef('student_screen(uuid)'::regprocedure);
  s1 text := $s$where l.enrollment_id = any(v_open) and l.voided_at is null), '[]'::jsonb),$s$;
  s2 text := $s$'type', class_type(l),$s$;
begin
  if position('special_credit_left' in def) > 0 then return; end if;
  if position(s1 in def) = 0 or position(s2 in def) = 0 then raise exception 'student_screen 모양이 달라 바꾸지 못했어요'; end if;
  def := replace(def, s1, $s$where (l.enrollment_id = any(v_open) or (l.kind = 'special' and l.student_id = v_student)) and l.voided_at is null), '[]'::jsonb),$s$);
  def := replace(def, s2, s2 || $s$ 'special_credit_left', case when l.kind = 'special' then lms_special_credit_left(l.special_pass_id) end,$s$);
  execute def;
end $p$;

-- ---------- 5. 누적 학습 시간에서 뺌 ----------
do $p$
declare
  def text := pg_get_functiondef('student_my_info(uuid)'::regprocedure);
  s text := $s$r.outcome = 'held'$s$;
begin
  if position($s$l.kind <> 'special'$s$ in def) > 0 then return; end if;
  if position(s in def) = 0 then raise exception 'student_my_info 모양이 달라 바꾸지 못했어요'; end if;
  execute replace(def, s, s || $s$ and l.kind <> 'special'$s$);
end $p$;

-- ---------- 6. 강사 노쇼 보상은 수강권 수업만 ----------
do $p$
declare
  def text := pg_get_functiondef('tutor_record_class(uuid,text,text,text,boolean,integer,boolean,integer)'::regprocedure);
  s text := E'if v_status = ''Tutor no-show'' then\n    insert into compensations';
begin
  if position('l.enrollment_id is not null then' in def) > 0 then return; end if;
  if position(s in def) = 0 then raise exception 'tutor_record_class 모양이 달라 바꾸지 못했어요'; end if;
  execute replace(def, s, E'if v_status = ''Tutor no-show'' and l.enrollment_id is not null then\n    insert into compensations');
end $p$;

-- ---------- 7. 강사 Cancel class: 일회성 수업은 운영진이 처리 (화면에서도 버튼 숨김) ----------
do $p$
declare
  def text := pg_get_functiondef('tutor_cancel_class(uuid,uuid,text,boolean)'::regprocedure);
  s text := E'  v_key := ''tutor_cancel:''';
begin
  if position($s$kind = 'special'$s$ in def) > 0 then return; end if;
  if position(s in def) = 0 then raise exception 'tutor_cancel_class 모양이 달라 바꾸지 못했어요'; end if;
  execute replace(def, s, E'  if v_lesson.kind = ''special'' then\n    raise exception ''Please contact Edge English to change this class.'' using hint = ''special'';\n  end if;\n' || s);
end $p$;

-- ---------- 8. 학생 수업 알림 메일: 일회성 수업은 '수업' ----------
do $p$
declare
  def text := pg_get_functiondef('lms_lesson_reminder_mail(lessons,text)'::regprocedure);
  s text := $s$case when l.kind = 'regular' then '수업' else '보강 수업' end$s$;
begin
  if position($s$l.kind in ('regular', 'special')$s$ in def) > 0 then return; end if;
  if position(s in def) = 0 then raise exception 'lms_lesson_reminder_mail 모양이 달라 바꾸지 못했어요'; end if;
  execute replace(def, s, $s$case when l.kind in ('regular', 'special') then '수업' else '보강 수업' end$s$);
end $p$;

-- ---------- 9. 겹침 검사 (강사 휴무·다른 수업·휴식·연속 수업 + 학생 본인 다른 수업. 지난 시각도 검사) ----------
create or replace function lms_special_conflict(p_tutor uuid, p_student uuid, p_start timestamptz, p_min integer, p_ignore uuid)
returns text language plpgsql stable security definer set search_path = public as $$
declare v_end timestamptz := p_start + make_interval(mins => p_min); v text;
begin
  if exists (select 1 from lessons x where x.student_id = p_student and x.state <> 'canceled' and x.voided_at is null
             and x.id is distinct from p_ignore and x.starts_at < v_end and p_start < x.ends_at) then
    return '학생 다른 수업';
  end if;
  -- 강사와 직접 합의한 시각이라 강사 가능 시간·현지 근무 시각은 보지 않음 (휴무·다른 수업·휴식·연속 수업만)
  v := lms_makeup_conflict(p_tutor, p_student, p_start, v_end, false, p_ignore);
  if v like '강사 현지%' or v like '강사가 열어 둔 시간이 아님%' then return null; end if;
  return v;
end $$;
revoke all on function lms_special_conflict(uuid, uuid, timestamptz, integer, uuid) from public, anon, authenticated;

-- 데모 레슨 강사(채용 전)는 WhatsApp 안 씀(H26(231)④): 이 메일만 끝줄을 이메일 답장으로. 다른 강사 메일은 그대로
do $p$
declare
  def text := pg_get_functiondef('lms_tutor_mail(uuid,uuid,text,text,text,text[],boolean)'::regprocedure);
  s text := $s$v_foot text := 'Reply to this email or message us on WhatsApp if you have a question.';$s$;
begin
  if position('app.tutor_mail_foot' in def) > 0 then return; end if;
  if position(s in def) = 0 then raise exception 'lms_tutor_mail 모양이 달라 바꾸지 못했어요'; end if;
  execute replace(def, s, $s$v_foot text := coalesce(nullif(current_setting('app.tutor_mail_foot', true), ''), 'Reply to this email or message us on WhatsApp if you have a question.');$s$);
end $p$;

-- 강사 메일: 새 일회성 수업 (대표 12/2 승인 문구, 회차 시각 줄마다 강사 시간 / KST)
create or replace function lms_special_tutor_mail(p_pass uuid, p_lessons uuid[]) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  sp special_passes;
  tu tutors;
  st students;
  v_cnt int;
  v_list text;
  v_kind text;
  v_first timestamptz;
  v_id uuid;
begin
  select * into sp from special_passes where id = p_pass;
  select * into tu from tutors where id = sp.tutor_id;
  select * into st from students where id = sp.student_id;
  v_kind := case sp.purpose when 'promo' then 'Promo class' else 'Demo class' end;
  select count(*), min(l.starts_at),
         string_agg(lms_mail_en_at(l.starts_at, lms_tutor_tz_at(tu.id, l.starts_at)), E'\n' order by l.starts_at)
    into v_cnt, v_first, v_list
  from lessons l where l.id = any(p_lessons) and l.starts_at > now();   -- 이미 한 수업은 메일에 안 넣음
  if coalesce(v_cnt, 0) = 0 then return null; end if;
  perform set_config('app.tutor_mail_foot', case when sp.purpose = 'demo' then 'Reply to this email if you have a question.' else '' end, true);
  v_id := lms_tutor_mail(tu.id, st.id, 'special_pass_created', 'special_pass:' || p_pass || ':' || array_to_string(p_lessons, ','),
    '[Edge English] ' || case when v_cnt = 1 then 'New class scheduled – ' || lms_mail_en_day(v_first, lms_tutor_tz_at(tu.id, v_first)) else 'New classes scheduled' end,
    array['Hi ' || tu.name || ',',
          case when v_cnt = 1 then 'A new ' || sp.duration_min || '-min ' || v_kind || ' has been added to your schedule.'
               else v_cnt || ' new ' || sp.duration_min || '-min ' || v_kind || 'es have been added to your schedule.' end
            || E'\n\n' || v_list || E'\nStudent: ' || lms_student_en(st),
          'You''ll see ' || case when v_cnt = 1 then 'it' else 'them' end || ' in your Schedule on the Edge English LMS.',
          'Thanks,' || E'\n' || 'Edge English'],
    false);
  perform set_config('app.tutor_mail_foot', '', true);
  return v_id;
end $$;
revoke all on function lms_special_tutor_mail(uuid, uuid[]) from public, anon, authenticated;

-- ---------- 10. 운영자: 만들기 (p_dry_run = 회차별 겹침만 돌려줌, 같은 p_request 다시 보내면 처음 결과) ----------
create or replace function admin_special_pass_create(p_request uuid, p_student uuid, p_tutor uuid, p_purpose text,
                                                     p_starts timestamptz[], p_dry_run boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_min constant int := 20;           -- H26(233) 홍보용·데모 모두 20분
  v_rate constant numeric := 11;      -- 시급 $11 기준
  v_credits int := case p_purpose when 'promo' then 1 else 0 end;   -- 홍보용 묶음 1건당 1개, 데모 없음
  tu tutors;
  v_rows jsonb := '[]'::jsonb;
  v_c text;
  v_bad int := 0;
  v_pass uuid;
  v_ids uuid[] := '{}';
  v_id uuid;
  i int;
  j int;
begin
  if not is_admin() then raise exception '운영자만 할 수 있어요.' using errcode = '42501'; end if;
  if p_request is not null then
    select id into v_pass from special_passes where request_id = p_request;
    if v_pass is not null then return jsonb_build_object('pass_id', v_pass, 'repeated', true); end if;
  end if;
  if p_purpose not in ('promo', 'demo') then raise exception '수업 유형을 골라 주세요.'; end if;
  if not exists (select 1 from students where id = p_student) then raise exception '학생을 골라 주세요.'; end if;
  select * into tu from tutors where id = p_tutor;
  if not found or not tu.active then raise exception '활동 중인 강사를 골라 주세요.'; end if;
  if (p_purpose = 'demo') <> tu.is_trial_account then
    raise exception '%', case when p_purpose = 'demo' then '데모 레슨은 채용 전 강사만 고를 수 있어요.' else '홍보용 수업은 채용된 강사만 고를 수 있어요.' end;
  end if;
  if coalesce(cardinality(p_starts), 0) = 0 then raise exception '수업 횟수를 1회 이상 넣어 주세요.'; end if;
  for i in 1 .. cardinality(p_starts) loop
    v_c := case when p_starts[i] is null then '날짜·시간 없음' else lms_special_conflict(p_tutor, p_student, p_starts[i], v_min, null) end;
    if v_c is null then
      for j in 1 .. i - 1 loop
        if p_starts[j] < p_starts[i] + make_interval(mins => v_min) and p_starts[i] < p_starts[j] + make_interval(mins => v_min) then
          v_c := j || '회차와 겹침';
        end if;
      end loop;
    end if;
    if v_c is not null then v_bad := v_bad + 1; end if;
    v_rows := v_rows || jsonb_build_object('n', i, 'starts_at', p_starts[i], 'conflict', v_c);
  end loop;
  if p_dry_run or v_bad > 0 then
    return jsonb_build_object('ok', v_bad = 0, 'rows', v_rows);
  end if;
  perform set_config('app.actor_id', auth.uid()::text, true);
  perform set_config('app.actor_via', 'admin_special_pass', true);
  insert into special_passes (request_id, student_id, tutor_id, purpose, duration_min, change_credits, hourly_usd, created_by)
  values (p_request, p_student, p_tutor, p_purpose, v_min, v_credits, v_rate, auth.uid()) returning id into v_pass;
  for i in 1 .. cardinality(p_starts) loop
    insert into lessons (student_id, tutor_id, kind, special_pass_id, starts_at, ends_at, state, created_by)
    values (p_student, p_tutor, 'special', v_pass, p_starts[i], p_starts[i] + make_interval(mins => v_min), 'scheduled', auth.uid())
    returning id into v_id;
    v_ids := v_ids || v_id;
    -- 이미 한 수업(시작 시각이 지남)은 진행 완료로 기록 (운영자 대신, 메일 없음) → Class Record·급여 대조에 포함
    if p_starts[i] <= now() then
      perform tutor_record_class(v_id, 'held', case p_purpose when 'promo' then 'Promo class' else 'Demo class' end, null, false, null, false, null);
    end if;
  end loop;
  perform lms_special_tutor_mail(v_pass, v_ids);
  return jsonb_build_object('ok', true, 'pass_id', v_pass, 'lessons', to_jsonb(v_ids));
end $$;
revoke all on function admin_special_pass_create(uuid, uuid, uuid, text, timestamptz[], boolean) from public, anon;
grant execute on function admin_special_pass_create(uuid, uuid, uuid, text, timestamptz[], boolean) to authenticated;

-- 운영자: 회차 더하기 (홍보용 보강 포함) — 강사 메일 1통
create or replace function admin_special_lesson_add(p_pass uuid, p_start timestamptz, p_dry_run boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare sp special_passes; v_c text; v_id uuid;
begin
  if not is_admin() then raise exception '운영자만 할 수 있어요.' using errcode = '42501'; end if;
  select * into sp from special_passes where id = p_pass;
  if not found then raise exception '수업 묶음을 찾을 수 없어요.'; end if;
  v_c := case when p_start is null then '날짜·시간 없음' when p_start <= now() then '지난 시각' else lms_special_conflict(sp.tutor_id, sp.student_id, p_start, sp.duration_min, null) end;
  if p_dry_run or v_c is not null then return jsonb_build_object('ok', v_c is null, 'conflict', v_c); end if;
  perform set_config('app.actor_id', auth.uid()::text, true);
  perform set_config('app.actor_via', 'admin_special_pass', true);
  insert into lessons (student_id, tutor_id, kind, special_pass_id, starts_at, ends_at, state, created_by)
  values (sp.student_id, sp.tutor_id, 'special', sp.id, p_start, p_start + make_interval(mins => sp.duration_min), 'scheduled', auth.uid())
  returning id into v_id;
  perform lms_special_tutor_mail(sp.id, array[v_id]);
  return jsonb_build_object('ok', true, 'lesson_id', v_id);
end $$;
revoke all on function admin_special_lesson_add(uuid, timestamptz, boolean) from public, anon;
grant execute on function admin_special_lesson_add(uuid, timestamptz, boolean) to authenticated;

-- 운영자: 일정 변경 (같은 회차 시각만 옮김, 메일 없음)
create or replace function admin_special_lesson_move(p_lesson uuid, p_start timestamptz, p_dry_run boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare l lessons; v_c text;
begin
  if not is_admin() then raise exception '운영자만 할 수 있어요.' using errcode = '42501'; end if;
  select * into l from lessons where id = p_lesson for update;
  if not found or l.kind <> 'special' then raise exception '일회성 수업이 아니에요.'; end if;
  if l.state <> 'scheduled' or l.voided_at is not null or l.starts_at <= now() then raise exception '예정 수업만 옮길 수 있어요.'; end if;
  v_c := case when p_start is null then '날짜·시간 없음' when p_start <= now() then '지난 시각' else lms_special_conflict(l.tutor_id, l.student_id, p_start, (extract(epoch from l.ends_at - l.starts_at) / 60)::int, l.id) end;
  if p_dry_run or v_c is not null then return jsonb_build_object('ok', v_c is null, 'conflict', v_c); end if;
  if p_start = l.starts_at then return jsonb_build_object('ok', true, 'repeated', true); end if;
  perform set_config('app.actor_id', auth.uid()::text, true);
  perform set_config('app.actor_via', 'admin_special_pass', true);
  update lessons set starts_at = p_start, ends_at = p_start + (l.ends_at - l.starts_at) where id = l.id;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function admin_special_lesson_move(uuid, timestamptz, boolean) from public, anon;
grant execute on function admin_special_lesson_move(uuid, timestamptz, boolean) to authenticated;

-- ---------- 11. 취소: 학생(본인·운영자 보기) — 홍보용만, 6시간 전 + 변경권 남음 = 변경권 사용 / 아니면 1회 차감 ----------
create or replace function student_special_cancel(p_lesson uuid, p_dry_run boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  l lessons;
  sp special_passes;
  v_left int;
  v_early boolean;
  v_status class_status;
begin
  select * into l from lessons where id = p_lesson for update;
  if not found or l.kind <> 'special' then raise exception '수업을 찾을 수 없어요.'; end if;
  perform lms_screen_student(l.student_id);
  select * into sp from special_passes where id = l.special_pass_id;
  if sp.purpose <> 'promo' then raise exception '이 수업은 변경할 수 없어요.'; end if;
  if l.state = 'canceled' and l.class_status in ('Student canceled in advance', 'Student canceled late') then
    return jsonb_build_object('ok', true, 'repeated', true, 'credit_used', l.class_status = 'Student canceled in advance');
  end if;
  if l.state <> 'scheduled' or l.voided_at is not null or l.starts_at <= now() then raise exception '예정 수업만 변경할 수 있어요.'; end if;
  v_left := lms_special_credit_left(sp.id);
  v_early := l.starts_at - now() >= interval '6 hours';
  v_status := case when v_early and v_left > 0 then 'Student canceled in advance' else 'Student canceled late' end;
  if p_dry_run then
    return jsonb_build_object('ok', true, 'credit_used', v_status = 'Student canceled in advance', 'credits_left', v_left, 'early', v_early);
  end if;
  perform set_config('app.actor_id', auth.uid()::text, true);
  perform set_config('app.actor_via', case when is_admin() then 'admin_on_behalf' else 'student_app' end, true);
  update lessons set state = 'canceled', class_status = v_status, canceled_at = now(), cancel_reason = 'student' where id = l.id;
  return jsonb_build_object('ok', true, 'credit_used', v_status = 'Student canceled in advance');
end $$;
revoke all on function student_special_cancel(uuid, boolean) from public, anon;
grant execute on function student_special_cancel(uuid, boolean) to authenticated;

-- 운영자: 취소 되돌리기 (예정으로 다시, 변경권도 다시 생김) — 아직 시작 전 + 겹침 없을 때만
create or replace function admin_special_lesson_restore(p_lesson uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare l lessons; v_c text;
begin
  if not is_admin() then raise exception '운영자만 할 수 있어요.' using errcode = '42501'; end if;
  select * into l from lessons where id = p_lesson for update;
  if not found or l.kind <> 'special' then raise exception '일회성 수업이 아니에요.'; end if;
  if l.state = 'scheduled' then return jsonb_build_object('ok', true, 'repeated', true); end if;
  if l.state <> 'canceled' or l.voided_at is not null or l.starts_at <= now() then raise exception '시작 전 취소 수업만 되돌릴 수 있어요.'; end if;
  v_c := lms_special_conflict(l.tutor_id, l.student_id, l.starts_at, (extract(epoch from l.ends_at - l.starts_at) / 60)::int, l.id);
  if v_c is not null then return jsonb_build_object('ok', false, 'conflict', v_c); end if;
  perform set_config('app.actor_id', auth.uid()::text, true);
  perform set_config('app.actor_via', 'admin_special_pass', true);
  update lessons set state = 'scheduled', class_status = null, canceled_at = null, cancel_reason = null where id = l.id;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function admin_special_lesson_restore(uuid) from public, anon;
grant execute on function admin_special_lesson_restore(uuid) to authenticated;

-- 운영자: 취소 (운영진 사정, 변경권 안 씀)
create or replace function admin_special_lesson_cancel(p_lesson uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare l lessons;
begin
  if not is_admin() then raise exception '운영자만 할 수 있어요.' using errcode = '42501'; end if;
  select * into l from lessons where id = p_lesson for update;
  if not found or l.kind <> 'special' then raise exception '일회성 수업이 아니에요.'; end if;
  if l.state = 'canceled' then return jsonb_build_object('ok', true, 'repeated', true); end if;
  if l.state <> 'scheduled' or l.voided_at is not null then raise exception '예정 수업만 취소할 수 있어요.'; end if;
  perform set_config('app.actor_id', auth.uid()::text, true);
  perform set_config('app.actor_via', 'admin_special_pass', true);
  update lessons set state = 'canceled', class_status = 'Student canceled late', canceled_at = now(), cancel_reason = 'admin' where id = l.id;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function admin_special_lesson_cancel(uuid) from public, anon;
grant execute on function admin_special_lesson_cancel(uuid) to authenticated;

-- ---------- 12. 운영자 목록 ----------
create or replace function admin_special_list() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception '운영자만 볼 수 있어요.' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', l.id, 'pass_id', sp.id, 'purpose', sp.purpose, 'starts_at', l.starts_at, 'ends_at', l.ends_at,
      'state', l.state, 'class_status', l.class_status, 'cancel_reason', l.cancel_reason,
      'tutor_id', t.id, 'tutor', t.name, 'student_id', s.id, 'student_code', s.code, 'student', s.name_ko,
      'credits_left', lms_special_credit_left(sp.id)) order by l.starts_at desc)
    from lessons l join special_passes sp on sp.id = l.special_pass_id
    join tutors t on t.id = l.tutor_id join students s on s.id = l.student_id
    where l.voided_at is null), '[]'::jsonb);
end $$;
revoke all on function admin_special_list() from public, anon;
grant execute on function admin_special_list() to authenticated;
