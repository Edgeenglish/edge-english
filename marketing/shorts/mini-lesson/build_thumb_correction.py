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
    d.text((540, 330), "이 말 틀린 거", font=f, fill=(255, 255, 255, 255), anchor="mm")
    d.text((540, 450), "알았어요?", font=f, fill=(*YEL, 255), anchor="mm")
    # 가운데: Emma (3:2, 확대 없음)
    im.paste(emma, (0, 540))
    tag_f1, tag_f2 = M.font("Bold", 42), M.font("SemiBold", 26)
    tw = tag_f1.getlength("Emma") + 14 + tag_f2.getlength("AI 엣지강사") + 48
    d.rounded_rectangle([40, 560, 40 + tw, 626], radius=14, fill=(24, 25, 30, 190))
    d.text((64, 593), "Emma", font=tag_f1, fill=(255, 255, 255, 255), anchor="lm")
    d.text((64 + tag_f1.getlength("Emma") + 14, 596), "AI 엣지강사", font=tag_f2, fill=(*YEL, 255), anchor="lm")
    # 아래: 틀린 문장 → 고친 문장
    fe = M.font("ExtraBold", 68); y1, y2 = 1360, 1520
    for y, mark, col, text, strike in [(y1, "✕", RED, "I have many works", True), (y2, "○", GRN, "I had a lot of work", False)]:
        tw = fe.getlength(text); x0 = 540 - (tw + 90) / 2
        d.ellipse([x0, y - 36, x0 + 72, y + 36], fill=(*col, 255))
        cx = x0 + 36
        if strike:  # X 표시 (선으로)
            d.line([cx - 16, y - 16, cx + 16, y + 16], fill=(255, 255, 255, 255), width=9); d.line([cx - 16, y + 16, cx + 16, y - 16], fill=(255, 255, 255, 255), width=9)
        else:  # O 표시
            d.ellipse([cx - 18, y - 18, cx + 18, y + 18], outline=(255, 255, 255, 255), width=8)
        d.text((x0 + 90, y), text, font=fe, fill=(255, 255, 255, 255) if not strike else (200, 200, 205, 255), anchor="lm")
        if strike:
            d.line([x0 + 90, y + 4, x0 + 90 + tw, y + 4], fill=(*RED, 255), width=8)
    d.text((540, 1440), "↓", font=M.font("Black", 60), fill=(*YEL, 255), anchor="mm")
    out = os.path.join(HERE, "output", "RealtimeCorrection_썸네일_1080x1920.png")
    im.convert("RGB").save(out); print(out)


if __name__ == "__main__":
    main()
