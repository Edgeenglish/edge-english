-- 학생 수업 리마인더 메일: 제목·첫 문장에 '내일' + 첫마디 '안녕하세요' (대표 11/30)
-- 24시간 전 알림이 '오늘 수업'으로 읽혀 놀란다는 지적. 수업이 학생 거주지 기준 내일이면 제목 '[엣지영어] 내일 수업 안내드려요 · 날짜 시각',
-- 첫 문장 '안녕하세요, ○○님. 내일 수업 안내드려요.' 내일이 아니면(2시간 전 알림 등) 제목은 '수업 안내 · …' 그대로, 첫 문장만 '안녕하세요, ○○님. 수업 안내드려요.'
-- 함수 문구만 바뀜: 이미 보낸 메일·대기 중인 메일 없음, 데이터 변경 없음.

create or replace function lms_lesson_reminder_mail(l lessons, p_which text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_live boolean := coalesce((select x.enabled from feature_flags x where x.key = 'send_emails'), false);
  st students;
  tu tutors;
  v_tz text;
  v_intended text;
  v_to text;
  v_sub boolean := l.original_tutor_id is not null;
  v_kind text := case when l.kind = 'regular' then '수업' else '보강 수업' end;
  v_min int := round(extract(epoch from l.ends_at - l.starts_at) / 60)::int;
  v_when text;
  v_url text;
  v_btn text := '수업 입장하기';
  v_late_btn text := '강사님께 늦는다고 알리기';
  v_late_url text := lms_url() || '/student?late=' || l.id;
  v_p1 text;
  v_p2 text;
  v_subject text;
  v_day text;
  v_off text := '알림 끄기: 엣지영어 LMS › 내 정보 › 이메일 알림 설정';
  v_foot text := '문의: 카카오톡 채널 엣지영어';
  v_html text;
  v_body text;
  v_key text := 'lesson_reminder:' || l.id || ':' || to_char(l.starts_at at time zone 'UTC', 'YYYYMMDD"T"HH24MI') || ':' || p_which;
  v_id uuid;
begin
  select * into st from students where id = l.student_id;
  select * into tu from tutors where id = l.tutor_id;
  v_intended := lms_notice_recipient_email('student', st.id);
  if v_intended is null then return null; end if;
  v_to := case when v_live then v_intended else 'support@edgeenglish.kr' end;
  v_tz := coalesce(nullif(st.timezone, ''), 'Asia/Seoul');
  v_when := lms_mail_ko_at(l.starts_at, v_tz);
  -- 수업이 학생 거주지 기준 '내일'이면 제목·첫 문장에 '내일' (24시간 전 알림을 오늘 수업으로 착각하지 않게, 대표 11/30)
  v_day := case when (l.starts_at at time zone v_tz)::date - (now() at time zone v_tz)::date = 1 then '내일 ' else '' end;
  v_url := coalesce(nullif(trim(tu.meet_url), ''), lms_url() || '/student');
  v_subject := case when v_live then '' else '[시험 · ' || st.code || '] ' end
               || '[엣지영어] ' || v_day || v_kind || case when v_day <> '' then ' 안내드려요' else ' 안내' end || case when v_sub then ' (대체강사)' else '' end || ' · ' || split_part(v_when, ' / ', 1);
  v_p1 := '안녕하세요, ' || st.name_ko || '님. ' || v_day || v_kind || ' 안내드려요.';
  v_p2 := '일시: ' || v_when || ' (' || v_min || '분)' || E'\n' || '강사: ' || tu.name || case when v_sub then ' (대체강사)' else '' end;
  v_body := v_p1 || E'\n\n' || case when v_sub then '대체강사 수업이에요. 수업 링크가 달라요.' || E'\n\n' else '' end
            || v_p2 || E'\n\n' || v_btn || ': ' || v_url || case when p_which = '2h' then E'\n' || v_late_btn || ': ' || v_late_url else '' end || E'\n\n'
            || v_off || E'\n' || v_foot
            || case when v_live then '' else E'\n\n(시험 발송 · 원래 받는 사람: ' || v_intended || ')' end;
  v_html := '<div style="font-family:sans-serif;font-size:15px;line-height:1.6;color:#1d1b2a;max-width:480px">'
            || case when v_live then '' else '<p style="background:#fff4d6;color:#5c3b00;border-radius:8px;padding:8px 10px;font-size:13px;font-weight:600">시험 발송 · 원래 받는 사람: ' || lms_html(v_intended) || '</p>' end
            || '<p>' || lms_html(v_p1) || '</p>'
            || case when v_sub then '<p style="background:#fff6dd;color:#7a5200;border-radius:8px;padding:9px 11px;font-weight:600">대체강사 수업이에요. 수업 링크가 달라요.</p>' else '' end
            || '<p style="font-weight:700">' || replace(lms_html(v_p2), E'\n', '<br>') || '</p>'
            || '<p><a href="' || lms_html(v_url) || '" style="display:inline-block;background:#5b3df0;color:#fff;border-radius:10px;padding:11px 18px;font-weight:700;text-decoration:none">' || lms_html(v_btn) || '</a></p>'
            || case when p_which = '2h' then '<p><a href="' || lms_html(v_late_url) || '" style="display:inline-block;background:#fff;color:#4b2fd6;border:1.5px solid #5b3df0;border-radius:10px;padding:10px 17px;font-weight:700;text-decoration:none">' || lms_html(v_late_btn) || '</a></p>' else '' end
            || '<p style="font-size:12.5px;color:#55526a;border-top:1px solid #e6e3ef;padding-top:10px">' || lms_html(v_off) || '<br>' || lms_html(v_foot) || '</p></div>';
  insert into notifications (recipient_kind, recipient_id, email, locale, template, payload, dedupe_key)
  values ('student', st.id, v_to, 'ko', 'lesson_reminder_' || p_which,
          jsonb_build_object('intended_email', v_intended, 'subject', v_subject, 'html', v_html, 'text', v_body,
                             'lesson_id', l.id, 'starts_at', l.starts_at, 'which', p_which),
          v_key)
  on conflict (dedupe_key) do nothing
  returning id into v_id;
  if v_id is not null then perform lms_mail_dispatch(v_id); end if;
  return v_id;
end $$;
