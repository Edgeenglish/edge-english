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
W, H, BAND = 1080, 1920, 490  # 제목 띠 (11/30 560→490, 12.5% 축소)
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
    f = fit_size(ep["title"], "Black", 104, W - 80); lh = int(f.size * 1.25); y = BAND - 257
    for segs in ep["title"]:
        seg_line(d, segs, f, W / 2, y, 0); y += lh
    # 고정 이름표 (왼쪽 위): 이름 흰색 크게 + 'AI 엣지강사' 노랑 작게, 반투명 검은 칸
    t1 = ep.get("teacher", "Emma"); t2 = ep.get("tag_suffix", "AI 엣지강사")
    f1 = font("Bold", 42); f2 = font("SemiBold", 26); gap = 14
    tw = f1.getlength(t1) + gap + f2.getlength(t2) + 48; x0, y0, th = 40, BAND + 24, 66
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
    fe = fit_size([[[ln["en"], "white"]]], "ExtraBold", 62, SAFE_TXT)  # 가운데 정렬, 오른쪽 버튼 피함
    fk = fit_size([[[ln["ko"], "white"]]], "Bold", 44, SAFE_TXT)
    y = 1230
    seg_line(d, [[ln["en"], "white"]], fe, CX, y, 7)
    seg_line(d, [[ln["ko"], "white"]], fk, CX, y + int(fe.size * 1.25), 6)
    return im


def answer_bubble(ln):
    im, d = layer()
    fe = fit_size([[[ln["en"], "white"]]], "ExtraBold", 58, SAFE_TXT - 90)
    fk = font("Bold", 40); fl = font("Bold", 30)
    bw = max(fe.getlength(ln["en"]), fk.getlength(ln["ko"])) + 90
    x0, y0 = (SAFE_L + SAFE_R) / 2 - bw / 2, SAFE_BOTTOM - 210
    d.rounded_rectangle([x0, y0, x0 + bw, y0 + 200], radius=36, fill=(20, 20, 24, 200), outline=YEL, width=4)
    d.text((CX, y0 + 36), "내 대답", font=fl, fill=YEL, anchor="mm")
    d.text((CX, y0 + 98), ln["en"], font=fe, fill=(255, 255, 255, 255), anchor="mm")
    d.text((CX, y0 + 160), ln["ko"], font=fk, fill=(225, 225, 225, 255), anchor="mm")
    return im


SAFE_TXT = 820      # 가운데 정렬 글의 최대 폭 (쇼츠·릴스 오른쪽 버튼 피함)
CX = (55 + 918) / 2  # 안전 영역 가운데 (글자 가운데 정렬 기준)
CARD_R = 920        # 선택지 칸 오른쪽 끝 (오른쪽 버튼 피함)


def wrap_en(text, f, avail):
    """한 줄에 안 들어가면 문장(. ! ?) 경계에서 자연스럽게 두 줄로"""
    if f.getlength(text) <= avail:
        return [text]
    cuts = [k + 1 for k, ch in enumerate(text) if ch in ".!?" and k + 1 < len(text) and text[k + 1] == " "]
    if not cuts:
        cuts = [k for k, ch in enumerate(text) if ch == " "]
    k = min(cuts, key=lambda c: abs(c - len(text) / 2))
    return [text[:k].strip(), text[k:].strip()]


def option_cards(d, options, y, hl=None, gap=12, big=False):
    # big: 발음 복습 화면용 (글씨 크게, 화면 꽉 차게)
    fe = font("ExtraBold", 60 if big else 46); fk = font("Bold", 40 if big else 32); lh = 72 if big else 56
    for i, o in enumerate(options):
        en = wrap_en(o["en"], fe, CARD_R - 30 - 145)
        h = 24 + lh * len(en) + (58 if big else 46)
        on = hl == i
        d.rounded_rectangle([50, y, CARD_R, y + h], radius=24, fill=(20, 20, 24, 205), outline=YEL if on else None, width=5 if on else 0)
        cy0 = y + (56 if big else 47)
        d.ellipse([72, cy0 - 25, 122, cy0 + 25], fill=YEL)
        d.text((97, cy0), str(i + 1), font=font("Black", 32), fill=(17, 17, 17, 255), anchor="mm")
        for k, t in enumerate(en):
            d.text((145, cy0 + lh * k), t, font=fe, fill=YEL if on else (255, 255, 255, 255), anchor="lm")
        d.text((145, cy0 + lh * len(en) - 8), o["ko"], font=fk, fill=(215, 215, 215, 255), anchor="lm")
        y += h + gap
    return y


def cards_height(options, gap=12, big=False):
    fe = font("ExtraBold", 60 if big else 46); lh = 72 if big else 56
    return sum(24 + lh * len(wrap_en(o["en"], fe, CARD_R - 30 - 145)) + (58 if big else 46) + gap for o in options) - gap


SAFE_BOTTOM, SAFE_L, SAFE_R = 1392, 55, 918  # 쇼츠·릴스 공통 안전 영역 (아래·왼쪽·오른쪽)


def choice_cards(d, options, y):
    fe = font("ExtraBold", 46); fk = font("Bold", 32); lh = 54; tx = SAFE_L + 82
    for i, o in enumerate(options):
        en = wrap_en(o["en"], fe, SAFE_R - 24 - tx)
        h = 18 + lh * len(en) + 40
        d.rounded_rectangle([SAFE_L, y, SAFE_R, y + h], radius=22, fill=(20, 20, 24, 215))
        cy = y + 18 + lh / 2
        d.ellipse([SAFE_L + 18, cy - 24, SAFE_L + 66, cy + 24], fill=YEL)
        d.text((SAFE_L + 42, cy), str(i + 1), font=font("Black", 30), fill=(17, 17, 17, 255), anchor="mm")
        for k, t in enumerate(en):
            d.text((tx, cy + lh * k), t, font=fe, fill=(255, 255, 255, 255), anchor="lm")
        d.text((tx, cy + lh * len(en) - 6), o["ko"], font=fk, fill=(215, 215, 215, 255), anchor="lm")
        y += h + 8
    return y


def choice_cards_height(options):
    fe = font("ExtraBold", 46); tx = SAFE_L + 82
    return sum(18 + 54 * len(wrap_en(o["en"], fe, SAFE_R - 24 - tx)) + 40 + 8 for o in options) - 8


def choices(ln):
    """선택지: 화면 전체 너비 영상 위, 아래 끝을 안전선(1392)에 맞추고 안내 문구는 바로 위 (얼굴·입 안 가림)"""
    im, d = layer()
    top = SAFE_BOTTOM - choice_cards_height(ln["options"])
    d.text(((SAFE_L + SAFE_R) / 2, top - 38), ln["guide"], font=font("Black", 44), fill=YEL, anchor="mm", stroke_width=6, stroke_fill=(0, 0, 0, 255))
    choice_cards(d, ln["options"], top)
    return im


def blur_bg(frame):
    bg = Image.open(frame).convert("RGB").resize((W, H)).filter(ImageFilter.GaussianBlur(60))
    return Image.eval(bg, lambda p: int(p * 0.65)).convert("RGBA")


def review(options, frame, hl, title=None):
    """발음 복습: 선택지 3개를 한 화면에, 지금 읽는 문장만 노랑 (위에 안내 한 줄)"""
    im = Image.new("RGB", (W, H)); gd = ImageDraw.Draw(im)
    for yy in range(H):  # 어두운 은은한 그라데이션 (강사 얼굴 없음)
        t = yy / H; gd.line([(0, yy), (W, yy)], fill=(int(22 + 14 * t), int(23 + 14 * t), int(30 + 18 * t)))
    base_ = im.convert("RGBA"); im = base_.copy(); d = ImageDraw.Draw(im)
    h = cards_height(options, gap=22, big=True)
    y0 = 1010 - h / 2
    if title:
        d.text((W / 2, y0 - 100), title, font=fit_size([[[title, "white"]]], "Black", 66, SAFE_TXT + 60), fill=YEL, anchor="mm", stroke_width=7, stroke_fill=(0, 0, 0, 255))
    option_cards(d, options, y0, hl, gap=22, big=True)
    if title is not None or True:
        out_ = base_.copy(); out_.alpha_composite(im); im = out_  # 반투명 카드 구멍 메우기 (뒤 영상 안 비침)
    return im


def promo(lines, size=36, top=165):
    im, d = layer(); f = font("Medium", size); y = top
    for t in lines:
        d.text((W / 2, y), t, font=f, fill=(255, 255, 255, 255), anchor="mt", stroke_width=2, stroke_fill=(0, 0, 0, 255)); y += int(size * 1.3)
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
    ph = Image.open(os.path.join(base, ep["profile"])).convert("RGB")
    fx, fy, fs = ep.get("profile_crop", [0.5, 0.33, 0.42])  # 얼굴 중심(비율)·크기(가로 비율)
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


def cta(ep, frame, stage):
    """마지막 홈페이지 유도: 1단계 질문 2줄 → 2단계 + '무료 영어 레벨테스트'(가장 강조) + 프로필 링크"""
    c = ep["cta"]
    im = blur_bg(frame); d = ImageDraw.Draw(im)
    f = fit_size([[[t, "white"]] for t in c["lines"]], "Black", 72, SAFE_TXT + 120); pitch = int(f.size * 1.45)
    y = 760 if stage else 900
    for t in c["lines"]:
        d.text((W / 2, y), t, font=f, fill=(255, 255, 255, 255), anchor="mm", stroke_width=6, stroke_fill=(0, 0, 0, 255)); y += pitch
    if stage:
        fb = fit_size([[[c["button"], "white"]]], "Black", 76, SAFE_TXT); tw = fb.getlength(c["button"]); bh = int(fb.size * 1.8)
        y += 60
        d.rounded_rectangle([W / 2 - tw / 2 - 60, y, W / 2 + tw / 2 + 60, y + bh], radius=bh // 2, fill=YEL)
        d.text((W / 2, y + bh / 2), c["button"], font=fb, fill=(17, 17, 17, 255), anchor="mm")
        y += bh + 70
        fs = font("Bold", 46)
        d.text((W / 2, y), c["sub"], font=fs, fill=(255, 255, 255, 255), anchor="mm", stroke_width=5, stroke_fill=(0, 0, 0, 255))
    return im


def main():
    ep_path = sys.argv[1]
    ep = json.load(open(ep_path, encoding="utf-8"))
    global INTRO
    INTRO = ep.get("intro", 1.3)
    base = os.path.dirname(os.path.abspath(ep_path)) + "/.."
    src = os.path.join(base, ep["source"])
    lay = os.path.join(base, "output", "layers", ep["name"]); os.makedirs(lay, exist_ok=True)
    fps = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=r_frame_rate", "-of", "csv=p=0", src],
                         capture_output=True, text=True).stdout.strip()
    segs = ep["segments"]; ct = ep.get("crop_top", 0); Z = ep.get("zoom", 1.0)  # 영상 확대(위로 올려도 아래가 비지 않게)
    assert int(H * Z) - ct >= H - BAND, "영상 아래가 비어요: zoom 을 키우거나 crop_top 을 줄이세요"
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
        im = {"teacher": teacher_line, "answer": answer_bubble, "choices": choices}[ln["type"]](ln)
        p = f"{lay}/line{i}.png"; im.save(p)
        L.append((p, tmap(segs, ln["start"]), tmap(segs, ln["end"]), 0.15 if ln["type"] != "teacher" else 0))
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", str(segs[-1]["end"] - 0.1), "-i", src, "-frames:v", "1", "-vf", f"scale={W}:{H}", f"{lay}/last.png"], check=True)
    fr = f"{lay}/last.png"
    hs = [rv_at + t - 0.05 for t in R["highlight_at"]]
    marks = [scene_end] + hs + [cta_start]
    for k in range(len(marks) - 1):
        p = f"{lay}/review{k}.png"; review(R["options"], fr, None if k == 0 else k - 1, R.get("title")).save(p)
        L.append((p, marks[k], marks[k + 1], 0.12 if k == 0 else 0))
    if ep.get("promo"):  # 작은 고정 홍보 문구: 복습 화면이 뜨고 0.8초 뒤 서서히
        p = f"{lay}/promo.png"; promo(ep["promo"]).save(p); L.append((p, scene_end + 0.8, cta_start, 0.5))
    cb = cta_at + C["stage2_at"] - 0.05
    p = f"{lay}/cta0.png"; cta(ep, fr, 0).save(p); L.append((p, cta_start, cb, 0))  # 앞 화면이 불투명이라 바로 바꿈
    p = f"{lay}/cta1.png"; cta(ep, fr, 1).save(p); L.append((p, cb, total + 1, 0))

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
    fc.append(f"[vc]scale={int(W * Z / 2) * 2}:{int(H * Z / 2) * 2}:flags=lanczos,crop={W}:{H - BAND}:(iw-{W})/2:{ct},pad={W}:{H}:0:{BAND}:black,"
              f"tpad=start_mode=clone:start_duration={INTRO}:stop_mode=clone:stop_duration={total - scene_end:.3f}[v0]")
    extras = ep.get("extra_sources", [])
    inputs = ["-i", src] + sum((["-i", os.path.join(base, x)] for x in extras), [])
    NX = len(extras)
    cur = "v0"
    for j, (p, st, en, fd) in enumerate(L, start=1 + NX):
        inputs += ["-loop", "1", "-t", f"{total:.3f}", "-i", p]
        s_in = f"[{j}:v]"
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
    vo = [(ep["guide_voice"]["file"], tmap(segs, ep["guide_voice"]["at"]) + 0.1, ep["guide_voice"].get("volume", 1.0)),
          (R["voice"], rv_at, R.get("volume", 1.0)), (C["voice"], cta_at, C.get("volume", 1.0))]
    if C.get("signature"):
        vo.append((os.path.relpath(os.path.join(SS, "audio", "signature-edge-best.mp3"), base), cta_at + cta_len + 0.05, 1.0))
    mix = ["[main]", "[chime]"]
    for k, (f, at, vol) in enumerate(vo):
        inputs += ["-i", os.path.join(base, f)]
        ms = int(at * 1000)
        fc.append(f"[{n + k}:a]aresample=48000,aformat=channel_layouts=stereo,volume={vol},adelay={ms}|{ms}[x{k}]"); mix.append(f"[x{k}]")
    fc.append(f"{''.join(mix)}amix=inputs={len(mix)}:duration=first:normalize=0[aout]")

    out = os.path.join(base, "output", f"{ep['name']}_편집본_{W}x{H}.mp4")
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
