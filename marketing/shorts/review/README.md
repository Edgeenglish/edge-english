# 🔍 쇼츠·릴스 검수 절차 (12/1 대표 지시 — 모든 엣지영어 영상 필수)

1. 영상을 만들면 **최종 렌더 전에** 검수 미리보기를 만든다 (시안 렌더로 해도 됨).
2. 장면마다 **[원본 | 인스타 릴스 UI | 유튜브 쇼츠 UI]** 를 휴대폰 폭 **360px** 로 나란히 보여 준다.
   - 반드시 포함할 장면: **제목, 대화 자막, 답변 선택지, 복습 화면, 마지막 홍보 화면** (그 편에 있는 것 모두)
   ```bash
   python3 marketing/shorts/review/preview.py 영상.mp4 검수폴더 "제목:1.0" "대화 자막:3.0" "선택지:12" "복습:24" "마지막 홍보:35"
   ```
3. 안전선 수치만 보지 말고, **실제 UI(좋아요·댓글 버튼, 계정명·캡션, 상단 메뉴)와 글자가 겹치는지 눈으로** 확인한다.
4. **대표가 미리보기를 보고 승인한 뒤에만 최종 렌더**한다.
5. 오버레이 그림(`overlays/`)은 **검수용**이다. 최종 영상에는 절대 넣지 않는다.

## 📱 인스타 릴스 문구 규칙 (12/1 대표 '기억해')
- (12/1 탠저린 변경) 인스타용도 **'구독하시고'** 그대로 쓴다. 음성 다시 녹음 안 함 (화면 글과 음성이 같아야 함)

## ✏️ 검수·편집 화면 (아티팩트, 12/1)
- 주소: https://claude.ai/artifact/RdqXLZnAjHcTfNuTTw4aSm (대표 전용, 휴대폰에서 사용)
- 장면마다 [원본 | 인스타 UI | 유튜브 UI] 를 보며 제목·자막·코믹 자막·학습 화면 글·선택지·복습·마지막 홍보 문구를 고치고, 글자를 끌거나 ↑↓ 로 위치를 옮긴 뒤 [저장]
- 인스타·유튜브 UI 보기 = 대표가 준 UI PNG 를 화면 전체(1080x1920)에 그대로 겹침. 빨간 안전선은 쓰지 않음(대표 12/1). ⚠ 경고는 글자가 UI PNG 의 실제 픽셀과 겹칠 때
- 화면의 글자는 편 설정값으로 바로 그린 '미리보기'(같은 글꼴·같은 계산). 최종 확인은 렌더 후 `preview.py` 검수 시트로 한다
- 저장값은 아티팩트 db `edits/<편 이름>` 에 들어간다. Claude 가 할 일:
  0. 탠저린 세션(같은 브랜치에서 쇼츠 제작)이 올린 최신판을 먼저 합친다: `git fetch origin claude/modest-ride-dvt0rb` → 합치기 → `export.py` 로 화면 다시 올림. 대표가 옛 판을 보고 고치지 않게
  1. `ArtifactData get edits/<편 이름>` 으로 읽어 파일로 저장 → `python3 review/editor/apply.py 저장값.json` (먼저 `--dry` 로 바뀌는 값 확인)
     - 같은 편의 다른 판(인스타용·유튜브용)도 같은 자리 값이 옛 값과 같으면 같이 바뀐다
  2. 커밋 후 db `applied/<편 이름>` 에 `{"appliedAt": ISO 시각}` 을 써서 화면에 '편집 설정에 반영됨' 표시, 같은 때 `edits/<편 이름>` 의 patches 를 [] 로 비운다(이미 json 에 들어갔으므로)
  3. `python3 review/editor/export.py` → 같은 아티팩트 주소로 다시 올림(build/ 폴더, git 에 안 올림)
  4. **렌더링은 대표 승인 뒤에만**
- 위치 값이 들어가는 곳: 상황극 = `top_promo.title_top`(띠 제목, 홍보 문구 없으면 `title_y`), `top_promo.top`, `subs[].top`, `badges[].center`, `outro.content_dy`(학습 화면 전체), `outro.link_card.top` / 미니 수업 = `title_top`, `lines[].top`(강사 자막·내 대답), `lines[].bottom`(선택지 아래 끝), `review.center`, `cta.top`, `promo_top`
- 옆으로 옮긴 값(dx, 가운데 기준 +오른쪽/−왼쪽): 상황극 = `title_dx`, `top_promo.dx`, `subs[].dx`, `outro.content_dx`, `outro.link_card.dx` (코믹 자막은 `badges[].center` x) / 미니 수업 = `title_dx`, `promo_dx`, `lines[].dx`, `review.dx`, `cta.dx`
- 글자 크기 값(최대 크기, 756 폭 넘으면 자동으로 줄어듦): 상황극 = `title_size`, `top_promo.size`, `subs[].en_size·ko_size`, `badges[].size`, `outro.text_scale`(학습 화면 배율), `outro.link_card.button_size·text_size` / 미니 수업 = `title_size`, `promo_size`, `lines[].en_size·ko_size`(강사 자막·내 대답·선택지), `lines[].guide_size`, `review.title_size·en_size·ko_size`, `cta.button_size·text_size`
- 글자를 키워 한 줄을 넘으면 그 글에 `"wrap": true` 가 켜지고 낱말 단위로 다음 줄로 내려간다(build.py `wrap_segs`, 화면과 같은 규칙). wrap 이 없는 글은 예전처럼 한 줄에 맞게 줄어듦
- 새 편을 넣을 때: `python3 review/editor/export.py 편설정.json ...` (상황극은 학습 화면 style 'learn' 편만)

## 📥 완성본 전달 (12/1 대표: 화질 절대 낮아지면 안 됨)
- 완성본은 대화창에 **파일 첨부(원본 그대로, 다시 압축 없음)**로 보낸다. 보낼 때 파일 크기(바이트)·1080x1920·코덱을 같이 적어 대표가 받은 파일 크기로 원본인지 확인할 수 있게 한다
- 구글 드라이브 커넥터는 약 3MB까지만 올라가 완성본 전달에 쓰지 않는다
