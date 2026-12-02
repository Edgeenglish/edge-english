/**
 * D-41 5차: 신청서(구글폼) 희망 시간을 다시 '글로 쓰기'로 — 한 번만 실행하는 스크립트 (2026-12-03)
 *
 * 대상: '미국·캐나다 원어민 1:1 화상수업 신청서' (support@edgeenglish.kr)
 * 2026-12-03 대표: 새 질문을 만들지 말고, 보관 섹션에 숨겨 둔 옛 질문을 다시 꺼내고 시간표는 숨기기만
 *   '희망 수업 시작 시각 (지금 사는 곳의 시각 기준)' (요일 × 시각 체크 표) → 맨 끝 '보관' 섹션으로 옮겨 숨김 (삭제 안 함)
 *   보관 섹션의 옛 '희망 수업시간' (글 칸, 안내 문구 그대로) → 시간표가 있던 자리로 꺼냄 + 필수
 * - LMS 는 원래 '희망 수업시간' 답을 읽음 → 지금 올라가 있는 LMS(운영·시험)도 그대로 보여 줌 (form-applications.ts)
 * - 질문 자체(id)를 다시 쓰므로 예전 응답·응답 시트 열은 그대로. 다른 질문은 건드리지 않음
 * - 실행 전 같은 드라이브에 폼 사본 백업
 *
 * 되돌리기: '되돌리기' 실행 → 두 질문 자리를 원래대로
 * 실행 기록: 2026-12-03 02:49 support@ 새 Apps Script 프로젝트('제목 없는 프로젝트')에서 미리보기 → 적용 완료.
 *   백업 사본 https://docs.google.com/forms/d/1XmC6bz33m5vDPor6l4DlY6008U2UfhdiQcjCnssSPjs/edit
 * 쓰는 법: 1) 미리보기 실행 → 실행 로그 확인  2) 적용 실행  (두 번 실행해도 두 번 바뀌지 않음)
 */

const FORM_ID = '163rAf9Jn-bCxNN8Px38G2BgUTfK-AeixxIlTLedjXNs';

const GRID = '희망 수업 시작 시각 (지금 사는 곳의 시각 기준)';
const OLD_TEXT = '희망 수업시간';
const ARCHIVE = '보관: 예전 질문 (학생에게 안 보임)';

function 미리보기() {
  const p = find_();
  if (p.gridHidden) throw new Error('이미 바뀐 폼입니다 (시간표가 보관 섹션 안에 있음). 아무것도 하지 않았습니다.');
  Logger.log('폼: ' + p.form.getTitle());
  Logger.log('숨길 질문 (' + (p.grid.getIndex() + 1) + '번째): ' + GRID);
  Logger.log('꺼낼 질문 (' + (p.text.getIndex() + 1) + '번째, 보관 섹션 안): ' + OLD_TEXT + ' → 시간표 자리로, 필수');
  Logger.log('문제 없음 → 이제 \'적용\' 을 실행하세요.');
}

function 적용() {
  const p = find_();
  if (p.gridHidden) throw new Error('이미 바뀐 폼입니다 (시간표가 보관 섹션 안에 있음). 아무것도 하지 않았습니다.');
  const form = p.form;
  const copy = DriveApp.getFileById(FORM_ID).makeCopy('[백업 2026-12-03, 수정 전] ' + form.getTitle());
  Logger.log('백업 사본: ' + copy.getUrl());
  swap_(form, p.text, p.grid, true);
  Logger.log('완료. 시간표는 보관 섹션으로, 희망 수업시간은 시간표 자리로.');
}

function 되돌리기() {
  const p = find_();
  if (!p.gridHidden) throw new Error('되돌릴 상태가 아닙니다. 아무것도 하지 않았습니다.');
  swap_(p.form, p.grid, p.text, false);
  Logger.log('되돌림 완료.');
}

/** show 를 hide 자리로 옮기고, hide 를 맨 끝(보관 섹션 안)으로 */
function swap_(form, show, hide, required) {
  const at = hide.getIndex();
  form.moveItem(show.getIndex(), at);
  form.moveItem(hide.getIndex(), form.getItems().length - 1);
  if (show.getType() === FormApp.ItemType.TEXT) show.asTextItem().setRequired(required);
  if (show.getType() === FormApp.ItemType.PARAGRAPH_TEXT) show.asParagraphTextItem().setRequired(required);
  if (hide.getType() === FormApp.ItemType.TEXT) hide.asTextItem().setRequired(false);
}

/** 두 질문과 보관 섹션이 정확히 하나씩 있고, 하나는 보관 섹션 앞·하나는 안에 있는지 확인. 아니면 멈춤 */
function find_() {
  const form = FormApp.openById(FORM_ID);
  const items = form.getItems();
  const grid = items.filter((it) => it.getTitle().trim() === GRID && it.getType() === FormApp.ItemType.CHECKBOX_GRID);
  const text = items.filter((it) => it.getTitle().replace(/\s+/g, ' ').trim().indexOf(OLD_TEXT) === 0 && it.getType() !== FormApp.ItemType.CHECKBOX_GRID);
  if (text.length !== 1) items.forEach((it) => Logger.log((it.getIndex() + 1) + '. [' + it.getType() + '] ' + JSON.stringify(it.getTitle().slice(0, 40))));
  const archive = items.filter((it) => it.getTitle().trim().indexOf(ARCHIVE) === 0 && it.getType() === FormApp.ItemType.PAGE_BREAK);
  if (grid.length !== 1 || text.length !== 1 || archive.length !== 1) {
    throw new Error('질문을 정확히 찾지 못했습니다 (시간표 ' + grid.length + '개, 희망 수업시간 ' + text.length + '개, 보관 섹션 ' + archive.length + '개). 아무것도 하지 않았습니다.');
  }
  const a = archive[0].getIndex();
  const gridHidden = grid[0].getIndex() > a;
  if (gridHidden === text[0].getIndex() > a) throw new Error('두 질문이 같은 섹션에 있습니다. 아무것도 하지 않았습니다.');
  return { form, grid: grid[0], text: text[0], gridHidden };
}
