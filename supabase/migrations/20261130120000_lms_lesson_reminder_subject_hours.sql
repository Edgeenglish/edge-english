-- 학생 수업 리마인더 메일 제목에 '24시간 전 알림' / '2시간 전 알림' (대표 11/30: 제목만 봐도 알게)
-- 제목: '[엣지영어] 수업 24시간 전 알림 · 12월 1일(화) 오후 1시 [한국 시간]' (보강이면 '보강 수업 …', 대체강사면 '(대체강사)' 그대로)
-- 본문은 그대로. 함수 문구만 바뀜: 메일 발송·데이터 변경 없음. 바꾸기 전 정의는 lms_backup.function_backups(label 'reminder_subject_20261130').
insert into lms_backup.function_backups (label, proname, def)
select 'reminder_subject_20261130', p.proname, pg_get_functiondef(p.oid)
from pg_proc p join pg_namespace n on n.oid = p.pronamespace and n.nspname = 'public'
where p.proname = 'lms_lesson_reminder_mail'
  and not exists (select 1 from lms_backup.function_backups b where b.label = 'reminder_subject_20261130');

do $do$
declare
  v_def text := pg_get_functiondef('public.lms_lesson_reminder_mail(lessons, text)'::regprocedure);
  v_old constant text := $r$'[엣지영어] ' || v_day || v_kind || case when v_day <> '' then ' 안내드려요' else ' 안내' end$r$;
  v_new constant text := $r$'[엣지영어] ' || v_kind || ' ' || replace(p_which, 'h', '시간') || ' 전 알림'$r$;
begin
  if (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old) <> 1 then raise exception 'subject line not found once'; end if;
  execute replace(v_def, v_old, v_new);
end $do$;
