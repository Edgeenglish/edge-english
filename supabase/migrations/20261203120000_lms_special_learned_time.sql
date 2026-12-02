-- 일회성 수업(홍보용·데모)도 학생 누적 학습 시간에 넣는다 (대표 12/3: 실제로 공부한 시간이고, 여러 번 듣거나 정규 등록으로 이어질 수 있음)
--  - 20261202200000 에서 뺐던 조건만 되돌림. 남은 수업·재등록·학생 통계 제외는 그대로. 메일 없음
do $p$
declare def text := pg_get_functiondef('student_my_info(uuid)'::regprocedure);
begin
  if position($s$ and l.kind <> 'special'$s$ in def) = 0 then return; end if;
  execute replace(def, $s$ and l.kind <> 'special'$s$, '');
end $p$;
