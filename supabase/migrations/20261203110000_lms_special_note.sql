-- 일회성 수업 묶음마다 회사 소유 Class Notes 링크 (대표 12/3: 이O솔·Benny 홍보용 수업 노트)
--  - 학생 한 명이 여러 강사와 홍보용·데모를 받으므로, 노트는 학생이 아니라 묶음(special_passes)에 붙인다
--  - 강사 화면: 일회성 수업 줄의 'Class notes' = 그 묶음 노트(없으면 안 보임). 학생 정규 노트는 일회성 수업에 보이지 않음
--  - 강사 Students 목록: 그 학생과 정규·보강 수업이 없고 일회성 수업만 있으면 노트 = 그 강사 묶음의 노트
--  - 메일 없음. 다시 실행해도 같은 결과
alter table special_passes add column if not exists note_url text;

-- 운영자: 묶음 노트 링크 넣기 (빈 칸만 채움 — 이미 있는 링크는 덮어쓰지 않음)
create or replace function admin_special_pass_note(p_pass uuid, p_url text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare sp special_passes;
begin
  if not is_admin() then raise exception '운영자만 할 수 있어요.' using errcode = '42501'; end if;
  if nullif(trim(coalesce(p_url, '')), '') is null or p_url !~ '^https://docs\.google\.com/' then raise exception '구글 문서 링크를 넣어 주세요.'; end if;
  select * into sp from special_passes where id = p_pass for update;
  if not found then raise exception '수업 묶음을 찾을 수 없어요.'; end if;
  if sp.note_url is not null then return jsonb_build_object('ok', sp.note_url = trim(p_url), 'note_url', sp.note_url, 'kept', true); end if;
  perform set_config('app.actor_id', auth.uid()::text, true);
  update special_passes set note_url = trim(p_url) where id = p_pass and note_url is null;
  return jsonb_build_object('ok', true, 'note_url', trim(p_url));
end $$;
revoke all on function admin_special_pass_note(uuid, text) from public, anon;
grant execute on function admin_special_pass_note(uuid, text) to authenticated;

-- 강사 화면 수업 줄 노트 (앞부분이 같은 두 판(대체 노트 기능 전·후) 모두에 맞게 앞부분만 바꿈)
do $p$
declare
  def text := pg_get_functiondef('tutor_screen'::regproc);
  s text := $s$'note_url', case when lms_tutor_student_access(v_tutor, s.id) is not null then$s$;
begin
  if position('sp.note_url' in def) > 0 then return; end if;
  if position(s in def) = 0 then raise exception 'tutor_screen 모양이 달라 바꾸지 못했어요'; end if;
  execute replace(def, s, $s$'note_url', case when l.kind = 'special' then (select sp.note_url from special_passes sp where sp.id = l.special_pass_id) when lms_tutor_student_access(v_tutor, s.id) is not null then$s$);
end $p$;

-- 강사 Students 목록 노트: 그 강사와 일회성 수업만 있는 학생이면 묶음 노트 (정규·보강이 있으면 원래 식 그대로)
do $p$
declare
  def text := pg_get_functiondef('tutor_students_list'::regproc);
  a int := position('s.class_type, ' in def);
  b int := position(', a.access' in def);
  expr text;
begin
  if position('special_passes' in def) > 0 then return; end if;
  if a = 0 or b = 0 or b < a then raise exception 'tutor_students_list 모양이 달라 바꾸지 못했어요'; end if;
  expr := substr(def, a + length('s.class_type, '), b - a - length('s.class_type, '));
  execute substr(def, 1, a - 1 + length('s.class_type, '))
    || 'case when exists (select 1 from lessons x where x.student_id = s.id and x.tutor_id = lms_screen_tutor(p_tutor) and x.kind <> ''special'' and x.voided_at is null) then '
    || expr || ' else (select sp.note_url from special_passes sp where sp.student_id = s.id and sp.tutor_id = lms_screen_tutor(p_tutor) and sp.note_url is not null order by sp.created_at desc limit 1) end'
    || substr(def, b);
end $p$;
