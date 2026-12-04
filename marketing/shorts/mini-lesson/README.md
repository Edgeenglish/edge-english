# 엣지영어 미니 화상영어 체험 수업 (상황극 시리즈와 별도 템플릿)

## 🔍 검수 절차 (12/1, 필수) — `../review/README.md`
- 최종 렌더 전 장면별 [원본 | 인스타 UI | 유튜브 UI] 360px 미리보기를 대표에게 보여 주고 승인받은 뒤에만 최종 렌더. 오버레이는 최종 영상에 넣지 않음

## 🚫 인스타·유튜브 UI 에 가리는 자리 금지 (대표 12/1, 모든 쇼츠·릴스)
- (12/1 대표 '첨부한 UI PNG 를 철저하게 반영') 글자를 가리는지는 **`review/overlays/` 인스타·유튜브 UI PNG 그대로** 판단한다. 숫자 규칙(1400·920)은 쓰지 않는다
  - 그림에서 잰 값(1080×1920): 인스타 = 아래 UI 시작 y 1719 · 오른쪽 버튼 줄 x 913 · 위 메뉴 끝 y 178 / 유튜브 = 아래 y 1612 · 오른쪽 x 943 · 위 y 220 (위 메뉴는 가운데가 비어 있는 곳도 있어 그림으로 판단)
  - 검수·편집 화면은 글자 영역이 UI 그림의 보이는 픽셀과 겹치면 '○○ UI에 가려져요' 경고
- 화상통화 아이콘처럼 글자가 아닌 장식은 예외

## 새 편 만들기
1. 강사 영상을 `source/` 에 넣는다.
2. `episodes/how-have-you-been.json` 을 복사해서 바꾼다:
   - `source`, `name`(파일 이름 주제명), `teacher`(이름표)
   - `segments`: 원본을 말하는 구간/듣는 구간으로 나누고, 듣는 구간에 `slow`(느리게 늘리는 배율, 프레임 섞어 부드럽게)
   - `lines`: teacher(강사 말 자막) / answer(내 대답 말풍선) / choices(안내 + 선택지 3개). 시각은 **원본 기준 초**로 적으면 늘어난 만큼 자동 계산
   - `cta`: 마지막 문구 2줄 + 노란 버튼 (편마다 바꿀 수 있음), 끝에 시그니처 '엣지영어 최고~' 자동
3. 실행: `python3 build_lesson.py episodes/새파일.json` → `output/주제명_편집본_1080x1920.mp4`

## 고정 디자인
- 상단 검은 띠 560 + 제목(흰·노랑, 상황극 시리즈와 같은 위치 303) — 12/1 다시 통일(11/30 최종본은 띠 300이라 제목이 인스타·유튜브 위쪽 UI에 가려짐). 편 설정 `band: 560`, `title_top: 303`, 영상 `video.y0` 를 띠가 늘어난 만큼 내림
- 0.5초 'Connecting...' 화면 + 짧은 접속음 → 강사 등장
- 오른쪽 위 'AI 가상 강사 체험', 왼쪽 'Emma' 이름표, 아래 마이크·카메라·종료 아이콘
- 선택지 답변 시간 7~8초, 카운트다운 없음
- 출력: 원본에서 바로 1080x1920(따로 업스케일 안 함), H.264 High, 평균 8Mbps VBR 2패스, 원본 fps, AAC 48kHz

## 📱 인스타 릴스 문구 규칙 (12/1 대표 '기억해')
- (12/1 탠저린 변경) 인스타용도 **'구독하시고'** 그대로 쓴다. 음성 다시 녹음 안 함 (화면 글과 음성이 같아야 함)

## 🔊 안내 음성 고정 (12/1 대표)
- '내 상황에 맞는 답변을 골라 말해 보세요!' 음성은 앞으로 모든 편에 `audio/guide_1.5x.mp3` 를 그대로 쓴다. 편 설정에는 나오는 시각(`guide_voice.at`)만 적는다

## 🆕 실시간 교정 편 (Emma 3편~, 12/1) — `build_correction.py`
- 가로(16:9) Emma 영상 여러 개를 이어 붙이고 학생 음성·Google Docs 클래스노트 실시간 입력을 넣는 편
- 실행: `python3 build_correction.py episodes/realtime-correction.json 유튜브|인스타 [--draft]` (`--draft` = 검수용 시안)
- 편 설정: `sources`(원본·음량) / `pieces`(조각, 이음새 0.3초 겹침) / `students`(학생 음성 시각, 장면 기준 초) / `lines`(자막, 장면 기준 초) / `note`(노트 글·입력 시각)
- 화면: 제목 띠 560 · Emma 3:2(1080x720, y 560~1280) · 노트 1280~1600 · 그 아래 검정. 720p 는 확대 없음, 1080p 는 한 번만 줄임
- 노트 모양은 강사 교육 자료 'How to Write Class Notes' 그대로: 날짜 굵게 → 학생 문장 → `--> ` 교정 문장(고친 부분 빨강 굵게 #d91a1a), Arial(=Liberation Sans)
- 3편 원본 순서(소리로 확인): 1번 Woman_…eff60702(인사·How was your day?) → 2번 Tutor_…1080p(공감 'Oh, that sounds exhausting.'·교정) → 3번 emma-03-listening-720p(따라 말하기·Perfect!)
- 2편 'drink alcohol' (12/4): `episodes/realtime-correction-2-drink-alcohol.json`, 원본 순서(소리로 확인): ① df62a46f(인사·What did you do yesterday?) → ② 55567f7c(Oh, nice!·You could say, I had... a few drinks... with my friend yesterday.) → ③ 8987808b(뉘앙스 설명) → ④ 926374ea_1080p(Can you try saying that?·5.3초 쉼·There you go!)
  - 학생 인사는 1편 음성(`audio/emma-03/student-1…`) 그대로, 학생 대답은 `audio/emma-04/student-drink-alcohol.m4a`
  - 노트 `wrap`(오른쪽 끝 x) 이 있으면 실제 Docs 처럼 낱말 단위 자동 줄바꿈 + 아래로 넘치면 위로 스크롤(0.3초). 900 = 인스타 오른쪽 버튼(913) 안쪽. `wrap` 없는 1편은 예전 그대로
  - `note.typing_sound`: 원본에 타이핑 소리가 없어 아주 작은 키보드 소리를 글자마다 넣음(값 = 크기, 빼면 소리 없음)
  - 끝 '수업 노트 저장' 모션: `python3 build_note_save.py 편설정.json` (편 설정 `note_save.today` 로 마지막 날짜 노트만 바꿈, 5.5초)
  - 썸네일: `python3 build_thumb_correction.py 편설정.json` (바탕 장면 = `thumb.frame`)
