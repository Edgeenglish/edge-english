#!/usr/bin/env python3
"""엣지영어 쇼츠·릴스 검수 미리보기 (12/1 대표 지시, 모든 영상 필수).
장면마다 [원본 | 인스타 릴스 UI | 유튜브 쇼츠 UI] 를 휴대폰 폭 360px 로 나란히 만든다.
오버레이(review/overlays/*.png)는 검수용으로만 쓰고 최종 영상에는 절대 넣지 않는다.

사용: python3 preview.py 영상.mp4 출력폴더 "제목:1.0" "대화 자막:3.0" "선택지:12" "복습:24" "마지막 홍보:35"
- 영상은 최종 렌더 전 '시안 렌더'(--draft) 를 써도 된다. 대표 승인 뒤에만 최종 렌더.
"""
import os, subprocess, sys, tempfile
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
OV = {"인스타 릴스": os.path.join(HERE, "overlays", "instagram-reels-ui.png"),
      "유튜브 쇼츠": os.path.join(HERE, "overlays", "youtube-shorts-ui.png")}
FONT = os.path.join(HERE, "..", "situation-series", "fonts", "Pretendard-Bold.otf")
PW, PH = 360, 640


def frame(video, t):
    tmp = tempfile.mktemp(suffix=".png")
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", str(t), "-i", video, "-frames:v", "1", "-vf", "scale=1080:1920", tmp], check=True)
    im = Image.open(tmp).convert("RGBA"); os.remove(tmp); return im


def sheet(im, label):
    cols = [("원본", im)]
    for name, p in OV.items():
        x = im.copy(); x.alpha_composite(Image.open(p).convert("RGBA")); cols.append((name, x))
    f = ImageFont.truetype(FONT, 20); fh = ImageFont.truetype(FONT, 24)
    out = Image.new("RGB", (PW * 3 + 40, PH + 80), (245, 245, 245)); d = ImageDraw.Draw(out)
    d.text((10, 8), label, font=fh, fill=(20, 20, 20))
    for i, (name, x) in enumerate(cols):
        ox = 10 + i * (PW + 10)
        d.text((ox + PW / 2, 56), name, font=f, fill=(60, 60, 60), anchor="mm")
        out.paste(x.convert("RGB").resize((PW, PH), Image.LANCZOS), (ox, 74))
    return out


def main():
    video, outdir = sys.argv[1], sys.argv[2]; os.makedirs(outdir, exist_ok=True)
    shots = []
    for arg in sys.argv[3:]:
        label, t = arg.rsplit(":", 1)
        s = sheet(frame(video, float(t)), f"{label} ({t}초)")
        p = os.path.join(outdir, f"검수_{len(shots) + 1:02d}_{label}.png"); s.save(p); shots.append(p); print(p)
    if shots:  # 전체 한 장으로도
        ims = [Image.open(p) for p in shots]
        all_ = Image.new("RGB", (ims[0].width, sum(i.height for i in ims)), "white"); y = 0
        for i in ims:
            all_.paste(i, (0, y)); y += i.height
        p = os.path.join(outdir, "검수_전체.png"); all_.save(p); print(p)


if __name__ == "__main__":
    main()
