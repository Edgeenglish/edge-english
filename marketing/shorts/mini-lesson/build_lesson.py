#!/usr/bin/env python3
"""엣지영어 '미니 화상영어 체험 수업' 빌더 (상황극 시리즈와 별도 템플릿).
바꿀 것: 강사 영상(source), 질문·대답(lines), 답변 선택지 3개, 듣는 구간 늘림(segments.slow), CTA.
사용: python3 build_lesson.py episodes/how-have-you-been.json
- 원본에서 바로 1080x1920 으로 렌더링(따로 업스케일 단계 없음: 두 번 압축하지 않음)
- 출력: H.264 High, 평균 8Mbps VBR 2패스, 원본 fps, AAC 48kHz
"""
import json, os, subprocess, sys, importlib.util
from PIL import Image, ImageDraw, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
SS = os.path.join(HERE, "..", "situation-series")
spec = importlib.util.spec_from_file_location("b", os.path.join(SS, "build.py"))
B = importlib.util.module_from_spec(spec); spec.loader.exec_module(B)
B.FONT_DIR = B.ensure_fonts() if False else os.path.join(SS, "fonts")
W, H, BAND = 1080, 1920, 300  # 제목 띠 높이 (12/1 확정 300, 편 설정 "band" 로 바꿀 수 있음)
YEL = (254, 209, 0, 255)
font, seg_line, fit_size = B.font, B.seg_line, B.fit_size


INTRO = 1.3  # 접속 화면 길이 (main 에서 편 설정값으로 바꿈)


XF = 0.5  # 기다리는 구간 이어 붙일 때 겹치는 길이


def loop_pieces(s):
    """기다리는 구간 늘리기: 느리게 하지 않고, 원래 속도 그대로 [시작~b] → [a~b] 반복 → [a~끝] 을 부드럽게 겹쳐 이음"""
    if s.get("pieces"):  # 직접 정한 조각들 (흐린 프레임 건너뛰기 등)
        return [tuple(x[:2]) for x in s["pieces"]]
    lp = s["loop"]; a, b, T = lp["a"], lp["b"], lp["target"]
    pieces = [(s["start"], b)]
    while sum(e - st for st, e in pieces) + (s["end"] - a) - XF * len(pieces) < T:
        pieces.append((a, b))
    pieces.append((a, s["end"]))
    return pieces


def seg_len(s):
    if s.get("loop") or s.get("pieces"):
        P = loop_pieces(s); return sum(e - st for st, e in P) - s.get("xf", XF) * (len(P) - 1)
    return (s["end"] - s["start"]) * s.get("slow", 1.0)


def tmap(segs, t):
    """원본 시각 → 결과 시각 (앞 접속 화면 포함)"""
    out = INTRO
    for s in segs:
        if t <= s["end"]:
            frac = (max(t, s["start"]) - s["start"]) / (s["end"] - s["start"])
            return out + frac * seg_len(s)
        out += seg_len(s)
    return out


def layer():
    im = Image.new("RGBA", (W, H), (0, 0, 0, 0)); return im, ImageDraw.Draw(im)


def ui_layer(ep):
    """고정 화면: 제목 띠 + 이름표 + AI 표시 + 아래 아이콘"""
    im, d = layer()
    d.rectangle([0, 0, W, BAND], fill=(0, 0, 0, 255))
    for yy in range(H - 280, H):  # 맨 아래 어둡게: 영상 끝(약 1856) 전에 완전히 검게 (자막 금지 구역)
        d.line([(0, yy), (W, yy)], fill=(0, 0, 0, int(255 * min(1, (yy - (H - 280)) / 210) ** 1.2)))
    f = fit_size(ep["title"], "Black", ep.get("title_size", 96), W - 100); lh = int(f.size * ep.get("title_lh", 1.22)); y = ep.get("title_top", (BAND - lh * len(ep["title"])) // 2 + 4)  # title_top: 검수·편집 화면에서 옮긴 위치
    for segs in ep["title"]:
        seg_line(d, segs, f, W / 2 + ep.get("title_dx", 0), y, 0); y += lh
    if ep.get("title_sub"):  # 제목 아래 작은 한 줄 (2편~, 예: '(drink alcohol 말고!)' — 색은 '#RRGGBB')
        fs = font("Bold", ep.get("title_sub_size", 60)); y += ep.get("title_sub_gap", 0)
        segs = ep["title_sub"]; x = W / 2 + ep.get("title_dx", 0) - sum(fs.getlength(t) for t, _ in segs) / 2
        for t, col in segs:
            d.text((x, y), t, font=fs, fill=tuple(int(col.lstrip("#")[i:i + 2], 16) for i in (0, 2, 4)) + (255,)); x += fs.getlength(t)
    # 고정 이름표 (왼쪽 위): 이름 흰색 크게 + 'AI 엣지강사' 노랑 작게, 반투명 검은 칸
    t1 = ep.get("teacher", "Emma"); t2 = ep.get("tag_suffix", "AI 엣지강사")
    f1 = font("Bold", 42); f2 = font("SemiBold", 26); gap = 14
    tw = f1.getlength(t1) + gap + f2.getlength(t2) + 48; x0, y0, th = 40, BAND + 20, 66
    d.rounded_rectangle([x0, y0, x0 + tw, y0 + th], radius=14, fill=(24, 25, 30, 190))
    d.text((x0 + 24, y0 + th / 2), t1, font=f1, fill=(255, 255, 255, 255), anchor="lm")
    d.text((x0 + 24 + f1.getlength(t1) + gap, y0 + th / 2 + 3), t2, font=f2, fill=YEL, anchor="lm")
    return im


def icons_layer(ep):
    """아래 화상통화 아이콘 (선택지가 떠 있는 동안은 숨김)"""
    im, d = layer()
    cy = ep.get("icons_y", 1745)
    for k, cx in enumerate([390, 540, 690]):
        r = 44
        d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=(220, 50, 50, 235) if k == 2 else (40, 40, 44, 200))
        w = (255, 255, 255, 255)
        if k == 0:  # 마이크
            d.rounded_rectangle([cx - 10, cy - 24, cx + 10, cy + 6], radius=10, fill=w)
            d.arc([cx - 18, cy - 12, cx + 18, cy + 16], 0, 180, fill=w, width=4)
            d.line([cx, cy + 16, cx, cy + 24], fill=w, width=4)
        elif k == 1:  # 카메라
            d.rounded_rectangle([cx - 24, cy - 14, cx + 8, cy + 14], radius=5, fill=w)
            d.polygon([(cx + 10, cy - 4), (cx + 24, cy - 13), (cx + 24, cy + 13), (cx + 10, cy + 4)], fill=w)
        else:  # 종료(수화기)
            d.rounded_rectangle([cx - 26, cy - 6, cx + 26, cy + 8], radius=7, fill=w)
            d.rounded_rectangle([cx - 26, cy - 2, cx - 14, cy + 14], radius=4, fill=w)
            d.rounded_rectangle([cx + 14, cy - 2, cx + 26, cy + 14], radius=4, fill=w)
    return im


def teacher_line(ln):
    im, d = layer()
    fe, EL = B.fit_or_wrap([[[ln["en"], "white"]]], "ExtraBold", ln.get("en_size", 62), SAFE_TXT, ln.get("wrap"))  # 가운데 정렬, 오른쪽 버튼 피함
    fk, KL = B.fit_or_wrap([[[ln["ko"], "white"]]], "Bold", ln.get("ko_size", 44), SAFE_TXT, ln.get("wrap"))
    y = ln.get("top", 1200)
    for sg in EL:
        seg_line(d, sg, fe, CX, y, 7); y += int(fe.size * 1.25)
    for sg in KL:
        seg_line(d, sg, fk, CX, y, 6); y += int(fk.size * 1.3)
    return im


def answer_bubble(ln):
    im, d = layer()
    if ln.get("wrap"):  # 검수·편집 화면에서 글자를 키워 다음 줄로 내려간 경우: 말풍선 높이가 줄 수만큼 늘어남
        fe, EL = B.fit_or_wrap([[[ln["en"], "white"]]], "ExtraBold", ln.get("en_size", 58), SAFE_TXT - 90, True)
        fk, KL = B.fit_or_wrap([[[ln["ko"], "white"]]], "Bold", ln.get("ko_size", 40), SAFE_TXT - 90, True)
        EL = ["".join(x[0] for x in sg) for sg in EL]; KL = ["".join(x[0] for x in sg) for sg in KL]
        ls = ln.get("label_size", 30); fl = font("Bold", ls); pe, pk = int(fe.size * 1.2), int(fk.size * 1.3)  # label_size: '내 대답' 글자, ko_gap: 영어 마지막 줄 ~ 한국어 사이
        lab = ln.get("label", "내 대답"); g = ln.get("guide"); gs = ln.get("guide_size", 36); fg = font("Bold", gs)  # label·mic·guide: '이제 여러분 차례!' 카드 (Emma 3편~)
        mic = ls * 0.9 if ln.get("mic") else 0
        bw = max([fe.getlength(t) for t in EL] + [fk.getlength(t) for t in KL] + ([fg.getlength(g)] if g else []) + [fl.getlength(lab) + mic]) + 90
        x0, y0 = CX - bw / 2, ln.get("top", SAFE_BOTTOM - 220)
        ye = y0 + 98 + (ls - 30); yk = ye + pe * (len(EL) - 1) + ln.get("ko_gap", 62)
        yl = yk + pk * (len(KL) - 1)
        if g:  # 아래 안내 + 타이머 막대 (막대는 영상에서 서서히 줄어듦: build_correction.py)
            gy = yl + ln.get("guide_gap", 62); by = gy + int(gs * 0.6) + 22; yl = by + 7
            ln["_bar"] = [x0 + 45, by - 7, x0 + bw - 45, by + 7]
        h = yl + 40 - y0
        d.rounded_rectangle([x0, y0, x0 + bw, y0 + h], radius=36, fill=(20, 20, 24, 200), outline=YEL, width=4)
        lx = CX + mic / 2; ly = y0 + 36 + (ls - 30) / 2
        d.text((lx, ly), lab, font=fl, fill=YEL, anchor="mm")
        if mic:  # 마이크 그림 (라벨 왼쪽)
            mx = lx - fl.getlength(lab) / 2 - mic / 2 - 4; r = ls * 0.2
            d.rounded_rectangle([mx - r, ly - ls * 0.42, mx + r, ly + ls * 0.08], radius=r, fill=YEL)
            d.arc([mx - r * 1.7, ly - ls * 0.25, mx + r * 1.7, ly + ls * 0.25], 0, 180, fill=YEL, width=max(3, int(ls * 0.08)))
            d.line([mx, ly + ls * 0.25, mx, ly + ls * 0.42], fill=YEL, width=max(3, int(ls * 0.08)))
        for k, t in enumerate(EL):
            d.text((CX, ye + pe * k), t, font=fe, fill=(255, 255, 255, 255), anchor="mm")
        for k, t in enumerate(KL):
            d.text((CX, yk + pk * k), t, font=fk, fill=(225, 225, 225, 255), anchor="mm")
        if g:
            d.text((CX, gy), g, font=fg, fill=YEL, anchor="mm")
            d.rounded_rectangle(ln["_bar"], radius=7, fill=(255, 255, 255, 60))
        return im
    fe = fit_size([[[ln["en"], "white"]]], "ExtraBold", ln.get("en_size", 58), SAFE_TXT - 90)  # 말풍선 폭이 756 안에
    fk = font("Bold", ln.get("ko_size", 40)); fl = font("Bold", 30)
    bw = max(fe.getlength(ln["en"]), fk.getlength(ln["ko"])) + 90
    x0, y0 = CX - bw / 2, ln.get("top", SAFE_BOTTOM - 220)
    d.rounded_rectangle([x0, y0, x0 + bw, y0 + 200], radius=36, fill=(20, 20, 24, 200), outline=YEL, width=4)
    d.text((CX, y0 + 36), "내 대답", font=fl, fill=YEL, anchor="mm")
    d.text((CX, y0 + 98), ln["en"], font=fe, fill=(255, 255, 255, 255), anchor="mm")
    d.text((CX, y0 + 160), ln["ko"], font=fk, fill=(225, 225, 225, 255), anchor="mm")
    return im


# 글자 배치 기준 (12/1 확정): 화면 정중앙(540) 좌우 대칭, 오른쪽 버튼 줄(918) 안 → 글자 영역 162~918 (폭 756)
SAFE_TXT = 756
CX = 540
CARD_L, CARD_R = 162, 918


def wrap_en(text, f, avail):
    """한 줄에 안 들어가면 문장(. ! ?) 경계에서 자연스럽게 두 줄로"""
    if f.getlength(text) <= avail:
        return [text]
    cuts = [k + 1 for k, ch in enumerate(text) if ch in ".!?" and k + 1 < len(text) and text[k + 1] == " "]
    if not cuts:
        cuts = [k for k, ch in enumerate(text) if ch == " "]
    k = min(cuts, key=lambda c: abs(c - len(text) / 2))
    return [text[:k].strip(), text[k:].strip()]


def _fit_cards(options, en_max, ko_max, avail):
    for es in range(en_max, 30, -1):
        fe = font("ExtraBold", es)
        if all(max(fe.getlength(t) for t in wrap_en(o["en"], fe, avail)) <= avail for o in options):
            break
    for ks in range(ko_max, 20, -1):
        fk = font("Bold", ks)
        if all(fk.getlength(o["ko"]) <= avail for o in options):
            break
    return fe, fk


def option_cards(d, options, y, hl=None, gap=12, big=False, en_max=None, ko_max=None):
    """복습 화면 카드: 정중앙 대칭(162~918), 지금 읽는 문장은 노랑"""
    tx = CARD_L + 80; avail = CARD_R - 24 - tx
    fe, fk = _fit_cards(options, en_max or (58 if big else 46), ko_max or (40 if big else 32), avail); lh = int(fe.size * 1.2)
    for i, o in enumerate(options):
        en = wrap_en(o["en"], fe, avail)
        h = 24 + lh * len(en) + int(fk.size * 1.5)
        on = hl == i
        d.rounded_rectangle([CARD_L, y, CARD_R, y + h], radius=24, fill=(20, 20, 24, 205), outline=YEL if on else None, width=5 if on else 0)
        cy0 = y + 24 + lh / 2 - 4
        d.ellipse([CARD_L + 18, cy0 - 25, CARD_L + 68, cy0 + 25], fill=YEL)
        d.text((CARD_L + 43, cy0), str(i + 1), font=font("Black", 30), fill=(17, 17, 17, 255), anchor="mm")
        for k, t in enumerate(en):
            d.text((tx, cy0 + lh * k), t, font=fe, fill=YEL if on else (255, 255, 255, 255), anchor="lm")
        d.text((tx, cy0 + lh * len(en) + 2), o["ko"], font=fk, fill=(215, 215, 215, 255), anchor="lm")
        y += h + gap
    return y


def cards_height(options, gap=12, big=False, en_max=None, ko_max=None):
    tx = CARD_L + 80; avail = CARD_R - 24 - tx
    fe, fk = _fit_cards(options, en_max or (58 if big else 46), ko_max or (40 if big else 32), avail); lh = int(fe.size * 1.2)
    return sum(24 + lh * len(wrap_en(o["en"], fe, avail)) + int(fk.size * 1.5) + gap for o in options) - gap


SAFE_BOTTOM, SAFE_L, SAFE_R = 1392, 162, 918  # 아래 안전선 1392, 글자 좌우는 정중앙 대칭 162~918


CH_EN, CH_KO, CH_GAP, CH_BOTTOM = 42, 34, 12, SAFE_BOTTOM - 20  # 12/1 확정: 영어 42·한국어 34, 안전선 위 20 여유


def _choice_geom(options, en=CH_EN, ko=CH_KO):
    fe = font("ExtraBold", en); fk = font("Bold", ko); lh = round(50 * en / CH_EN); tx = SAFE_L + 72
    lines = [wrap_en(o["en"], fe, SAFE_R - 22 - tx) for o in options]
    h = 18 + lh * max(len(x) for x in lines) + int(ko * 1.25) + 12  # 세 카드 같은 높이
    return fe, fk, lh, tx, lines, h


def choice_cards(d, options, y, en=CH_EN, ko=CH_KO):
    fe, fk, lh, tx, lines, h = _choice_geom(options, en, ko)
    for i, (o, en) in enumerate(zip(options, lines)):
        d.rounded_rectangle([SAFE_L, y, SAFE_R, y + h], radius=22, fill=(20, 20, 24, 210))
        blk = lh * len(en) + int(ko * 1.1); cy = y + (h - blk) / 2 + lh / 2
        d.ellipse([SAFE_L + 16, y + h / 2 - 22, SAFE_L + 60, y + h / 2 + 22], fill=YEL)
        d.text((SAFE_L + 38, y + h / 2), str(i + 1), font=font("Black", 27), fill=(17, 17, 17, 255), anchor="mm")
        for k, t in enumerate(en):
            d.text((tx, cy + lh * k), t, font=fe, fill=(255, 255, 255, 255), anchor="lm")
        d.text((tx, cy + lh * len(en) - 2), o["ko"], font=fk, fill=(215, 215, 215, 255), anchor="lm")
        y += h + CH_GAP
    return y


def choice_cards_height(options, en=CH_EN, ko=CH_KO):
    h = _choice_geom(options, en, ko)[-1]
    return h * len(options) + CH_GAP * (len(options) - 1)


def choices(ln):
    """선택지: 정중앙 대칭, 아래 끝은 안전선 위 20px, 안내 문구는 바로 위 (입 안 가림)"""
    im, d = layer()
    ce, ck = ln.get("en_size", CH_EN), ln.get("ko_size", CH_KO)
    top = ln.get("bottom", CH_BOTTOM) - choice_cards_height(ln["options"], ce, ck)
    fg, GL = B.fit_or_wrap([[[ln["guide"], "white"]]], "Black", ln.get("guide_size", 42), SAFE_TXT, ln.get("wrap"))
    for i, sg in enumerate(GL):
        d.text((CX, top - 34 - (len(GL) - 1 - i) * int(fg.size * 1.3)), "".join(x[0] for x in sg), font=fg, fill=YEL, anchor="mm", stroke_width=6, stroke_fill=(0, 0, 0, 255))
    choice_cards(d, ln["options"], top, ce, ck)
    return im


def blur_bg(frame):
    bg = Image.open(frame).convert("RGB").resize((W, H)).filter(ImageFilter.GaussianBlur(60))
    return Image.eval(bg, lambda p: int(p * 0.65)).convert("RGBA")


def review(options, frame, hl, title=None, center=1010, R={}):
    """발음 복습: 선택지 3개를 한 화면에, 지금 읽는 문장만 노랑 (위에 안내 한 줄)"""
    im = Image.new("RGB", (W, H)); gd = ImageDraw.Draw(im)
    for yy in range(H):  # 어두운 은은한 그라데이션 (강사 얼굴 없음)
        t = yy / H; gd.line([(0, yy), (W, yy)], fill=(int(22 + 14 * t), int(23 + 14 * t), int(30 + 18 * t)))
    base_ = im.convert("RGBA"); im = base_.copy(); d = ImageDraw.Draw(im)
    h = cards_height(options, gap=22, big=True, en_max=R.get("en_size"), ko_max=R.get("ko_size"))
    y0 = center - h / 2
    if title:
        fq, QL = B.fit_or_wrap([[[title, "white"]]], "Black", R.get("title_size", 66), SAFE_TXT, R.get("wrap"))
        for i, sg in enumerate(QL):
            d.text((CX, y0 - 100 - (len(QL) - 1 - i) * int(fq.size * 1.3)), "".join(x[0] for x in sg), font=fq, fill=YEL, anchor="mm", stroke_width=7, stroke_fill=(0, 0, 0, 255))
    option_cards(d, options, y0, hl, gap=22, big=True, en_max=R.get("en_size"), ko_max=R.get("ko_size"))
    if title is not None or True:
        out_ = base_.copy(); out_.alpha_composite(im); im = out_  # 반투명 카드 구멍 메우기 (뒤 영상 안 비침)
    im = B.shift(im, R.get("dx", 0), base_)  # 검수·편집 화면에서 옆으로 옮긴 만큼
    return im


def promo(lines, size=36, top=165, dx=0):
    im, d = layer(); f = font("Medium", size); y = top
    for t in lines:
        d.text((W / 2 + dx, y), t, font=f, fill=(255, 255, 255, 255), anchor="mt", stroke_width=2, stroke_fill=(0, 0, 0, 255)); y += int(size * 1.3)
    return im


def name_tag(ep):
    """수업 시작 때 한 번만 잠깐 보이는 이름표 (작게, 왼쪽 아래)"""
    im, d = layer()
    fn = font("SemiBold", 34); t = ep.get("teacher", "Emma"); tw = fn.getlength(t)
    d.rounded_rectangle([40, 1170, 40 + tw + 44, 1170 + 60], radius=14, fill=(24, 25, 30, 190))
    d.text((62, 1200), t, font=fn, fill=(255, 255, 255, 255), anchor="lm")
    return im


def connecting(ep, base, dots):
    """밝은 화상수업 대기 화면: 원형 프로필 + 이름 + Connecting(점 개수 dots)"""
    im, d = layer()
    d.rectangle([0, BAND, W, H], fill=(243, 244, 247, 255))
    ph = Image.open(os.path.join(base, ep.get("profile", "assets/emma-hiking.webp"))).convert("RGB")  # 접속 화면 Emma 사진: 시리즈 고정 (12/1)
    fx, fy, fs = ep.get("profile_crop", [0.5, 0.5, 0.97])  # 얼굴 중심(비율)·크기(가로 비율)
    pw, phh = ph.size; s = int(pw * fs)
    cx, cy = int(pw * fx), int(phh * fy)
    face = ph.crop((cx - s // 2, cy - s // 2, cx + s // 2, cy + s // 2)).resize((300, 300), Image.LANCZOS)
    m = Image.new("L", (300, 300), 0); ImageDraw.Draw(m).ellipse([0, 0, 299, 299], fill=255)
    py = 860
    d.ellipse([W / 2 - 158, py - 8, W / 2 + 158, py + 308], fill=(255, 255, 255, 255))
    im.paste(face, (int(W / 2 - 150), py), m)
    d.text((W / 2, py + 370), ep.get("teacher", "Emma"), font=font("Bold", 56), fill=(30, 32, 38, 255), anchor="mm")
    t = "Connecting"; f = font("Medium", 40); tw = f.getlength(t + "...")
    d.text((W / 2 - tw / 2, py + 450), t + "." * dots, font=f, fill=(110, 114, 124, 255), anchor="lm")
    return im


def dark_bg():
    im = Image.new("RGB", (W, H)); gd = ImageDraw.Draw(im)
    for yy in range(H):
        t = yy / H; gd.line([(0, yy), (W, yy)], fill=(int(22 + 14 * t), int(23 + 14 * t), int(30 + 18 * t)))
    return im.convert("RGBA")


def cta(ep, base, prof):
    """마지막 화면 (12/1 확정): 노란 '무료 영어 레벨테스트' + 실제 프로필 캡처(링크에 빨간 테두리) + 흔들리는 빨간 화살표 + 안내 한 줄.
    돌려주는 값: (배경 그림, 화살표 그림, 화살표 기준 y)"""
    c = ep["cta"]; im = dark_bg(); d = ImageDraw.Draw(im)
    raw = Image.open(os.path.join(base, prof["capture"])).convert("RGB")
    for r in prof.get("hide", []):  # 내 화면 전용 버튼·설명 줄 등 가리기
        ImageDraw.Draw(raw).rectangle(r, fill=(255, 255, 255))
    cx0, cy0, cx1, cy1 = prof["crop"]; cap = raw.crop((cx0, cy0, cx1, cy1))
    t = c["button"]; fb = fit_size([[[t, "white"]]], "Black", c.get("button_size", 88), SAFE_TXT - 90); tw = fb.getlength(t); bh = int(fb.size * 1.8); y = c.get("top", 400)
    d.rounded_rectangle([CX - tw / 2 - 45, y, CX + tw / 2 + 45, y + bh], radius=bh // 2, fill=YEL)
    d.text((CX, y + bh / 2), t, font=fb, fill=(17, 17, 17, 255), anchor="mm")
    cw = SAFE_TXT - 30; sc = cw / cap.width; ch = int(cap.height * sc); c2 = cap.resize((cw, ch), Image.LANCZOS)
    px = int(CX - cw / 2); py = y + bh + 80
    card = Image.new("RGBA", (cw + 30, ch + 30), (255, 255, 255, 255)); mk = Image.new("L", card.size, 0)
    ImageDraw.Draw(mk).rounded_rectangle([0, 0, card.width - 1, card.height - 1], radius=26, fill=255)
    im.paste(card, (px - 15, py - 15), mk); im.paste(c2, (px, py))
    lx0, ly0, lx1, ly1 = prof["link"]  # 캡처 원본 기준 링크 위치
    bx0, bx1 = px + (lx0 - cx0) * sc, px + (lx1 - cx0) * sc; by0, by1 = py + (ly0 - cy0) * sc, py + (ly1 - cy0) * sc
    d.rounded_rectangle([bx0 - 14, by0 - 10, bx1 + 14, by1 + 10], radius=14, outline=(235, 25, 25, 255), width=9)
    ax = (bx0 + bx1) / 2; ay = by1 + 30; k = 1.35
    arrow, ad = layer()
    ad.polygon([(ax, ay), (ax - 40 * k, ay + 60 * k), (ax - 16 * k, ay + 60 * k), (ax - 16 * k, ay + 145 * k), (ax + 16 * k, ay + 145 * k),
                (ax + 16 * k, ay + 60 * k), (ax + 40 * k, ay + 60 * k)], fill=(235, 25, 25, 255), outline=(255, 255, 255, 255))
    ft, TL = B.fit_or_wrap([[[c["arrow_text"], "white"]]], "Bold", c.get("text_size", 62), SAFE_TXT, c.get("wrap"))
    for i, sg in enumerate(TL):
        d.text((CX, ay + 145 * k + 80 + i * int(ft.size * 1.3)), "".join(x[0] for x in sg), font=ft, fill=(255, 255, 255, 255), anchor="mm", stroke_width=5, stroke_fill=(0, 0, 0, 255))
    if c.get("dx"):  # 옆으로 옮김 (바탕 그라데이션은 가로로 같아서 그대로)
        im = B.shift(im, c["dx"], dark_bg()); arrow = B.shift(arrow, c["dx"])
    return im, arrow


PLATFORM = "유튜브"


def main():
    global PLATFORM
    ep_path = sys.argv[1]
    PLATFORM = sys.argv[2] if len(sys.argv) > 2 else "유튜브"  # 마지막 화면 프로필 캡처: 유튜브 / 인스타
    ep = json.load(open(ep_path, encoding="utf-8"))
    global INTRO
    INTRO = ep.get("intro", 1.5)  # 접속 화면 길이: 시리즈 고정 1.5초
    base = os.path.dirname(os.path.abspath(ep_path)) + "/.."
    src = os.path.join(base, ep["source"])
    lay = os.path.join(base, "output", "layers", ep["name"]); os.makedirs(lay, exist_ok=True)
    fps = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=r_frame_rate", "-of", "csv=p=0", src],
                         capture_output=True, text=True).stdout.strip()
    global BAND
    BAND = ep.get("band", BAND)
    segs = ep["segments"]
    VZ = ep["video"]["zoom"]; VX = ep["video"]["x0"]; VY = ep["video"]["y0"]  # 원본을 VZ 배로 키워 (VX, VY) 에 놓음 (화면 전체 너비)
    SW, SH = int(W * VZ / 2) * 2, int(H * VZ / 2) * 2
    assert VX <= 0 and VX + SW >= W, "영상이 화면 폭을 다 채우지 못해요"
    CROP_H = min(H - BAND, SH - (BAND - VY)); FILL = H - BAND - CROP_H  # 아래가 모자라면 맨 아래 줄을 늘여 채움(자막 금지 구역)
    scene_end = tmap(segs, segs[-1]["end"]); C = ep["cta"]; R = ep["review"]
    dur = lambda f: float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", os.path.join(base, f)], capture_output=True, text=True).stdout)
    rv_at = scene_end + 0.1; rv_len = dur(R["voice"])
    cta_start = rv_at + rv_len + 0.25; cta_at = cta_start + 0.1; cta_len = dur(C["voice"])
    total = cta_at + cta_len + C.get("hold", 0.4)

    # 그림 레이어
    L = []  # (path, start, end, fade)
    p = f"{lay}/ui.png"; ui_layer(ep).save(p); L.append((p, 0, scene_end, 0))
    ch = [ln for ln in ep["lines"] if ln["type"] == "choices"]
    p = f"{lay}/icons.png"; icons_layer(ep).save(p)
    if ch:
        L.append((p, 0, tmap(segs, ch[0]["start"]), 0)); L.append((p, tmap(segs, ch[0]["end"]), scene_end, 0.2))
    else:
        L.append((p, 0, scene_end, 0))
    n_d = 3
    for k in range(n_d):  # 점이 하나씩 늘어나는 아주 작은 로딩 느낌
        p = f"{lay}/connecting{k}.png"; connecting(ep, base, k + 1).save(p)
        L.append((p, INTRO * k / n_d, INTRO if k == n_d - 1 else INTRO * (k + 1) / n_d, 0))
    for i, ln in enumerate(ep["lines"]):
        im = B.shift({"teacher": teacher_line, "answer": answer_bubble, "choices": choices}[ln["type"]](ln), ln.get("dx", 0))  # dx: 옆으로 옮긴 만큼
        p = f"{lay}/line{i}.png"; im.save(p)
        L.append((p, tmap(segs, ln["start"]), tmap(segs, ln["end"]), 0.15 if ln["type"] != "teacher" else 0))
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", str(segs[-1]["end"] - 0.1), "-i", src, "-frames:v", "1", "-vf", f"scale={W}:{H}", f"{lay}/last.png"], check=True)
    fr = f"{lay}/last.png"
    hs = [rv_at + t - 0.05 for t in R["highlight_at"]]
    marks = [scene_end] + hs + [cta_start]
    for k in range(len(marks) - 1):
        p = f"{lay}/review{k}.png"; review(R["options"], fr, None if k == 0 else k - 1, R.get("title"), R.get("center", 1010), R).save(p)
        L.append((p, marks[k], marks[k + 1], 0.12 if k == 0 else 0))
    if ep.get("promo"):  # 작은 고정 홍보 문구: 복습 화면이 뜨고 0.8초 뒤 서서히
        p = f"{lay}/promo.png"; promo(ep["promo"], size=ep.get("promo_size", 36), top=ep.get("promo_top", 165), dx=ep.get("promo_dx", 0)).save(p); L.append((p, scene_end + 0.8, cta_start, 0.5))
    prof = C["profiles"][PLATFORM]
    bgc, arr = cta(ep, base, prof)
    p = f"{lay}/cta_{PLATFORM}.png"; bgc.save(p); L.append((p, cta_start, total + 1, 0))  # 앞 화면이 불투명이라 바로 바꿈
    pa = f"{lay}/cta_arrow_{PLATFORM}.png"; arr.save(pa); L.append((pa, cta_start, total + 1, "bob"))  # 위아래로 흔들리는 화살표

    # 영상: 원본 → 구간별(듣는 구간만 느리게, 프레임 섞어 부드럽게) → 1080x1920 → 제목 띠 아래로
    fc, vl, al = [], [], []
    for k, s in enumerate(segs):
        f = s.get("slow", 1.0)
        ve = s.get("video_end", s["end"])  # 끝 흐린 프레임은 바로 앞 깨끗한 프레임으로 멈춰 대체
        v = f"[0:v]trim={s['start']}:{ve},setpts=PTS-STARTPTS"
        if ve < s["end"]:
            v += f",tpad=stop_mode=clone:stop_duration={s['end'] - ve:.3f}"
        a = f"[0:a]atrim={s['start']}:{s['end']},asetpts=PTS-STARTPTS,aresample=48000,aformat=channel_layouts=stereo"
        if s.get("loop") or s.get("pieces"):
            P = loop_pieces(s); XF_ = s.get("xf", XF)
            SRCI = [x[2] if isinstance(s.get("pieces", [[0]])[0], list) and len(x) > 2 else 0 for x in s.get("pieces", [[0, 0]] * len(P))]
            for q, (st, en) in enumerate(P):
                si = SRCI[q] if q < len(SRCI) else 0  # 0 = 원본, 1.. = extra_sources (기다리는 장면 영상 등)
                fc.append(f"[{si}:v]trim={st}:{en},setpts=PTS-STARTPTS,scale=720:1280,fps={fps},setsar=1,format=yuv420p[lv{k}_{q}]")
                fc.append(f"[{si}:a:0]atrim={st}:{en},asetpts=PTS-STARTPTS,aresample=48000,aformat=channel_layouts=stereo,afade=in:d=0.01,afade=out:st={en - st - 0.01:.3f}:d=0.01[la{k}_{q}]")
            if XF_ == 0:  # 겹치지 않고 바로 잇기 (흐린 겹침 프레임 없음)
                n_ = len(P)
                fc.append("".join(f"[lv{k}_{q}][la{k}_{q}]" for q in range(n_)) + f"concat=n={n_}:v=1:a=1[v{k}][a{k}]")
                vl.append(f"[v{k}]"); al.append(f"[a{k}]")
                continue
            cv, ca, acc = f"[lv{k}_0]", f"[la{k}_0]", P[0][1] - P[0][0]
            for q in range(1, len(P)):
                off = acc - XF_
                fc.append(f"{cv}[lv{k}_{q}]xfade=transition=fade:duration={XF_}:offset={off:.3f}[xv{k}_{q}]")
                fc.append(f"{ca}[la{k}_{q}]acrossfade=d={XF_}[xa{k}_{q}]")
                cv, ca = f"[xv{k}_{q}]", f"[xa{k}_{q}]"
                acc += (P[q][1] - P[q][0]) - XF_
            sd = acc
            fc.append(f"{cv}setsar=1[v{k}]")
            fc.append(f"{ca}afade=in:d=0.015,afade=out:st={sd - 0.015:.3f}:d=0.015[a{k}]")
            vl.append(f"[v{k}]"); al.append(f"[a{k}]")
            continue
        if f != 1.0:
            v += f",setpts={f}*PTS,minterpolate=fps={fps}:mi_mode=blend"
            r = 1 / f; chain = []
            while r < 0.5: chain.append("atempo=0.5"); r /= 0.5
            chain.append(f"atempo={r:.4f}"); a += "," + ",".join(chain)
        sd = (s["end"] - s["start"]) * f
        a += f",afade=in:d=0.015,afade=out:st={sd - 0.015:.3f}:d=0.015"  # 구간 이음새 '찍' 소리 방지
        fc.append(v + f",fps={fps},setsar=1,format=yuv420p[v{k}]"); fc.append(a + f"[a{k}]")
        vl.append(f"[v{k}]"); al.append(f"[a{k}]")
    fc.append("".join(x + y for x, y in zip(vl, al)) + f"concat=n={len(segs)}:v=1:a=1[vc][ac]")
    fc.append(f"[vc]scale={SW}:{SH}:flags=lanczos,crop={W}:{CROP_H}:{-VX}:{BAND - VY},pad={W}:{H}:0:{BAND}:black,"
              + (f"fillborders=bottom={FILL}:mode=smear," if FILL > 0 else "") +
              f"tpad=start_mode=clone:start_duration={INTRO}:stop_mode=clone:stop_duration={total - scene_end:.3f}[v0]")
    extras = ep.get("extra_sources", [])
    inputs = ["-i", src] + sum((["-i", os.path.join(base, x)] for x in extras), [])
    NX = len(extras)
    cur = "v0"
    for j, (p, st, en, fd) in enumerate(L, start=1 + NX):
        inputs += ["-loop", "1", "-t", f"{total:.3f}", "-i", p]
        s_in = f"[{j}:v]"
        if fd == "bob":
            fc.append(f"[{cur}]{s_in}overlay=x=0:y='14*sin(2*PI*1.6*(t-{st:.3f}))':eval=frame:enable='between(t,{st:.3f},{en - 0.001:.3f})'[o{j}]"); cur = f"o{j}"
            continue
        if isinstance(fd, tuple):  # 나타났다 사라짐
            dd = fd[1]
            fc.append(f"{s_in}format=rgba,fade=in:st={st:.3f}:d={dd}:alpha=1,fade=out:st={en - dd:.3f}:d={dd}:alpha=1[f{j}]"); s_in = f"[f{j}]"
        elif fd:
            fc.append(f"{s_in}format=rgba,fade=in:st={st:.3f}:d={fd}:alpha=1[f{j}]"); s_in = f"[f{j}]"
        fc.append(f"[{cur}]{s_in}overlay=0:0:enable='between(t,{st:.3f},{en - 0.001:.3f})'[o{j}]"); cur = f"o{j}"
    fc.append(f"[{cur}]format=yuv420p[vout]")
    # 소리: 접속음 + 원본 + 안내 음성 + 복습 음성 + 마지막 음성 (+ 시그니처는 설정할 때만)
    n = len(L) + 1 + NX
    fc.append("sine=f=880:d=0.12,afade=out:st=0.06:d=0.06,volume=0.25[c1];sine=f=1320:d=0.16,afade=out:st=0.08:d=0.08,volume=0.25,adelay=120|120[c2];"
              "[c1][c2]amix=inputs=2:normalize=0,aresample=48000,aformat=channel_layouts=stereo[chime]")
    fc.append(f"[ac]aresample=48000,aformat=channel_layouts=stereo,adelay={int(INTRO * 1000)}|{int(INTRO * 1000)},apad=whole_dur={total:.3f}[main]")
    GV = {"file": "audio/guide_1.5x.mp3", "volume": 1.1, **ep.get("guide_voice", {})}  # 안내 음성: 시리즈 고정 (12/1)
    vo = [(GV["file"], tmap(segs, GV["at"]) + 0.1, GV.get("volume", 1.0)),
          (R["voice"], rv_at, R.get("volume", 1.0)), (C["voice"], cta_at, C.get("volume", 1.0))]
    if C.get("signature"):
        vo.append((os.path.relpath(os.path.join(SS, "audio", "signature-edge-best.mp3"), base), cta_at + cta_len + 0.05, 1.0))
    mix = ["[main]", "[chime]"]
    for k, (f, at, vol) in enumerate(vo):
        inputs += ["-i", os.path.join(base, f)]
        ms = int(at * 1000)
        fc.append(f"[{n + k}:a]aresample=48000,aformat=channel_layouts=stereo,volume={vol},adelay={ms}|{ms}[x{k}]"); mix.append(f"[x{k}]")
    fc.append(f"{''.join(mix)}amix=inputs={len(mix)}:duration=first:normalize=0[aout]")

    out = os.path.join(base, "output", f"{ep['name']}_편집본_{PLATFORM}_{W}x{H}.mp4")
    common = ["ffmpeg", "-v", "error", "-y", *inputs, "-filter_complex", ";".join(fc), "-map", "[vout]", "-map", "[aout]", "-t", f"{total:.3f}",
              "-frames:v", str(int(total * eval(fps)))]  # 두 패스의 프레임 수를 같게 (2패스 오류 방지)
    venc = ["-c:v", "libx264", "-preset", "slow", "-profile:v", "high", "-pix_fmt", "yuv420p", "-b:v", "8M", "-maxrate", "12M", "-bufsize", "16M", "-passlogfile", f"{lay}/pass"]
    subprocess.run(common + venc + ["-pass", "1", "-an", "-f", "null", os.devnull], check=True)
    subprocess.run(common + venc + ["-pass", "2", "-c:a", "aac", "-b:a", "320k", "-ar", "48000", "-movflags", "+faststart", out], check=True)
    print(out, round(total, 2), "scene_end", round(scene_end, 2), "review", round(rv_at, 2), "cta", round(cta_start, 2), "highlights", [round(x, 2) for x in hs])
    for ln in ep["lines"]:
        print(ln["type"], round(tmap(segs, ln["start"]), 2), round(tmap(segs, ln["end"]), 2), round(tmap(segs, ln["end"]) - tmap(segs, ln["start"]), 2))


if __name__ == "__main__":
    main()
