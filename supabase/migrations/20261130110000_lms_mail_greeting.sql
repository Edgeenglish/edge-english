-- 학생·강사 자동 메일 첫머리 인사 (대표 11/30: '모든 학생·강사 메일에 가벼운 greeting, 바로 본론 말고')
-- 한국어: 첫 문장 앞 '안녕하세요, ○○님.' (기존 '○○님, …' / '[엣지영어] ○○님, …' 를 '안녕하세요, ○○님. …'로) · 영어: 맨 위 'Hi ○○,' 한 줄
-- 인사 외 문장은 그대로. 이미 'Hi …'로 시작하는 강사 메일(대체 수업·첫 수업·리마인더 등)은 lms_tutor_mail 이 건너뜀.
-- 운영 함수 정의(pg_get_functiondef)에 문자열 치환만 하고, 바뀔 자리 개수가 다르면 멈춤(assert).
-- 함수 문구만 바뀜: 메일 발송·데이터 변경 없음. 바꾸기 전 정의는 lms_backup.function_backups(label 'mail_greeting_20261130')에 보관.

create table if not exists lms_backup.function_backups (
  id bigserial primary key,
  label text not null,
  proname text not null,
  def text not null,
  saved_at timestamptz not null default now()
);

insert into lms_backup.function_backups (label, proname, def)
select 'mail_greeting_20261130', p.proname, pg_get_functiondef(p.oid)
from pg_proc p join pg_namespace n on n.oid = p.pronamespace and n.nspname = 'public'
where p.proname in ('lms_notice_mail','lms_makeup_suggested_mail','lms_followup_nudge_run','lms_makeup_nudge_run',
                    'lms_tutor_mail','tutor_late_notice','lms_intro_remind_mail')
  and not exists (select 1 from lms_backup.function_backups b where b.label = 'mail_greeting_20261130' and b.proname = p.proname);

do $do$
declare
  v_def text;
  e record;
  r record;
  v_cnt int;
  v_hi_tu constant text := $r$case when n.recipient_kind = 'tutor' then '<p>' || lms_html('Hi ' || tu.name || ',') || '</p>' else '' end$r$;
begin
  create temp table _greet_edits (ord int, fn text, old text, new text, cnt int) on commit drop;
  insert into _greet_edits values
      -- lms_notice_mail: 학생 (취소·보강 신청·보강 만료·강사 사정 취소·보강 확정/변경)
      (1, 'lms_notice_mail', $r$st.name_ko || '님, 수업이 취소됐어요.',$r$, $r$'안녕하세요, ' || st.name_ko || '님. 수업이 취소됐어요.',$r$, 1),
      (2, 'lms_notice_mail', $r$v_lines := array[st.name_ko || '님, ' || v_what || ' 신청이 접수됐어요.',$r$, $r$v_lines := array['안녕하세요, ' || st.name_ko || '님. ' || v_what || ' 신청이 접수됐어요.',$r$, 1),
      (3, 'lms_notice_mail', $r$st.name_ko || '님, 신청하신 '$r$, $r$'안녕하세요, ' || st.name_ko || '님. 신청하신 '$r$, 1),
      (4, 'lms_notice_mail', $r$'[엣지영어] ' || st.name_ko || '님, 강사 사정으로$r$, $r$'안녕하세요, ' || st.name_ko || '님. 강사 사정으로$r$, 1),
      (5, 'lms_notice_mail', $r$'[엣지영어] ' || st.name_ko || '님, ' || case when v_fix$r$, $r$'안녕하세요, ' || st.name_ko || '님. ' || case when v_fix$r$, 1),
      -- lms_notice_mail: 강사 (보강 신청·학생 취소·강사 사정 취소·보강 확정/변경/취소) → 맨 위 'Hi 이름,'
      (6, 'lms_notice_mail', $r$body := lms_strip_bold($r$, $r$body := case when n.recipient_kind = 'tutor' then 'Hi ' || tu.name || ',' || E'\n\n' else '' end || lms_strip_bold($r$, 5),
      (7, 'lms_notice_mail', $r$|| '<p style="font-weight:700">' ||$r$, '|| ' || v_hi_tu || $r$ || '<p style="font-weight:700">' ||$r$, 5),
      (8, 'lms_notice_mail', $r$string_agg('<p>' || lms_bold_html(line) || '</p>', '' order by ord)$r$, v_hi_tu || $r$ || string_agg('<p>' || lms_bold_html(line) || '</p>', '' order by ord)$r$, 1),
      -- 강사가 다른 시간 제안 → 학생
      (9, 'lms_makeup_suggested_mail', $r$'신청하신 시간에는 강사님이$r$, $r$'안녕하세요, ' || st.name_ko || '님. 신청하신 시간에는 강사님이$r$, 1),
      -- 첫 수업 후 확인 재촉 → 강사
      (10, 'lms_followup_nudge_run', $r$v_body := array_to_string(v_lines, E'\n')$r$, $r$v_body := 'Hi ' || tu.name || ',' || E'\n\n' || array_to_string(v_lines, E'\n')$r$, 1),
      (11, 'lms_followup_nudge_run', $r$|| '<p>' || lms_html(v_lines[1]) || '</p>'$r$, $r$|| '<p>' || lms_html('Hi ' || tu.name || ',') || '</p>' || '<p>' || lms_html(v_lines[1]) || '</p>'$r$, 1),
      -- 보강 신청 재촉 → 강사
      (12, 'lms_makeup_nudge_run', $r$v_body := lms_strip_bold($r$, $r$v_body := 'Hi ' || tu.name || ',' || E'\n\n' || lms_strip_bold($r$, 1),
      (13, 'lms_makeup_nudge_run', $r$|| '<p style="font-weight:700">' ||$r$, $r$|| '<p>' || lms_html('Hi ' || tu.name || ',') || '</p>' || '<p style="font-weight:700">' ||$r$, 1),
      -- 강사 공통 메일 (신규 수강생·재등록·일정 변경·학생 지각 등). 이미 'Hi …'로 시작하면 그대로
      (14, 'lms_tutor_mail', E'  v_id uuid;\nbegin', E'  v_id uuid;\n  v_hi text;\nbegin', 1),
      (15, 'lms_tutor_mail', $r$select * into st from students where id = p_student;$r$,
           $r$select * into st from students where id = p_student;
  v_hi := case when coalesce(p_paras[1], '') like 'Hi %' then null else 'Hi ' || (select t.name from tutors t where t.id = p_tutor) || ',' end;$r$, 1),
      (16, 'lms_tutor_mail', $r$v_body := lms_strip_bold($r$, $r$v_body := coalesce(v_hi || E'\n\n', '') || lms_strip_bold($r$, 1),
      (17, 'lms_tutor_mail', $r$for i in 1 .. coalesce(cardinality(p_paras), 0) loop$r$,
           $r$v_html := v_html || coalesce('<p>' || lms_html(v_hi) || '</p>', '');
  for i in 1 .. coalesce(cardinality(p_paras), 0) loop$r$, 1),
      -- 강사 지각 안내 → 학생
      (18, 'tutor_late_notice', $r$st.name_ko || '님, 강사님이 수업에 '$r$, $r$'안녕하세요, ' || st.name_ko || '님. 강사님이 수업에 '$r$, 1),
      -- 첫 수업 전 자기소개 안내 → 학생
      (19, 'lms_intro_remind_mail', $r$v_l1 := v_name || '님, 첫 수업은 '$r$, $r$v_l1 := '안녕하세요, ' || v_name || '님. 첫 수업은 '$r$, 1)
;

  for e in select distinct fn from _greet_edits
  loop
    select pg_get_functiondef(p.oid) into v_def from pg_proc p join pg_namespace n on n.oid = p.pronamespace and n.nspname = 'public' where p.proname = e.fn;
    if v_def is null then raise exception 'function % not found', e.fn; end if;
    for r in select * from _greet_edits g where g.fn = e.fn order by g.ord loop
      v_cnt := (length(v_def) - length(replace(v_def, r.old, ''))) / length(r.old);
      if v_cnt <> r.cnt then raise exception 'edit % (%): expected % match, found %', r.ord, r.fn, r.cnt, v_cnt; end if;
      v_def := replace(v_def, r.old, r.new);
    end loop;
    execute v_def;
  end loop;
end $do$;
