#!/usr/bin/env python3
"""Emma 3편 '수업 노트 저장' 모션 그래픽 (약 6.5초, 1080x1920, 24fps, 소리 없음 — 12/2 시안).
0~3초 수업 노트(Google Docs 모양)가 주르륵 스크롤 → 3~4초 커서가 Save 클릭 → 4초~ 초록 체크 + '수업 노트에 저장됐어요!'
사용: python3 build_note_save.py [출력.mp4]
노트 내용은 강사 교육 자료(How to Write Class Notes)의 예시 문장 + 이번 편 교정 문장. 실제 수강생 노트 아님.
"""
import importlib.util, math, os, subprocess, sys
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("m", os.path.join(HERE, "build_lesson.py"))
M = importlib.util.module_from_spec(spec); spec.loader.exec_module(M)
W, H, FPS, DUR = 1080, 1920, 24, 6.5
M.BAND = 560
LIB = "/usr/share/fonts/truetype/liberation/LiberationSans-{}.ttf"
RED, PURPLE, GREEN, YEL = (217, 26, 26), (125, 95, 255), (34, 177, 92), (254, 209, 0)
TITLE = [[["내가 말한 영어를", "white"]], [["실시간으로 교정해 주는 수업", "yellow"]]]


def arial(bold, s):
    return ImageFont.truetype(LIB.format("Bold" if bold else "Regular"), s)


# 노트 내용: (종류, 조각들)  종류 date / text / gap ,  조각 = (글, 'b'=굵게 'r'=빨강 굵게 ''=보통)
NOTE = [
    ("date", [("Mon, 11/23/2026", "b")]),
    ("text", [("I go to Starbucks yesterday with my friend.", "")]),
    ("text", [("--> I ", ""), ("went", "r"), (" to Starbucks yesterday with my friend.", "")]),
    ("text", [("I'm boring today. --> I'm ", ""), ("bored", "r"), (" today.", "")]),
    ("text", [("starving", "b"), (" = very hungry", "")]),
    ("gap", []),
    ("date", [("Wed, 11/25/2026", "b")]),
    ("text", [("She have two child. --> She ", ""), ("has", "r"), (" two ", ""), ("children", "r"), (".", "")]),
    ("text", [("I ate too much. My stomach is very full.", "")]),
    ("text", [("--> ", ""), ("I'm stuffed.", "r")]),
    ("text", [("exhausted", "b"), (" = very tired", "")]),
    ("text", [("commute", "b"), (" = the trip to work or school", "")]),
    ("gap", []),
    ("date", [("Fri, 11/27/2026", "b")]),
    ("text", [("We became friends really fast. --> ", ""), ("We hit it off.", "r")]),
    ("text", [("tired", "b"), (" --> exhausted / worn out / I'm beat", "")]),
    ("gap", []),
    ("date", [("Tue, 12/1/2026", "b")]),
    ("text", [("I have many many works today.", "")]),
    ("text", [("--> I ", ""), ("had a lot of work", "r"), (" today.", "")]),
]

# 배치
WX0, WX1, WY0, WY1 = 70, 1010, 640, 1560      # 문서 창
HDR = 104                                     # 창 머리(제목·Save) 높이
TX0, TX1 = 130, 895                           # 글 영역 (오른쪽은 인스타 버튼 줄 913 안쪽)
FS, LH, DS = 46, 64, 42
SAVE = (742, WY0 + 20, 980, WY0 + 86)         # Save 버튼


def wrap(segs, avail):
    """조각 목록을 낱말 단위로 줄바꿈 → 줄마다 조각 목록"""
    toks = []
    for t, st in segs:
        for k, w in enumerate(t.split(" ")):
            if k:
                toks.append((" ", st))
            if w:
                toks.append((w, st))
    lines, cur, x = [], [], 0
    for t, st in toks:
        f = arial(st != "", FS); w = f.getlength(t)
        if t != " " and cur and x + w > avail:
            while cur and cur[-1][0] == " ":
                cur.pop()
            lines.append(cur); cur, x = [], 0
        if t == " " and not cur:
            continue
        cur.append((t, st)); x += w
    lines.append(cur)
    return lines


def layout():
    rows, y = [], 0
    for kind, segs in NOTE:
        if kind == "gap":
            y += 34; continue
        if kind == "date":
            rows.append((y, [(segs[0][0], "d")])); y += LH + 4; continue
        for ln in wrap(segs, TX1 - TX0):
            rows.append((y, ln)); y += LH
    return rows, y


ROWS, CONTENT_H = layout()
VIEW_Y0, VIEW_Y1 = WY0 + HDR + 30, WY1 - 30


def ease(t):
    t = min(1, max(0, t)); return 0.5 - 0.5 * math.cos(math.pi * t)


def back(t):
    t = min(1, max(0, t)); c = 1.2; return 1 + (c + 1) * (t - 1) ** 3 + c * (t - 1) ** 2


def base_layer():
    im = Image.new("RGBA", (W, H), (0, 0, 0, 255)); d = ImageDraw.Draw(im)
    for yy in range(M.BAND, H):  # 연보라 바탕
        k = (yy - M.BAND) / (H - M.BAND)
        d.line([(0, yy), (W, yy)], fill=(int(241 - 10 * k), int(238 - 12 * k), 255, 255))
    sh = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    ImageDraw.Draw(sh).rounded_rectangle([WX0 + 4, WY0 + 14, WX1 + 4, WY1 + 14], radius=34, fill=(80, 60, 160, 40))
    im.alpha_composite(sh)
    d.rounded_rectangle([WX0, WY0, WX1, WY1], radius=34, fill=(255, 255, 255, 255), outline=(222, 218, 245, 255), width=2)
    d.line([WX0 + 20, WY0 + HDR, WX1 - 20, WY0 + HDR], fill=(232, 230, 242, 255), width=2)
    ix, iy = WX0 + 36, WY0 + 26  # 문서 아이콘
    d.rounded_rectangle([ix, iy, ix + 40, iy + 52], radius=7, fill=(66, 133, 244, 255))
    for k in range(3):
        d.line([ix + 9, iy + 17 + k * 9, ix + 31, iy + 17 + k * 9], fill=(255, 255, 255, 255), width=4)
    d.text((ix + 62, WY0 + HDR / 2), "Class Notes", font=M.font("Bold", 46), fill=(20, 20, 40, 255), anchor="lm")
    return im


def title_layer():
    return M.ui_layer({"title": TITLE, "title_size": 104, "title_lh": 1.25, "title_top": 303, "teacher": "", "tag_suffix": ""}).crop((0, 0, W, M.BAND))


def draw_save(d, press):
    x0, y0, x1, y1 = SAVE; s = 1 - 0.06 * press; cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    hw, hh = (x1 - x0) / 2 * s, (y1 - y0) / 2 * s
    col = tuple(int(c * (1 - 0.18 * press)) for c in PURPLE)
    d.rounded_rectangle([cx - hw, cy - hh, cx + hw, cy + hh], radius=16 * s, fill=(*col, 255))
    fx = cx - hw + 30 * s; r = 17 * s  # 저장(플로피) 아이콘
    d.rounded_rectangle([fx, cy - r, fx + 2 * r, cy + r], radius=4, fill=(255, 255, 255, 255))
    d.rectangle([fx + r * 0.5, cy - r, fx + r * 1.4, cy - r * 0.35], fill=(*col, 255))
    d.rectangle([fx + r * 0.45, cy + r * 0.15, fx + r * 1.55, cy + r * 0.8], fill=(*col, 255))
    d.text((fx + 2 * r + 18 * s, cy), "Save", font=M.font("Bold", int(44 * s)), fill=(255, 255, 255, 255), anchor="lm")


def draw_cursor(d, x, y, s=1.25):
    pts = [(0, 0), (0, 44), (11, 34), (19, 52), (27, 48), (19, 31), (34, 31)]
    P = [(x + px * s, y + py * s) for px, py in pts]
    d.polygon(P, fill=(255, 255, 255, 255)); d.line(P + [P[0]], fill=(20, 20, 20, 255), width=3)


def content(scroll):
    """스크롤된 노트 내용 (창 안 보이는 영역만)"""
    im = Image.new("RGBA", (W, VIEW_Y1 - VIEW_Y0), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    for y, segs in ROWS:
        yy = y - scroll
        if yy < -LH or yy > im.height:
            continue
        x = TX0
        for t, st in segs:
            if st == "d":
                f = arial(True, DS); col = (0, 0, 0)
            else:
                f = arial(st in ("b", "r"), FS); col = RED if st == "r" else (0, 0, 0)
            d.text((x, yy + f.getmetrics()[0]), t, font=f, fill=(*col, 255), anchor="ls"); x += f.getlength(t)
    fade = Image.new("L", im.size, 255); fd = ImageDraw.Draw(fade)  # 위·아래 끝 살짝 흐리게
    for k in range(30):
        fd.line([0, k, W, k], fill=int(255 * k / 30)); fd.line([0, im.height - 1 - k, W, im.height - 1 - k], fill=int(255 * k / 30))
    a = im.split()[3]; im.putalpha(Image.composite(a, Image.new("L", im.size, 0), fade))
    return im


def frame(t, base, title):
    im = base.copy(); im.paste(title, (0, 0))
    max_scroll = CONTENT_H - (VIEW_Y1 - VIEW_Y0) + 10
    sc = max_scroll * ease((t - 0.3) / 2.6)  # 0.3~2.9초 스크롤
    im.alpha_composite(content(sc), (0, VIEW_Y0))
    d = ImageDraw.Draw(im)
    press = 1 if 3.55 <= t < 3.8 else (max(0, 1 - (t - 3.8) / 0.15) if t >= 3.8 else 0)
    draw_save(d, press)
    # 커서: 2.9초부터 오른쪽 아래에서 Save 로
    sx, sy = (SAVE[0] + SAVE[2]) / 2 + 20, (SAVE[1] + SAVE[3]) / 2 + 6
    if 2.7 <= t < 4.4:
        k = ease((t - 2.9) / 0.6); x = 880 + (sx - 880) * k; y = 1350 + (sy - 1350) * k
        draw_cursor(d, x, y)
        if 3.55 <= t < 3.95:  # 클릭 퍼짐
            r = 18 + 60 * (t - 3.55) / 0.4; a = int(180 * (1 - (t - 3.55) / 0.4))
            ov = Image.new("RGBA", (W, H), (0, 0, 0, 0)); ImageDraw.Draw(ov).ellipse([sx - r, sy - r, sx + r, sy + r], outline=(*PURPLE, a), width=6)
            im.alpha_composite(ov)
    if t >= 3.95:  # 저장 완료 카드
        p = (t - 3.95) / 0.45
        dim = Image.new("RGBA", (W, H - M.BAND), (241, 238, 255, int(150 * ease(p)))); im.alpha_composite(dim, (0, M.BAND))
        s = back(p); card = card_img()
        cw, ch = int(card.width * s), int(card.height * s)
        if cw > 10:
            im.alpha_composite(card.resize((cw, ch), Image.LANCZOS), (int(540 - cw / 2), int(1100 - ch / 2)))
    return im


_CARD = None


def card_img():
    global _CARD
    if _CARD:
        return _CARD
    cw, ch = 780, 520
    im = Image.new("RGBA", (cw + 40, ch + 40), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    d.rounded_rectangle([24, 30, cw + 24, ch + 30], radius=44, fill=(60, 140, 90, 45))
    d.rounded_rectangle([20, 20, cw + 20, ch + 20], radius=44, fill=(255, 255, 255, 255), outline=(200, 236, 212, 255), width=4)
    cx, cy = 20 + cw / 2, 20 + 120
    d.ellipse([cx - 72, cy - 72, cx + 72, cy + 72], fill=(*GREEN, 255))
    d.line([(cx - 34, cy + 2), (cx - 8, cy + 28), (cx + 38, cy - 24)], fill=(255, 255, 255, 255), width=17, joint="curve")
    f = M.font("Black", 62); t = "수업 노트에 저장됐어요!"; tw = f.getlength(t); ty = cy + 150
    d.rounded_rectangle([cx - tw / 2 - 16, ty - 4, cx + tw / 2 + 16, ty + 34], radius=12, fill=(206, 244, 218, 255))
    d.text((cx, ty), t, font=f, fill=(20, 20, 30, 255), anchor="mm")
    f2 = M.font("Medium", 42)
    for k, s in enumerate(["언제든 다시 볼 수 있는", "나만의 복습 노트"]):
        d.text((cx, ty + 92 + k * 58), s, font=f2, fill=(70, 70, 85, 255), anchor="mm")
    _CARD = im
    return im


def main():
    out = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, "output", "RealtimeCorrection_노트저장_모션_시안_1080x1920.mp4")
    base, title = base_layer(), title_layer()
    n = int(DUR * FPS)
    p = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-",
                          "-c:v", "libx264", "-profile:v", "high", "-crf", "16", "-pix_fmt", "yuv420p", "-movflags", "+faststart", out], stdin=subprocess.PIPE)
    for i in range(n):
        p.stdin.write(frame(i / FPS, base, title).convert("RGB").tobytes())
    p.stdin.close(); p.wait()
    print(out, DUR, "초")


if __name__ == "__main__":
    main()
