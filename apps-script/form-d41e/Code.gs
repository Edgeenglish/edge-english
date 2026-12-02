/**
 * D-41 5차: 신청서(구글폼) 희망 시간을 다시 '글로 쓰기'로 — 한 번만 실행하는 스크립트 (2026-12-03)
 *
 * 대상: '미국·캐나다 원어민 1:1 화상수업 신청서' (support@edgeenglish.kr)
 * 바꾸는 것:
 *   '희망 수업 시작 시각 (지금 사는 곳의 시각 기준)' (요일 × 시각 체크 표)
 *     → 지우지 않고 맨 끝 '보관' 섹션으로 옮겨 숨김 (예전 응답·LMS 시간표 연동은 그대로 남음)
 *   그 자리에 '희망 수업시간' (긴 글 칸, 필수) 새로 넣음. 보관 섹션의 옛 '희망 수업시간'(10/21 이전 응답)은 그대로
 * - 2026-12-03 대표: 표는 삭제하지 말고 숨기기만. LMS 연동이 좀 떨어져도 괜찮음
 * - LMS 신규 등록 화면은 새 칸을 '희망 요일·시간'에 학생이 쓴 그대로 보여 줌 (src/lms/admin/form-applications.ts)
 * - 다른 질문·응답·시트 연결은 건드리지 않음
 *
 * 되돌리기: '되돌리기' 실행 → 새 글 칸을 보관 섹션으로 숨기고 시간표를 원래 자리로
 * 쓰는 법: 1) 미리보기 실행 → 실행 로그 확인  2) 적용 실행  (두 번 실행해도 두 번 바뀌지 않음)
 */

const FORM_ID = '163rAf9Jn-bCxNN8Px38G2BgUTfK-AeixxIlTLedjXNs';

const GRID = '희망 수업 시작 시각 (지금 사는 곳의 시각 기준)';
// 제목을 옛 자유 서술 질문과 같게 → 지금 올라가 있는 LMS(운영·시험)도 코드 배포 없이 바로 읽음 (form-applications.ts /^희망 수업시간/)
const NEW_TEXT = '희망 수업시간';
const ARCHIVE = '보관: 예전 질문 (학생에게 안 보임)';
const TEXT_HELP = '수업할 수 있는 요일과 시간을 편하게 적어 주세요. 여러 개 적어 주실수록 강사 매칭이 빨라요.\n' +
  '예) 화·목 저녁 7시 30분 이후 / 토요일 오전 10시~12시\n' +
  '해외에 계시면 한국 시각이 아니라 지금 계신 곳의 시각으로 적어 주세요.';

function 미리보기() {
  const plan = check_();
  Logger.log('폼: ' + plan.form.getTitle());
  Logger.log('숨길 질문 (' + (plan.grid.getIndex() + 1) + '번째): ' + GRID);
  Logger.log('그 자리에 넣을 질문: ' + NEW_TEXT + ' (긴 글, 필수)');
  Logger.log('보관 섹션 (' + (plan.archive.getIndex() + 1) + '번째) 안으로 시간표를 옮깁니다.');
  Logger.log('문제 없음 → 이제 \'적용\' 을 실행하세요.');
}

function 적용() {
  const plan = check_();
  const form = plan.form;
  // 백업: 같은 드라이브에 폼 사본 (응답은 복사되지 않음, 예전 응답은 원본 폼·응답 시트에 그대로)
  const copy = DriveApp.getFileById(FORM_ID).makeCopy('[백업 2026-12-03, 수정 전] ' + form.getTitle());
  Logger.log('백업 사본: ' + copy.getUrl());
  const at = plan.grid.getIndex();
  const text = form.addParagraphTextItem().setTitle(NEW_TEXT).setHelpText(TEXT_HELP).setRequired(true);
  form.moveItem(text.getIndex(), at); // 시간표 자리
  form.moveItem(plan.grid.getIndex(), form.getItems().length - 1); // 맨 끝 = 보관 섹션 안 (필수 아님 그대로)
  Logger.log('완료. 폼 미리보기(눈 모양)로 확인하세요.');
}

/** 새 글 칸을 보관 섹션으로 숨기고(지우지 않음, 응답 보존) 시간표를 그 자리로 되돌림 */
function 되돌리기() {
  const form = FormApp.openById(FORM_ID);
  const items = form.getItems();
  const archive = items.filter((it) => it.getTitle().trim().indexOf(ARCHIVE) === 0 && it.getType() === FormApp.ItemType.PAGE_BREAK);
  const text = items.filter((it) => it.getTitle().trim() === NEW_TEXT && archive.length === 1 && it.getIndex() < archive[0].getIndex());
  const grid = items.filter((it) => it.getTitle().trim() === GRID && it.getType() === FormApp.ItemType.CHECKBOX_GRID);
  if (archive.length !== 1 || text.length !== 1 || grid.length !== 1) throw new Error('되돌릴 상태가 아닙니다. 아무것도 하지 않았습니다.');
  const at = text[0].getIndex();
  text[0].asParagraphTextItem().setRequired(false);
  form.moveItem(grid[0].getIndex(), at);
  form.moveItem(text[0].getIndex(), form.getItems().length - 1);
  Logger.log('되돌림 완료.');
}

/** 시간표가 보관 섹션 앞에 정확히 하나 있고, 새 글 칸이 아직 없는지 확인. 아니면 아무것도 안 하고 멈춤 */
function check_() {
  const form = FormApp.openById(FORM_ID);
  const items = form.getItems();
  const grid = items.filter((it) => it.getTitle().trim() === GRID && it.getType() === FormApp.ItemType.CHECKBOX_GRID);
  const archive = items.filter((it) => it.getTitle().trim().indexOf(ARCHIVE) === 0 && it.getType() === FormApp.ItemType.PAGE_BREAK);
  if (grid.length !== 1 || archive.length !== 1) {
    throw new Error('바꿀 질문을 정확히 찾지 못했습니다 (시간표 ' + grid.length + '개, 보관 섹션 ' + archive.length + '개). 아무것도 하지 않았습니다.');
  }
  if (grid[0].getIndex() > archive[0].getIndex()) throw new Error('시간표가 이미 보관 섹션 안에 있습니다. 아무것도 하지 않았습니다.');
  if (items.some((it) => it.getTitle().trim() === NEW_TEXT && it.getIndex() < archive[0].getIndex())) throw new Error('이미 바뀐 폼입니다 (보관 섹션 앞에 ' + NEW_TEXT + ' 질문이 있음). 아무것도 하지 않았습니다.');
  return { form, grid: grid[0], archive: archive[0] };
}
