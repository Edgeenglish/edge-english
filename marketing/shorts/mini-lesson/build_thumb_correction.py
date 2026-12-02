#!/usr/bin/env python3
"""Emma 3편 '실시간 교정' 썸네일(표지) 1080x1920 (12/2).
핵심 글은 가운데 1080x1440(y 240~1680) 안: 인스타 프로필 격자(3:4)로 잘려도 보이게.
사용: python3 build_thumb_correction.py
"""
import importlib.util, os, subprocess, tempfile
from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("m", os.path.join(HERE, "build_lesson.py"))
M = importlib.util.module_from_spec(spec); spec.loader.exec_module(M)
W, H = 1080, 1920
YEL, RED, GRN = (254, 209, 0), (235, 60, 60), (60, 200, 110)
SRC = os.path.join(HERE, "source", "emma-03", "Woman_teaching_online_English_le__eff60702.mp4")


def main():
    tmp = tempfile.mktemp(suffix=".png")
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", "0.9", "-i", SRC, "-frames:v", "1", "-vf", "crop=1080:720:100:0", tmp], check=True)
    emma = Image.open(tmp).convert("RGBA"); os.remove(tmp)
    im = Image.new("RGBA", (W, H), (0, 0, 0, 255)); d = ImageDraw.Draw(im)
    # 위: 질문 (흰·노랑)
    f = M.font("Black", 92)
    f = M.font("Black", 88)
    d.text((540, 330), "3초 만에 영어로", font=f, fill=(255, 255, 255, 255), anchor="mm")
    t2 = "말할 수 있는 사람?"; ew = 96; gap = 14; tw2 = f.getlength(t2); x = 540 - (tw2 + gap + ew) / 2
    d.text((x, 450), t2, font=f, fill=(*YEL, 255), anchor="lm")
    from PIL import ImageFont  # 👇 (컬러 이모지 글꼴은 109 크기만 있어 그린 뒤 줄임)
    ef = ImageFont.truetype("/usr/share/fonts/truetype/noto/NotoColorEmoji.ttf", 109)
    e = Image.new("RGBA", (140, 140), (0, 0, 0, 0)); ImageDraw.Draw(e).text((70, 70), "👇", font=ef, embedded_color=True, anchor="mm")
    e = e.crop(e.getbbox()); e = e.resize((ew, int(e.height * ew / e.width)), Image.LANCZOS)
    im.alpha_composite(e, (int(x + tw2 + gap), int(450 - e.height / 2 + 4)))
    # 가운데: Emma (3:2, 확대 없음)
    im.paste(emma, (0, 540))
    tag_f1, tag_f2 = M.font("Bold", 42), M.font("SemiBold", 26)
    tw = tag_f1.getlength("Emma") + 14 + tag_f2.getlength("AI 엣지강사") + 48
    d.rounded_rectangle([40, 560, 40 + tw, 626], radius=14, fill=(24, 25, 30, 190))
    d.text((64, 593), "Emma", font=tag_f1, fill=(255, 255, 255, 255), anchor="lm")
    d.text((64 + tag_f1.getlength("Emma") + 14, 596), "AI 엣지강사", font=tag_f2, fill=(*YEL, 255), anchor="lm")
    # 아래: 한국어 문제 (정답은 영상에서 — 12/2 대표: 썸네일에 답을 주지 않기)
    fk = M.font("Black", 96); t = "“나 오늘 일이 많았어”"
    d.rounded_rectangle([90, 1330, 990, 1530], radius=40, fill=(30, 30, 36, 255), outline=(*YEL, 255), width=6)
    d.text((540, 1430), t, font=fk, fill=(255, 255, 255, 255), anchor="mm")
    fs = M.font("Bold", 52); parts = [("( ", (200, 200, 208)), ("many work", RED), (" 아님! )", (200, 200, 208))]
    x = 540 - sum(fs.getlength(t) for t, _ in parts) / 2
    for t, c in parts:  # 'many work' 만 빨강
        d.text((x, 1600), t, font=fs, fill=(*c, 255), anchor="lm"); x += fs.getlength(t)
    out = os.path.join(HERE, "output", "RealtimeCorrection_썸네일_1080x1920.png")
    im.convert("RGB").save(out); print(out)


if __name__ == "__main__":
    main()
