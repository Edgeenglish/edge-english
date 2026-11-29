-- 학생이 LMS에서 직접 쓰는 첫 수업 자기소개 7항목 (대표 11/17·11/29 결정, 시안 docs/lms/previews/student-intro-drafts.html)
--  - 7개 모두 필수. 1~5번(+6·7 덧붙임 말)은 한국어 원문을 intro_ko 에 보관 → 운영진이 영어 칸(job 등)에 번역
--  - 6·7번(교정 방식·수업 스타일)은 고른 값이 바로 correction_style·class_style 에 들어감 (번역 필요 없음)
--  - 등록하자마자 학생 할 일에 뜨고 언제든 쓰고 고칠 수 있음. 고치면 운영진 '자기소개 번역'이 다시 뜸
--  - 첫 수업 전이면 첫 수업까지 강사 Home Updates 에 'Student intro updated' 한 줄 (보여 주기만, 메일 없음)
--  - 안 쓴 학생: 첫 수업 24시간 전(등록이 그 뒤면 바로) 학생 메일 1통 + 2시간 전에도 안 썼으면 1통 더,
--    운영자 대시보드 처리할 일 '자기소개 아직'(첫 수업 24시간 전부터)
-- 운영진이 카톡 답을 영어 칸에 직접 넣어 둔 기존 학생(job 이 있음)은 할 일·메일·처리할 일 모두 대상이 아님

alter table students
  add column if not exists intro_ko jsonb,
  add column if not exists intro_submitted_at timestamptz,
  add column if not exists intro_translated_at timestamptz;
comment on column students.intro_ko is '학생이 직접 쓴 자기소개 한국어 원문 (job·hobbies·interests·improve·hopes·correction_note·class_style_note). 영어는 같은 이름 칸에 운영진이 번역';

alter table tutor_updates drop constraint if exists tutor_updates_kind_check;
alter table tutor_updates add constraint tutor_updates_kind_check
  check (kind in ('new_student', 'renewal', 'schedule_change', 'class_moved', 'student_late', 'intro_updated'));

-- 첫 수업 시각: 끝난 수업이 하나도 없고 앞으로 잡힌 수업이 있으면 그 가장 이른 시각 (아니면 null = 첫 수업 지남)
create or replace function lms_intro_first_lesson(p_student uuid) returns timestamptz
language sql stable security definer set search_path = public as $$
  select case when exists (select 1 from lessons l where l.student_id = p_student and l.voided_at is null and l.state = 'done') then null
              else (select min(l.starts_at) from lessons l where l.student_id = p_student and l.voided_at is null and l.state = 'scheduled' and l.starts_at > now()) end
$$;

-- 아직 써야 하는 학생: 직접 쓴 적 없고, 운영진이 영어로 넣어 둔 답도 없고, 첫 수업 전(끝난 수업 없음)
create or replace function lms_intro_needed(s students) returns boolean
language sql stable security definer set search_path = public as $$
  select s.intro_submitted_at is null and nullif(trim(coalesce(s.job, '')), '') is null
     and not exists (select 1 from lessons l where l.student_id = s.id and l.voided_at is null and l.state = 'done')
$$;

-- 메일은 이 기능을 넣은 뒤 등록한 학생만 (넣는 순간 기존 학생에게 한꺼번에 가지 않게)
insert into feature_flags (key, enabled, note)
values ('intro_remind_since', false, '자기소개 안내 메일 시작 시각 — 이 줄의 updated_at 뒤에 만든 학생만 보냄 (스위치 아님)')
on conflict (key) do nothing;

-- 번역 대기: 학생이 쓴(고친) 뒤 운영진이 아직 번역 저장 안 함
create or replace function lms_intro_untranslated(s students) returns boolean
language sql stable as $$
  select s.intro_submitted_at is not null and (s.intro_translated_at is null or s.intro_translated_at < s.intro_submitted_at)
$$;

-- 학생 화면: 내 자기소개
create or replace function student_intro(p_student uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v uuid := lms_screen_student(p_student);
  s students;
begin
  select * into s from students where id = v;
  return jsonb_build_object('needed', lms_intro_needed(s), 'submitted_at', s.intro_submitted_at,
    'ko', coalesce(s.intro_ko, '{}'::jsonb), 'correction_style', s.correction_style, 'class_style', s.class_style);
end $$;
revoke all on function student_intro(uuid) from public, anon;
grant execute on function student_intro(uuid) to authenticated;

-- 학생 본인(또는 운영자 대신)이 저장. 7개 모두 필수
create or replace function student_intro_save(p_student uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v uuid := lms_screen_student(p_student);
  k text;
  ko jsonb := '{}'::jsonb;
  v_first timestamptz;
  t uuid;
begin
  foreach k in array array['job', 'hobbies', 'interests', 'improve', 'hopes'] loop
    if nullif(trim(coalesce(p ->> k, '')), '') is null then raise exception '모든 칸을 써 주세요.' using errcode = '22023'; end if;
  end loop;
  if coalesce(p ->> 'correction_style', '') not in ('immediate', 'major_only') then raise exception '교정 방식을 골라 주세요.' using errcode = '22023'; end if;
  if coalesce(p ->> 'class_style', '') not in ('textbook', 'free_talking', 'not_sure') then raise exception '수업 스타일을 골라 주세요.' using errcode = '22023'; end if;
  foreach k in array array['job', 'hobbies', 'interests', 'improve', 'hopes', 'correction_note', 'class_style_note'] loop
    if nullif(trim(coalesce(p ->> k, '')), '') is not null then ko := ko || jsonb_build_object(k, left(trim(p ->> k), 1000)); end if;
  end loop;
  perform set_config('app.actor_id', auth.uid()::text, true);
  perform set_config('app.actor_via', 'student_intro_save', true);
  perform lms_student_apply(v, jsonb_build_object('correction_style', p ->> 'correction_style', 'class_style', p ->> 'class_style'),
    array['correction_style', 'class_style'], case when is_admin() then 'admin' else 'student' end, 'student_intro_save');
  update students set intro_ko = ko, intro_submitted_at = now() where id = v;

  -- 첫 수업 전이면 앞으로 수업할 강사 Home Updates 에 한 줄 (같은 강사·학생은 한 줄만, 고칠 때마다 새로)
  v_first := lms_intro_first_lesson(v);
  if v_first is not null then
    for t in select distinct l.tutor_id from lessons l
             where l.student_id = v and l.voided_at is null and l.state = 'scheduled' and l.starts_at > now() and l.tutor_id is not null loop
      insert into tutor_updates (tutor_id, student_id, kind, info, visible_until, source_key)
      values (t, v, 'intro_updated', jsonb_build_object('first', v_first, 'edited_at', now()), v_first, 'intro:' || v || ':' || t)
      on conflict (source_key) do update set info = excluded.info, visible_until = excluded.visible_until, created_at = now();
    end loop;
  end if;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function student_intro_save(uuid, jsonb) from public, anon;
grant execute on function student_intro_save(uuid, jsonb) to authenticated;

-- 운영자·강사 화면: 자기소개 상태 (한국어 원문은 운영자만)
create or replace function student_intro_status(p_student uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  s students;
  me uuid := my_tutor_id();
begin
  if not is_admin() and (me is null or lms_tutor_student_access(me, p_student) is null) then
    raise exception 'This student is not assigned to you.' using errcode = '42501';
  end if;
  select * into s from students where id = p_student;
  return jsonb_build_object('needed', lms_intro_needed(s), 'submitted_at', s.intro_submitted_at,
    'untranslated', lms_intro_untranslated(s),
    'ko', case when is_admin() then coalesce(s.intro_ko, '{}'::jsonb) end);
end $$;
revoke all on function student_intro_status(uuid) from public, anon;
grant execute on function student_intro_status(uuid) to authenticated;

-- 운영자: 번역 저장 → 학생이 쓴 칸이 모두 영어로 채워지면 '번역 완료'
create or replace function admin_intro_translated(p_student uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  s students;
  k text;
begin
  if not is_admin() then raise exception '운영자(추가 인증 완료)만 바꿀 수 있습니다.' using errcode = '42501'; end if;
  select * into s from students where id = p_student;
  if not lms_intro_untranslated(s) then return jsonb_build_object('done', true); end if;
  for k in select jsonb_object_keys(coalesce(s.intro_ko, '{}'::jsonb)) loop
    if nullif(trim(coalesce(to_jsonb(s) ->> k, '')), '') is null then return jsonb_build_object('done', false); end if;
  end loop;
  update students set intro_translated_at = now() where id = p_student;
  return jsonb_build_object('done', true);
end $$;
revoke all on function admin_intro_translated(uuid) from public, anon;
grant execute on function admin_intro_translated(uuid) to authenticated;

-- 운영자 대시보드 처리할 일: 번역할 자기소개 · 첫 수업 24시간 안인데 안 쓴 학생
create or replace function admin_intro_todos() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then return null; end if;
  return jsonb_build_object(
    'translate', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'code', s.code, 'name', s.name_ko) order by s.intro_submitted_at)
                           from students s where lms_intro_untranslated(s)), '[]'::jsonb),
    'missing', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'code', x.code, 'name', x.name_ko, 'first', x.f) order by x.f)
                         from (select s.id, s.code, s.name_ko, lms_intro_first_lesson(s.id) as f from students s where lms_intro_needed(s)) x
                         where x.f is not null and x.f <= now() + interval '24 hours'), '[]'::jsonb));
end $$;
revoke all on function admin_intro_todos() from public, anon;
grant execute on function admin_intro_todos() to authenticated;

-- 학생 메일 (대표 11/29 '이대로 넣어'): 같은 문구로 ① 첫 수업 24시간 전(등록이 그 뒤면 바로) ② 2시간 전에도 안 썼으면
create or replace function lms_intro_remind_mail(p_student uuid, p_stage text, p_first timestamptz) returns void
language plpgsql security definer set search_path = public as $$
declare
  st students;
  v_live boolean := coalesce((select f.enabled from feature_flags f where f.key = 'send_emails'), false);
  v_intended text;
  v_to text;
  v_name text;
  v_tz text;
  v_when text;
  v_title text := '[엣지영어] 첫 수업 전에 자기소개를 써 주세요';
  v_l1 text;
  v_l2 text := '강사님이 미리 볼 수 있게 자기소개를 써 주세요.';
  v_btn text := '자기소개 쓰기';
  v_link text := lms_url() || '/student?intro=1';
  v_html text;
  v_body text;
  v_id uuid;
begin
  select * into st from students where id = p_student;
  v_intended := lms_notice_recipient_email('student', p_student);
  if v_intended is null then return; end if;
  v_to := case when v_live then v_intended else 'support@edgeenglish.kr' end;
  v_name := coalesce(nullif(st.name_ko, ''), st.name_en);
  v_tz := coalesce(nullif(st.timezone, ''), 'Asia/Seoul');
  v_when := lms_mail_ko_when(p_first, v_tz) || ' [' || lms_mail_ko_zone(v_tz) || ']';
  if v_tz <> 'Asia/Seoul' then
    v_when := v_when || ' / ' || case when lms_mail_ko_date(p_first, v_tz) = lms_mail_ko_date(p_first, 'Asia/Seoul')
                                      then substr(lms_mail_ko_when(p_first, 'Asia/Seoul'), length(lms_mail_ko_date(p_first, 'Asia/Seoul')) + 2)
                                      else lms_mail_ko_when(p_first, 'Asia/Seoul') end || ' [한국 시간]';
  end if;
  v_l1 := v_name || '님, 첫 수업은 ' || v_when || '이에요.';
  v_body := v_l1 || E'\n' || v_l2 || E'\n\n' || v_btn || ': ' || v_link
            || case when v_live then '' else E'\n\n(시험 발송 · 원래 받는 사람: ' || v_intended || ')' end;
  v_html := '<div style="font-family:sans-serif;font-size:15px;line-height:1.6;color:#1d1b2a;max-width:480px">'
            || case when v_live then '' else '<p style="background:#fff4d6;color:#5c3b00;border-radius:8px;padding:8px 10px;font-size:13px;font-weight:600">시험 발송 · 원래 받는 사람: ' || lms_html(v_intended) || '</p>' end
            || '<p>' || lms_html(v_l1) || '<br>' || lms_html(v_l2) || '</p>'
            || '<p><a href="' || lms_html(v_link) || '" style="display:inline-block;background:#5b3df0;color:#fff;border-radius:10px;padding:11px 18px;font-weight:700;text-decoration:none">' || lms_html(v_btn) || '</a></p></div>';
  insert into notifications (recipient_kind, recipient_id, email, locale, template, payload, dedupe_key)
  values ('student', p_student, v_to, 'ko', 'student_intro_remind',
          jsonb_build_object('intended_email', v_intended, 'subject', case when v_live then '' else '[시험 · ' || st.code || '] ' end || v_title,
                             'html', v_html, 'text', v_body),
          'intro_remind_' || p_stage || ':' || p_student)
  on conflict (dedupe_key) do nothing
  returning id into v_id;
  if v_id is not null then perform lms_mail_dispatch(v_id); end if;
end $$;
revoke all on function lms_intro_remind_mail(uuid, text, timestamptz) from public, anon, authenticated;

create or replace function lms_intro_remind_run() returns void
language plpgsql security definer set search_path = public as $$
declare
  r record;
  v_sent24 timestamptz;
begin
  for r in select x.id, x.f from (select s.id, lms_intro_first_lesson(s.id) as f from students s
                                  where lms_intro_needed(s) and s.created_at >= (select f.updated_at from feature_flags f where f.key = 'intro_remind_since')) x
           where x.f is not null and x.f <= now() + interval '24 hours' loop
    select n.created_at into v_sent24 from notifications n where n.dedupe_key = 'intro_remind_24h:' || r.id;
    if v_sent24 is null then
      perform lms_intro_remind_mail(r.id, '24h', r.f);
    elsif r.f <= now() + interval '2 hours' and v_sent24 < r.f - interval '2 hours' then
      perform lms_intro_remind_mail(r.id, '2h', r.f);
    end if;
  end loop;
end $$;
revoke all on function lms_intro_remind_run() from public, anon, authenticated;

do $$
begin
  if to_regnamespace('cron') is not null then
    perform cron.schedule('lms-intro-remind-mail', '*/10 * * * *', 'select lms_intro_remind_run(); select lms_mail_run();');
  end if;
end $$;

revoke all on function lms_intro_first_lesson(uuid) from public, anon, authenticated;
revoke all on function lms_intro_needed(students) from public, anon, authenticated;
revoke all on function lms_intro_untranslated(students) from public, anon, authenticated;
