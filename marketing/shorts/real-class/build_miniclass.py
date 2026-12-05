"""실제 수업 녹화 → '미니 화상영어' 틀 쇼츠 (위 검정 제목 · 가운데 2인 화상 · 흰 Class Notes · 아래 검정 홍보).

사용: python3 build_miniclass.py episodes/편.json 원본.mp4 [출력폴더]
원본은 Google Meet 녹화(1920x1200). tiles.crop 으로 강사·학생 타일을 이름표 없이 잘라 위아래로 쌓는다.
시간은 모두 원본 초 단위로 적고, pieces 로 이어 붙인 편집 시간은 자동 계산한다.
"""
import json, os, re, subprocess, sys, importlib.util
import numpy as np
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("S", os.path.join(HERE, "..", "situation-series", "build.py"))
S = importlib.util.module_from_spec(spec); spec.loader.exec_module(S)
S.FONT_DIR = S.ensure_fonts()
font = S.font
LOGO_SVG = os.path.join(HERE, "..", "..", "..", "public", "images", "brand", "edge-english-logo.svg")

W, H = 1080, 1920
TITLE_H = 380
TILE_H = 400
VID_TOP = TITLE_H
VID_BOT = VID_TOP + 2 * TILE_H          # 1300
NOTE_TOP, NOTE_BOT = VID_BOT, 1690
YEL = (255, 212, 1)
WHITE = (255, 255, 255)
INK = (32, 33, 36)
GREY = (95, 99, 104)
HL = (255, 226, 77)


def ease(x):
    x = max(0.0, min(1.0, x))
    return 1 - (1 - x) ** 3


class Timeline:
    def __init__(self, pieces):
        self.p = []
        t = 0.0
        for pc in pieces:
            self.p.append((pc["start"], pc["end"], t))
            t += pc["end"] - pc["start"]
        self.total = t

    def T(self, src):
        for a, b, t0 in self.p:
            if a - 1e-6 <= src <= b + 1e-6:
                return t0 + src - a
        # 잘린 구간이면 다음 조각 시작
        for a, b, t0 in self.p:
            if src < a:
                return t0
        return self.total


# ---------- 정적 레이어 ----------

def logo_img(height, dark_bg=True):
    out = os.path.join("/tmp", "edge_logo_render.png")
    if not os.path.exists(out):
        js = ("const {chromium}=require('playwright');const fs=require('fs');(async()=>{const b=await chromium.launch();"
              "const p=await b.newPage({viewport:{width:1093,height:400}});"
              f"await p.setContent('<body style=\"margin:0\"><img id=i style=\"width:1093px;display:block\" src=\"data:image/svg+xml;base64,'+fs.readFileSync('{LOGO_SVG}').toString('base64')+'\"></body>');"
              f"const e=await p.$('#i');await e.screenshot({{path:'{out}',omitBackground:true}});await b.close();}})()")
        subprocess.run(["node", "-e", js], check=True)
    im = Image.open(out).convert("RGBA")
    if dark_bg:  # 갈색 '영어' 글자를 흰색으로 (검정 바탕에서 보이게)
        a = np.array(im)
        dark = (a[..., 0] < 120) & (a[..., 1] < 120) & (a[..., 3] > 0)
        a[dark, 0:3] = 255
        im = Image.fromarray(a)
    return im.resize((int(im.width * height / im.height), height), Image.LANCZOS)


def seg_width(segs, f):
    w = 0
    for t, _ in segs:
        for k, part in S.split_emoji(t):
            w += f.size * 1.05 if k == "emoji" else f.getlength(part)
    return w


def draw_segs(d, im, segs, f, cx, y, stroke=0):
    x = cx - seg_width(segs, f) / 2
    for t, col in segs:
        c = YEL if col == "yellow" else WHITE
        for k, part in S.split_emoji(t):
            if k == "emoji":
                S.paste_emoji(d, part, x + f.size * 0.05, y + f.size * 0.12, int(f.size * 0.95))
                x += f.size * 1.05
            else:
                d.text((x, y), part, font=f, fill=c, stroke_width=stroke, stroke_fill=(0, 0, 0))
                x += f.getlength(part)


def base_layer(ep):
    im = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    draw_title(im, d, ep["title"])
    # Class Notes 패널
    return panel_layer(im, d, ep)


def title_font(size):
    """제목 글꼴: SB 어그로 Bold (12/5 대표). 없으면 npm(@noonnu/sb-aggro-b)에서 내려받아 fonts/ 에 둔다 (저장소에는 안 올림)."""
    d = os.path.join(HERE, "fonts"); path = os.path.join(d, "SBAggro-Bold.woff")
    if not os.path.exists(path):
        os.makedirs(d, exist_ok=True)
        subprocess.run(["npm", "pack", "@noonnu/sb-aggro-b"], cwd=d, check=True, capture_output=True)
        tgz = [x for x in os.listdir(d) if x.endswith(".tgz")][0]
        subprocess.run(["tar", "xzf", os.path.join(d, tgz), "-C", d], check=True)
        os.rename(os.path.join(d, "package", "fonts", "sbaggrob-normal.woff"), path)
        subprocess.run(["rm", "-rf", os.path.join(d, "package"), os.path.join(d, tgz)])
    return ImageFont.truetype(path, size)


def draw_title(im, d, lines):
    d.rectangle([0, 0, W, TITLE_H], fill=(0, 0, 0, 255))
    f = title_font(84)
    while max(seg_width(l, f) for l in lines) > 900:
        f = title_font(f.size - 2)
    lh = int(f.size * 1.22)
    y = 196 + (TITLE_H - 196 - lh * len(lines)) // 2 - 6
    for l in lines:
        draw_segs(d, im, l, f, W / 2, y)
        y += lh


def panel_layer(im, d, ep):
    d.rectangle([0, NOTE_TOP, W, NOTE_BOT], fill=(241, 243, 244, 255))
    d.rounded_rectangle([28, NOTE_TOP + 14, W - 28, NOTE_BOT - 10], 18, fill=(255, 255, 255, 255))
    fh = font("Bold", 30)
    d.rounded_rectangle([60, NOTE_TOP + 28, 60 + 32, NOTE_TOP + 28 + 32], 7, fill=YEL + (255,))
    d.line([68, NOTE_TOP + 38, 85, NOTE_TOP + 38], fill=INK, width=3)
    d.line([68, NOTE_TOP + 47, 85, NOTE_TOP + 47], fill=INK, width=3)
    d.text((106, NOTE_TOP + 25), "Class Notes", font=fh, fill=INK)
    d.line([60, NOTE_TOP + 72, W - 60, NOTE_TOP + 72], fill=(225, 227, 230), width=2)
    # 아래 홍보 띠
    d.rectangle([0, NOTE_BOT, W, H], fill=(0, 0, 0, 255))
    lg = logo_img(52)
    fp = font("SemiBold", 32)
    txt = "1:1 원어민 화상영어"
    gap = 22
    tw = lg.width + gap + fp.getlength(txt)
    x0 = (W - tw) / 2
    yy = NOTE_BOT + 16
    im.alpha_composite(lg, (int(x0), yy))
    d.text((x0 + lg.width + gap, yy + 8), txt, font=fp, fill=WHITE)
    # 타일 이름표
    fl = font("Bold", 30); fr = font("SemiBold", 24)
    for i, tl in enumerate(ep["tiles"]):
        ty = VID_TOP + i * TILE_H + 18
        name, role = tl["label"], tl.get("role", "")
        w = fl.getlength(name) + (14 + fr.getlength(role) if role else 0) + 36
        d.rounded_rectangle([20, ty, 20 + w, ty + 48], 24, fill=(0, 0, 0, 150))
        d.text((38, ty + 7), name, font=fl, fill=WHITE)
        if role:
            d.text((38 + fl.getlength(name) + 14, ty + 12), role, font=fr, fill=YEL)
    d.line([0, VID_TOP + TILE_H, W, VID_TOP + TILE_H], fill=(0, 0, 0, 255), width=4)
    return im


# ---------- 자막 ----------

def parse_hl(s):
    """'a [b] c' → [(a,False),(b,True),(c,False)]"""
    out = []
    for i, part in enumerate(re.split(r"\[|\]", s)):
        if part:
            out.append((part, i % 2 == 1))
    return out


def wrap_tokens(segs, f, maxw):
    toks = []
    for text, hl in segs:
        if text[:1].isspace() and toks:
            toks[-1] = (toks[-1][0].rstrip() + " ", toks[-1][1])
        for wd in re.findall(r"\S+\s*", text):
            toks.append((wd, hl))
    lines, cur, cw = [], [], 0
    for wd, hl in toks:
        w = f.getlength(wd)
        if cur and cw + f.getlength(wd.rstrip()) > maxw:
            lines.append(cur); cur, cw = [], 0
        cur.append((wd, hl)); cw += w
    if cur:
        lines.append(cur)
    return lines


def sub_img(en, ko):
    fe = font("ExtraBold", 44); fk = font("Bold", 35)
    maxw = 820
    le = wrap_tokens(parse_hl(en), fe, maxw)
    lk = wrap_tokens(parse_hl(ko), fk, maxw)
    rows = [(l, fe, 54) for l in le] + [(l, fk, 44) for l in lk]
    hgt = sum(r[2] for r in rows) + 8
    im = Image.new("RGBA", (W, hgt + 20), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    y = 6
    for i, (l, f, lh) in enumerate(rows):
        if i == len(le):
            y += 4
        lw = sum(f.getlength(w) for w, _ in l) - (f.getlength(l[-1][0]) - f.getlength(l[-1][0].rstrip()))
        x = (W - lw) / 2
        for wd, hl in l:
            c = YEL if hl else WHITE
            d.text((x, y), wd, font=f, fill=c, stroke_width=5 if f is fe else 4, stroke_fill=(0, 0, 0))
            x += f.getlength(wd)
        y += lh
    return im


# ---------- 노트 ----------

def note_lines(item, y, big=False):
    """한 노트를 줄 이미지 3개로: 이름표 줄, 표현 줄(형광펜 위치 포함), 뜻 줄. big = 카드에 노트 하나일 때."""
    out = []
    k = 1.3 if big else 1.0
    f1 = font("Bold", int(27 * k)); f2 = font("ExtraBold", int(44 * k)); f3 = font("SemiBold", int(32 * k))
    x0 = 66
    bh = int(30 * k)
    a = Image.new("RGBA", (W, bh + 8), (0, 0, 0, 0)); d = ImageDraw.Draw(a)
    d.ellipse([x0, 2, x0 + bh, 2 + bh], fill=(217, 26, 26))
    num = str("①②③④⑤⑥⑦⑧⑨".index(item["num"]) + 1)
    fn = font("ExtraBold", int(21 * k))
    d.text((x0 + bh / 2 - fn.getlength(num) / 2, 2 + bh / 2 - fn.size * 0.62), num, font=fn, fill=WHITE)
    d.text((x0 + bh + 10, 1), item["label"], font=f1, fill=(217, 26, 26))
    out.append((a, y, None)); y += bh + 6
    en = item["en"]
    while f2.getlength(en) > W - 2 * x0 and f2.size > 32:
        f2 = font("ExtraBold", f2.size - 2)
    b = Image.new("RGBA", (W, f2.size + 18), (0, 0, 0, 0)); d = ImageDraw.Draw(b)
    d.text((x0, 4), en, font=f2, fill=INK)
    i = en.find(item["hl"])
    hl = (x0 + f2.getlength(en[:i]) - 4, x0 + f2.getlength(en[:i + len(item["hl"])]) + 4, y + int(f2.size * 0.55), y + f2.size + 12)
    out.append((b, y, hl)); y += f2.size + 12
    ko = item["ko"]
    while f3.getlength(ko) > W - 2 * x0 and f3.size > 26:
        f3 = font("SemiBold", f3.size - 2)
    c = Image.new("RGBA", (W, f3.size + 14), (0, 0, 0, 0)); d = ImageDraw.Draw(c)
    d.text((x0, 2), ko, font=f3, fill=GREY)
    out.append((c, y, None)); y += f3.size + 10
    return out, y


# ---------- 실시간 타이핑 노트 (12/5 대표: 진짜 적는 느낌, 종류 줄이기) ----------
LIB = "/usr/share/fonts/truetype/liberation/LiberationSans-{}.ttf"  # Arial 과 같은 폭 (Google Docs 기본)
DOC_FS, DOC_LH = 36, 48
DOC_X0, DOC_X1 = 66, 900  # 900 = 인스타 오른쪽 버튼(913) 안쪽
DOC_Y0, DOC_Y1 = NOTE_TOP + 92, NOTE_BOT - 22
TYPE_CPS = 20


def doc_font(ch, bold):
    if "\uac00" <= ch <= "\ud7a3" or "\u3130" <= ch <= "\u318f":
        return font("Bold" if bold else "Medium", DOC_FS)
    return ImageFont.truetype(LIB.format("Bold" if bold else "Regular"), DOC_FS)


def build_doc(ep, tl):
    """노트 글자 하나하나에 (모양·위치·나타날 시각)을 정한다. 줄바꿈은 낱말 단위."""
    D = ep["doc"]
    items = [{"text": D["date"], "bold": D["date"], "t": -1, "date": True}] + \
            [{"text": it["en"], "bold": it["bold"], "t": tl.T(it["at_src"]), "ko": it.get("ko", "")} for it in D["items"]]
    chars, y = [], 0
    pills = []
    for it in items:
        txt = it["text"]; b0 = txt.find(it["bold"]); b1 = b0 + len(it["bold"])
        cs = [(c, b0 <= i < b1, (217, 26, 26) if (b0 <= i < b1 and not it.get("date")) else INK) for i, c in enumerate(txt)]
        # 낱말 단위 줄바꿈
        words, cur = [], []
        for c in cs:
            cur.append(c)
            if c[0] == " ":
                words.append(cur); cur = []
        if cur: words.append(cur)
        x = DOC_X0; k = 0
        for w in words:
            ww = sum(doc_font(c, b).getlength(c) for c, b, _ in w if c != " ")
            if x > DOC_X0 and x + ww > DOC_X1:
                x = DOC_X0; y += DOC_LH
            for c, b, col in w:
                f = doc_font(c, b)
                chars.append({"c": c, "f": f, "col": col, "x": x, "y": y, "t": it["t"] + k / TYPE_CPS})
                x += f.getlength(c); k += 1
        if it.get("ko"):  # 한국어 뜻 = 편집 자막처럼 노트 옆에 붙는 노란 꼬리표 (강사가 적은 글 아님)
            pills.append({"text": it["ko"], "x": x + 18, "y": y, "t": it["t"] + k / TYPE_CPS + 0.15})
        y += DOC_LH + (6 if it.get("date") else 0)
    return {"chars": chars, "pills": pills}


PILL_F = None


def pill_img(text):
    f = font("Bold", 27)
    w = int(f.getlength(text)) + 28
    im = Image.new("RGBA", (w, 40), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    d.rounded_rectangle([0, 0, w - 1, 39], 12, fill=(255, 212, 1, 255))
    d.text((14, 4), text, font=f, fill=(20, 20, 20))
    return im


def draw_doc(frame, doc, t):
    chars = doc["chars"]
    vis = [c for c in chars if c["t"] <= t]
    if not vis:
        return
    last = vis[-1]
    bottom = last["y"] + DOC_LH
    area = DOC_Y1 - DOC_Y0
    # 넘치면 위로 밀어 올림 (0.3초 부드럽게)
    need = max(0, bottom - area)
    prev_need = 0
    for c in vis:
        if c["t"] <= t - 0.3:
            prev_need = max(prev_need, c["y"] + DOC_LH - area)
    off = prev_need + (need - prev_need) * ease(min(1, (t - last["t"]) / 0.3)) if need > prev_need else need
    off = max(0, off)
    layer = Image.new("RGBA", (W, area + 10), (0, 0, 0, 0)); d = ImageDraw.Draw(layer)
    for c in vis:
        yy = c["y"] - off
        if yy < -DOC_LH or yy > area:
            continue
        d.text((c["x"], yy), c["c"], font=c["f"], fill=c["col"])
    # 커서 (타이핑 중엔 켜짐, 쉬면 깜빡임)
    typing = t - last["t"] < 0.4
    if typing or int(t * 2) % 2 == 0:
        cx = last["x"] + last["f"].getlength(last["c"]); cy = last["y"] - off
        d.rectangle([cx + 2, cy + 2, cx + 4, cy + DOC_FS + 4], fill=INK)
    for p in doc["pills"]:
        if p["t"] <= t:
            yy = p["y"] - off
            if -DOC_LH < yy < area:
                a = ease((t - p["t"]) / 0.25)
                im = p.setdefault("img", pill_img(p["text"]))
                if a < 1:
                    im = im.copy(); im.putalpha(im.getchannel("A").point(lambda v: int(v * a)))
                layer.alpha_composite(im, (int(p["x"]), int(yy + (DOC_LH - 40) / 2 - 2 + (1 - a) * 8)))
    frame.alpha_composite(layer, (0, DOC_Y0))


def build_notes(ep, tl):
    cards = []
    for n in ep["notes"]:
        t0 = tl.T(n["src"])
        t1 = n.get("end_edit", t0 + n.get("dur", 3.5))
        big = len(n["items"]) == 1
        y = NOTE_TOP + (126 if big else 86)
        lines = []
        for j, it in enumerate(n["items"]):
            st = tl.T(it["at_src"]) if "at_src" in it else t0
            ls, y = note_lines(it, y, big)
            for k, (img, yy, hl) in enumerate(ls):
                lines.append({"img": img, "y": yy, "hl": hl, "t": st + 0.22 * k})
            y += 10
        cards.append({"t0": t0, "t1": t1, "lines": lines})
    return cards


def draw_notes(frame, cards, t):
    for c in cards:
        if not (c["t0"] <= t < c["t1"] + 0.3):
            continue
        out_a = 1.0 - ease((t - c["t1"]) / 0.3) if t > c["t1"] else 1.0
        for ln in c["lines"]:
            if t < ln["t"]:
                continue
            p = ease((t - ln["t"]) / 0.35)
            a = p * out_a
            if ln["hl"]:
                hp = ease((t - ln["t"] - 0.35) / 0.4)
                if hp > 0:
                    x0, x1, y0, y1 = ln["hl"]
                    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
                    ImageDraw.Draw(ov).rounded_rectangle([x0, y0, x0 + (x1 - x0) * hp, y1], 6, fill=HL + (int(255 * out_a),))
                    frame.alpha_composite(ov)
            img = ln["img"]
            if a < 1:
                img = img.copy(); img.putalpha(img.getchannel("A").point(lambda v: int(v * a)))
            frame.alpha_composite(img, (0, int(ln["y"] + (1 - p) * 14)))


# ---------- 마지막 홍보 ----------

def cta_img(ep):
    """마지막 화면: 어두운 바탕 위에 멘트만 (12/5 대표)."""
    im = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.rectangle([0, 0, W, H], fill=(12, 12, 14, 255))
    lines = ep["cta"]["lines"]
    f = font("ExtraBold", 66)
    while max(seg_width([[l, ""]], f) for l in lines) > 900:
        f = font("ExtraBold", f.size - 2)
    lh = int(f.size * 1.4)
    y = (H - lh * len(lines)) / 2 - 40
    for l in lines:
        x = (W - seg_width([[l, ""]], f)) / 2
        for k, part in S.split_emoji(l):
            if k == "emoji":
                S.paste_emoji(d, part, x + f.size * 0.05, y + f.size * 0.12, int(f.size * 0.95)); x += f.size * 1.05
            else:
                d.text((x, y), part, font=f, fill=WHITE); x += f.getlength(part)
        y += lh
    return im


# ---------- 본편 ----------

def main():
    ep = json.load(open(sys.argv[1])); src = sys.argv[2]
    outdir = sys.argv[3] if len(sys.argv) > 3 else os.path.join(HERE, "output")
    os.makedirs(outdir, exist_ok=True)
    fps = ep["fps"]
    tl = Timeline(ep["pieces"])
    work = os.path.join(outdir, "_work"); os.makedirs(work, exist_ok=True)
    mid = os.path.join(work, "tiles.mp4")
    # 1) 조각 이어 붙이기 + 두 타일 잘라 쌓기
    fc, cat = [], ""
    for i, pc in enumerate(ep["pieces"]):
        a, b = pc["start"], pc["end"]
        crops = []
        for j, t in enumerate(ep["tiles"]):
            x, y, w, h = t["crop"]
            crops.append(f"[0:v]trim={a}:{b},setpts=PTS-STARTPTS,crop={w}:{h}:{x}:{y},scale={W}:{TILE_H}:flags=lanczos,setsar=1[t{i}_{j}]")
        fc += crops
        fc.append(f"[t{i}_0][t{i}_1]vstack,fps={fps}[v{i}]")
        vol = "volume=0," if pc.get("mute") else ""
        d = b - a
        fc.append(f"[0:a]atrim={a}:{b},asetpts=PTS-STARTPTS,{vol}afade=t=in:d=0.03,afade=t=out:st={d - 0.04:.3f}:d=0.04[a{i}]")
        cat += f"[v{i}][a{i}]"
    fc.append(f"{cat}concat=n={len(ep['pieces'])}:v=1:a=1[v][a]")
    subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-i", src, "-filter_complex", ";".join(fc), "-map", "[v]", "-map", "[a]",
                    "-c:v", "libx264", "-crf", "14", "-preset", "fast", "-c:a", "pcm_s16le", mid], check=True)
    # 2) 레이어
    base = base_layer(ep)
    subs = []
    for s in ep["subs"]:
        im = sub_img(s["en"], s["ko"])
        subs.append({"t0": tl.T(s["s"]), "t1": tl.T(s["e"]), "img": im, "y": VID_BOT - 6 - im.height})
    cards = build_notes(ep, tl) if ep.get("notes") else []
    doc_chars = build_doc(ep, tl) if ep.get("doc") else []
    cta = cta_img(ep)
    scene_end = tl.total
    OUT = ep.get("outro")
    if OUT:  # 대화 뒤: '수업 노트 저장' 모션(+홍보 음성) → 홍보 화면
        mot = os.path.join(HERE, OUT["motion"])
        mot_len = float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", mot], capture_output=True, text=True).stdout)
        cta_t = scene_end + mot_len
        total = cta_t + ep["cta"].get("screen", 2.6)
    else:
        cta_t = tl.T(ep["cta"]["src"]); total = scene_end
    nfr = int(round(total * fps))
    # 소리: 대화 + (홍보 음성)
    mix = os.path.join(work, "mix.wav")
    ain = ["-i", mid]; flt = f"[0:a]apad=whole_dur={total:.3f}[s]"; last = "[s]"
    if OUT:
        ain += ["-i", os.path.join(HERE, OUT["voice"])]
        d_ms = int((scene_end + OUT.get("voice_at", 0.3)) * 1000)
        flt += f";[1:a]aresample=48000,volume={OUT.get('volume', 1.0)},adelay={d_ms}|{d_ms}[v];[s][v]amix=inputs=2:normalize=0:duration=first[m]"; last = "[m]"
    subprocess.run(["ffmpeg", "-loglevel", "error", "-y", *ain, "-filter_complex", flt, "-map", last, "-ar", "48000", "-ac", "2", mix], check=True)
    # 3) 프레임 합성
    dec = subprocess.Popen(["ffmpeg", "-loglevel", "error", "-i", mid, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], stdout=subprocess.PIPE)
    mdec = None
    if OUT:
        mdec = subprocess.Popen(["ffmpeg", "-loglevel", "error", "-i", mot, "-vf", f"fps={fps}", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], stdout=subprocess.PIPE)
        band = Image.new("RGBA", (W, 560), (0, 0, 0, 255))
        draw_title(band, ImageDraw.Draw(band), OUT.get("title", ep["title"]))
    out = os.path.join(outdir, f"{ep['name']}_Final.mp4")
    enc = subprocess.Popen(["ffmpeg", "-loglevel", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgba", "-s", f"{W}x{H}", "-r", str(fps), "-i", "-",
                            "-i", mix, "-map", "0:v", "-map", "1:a", "-c:v", "libx264", "-preset", "slow", "-crf", "17", "-profile:v", "high",
                            "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-movflags", "+faststart", "-shortest", out], stdin=subprocess.PIPE)
    fsz = W * 2 * TILE_H * 3
    prev = None
    for n in range(nfr):
        t = n / fps
        if t < scene_end:
            raw = dec.stdout.read(fsz)
            if len(raw) == fsz:
                fr = Image.new("RGBA", (W, H), (0, 0, 0, 255))
                fr.paste(Image.frombytes("RGB", (W, 2 * TILE_H), raw), (0, VID_TOP))
                fr.alpha_composite(base)
                for s in subs:
                    if s["t0"] <= t < s["t1"]:
                        a = min(1, (t - s["t0"]) / 0.1, (s["t1"] - t) / 0.1)
                        img = s["img"]
                        if a < 1:
                            img = img.copy(); img.putalpha(img.getchannel("A").point(lambda v: int(v * a)))
                        fr.alpha_composite(img, (0, s["y"]))
                draw_notes(fr, cards, t)
                if doc_chars: draw_doc(fr, doc_chars, t)
                prev = fr
            fr = prev.copy()
        elif mdec and t < cta_t:
            raw = mdec.stdout.read(W * H * 3)
            if len(raw) == W * H * 3:
                fr = Image.frombytes("RGB", (W, H), raw).convert("RGBA"); fr.alpha_composite(band); prev = fr
            fr = prev.copy()
        else:
            fr = prev.copy()
        if t >= cta_t:
            a = ease((t - cta_t) / 0.2)
            img = cta.copy(); img.putalpha(img.getchannel("A").point(lambda v: int(v * a)))
            fr.alpha_composite(img)
        enc.stdin.write(fr.tobytes())
    enc.stdin.close(); enc.wait(); dec.kill()
    if mdec: mdec.kill()
    # 4) SRT · 노트 TXT
    def ts(x):
        ms = int(round(x * 1000)); return f"{ms // 3600000:02}:{ms // 60000 % 60:02}:{ms // 1000 % 60:02},{ms % 1000:03}"
    clean = lambda s: s.replace("[", "").replace("]", "")
    with open(os.path.join(outdir, f"{ep['name']}_Final.srt"), "w") as f:
        for i, s in enumerate(subs):
            e = ep["subs"][i]
            f.write(f"{i + 1}\n{ts(s['t0'])} --> {ts(s['t1'])}\n{clean(e['en'])}\n{clean(e['ko'])}\n\n")
    with open(os.path.join(outdir, f"{ep['name']}_ClassNotes.txt"), "w") as f:
        f.write("Class Notes (실제 대화에서 뽑은 학습 포인트 · 편집용 정리)\n\n")
        for c, n in zip(cards, ep.get("notes", [])):
            for it in n["items"]:
                f.write(f"{it['num']} {it['label']}\n{it['en']}\n{it['ko']}\n\n")
        if ep.get("doc"):
            f.write(ep["doc"]["date"] + "\n")
            for it in ep["doc"]["items"]:
                f.write(f"{it['en']}   [자막] {it.get('ko', '')}    (적기 시작: 편집본 {tl.T(it['at_src']):.1f}초)\n")
    print("pieces → edit:")
    for a, b, t0 in tl.p:
        print(f"  원본 {a:.2f}~{b:.2f}  →  편집 {t0:.2f}~{t0 + b - a:.2f}")
    print(f"총 길이 {total:.2f}초, 홍보 시작 {cta_t:.2f}초")
    for c in cards:
        print(f"  노트 {c['t0']:.2f}~{c['t1']:.2f}")
    print(out)


if __name__ == "__main__":
    main()
