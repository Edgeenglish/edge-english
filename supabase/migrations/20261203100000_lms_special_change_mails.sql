-- 일회성 수업 취소·일정 변경 메일 + 운영진 취소 사유 (정책 원본 H26(233)·(226 보충), 대표 12/3)
--  - 강사: 취소(A) 'Class canceled' / 일정 변경(B) 'Class rescheduled' — 학생 직접 취소·운영진 처리 모두
--  - 학생: 본인 취소 3가지(변경권 사용 / 6시간 이내 / 변경권 없음) · 운영진 취소 · 운영진 일정 변경
--  - 운영진 취소는 사유를 고름: 운영진 사정(admin) / 강사 사정(tutor). 학생 변경권·잔여에 불이익 없음
--    (변경권은 학생 본인이 6시간 전에 취소한 회차만 셈)
--  - 강사 페이(226 보충, 대표 12/3): Promo class = 학생·운영진 사정으로 시작 6시간 미만 남기고 취소하면 $3.66, 6시간 이상 전·강사 사정은 무급
--    Demo class = 취소는 시점과 관계없이 무급(3번째부터 유급 데모의 취소는 대표가 나중에 정함), 취소된 데모는 진행 완료 횟수에 안 셈
--    → 줄에 남는 값: cancel_reason(student·admin·tutor) + canceled_at(시작까지 6시간 미만이었는지)
--  - 다시 실행해도 같은 결과

-- 남은 변경권: 학생 본인이 6시간 전에 변경권으로 취소한 회차만
create or replace function lms_special_credit_left(p_pass uuid) returns integer
language sql stable security definer set search_path = public as $$
  select greatest(sp.change_credits - (select count(*) from lessons l where l.special_pass_id = sp.id and l.voided_at is null
                                       and l.cancel_reason = 'student' and l.class_status = 'Student canceled in advance')::int, 0)
  from special_passes sp where sp.id = p_pass
$$;
revoke all on function lms_special_credit_left(uuid) from public, anon, authenticated;

-- 학생 메일 (학생 수업 알림 메일과 같은 모양·같은 발송 길)
create or replace function lms_special_student_mail(p_lesson uuid, p_key text, p_subject text, p_lines text[]) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_live boolean := coalesce((select x.enabled from feature_flags x where x.key = 'send_emails'), false);
  l lessons; st students;
  v_intended text; v_to text; v_subject text; v_body text; v_html text; v_id uuid;
  v_hi text;
  v_foot text := '문의: 카카오톡 채널 엣지영어';
begin
  select * into l from lessons where id = p_lesson;
  select * into st from students where id = l.student_id;
  v_intended := lms_notice_recipient_email('student', st.id);
  if v_intended is null then return null; end if;
  v_to := case when v_live then v_intended else 'support@edgeenglish.kr' end;
  v_subject := case when v_live then '' else '[시험 · ' || st.code || '] ' end || p_subject;
  v_hi := '안녕하세요, ' || st.name_ko || '님. ' || p_lines[1];
  v_body := v_hi || E'\n\n' || array_to_string(p_lines[2:], E'\n\n') || E'\n\n' || v_foot
            || case when v_live then '' else E'\n\n(시험 발송 · 원래 받는 사람: ' || v_intended || ')' end;
  v_html := '<div style="font-family:sans-serif;font-size:15px;line-height:1.6;color:#1d1b2a;max-width:480px">'
            || case when v_live then '' else '<p style="background:#fff4d6;color:#5c3b00;border-radius:8px;padding:8px 10px;font-size:13px;font-weight:600">시험 발송 · 원래 받는 사람: ' || lms_html(v_intended) || '</p>' end
            || '<p>' || lms_html(v_hi) || '</p>';
  for i in 2 .. coalesce(cardinality(p_lines), 0) loop
    v_html := v_html || '<p' || case when i = 2 then ' style="font-weight:700"' else '' end || '>' || replace(lms_html(p_lines[i]), E'\n', '<br>') || '</p>';
  end loop;
  v_html := v_html || '<p style="font-size:12.5px;color:#55526a;border-top:1px solid #e6e3ef;padding-top:10px">' || lms_html(v_foot) || '</p></div>';
  insert into notifications (recipient_kind, recipient_id, email, locale, template, payload, dedupe_key)
  values ('student', st.id, v_to, 'ko', 'special_lesson_change',
          jsonb_build_object('intended_email', v_intended, 'subject', v_subject, 'html', v_html, 'text', v_body, 'lesson_id', l.id),
          p_key)
  on conflict (dedupe_key) do nothing
  returning id into v_id;
  if v_id is not null then perform lms_mail_dispatch(v_id); end if;
  return v_id;
end $$;
revoke all on function lms_special_student_mail(uuid, text, text, text[]) from public, anon, authenticated;

-- 취소·일정 변경 메일 (강사 1통 + 학생 1통). p_old = 일정 변경 전 시각(취소면 null)
--   p_student_line = 학생 메일 마지막 줄(취소 사유에 따라 다름)
create or replace function lms_special_change_mails(p_lesson uuid, p_old timestamptz, p_student_line text) returns void
language plpgsql security definer set search_path = public as $$
declare
  l lessons; sp special_passes; tu tutors; st students;
  v_kind text; v_ko text; v_min int; v_key text; v_tz_old text; v_tz_new text; v_stz text;
begin
  select * into l from lessons where id = p_lesson;
  select * into sp from special_passes where id = l.special_pass_id;
  select * into tu from tutors where id = l.tutor_id;
  select * into st from students where id = l.student_id;
  v_kind := case sp.purpose when 'promo' then 'Promo class' else 'Demo class' end;
  v_ko := case sp.purpose when 'promo' then '홍보용 수업' else '데모 레슨' end;   -- 학생 메일 제목·첫 줄에 수업 종류 (대표 12/3)
  v_min := round(extract(epoch from l.ends_at - l.starts_at) / 60)::int;
  v_stz := coalesce(nullif(st.timezone, ''), 'Asia/Seoul');
  v_tz_new := lms_tutor_tz_at(tu.id, l.starts_at);
  perform set_config('app.tutor_mail_foot', case when sp.purpose = 'demo' then 'Reply to this email if you have a question.' else '' end, true);
  if p_old is null then
    v_key := 'special_cancel:' || l.id || ':' || to_char(coalesce(l.canceled_at, now()) at time zone 'UTC', 'YYYYMMDD"T"HH24MISS');
    perform lms_tutor_mail(tu.id, st.id, 'special_lesson_change', v_key || ':tutor',
      '[Edge English] Class canceled – ' || lms_mail_en_date(l.starts_at, v_tz_new),
      array['Hi ' || tu.name || ',',
            'This ' || v_kind || ' has been canceled.' || E'\n\n' || lms_mail_en_at(l.starts_at, v_tz_new) || E'\nStudent: ' || lms_student_en(st),
            'Your schedule has been updated in the LMS.',
            'Thanks,' || E'\n' || 'Edge English'], false);
    perform lms_special_student_mail(l.id, v_key || ':student',
      '[엣지영어] ' || v_ko || ' 취소 안내 · ' || split_part(lms_mail_ko_at(l.starts_at, v_stz), ' / ', 1),
      array['아래 ' || v_ko || '이 취소됐어요.',
            '일시: ' || lms_mail_ko_at(l.starts_at, v_stz) || ' (' || v_min || '분)' || E'\n' || '강사: ' || tu.name,
            p_student_line]);
  else
    v_key := 'special_move:' || l.id || ':' || to_char(l.starts_at at time zone 'UTC', 'YYYYMMDD"T"HH24MI') || ':' || to_char(p_old at time zone 'UTC', 'YYYYMMDD"T"HH24MI');
    v_tz_old := lms_tutor_tz_at(tu.id, p_old);
    perform lms_tutor_mail(tu.id, st.id, 'special_lesson_change', v_key || ':tutor',
      '[Edge English] Class rescheduled – ' || lms_mail_en_date(p_old, v_tz_old),
      array['Hi ' || tu.name || ',',
            'This ' || v_kind || ' has been rescheduled.' || E'\n\n' || 'Original time: ' || lms_mail_en_at(p_old, v_tz_old)
              || E'\nNew time: ' || lms_mail_en_at(l.starts_at, v_tz_new) || E'\nStudent: ' || lms_student_en(st),
            'Your schedule has been updated in the LMS.',
            'Thanks,' || E'\n' || 'Edge English'], false);
    perform lms_special_student_mail(l.id, v_key || ':student',
      '[엣지영어] ' || v_ko || ' 시간 변경 안내 · ' || split_part(lms_mail_ko_at(l.starts_at, v_stz), ' / ', 1),
      array['아래 ' || v_ko || ' 시간이 바뀌었어요.',
            '이전: ' || lms_mail_ko_at(p_old, v_stz) || E'\n' || '변경: ' || lms_mail_ko_at(l.starts_at, v_stz) || ' (' || v_min || '분)' || E'\n' || '강사: ' || tu.name]);
  end if;
  perform set_config('app.tutor_mail_foot', '', true);
end $$;
revoke all on function lms_special_change_mails(uuid, timestamptz, text) from public, anon, authenticated;

-- 학생(본인·운영자 보기) 취소 — 홍보용만. 메일: 강사 A + 학생(사유별 문구)
create or replace function student_special_cancel(p_lesson uuid, p_dry_run boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  l lessons; sp special_passes; v_left int; v_early boolean; v_status class_status; v_line text;
begin
  select * into l from lessons where id = p_lesson for update;
  if not found or l.kind <> 'special' then raise exception '수업을 찾을 수 없어요.'; end if;
  perform lms_screen_student(l.student_id);
  select * into sp from special_passes where id = l.special_pass_id;
  if sp.purpose <> 'promo' then raise exception '이 수업은 변경할 수 없어요.'; end if;
  if l.state = 'canceled' and l.cancel_reason = 'student' then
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
  v_line := case when v_status = 'Student canceled in advance' then '홍보용 수업 변경권 1회가 사용됐어요. 보강 일정은 운영팀에 문의해 주세요.'
                 when not v_early then '수업 시작 6시간 이내에 취소되어 수업 1회가 차감됐어요.'
                 else '남은 홍보용 수업 변경권이 없어 수업 1회가 차감됐어요.' end;
  perform lms_special_change_mails(l.id, null, v_line);
  return jsonb_build_object('ok', true, 'credit_used', v_status = 'Student canceled in advance');
end $$;
revoke all on function student_special_cancel(uuid, boolean) from public, anon;
grant execute on function student_special_cancel(uuid, boolean) to authenticated;

-- 운영자 취소: 사유 admin(운영진 사정) / tutor(강사 사정). 학생 변경권·잔여 영향 없음. 메일: 강사 A + 학생
drop function if exists admin_special_lesson_cancel(uuid);
create or replace function admin_special_lesson_cancel(p_lesson uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare l lessons; v_early boolean;
begin
  if not is_admin() then raise exception '운영자만 할 수 있어요.' using errcode = '42501'; end if;
  if p_reason not in ('admin', 'tutor') then raise exception '취소 사유를 골라 주세요.'; end if;
  select * into l from lessons where id = p_lesson for update;
  if not found or l.kind <> 'special' then raise exception '일회성 수업이 아니에요.'; end if;
  if l.state = 'canceled' then return jsonb_build_object('ok', true, 'repeated', true); end if;
  if l.state <> 'scheduled' or l.voided_at is not null or l.starts_at <= now() then raise exception '시작 전 예정 수업만 취소할 수 있어요.'; end if;
  v_early := l.starts_at - now() >= interval '6 hours';
  perform set_config('app.actor_id', auth.uid()::text, true);
  perform set_config('app.actor_via', 'admin_special_pass', true);
  update lessons set state = 'canceled', canceled_at = now(), cancel_reason = p_reason,
         class_status = case when p_reason = 'tutor' then (case when v_early then 'Tutor canceled in advance' else 'Tutor canceled late' end)::class_status
                             else 'Student canceled late'::class_status end
  where id = l.id;
  perform lms_special_change_mails(l.id, null, '수업이 취소됐어요. 보강 일정은 별도로 안내해 드릴게요.');
  return jsonb_build_object('ok', true);
end $$;
revoke all on function admin_special_lesson_cancel(uuid, text) from public, anon;
grant execute on function admin_special_lesson_cancel(uuid, text) to authenticated;

-- 운영자 일정 변경: 메일 강사 B + 학생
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
  perform lms_special_change_mails(l.id, l.starts_at, null);
  return jsonb_build_object('ok', true);
end $$;
revoke all on function admin_special_lesson_move(uuid, timestamptz, boolean) from public, anon;
grant execute on function admin_special_lesson_move(uuid, timestamptz, boolean) to authenticated;

-- 새 수업 메일 제목 날짜도 'Tue, 8 Dec' 모양으로 (승인 문구와 같게)
do $p$
declare def text := pg_get_functiondef('lms_special_tutor_mail(uuid,uuid[])'::regprocedure);
begin
  if position('lms_mail_en_day(' in def) = 0 then return; end if;
  execute replace(def, 'lms_mail_en_day(', 'lms_mail_en_date(');
end $p$;

-- 학생 수업 알림(24시간·2시간 전): 일회성 수업은 제목·본문에 수업 종류 (대표 12/3). 정규 '수업'·보강 '보강 수업'은 그대로
do $p$
declare
  def text := pg_get_functiondef('lms_lesson_reminder_mail(lessons,text)'::regprocedure);
  s text := $s$case when l.kind in ('regular', 'special') then '수업' else '보강 수업' end$s$;
begin
  if position('데모 레슨' in def) > 0 then return; end if;
  if position(s in def) = 0 then raise exception 'lms_lesson_reminder_mail 모양이 달라 바꾸지 못했어요'; end if;
  execute replace(def, s, $s$case when l.kind = 'regular' then '수업' when l.kind = 'special' then (select case sp.purpose when 'promo' then '홍보용 수업' else '데모 레슨' end from special_passes sp where sp.id = l.special_pass_id) else '보강 수업' end$s$);
end $p$;
