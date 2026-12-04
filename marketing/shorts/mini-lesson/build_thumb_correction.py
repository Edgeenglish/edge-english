#!/usr/bin/env python3
"""Emma 3편 '실시간 교정' 썸네일(표지) 1080x1920 (12/2).
글·크기·위치는 편 설정(episodes/realtime-correction.json)의 "thumb" 에서 읽음 → 검수·편집 화면(아티팩트)에서 고칠 수 있음.
핵심 글은 가운데 1080x1440(y 240~1680) 안: 인스타 프로필 격자(3:4)로 잘려도 보이게.
사용: python3 build_thumb_correction.py [편설정.json]
"""
import importlib.util, json, os, re, subprocess, sys, tempfile
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("m", os.path.join(HERE, "build_lesson.py"))
M = importlib.util.module_from_spec(spec); spec.loader.exec_module(M)
W, H = 1080, 1920
YEL = (254, 209, 0)
COL = {"white": (255, 255, 255), "yellow": (255, 212, 1)}
SRC = os.path.join(HERE, "source", "emma-03", "Woman_teaching_online_English_le__eff60702.mp4")
EMO = re.compile(r"([\U0001F300-\U0001FAFF☀-➿]️?)")
EMOJI_FONT = "/usr/share/fonts/truetype/noto/NotoColorEmoji.ttf"


def rgb(c):
    if c in COL:
        return COL[c]
    c = c.lstrip("#"); return tuple(int(c[i:i + 2], 16) for i in (0, 2, 4))


def emoji_img(ch, s):
    ef = ImageFont.truetype(EMOJI_FONT, 109)
    e = Image.new("RGBA", (140, 140), (0, 0, 0, 0)); ImageDraw.Draw(e).text((70, 70), ch, font=ef, embedded_color=True, anchor="mm")
    e = e.crop(e.getbbox()); return e.resize((int(s), int(e.height * s / e.width)), Image.LANCZOS)


def seg_width(segs, f):
    n = 0
    for t, _ in segs:
        for p in EMO.split(t):
            if p:
                n += f.size * 1.15 * len(p.replace("️", "")) if EMO.fullmatch(p) else f.getlength(p)
    return n


def draw_segs(im, segs, f, cy):
    """색 조각들을 가운데 정렬로 한 줄 (이모지 포함). cy = 줄 가운데 (검수 화면의 txt 'lm' 과 같은 기준)"""
    d = ImageDraw.Draw(im); x = 540 - seg_width(segs, f) / 2
    for t, c in segs:
        for p in EMO.split(t):
            if not p:
                continue
            if EMO.fullmatch(p):
                e = emoji_img(p, f.size); im.alpha_composite(e, (int(x + f.size * 0.08), int(cy - e.height / 2))); x += f.size * 1.15
            else:
                d.text((x, cy), p, font=f, fill=(*rgb(c), 255), anchor="lm"); x += f.getlength(p)


def base_img(ep):
    """글자 없는 바탕: 검정 + Emma(3:2, 확대 없음) + 이름표"""
    tmp = tempfile.mktemp(suffix=".png"); fr = ep.get("thumb", {}).get("frame")  # 2편~: 편 설정 thumb.frame (720p 원본, 시각)
    src, at = (os.path.join(HERE, fr["file"]), str(fr["t"])) if fr else (SRC, "0.9")
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", at, "-i", src, "-frames:v", "1", "-vf", "crop=1080:720:100:0", tmp], check=True)
    emma = Image.open(tmp).convert("RGBA"); os.remove(tmp)
    im = Image.new("RGBA", (W, H), (0, 0, 0, 255)); d = ImageDraw.Draw(im); im.paste(emma, (0, 540))
    f1, f2 = M.font("Bold", 42), M.font("SemiBold", 26)
    tw = f1.getlength("Emma") + 14 + f2.getlength("AI 엣지강사") + 48
    d.rounded_rectangle([40, 560, 40 + tw, 626], radius=14, fill=(24, 25, 30, 190))
    d.text((64, 593), "Emma", font=f1, fill=(255, 255, 255, 255), anchor="lm")
    d.text((64 + f1.getlength("Emma") + 14, 596), "AI 엣지강사", font=f2, fill=(*YEL, 255), anchor="lm")
    return im


def shift(im, dx):
    return M.B.shift(im, dx) if dx else im


def draw_texts(im, T):
    """제목·문제 칸·작은 안내 (dx = 옆으로 옮긴 만큼, 검수 화면에서 끌어 옮김)"""
    lay = Image.new("RGBA", im.size, (0, 0, 0, 0))
    f = M.font("Black", T.get("title_size", 88)); y = T.get("title_top", 330)
    for segs in T["title"]:
        draw_segs(lay, segs, f, y); y += T.get("title_lh", 120)
    im.alpha_composite(shift(lay, T.get("title_dx", 0)))
    lay = Image.new("RGBA", im.size, (0, 0, 0, 0))
    fq = M.font("Black", T.get("q_size", 96)); qy = T.get("q_top", 1430); qh = T.get("q_box_h", 200)
    ImageDraw.Draw(lay).rounded_rectangle([90, qy - qh / 2, 990, qy + qh / 2], radius=40, fill=(30, 30, 36, 255), outline=(*YEL, 255), width=6)
    draw_segs(lay, [[T["question"], "white"]], fq, qy)
    im.alpha_composite(shift(lay, T.get("q_dx", 0)))
    lay = Image.new("RGBA", im.size, (0, 0, 0, 0))
    draw_segs(lay, T["hint"], M.font("Bold", T.get("hint_size", 72)), T.get("hint_top", 1590))
    im.alpha_composite(shift(lay, T.get("hint_dx", 0)))
    return im


def main():
    ep_path = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, "episodes", "realtime-correction.json")
    ep = json.load(open(ep_path, encoding="utf-8"))
    im = draw_texts(base_img(ep), ep["thumb"])
    out = os.path.join(HERE, "output", f"{ep['name']}_썸네일_1080x1920.png")
    im.convert("RGB").save(out); print(out)


if __name__ == "__main__":
    main()
