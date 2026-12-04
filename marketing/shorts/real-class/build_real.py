#!/usr/bin/env python3
"""엣지영어 '실제 수업' 쇼츠 빌더 (12/4~).
실제 화상수업 녹화(가로)에서 강사·학생 얼굴 칸을 잘라 세로 1080x1920 위·아래 2인 배치로 만든다.
사용: python3 build_real.py episodes/편.json 원본.mp4 [--draft]
- 원본 영상·음성은 그대로 두고 편집본을 output/ 에 새로 만든다
- 구간(pieces)은 원본 기준 초. 이어 붙일 때 소리만 0.03초 페이드(딸깍 소리 방지), 화면 전환 효과 없음
- 확대(zooms): 정한 구간에서 그 칸만 살짝 당겨 보임(펀치 인). 과한 효과 없음
- 자막: 한국어(크게) + 영어(작게). 강조 부분은 노랑
- 끝 안내 문구: 마지막 장면 위에 서서히 나타남 (별도 광고 화면 없음)
- 출력: H.264 High, 평균 8Mbps VBR 2패스(--draft 는 CRF 18 한 번), 원본 fps, AAC 48kHz
"""
import json, os, subprocess, sys, importlib.util
from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("S", os.path.join(HERE, "..", "situation-series", "build.py"))
S = importlib.util.module_from_spec(spec); spec.loader.exec_module(S)
S.FONT_DIR = S.ensure_fonts()
font = S.font
W, H = 1080, 1920
YELLOW = (255, 212, 1, 255); WHITE = (255, 255, 255, 255); GREY = (215, 215, 222, 255)


def text_runs(d, x_center, y, runs, f, stroke, measure_only=False):
    """runs = [[글, 강조여부], ...] 를 가운데 맞춰 한 줄로"""
    widths = [d.textlength(t, font=f) for t, _ in runs]; total = sum(widths)
    if measure_only:
        return total
    x = x_center - total / 2
    for (t, hi), w in zip(runs, widths):
        d.text((x, y), t, font=f, fill=YELLOW if hi else WHITE, stroke_width=stroke, stroke_fill=(0, 0, 0, 255))
        x += w
    return total


def runs_of(v):
    """'글' 또는 [[글, 강조], ...] → runs 줄 목록 ('\n' 으로 줄 나눔)"""
    if isinstance(v, str):
        v = [[v, False]]
    lines = [[]]
    for t, hi in v:
        parts = t.split("\n")
        for k, p in enumerate(parts):
            if k:
                lines.append([])
            if p:
                lines[-1].append([p, hi])
    return lines


def sub_img(ln, ep):
    """자막 한 줄: 한국어(굵게, 크게) 위 · 영어(작게) 아래. 반투명 어두운 판 위"""
    st = ep["subs_style"]; im = Image.new("RGBA", (W, H), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    fk = font("ExtraBold", ln.get("ko_size", st["ko_size"])); fe = font("SemiBold", ln.get("en_size", st["en_size"]))
    ko, en = runs_of(ln["ko"]), runs_of(ln.get("en", ""))
    lh_k = int(fk.size * 1.22); lh_e = int(fe.size * 1.25); gap = st.get("gap", 14)
    h = lh_k * len(ko) + (gap + lh_e * len(en) if ln.get("en") else 0)
    cx = W / 2 + st.get("dx", 0); top = st["center"] - h / 2
    wmax = max([text_runs(d, 0, 0, r, fk, 0, True) for r in ko] + [text_runs(d, 0, 0, r, fe, 0, True) for r in en if ln.get("en")])
    pad = 26
    if st.get("plate", True):
        d.rounded_rectangle([cx - wmax / 2 - pad, top - pad * 0.7, cx + wmax / 2 + pad, top + h + pad * 0.5], radius=22, fill=(0, 0, 0, 150))
    y = top
    for r in ko:
        text_runs(d, cx, y, r, fk, 3); y += lh_k
    if ln.get("en"):
        y += gap
        for r in en:
            for i in range(len(r)):
                r[i] = [r[i][0], r[i][1]]
            widths = [d.textlength(t, font=fe) for t, _ in r]; x = cx - sum(widths) / 2
            for (t, hi), w in zip(r, widths):
                d.text((x, y), t, font=fe, fill=YELLOW if hi else GREY, stroke_width=2, stroke_fill=(0, 0, 0, 255)); x += w
            y += lh_e
    return im


def band_img(ep):
    """위 검은 띠 + 제목(흰·노랑) + 작은 엣지영어 표기"""
    b = ep["band"]; im = Image.new("RGBA", (W, H), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    d.rectangle([0, 0, W, b["height"]], fill=(0, 0, 0, 255))
    f = font("Black", b["title_size"]); y = b["title_top"]
    for line in b["title"]:
        runs = [[t, c == "yellow"] for t, c in line]
        text_runs(d, W / 2, y, runs, f, 0); y += int(b["title_size"] * b.get("title_lh", 1.2))
    lg = b.get("logo")
    if lg:
        fl = font("Bold", lg["size"])
        d.text((lg["x"], lg["y"]), lg["text"], font=fl, fill=(255, 255, 255, int(255 * lg.get("alpha", 0.75))), anchor=lg.get("anchor", "rm"))
    return im


def end_img(ep):
    """마지막 신청 안내: 장면 위에 글 2줄 (아래쪽 어둡게 살짝)"""
    e = ep["end"]; im = Image.new("RGBA", (W, H), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    if e.get("shade"):
        y0, y1 = e["shade"]
        for y in range(y0, y1):
            a = int(170 * min(1, (y - y0) / max(1, (y1 - y0) * 0.35)))
            d.line([(0, y), (W, y)], fill=(0, 0, 0, a))
    y = e["top"]
    for ln in e["lines"]:
        f = font(ln.get("weight", "ExtraBold"), ln["size"])
        for r in runs_of(ln["text"]):
            text_runs(d, W / 2, y, r, f, 3); y += int(ln["size"] * 1.28)
        y += ln.get("after", 18)
    return im


def tile_filter(idx, crop, dst_y, dst_h, label, scale=1.0, focus=(0.5, 0.5)):
    """원본 crop=[x,y,w,h] 칸을 1080 x dst_h 로. scale>1 이면 focus(칸 안 비율 위치) 중심으로 당겨 보임"""
    x, y, w, h = crop
    if scale != 1.0:
        nw, nh = w / scale, h / scale
        x = x + (w - nw) * focus[0]; y = y + (h - nh) * focus[1]; w, h = nw, nh
    w, h, x, y = [int(round(v / 2)) * 2 for v in (w, h, x, y)]
    return f"[{idx}]crop={w}:{h}:{x}:{y},scale={W}:{dst_h}:flags=lanczos,setsar=1[{label}]"


def main():
    ep_path, src = sys.argv[1], sys.argv[2]; draft = "--draft" in sys.argv
    ep = json.load(open(ep_path, encoding="utf-8")); base = os.path.dirname(os.path.abspath(ep_path)) + "/.."
    lay = os.path.join(base, "output", "layers", ep["name"]); os.makedirs(lay, exist_ok=True)
    fps = ep.get("fps", 30); P = ep["pieces"]
    starts = []; acc = 0.0
    for p in P:
        starts.append(acc); acc += p["end"] - p["start"]
    scene_len = acc; tail = ep.get("tail", 0)
    total = scene_len

    def T(src_t):
        """원본 시각 → 편집본 시각"""
        for st, p in zip(starts, P):
            if p["start"] - 1e-6 <= src_t <= p["end"] + 1e-6:
                return st + src_t - p["start"]
        raise SystemExit(f"원본 {src_t}초가 쓰는 구간에 없음")

    # ---- 영상·소리 이어 붙이기
    fc = []; n = len(P)
    for k, p in enumerate(P):
        fc.append(f"[0:v]trim={p['start']}:{p['end']},setpts=PTS-STARTPTS,fps={fps}[v{k}]")
        d = p["end"] - p["start"]
        fc.append(f"[0:a]atrim={p['start']}:{p['end']},asetpts=PTS-STARTPTS,aresample=48000,aformat=channel_layouts=stereo,"
                  f"afade=in:d=0.03,afade=out:st={max(0, d - 0.03):.3f}:d=0.03[a{k}]")
    fc.append("".join(f"[v{k}][a{k}]" for k in range(n)) + f"concat=n={n}:v=1:a=1[vc][ac]")
    tiles = ep["tiles"]; zooms = ep.get("zooms", [])
    split_n = len(tiles) + len(zooms)
    fc.append(f"[vc]split={split_n}" + "".join(f"[s{i}]" for i in range(split_n)))
    fc.append(f"color=c=black:s={W}x{H}:r={fps}:d={total:.3f}[bg]")
    cur = "bg"; si = 0
    for ti, t in enumerate(tiles):
        fc.append(tile_filter(f"s{si}", t["crop"], t["y"], t["h"], f"t{ti}")); si += 1
        fc.append(f"[{cur}][t{ti}]overlay=0:{t['y']}:shortest=1[bt{ti}]"); cur = f"bt{ti}"
    for zi, z in enumerate(zooms):
        t = tiles[z["tile"]]
        if "start_src" in z:
            z["start"], z["end"] = T(z["start_src"]), T(z["end_src"])
        fc.append(tile_filter(f"s{si}", t["crop"], t["y"], t["h"], f"z{zi}", z["scale"], tuple(z.get("focus", (0.5, 0.5))))); si += 1
        fc.append(f"[{cur}][z{zi}]overlay=0:{t['y']}:enable='between(t,{z['start']:.3f},{z['end']:.3f})'[bz{zi}]"); cur = f"bz{zi}"

    # ---- 그림 레이어 (띠·자막·끝 안내)
    L = []
    p = f"{lay}/band.png"; band_img(ep).save(p); L.append((p, 0, total + 1, 0))
    for i, ln in enumerate(ep["subs"]):
        if "start_src" in ln:
            ln["start"], ln["end"] = T(ln["start_src"]), T(ln["end_src"])
        p = f"{lay}/sub{i}.png"; sub_img(ln, ep).save(p); L.append((p, ln["start"], ln["end"], 0))
    e = ep["end"]; e_st = T(e["start_src"]) if "start_src" in e else e["start"]
    p = f"{lay}/end.png"; end_img(ep).save(p); L.append((p, e_st, total + 1, e.get("fade", 0.4)))
    inputs = ["-i", src]
    for j, (p, st, en, fd) in enumerate(L, start=1):
        inputs += ["-loop", "1", "-framerate", str(fps), "-t", f"{total:.3f}", "-i", p]; s_in = f"[{j}:v]"
        if fd:
            fc.append(f"{s_in}format=rgba,fade=in:st={st:.3f}:d={fd}:alpha=1[f{j}]"); s_in = f"[f{j}]"
        fc.append(f"[{cur}]{s_in}overlay=0:0:enable='between(t,{st:.3f},{en - 0.001:.3f})'[o{j}]"); cur = f"o{j}"
    fc.append(f"[{cur}]format=yuv420p[vout]")
    au = ep.get("audio", {})
    fc.append(f"[ac]volume={au.get('gain', 1.0)},alimiter=limit=0.95[aout]")

    out = os.path.join(base, "output", f"{ep['name']}_{'시안_' if draft else ''}편집본_{W}x{H}.mp4")
    nf = int(round(total * fps))
    common = ["ffmpeg", "-v", "error", "-y", *inputs, "-filter_complex", ";".join(fc), "-map", "[vout]", "-map", "[aout]", "-frames:v", str(nf), "-r", str(fps)]
    if draft:
        subprocess.run(common + ["-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "256k", "-ar", "48000", "-movflags", "+faststart", out], check=True)
    else:
        venc = ["-c:v", "libx264", "-preset", "slow", "-profile:v", "high", "-pix_fmt", "yuv420p", "-b:v", "8M", "-maxrate", "12M", "-bufsize", "16M", "-passlogfile", f"{lay}/pass"]
        subprocess.run(common + venc + ["-pass", "1", "-an", "-f", "null", os.devnull], check=True)
        subprocess.run(common + venc + ["-pass", "2", "-c:a", "aac", "-b:a", "320k", "-ar", "48000", "-movflags", "+faststart", out], check=True)
    print(out, "길이", round(total, 2), "초")
    print("구간(원본→편집본):", [(p["start"], p["end"], round(s, 2)) for p, s in zip(P, starts)])
    print("자막:", [(round(l["start"], 2), round(l["end"], 2)) for l in ep["subs"]], "끝 안내", round(e_st, 2))


if __name__ == "__main__":
    main()
