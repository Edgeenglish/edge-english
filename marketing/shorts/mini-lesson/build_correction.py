#!/usr/bin/env python3
"""엣지영어 미니 수업 '실시간 교정' 빌더 (Emma 3편, 12/1).
가로(16:9) Emma 영상 여러 개 + 학생 음성 + Google Docs 클래스노트 실시간 입력 화면.
사용: python3 build_correction.py episodes/realtime-correction.json [유튜브|인스타] [--draft]
- 원본에서 바로 1080x1920 (720p 는 3:2 로 가운데만 잘라 1080x720 그대로, 1080p 는 1620x1080 → 1080x720 한 번만 줄임. 업스케일·샤프닝·보간 없음)
- 출력: H.264 High, VBR 평균 8Mbps 2패스, 24fps, AAC 48kHz 320kbps
- 디자인(제목 띠·이름표·Connecting·자막·내 대답·마지막 홍보)은 build_lesson.py 를 그대로 씀
"""
import json, os, random, subprocess, sys, importlib.util
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("m", os.path.join(HERE, "build_lesson.py"))
M = importlib.util.module_from_spec(spec); spec.loader.exec_module(M)
W, H = M.W, M.H
LIB = "/usr/share/fonts/truetype/liberation/LiberationSans-{}.ttf"  # Arial 과 글자 폭이 같은 글꼴 (Google Docs 기본 Arial)
DOC_RED = (217, 26, 26)  # 클래스노트 원본 문서의 빨강 #d91a1a
FPS = 24


def arial(bold, size):
    return ImageFont.truetype(LIB.format("Bold" if bold else "Regular"), size)


def probe(path, entry):
    return subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", entry, "-of", "csv=p=0", path],
                          capture_output=True, text=True).stdout.strip()


def dur(path):
    return float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", path],
                                capture_output=True, text=True).stdout)


def piece_times(ep):
    """조각마다 결과(장면) 시작 시각. 이음새는 xf 초 겹쳐 부드럽게"""
    xf = ep.get("xf", 0.3); out = []; acc = 0.0
    for k, p in enumerate(ep["pieces"]):
        st = acc if k == 0 else acc - xf
        out.append(st); acc = st + (p["end"] - p["start"])
    return out, acc


# ---------- 클래스노트 (Google Docs 화면) ----------
def note_chars(note):
    """줄마다 (글자, 색) 목록"""
    return [[(ch, col) for t, col in segs for ch in t] for segs in note["lines"]]


def typing_schedule(note):
    """글자마다 입력되는 시각 (사람이 치듯 조금씩 불규칙, 띄어쓰기는 조금 더 길게)"""
    rnd = random.Random(7); chars = note_chars(note); sched = []
    last = {tp["line"]: k for k, tp in enumerate(note["typing"])}  # 줄의 마지막 입력은 그 줄 끝까지 (글자를 고쳐도 맞게)
    for k, tp in enumerate(note["typing"]):
        to = len(chars[tp["line"]]) if last[tp["line"]] == k else tp["to"]
        tp = dict(tp, to=to)
        seg = chars[tp["line"]][tp["from"]:tp["to"]]
        w = [(1.5 if c == " " else 1.0) * rnd.uniform(0.7, 1.3) for c, _ in seg]
        tot = sum(w); t = tp["start"]
        for i, wi in enumerate(w):
            sched.append((t, tp["line"], tp["from"] + i + 1))
            t += (tp["end"] - tp["start"]) * wi / tot
    return sched


def note_state(note, sched, t):
    """시각 t 에 줄마다 몇 글자 보이는지 + 커서 위치 + 입력 중인지"""
    n = [0] * len(note["lines"]); cur = (0, 0); last = -9
    for ts, ln, k in sched:
        if ts <= t:
            n[ln] = k; cur = (ln, k); last = ts
    return n, cur, (t - last) < 0.45


def draw_note(note, n, cur=None, caret=True, base=None, panel_only=False, off=0, hl=0):
    """노트 화면(그림 전체 1080x1920 중 note.top~bottom). n = 줄마다 보이는 글자 수"""
    im = base.copy() if base else Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(im); top, bot = note["top"], note["bottom"]
    if base is None:
        d.rectangle([0, top, W, bot], fill=(236, 238, 242, 255))  # Docs 바탕
        d.rectangle([30, top + 42, W - 30, bot], fill=(255, 255, 255, 255))  # 문서 종이
        d.line([30, top + 42, W - 30, top + 42], fill=(218, 220, 224, 255), width=2)
        hx = 40; d.rounded_rectangle([hx, top + 10, hx + 18, top + 33], radius=3, fill=(66, 133, 244, 255))  # 문서 아이콘
        for k in range(3):
            d.line([hx + 4, top + 17 + k * 5, hx + 14, top + 17 + k * 5], fill=(255, 255, 255, 255), width=2)
        d.text((hx + 30, top + 21), note.get("header", "Class Notes – Google Docs"), font=arial(False, 24), fill=(95, 99, 104, 255), anchor="lm")
        if panel_only:
            return im
        if not note.get("wrap"):  # 줄바꿈 노트(2편~)는 날짜도 글과 같이 스크롤되므로 draw_note_wrap 에서 그림
            d.text((note["x"] + note.get("dx", 0), note["date_top"]), note["date"], font=arial(True, note.get("date_size", 40)), fill=(0, 0, 0, 255), anchor="lt")
    if note.get("wrap"):
        return draw_note_wrap(note, n, cur, caret, im, off, hl)
    size = note.get("size", 56); chars = note_chars(note); fr, fb = arial(False, size), arial(True, size)
    caret_xy = None
    asc = fr.getmetrics()[0]
    for li, segs in enumerate(note["lines"]):
        x = note["x"] + note.get("dx", 0); y = note["date_top"] + note.get("date_gap", 78) + li * note.get("line_gap", 80); left = n[li]
        for t, col in segs:  # 조각(색)마다 문자열로 그림 (글자 사이 간격이 실제 문서와 같게)
            if left <= 0:
                break
            part = t[:left]; left -= len(part); f = fb if col == "red" else fr
            d.text((x, y + asc), part, font=f, fill=(*DOC_RED, 255) if col == "red" else (0, 0, 0, 255), anchor="ls")
            x += f.getlength(part)
        if cur and cur[0] == li:
            caret_xy = (x + 2, y)
    if caret and caret_xy:
        x, y = caret_xy
        d.rectangle([x, y - 4, x + 2, y + int(size * 1.08)], fill=(0, 0, 0, 255))
    return im


# ---------- 줄바꿈·스크롤 노트 (2편~: 문장이 길어 실제 Google Docs 처럼 자동 줄바꿈, 아래로 넘치면 위로 스크롤) ----------
def run_width(chars, size):
    """(글자, 색) 목록의 폭: 색 조각마다 문자열로 잼 (그릴 때와 같게)"""
    fr, fb = arial(False, size), arial(True, size); w = 0; k = 0
    while k < len(chars):
        j = k
        while j < len(chars) and chars[j][1] == chars[k][1]:
            j += 1
        w += (fb if chars[k][1] == "red" else fr).getlength("".join(c for c, _ in chars[k:j])); k = j
    return w


def wrap_line(chars, size, maxw):
    """낱말 단위 줄바꿈 (전체 문장 기준으로 미리 정해 둠 → 치는 동안 낱말이 튀지 않음). [(시작, 끝)]"""
    out = []; st = 0; k = 0; last_sp = -1
    while k < len(chars):
        if chars[k][0] == " ":
            last_sp = k
        if run_width(chars[st:k + 1], size) > maxw and last_sp > st:
            out.append((st, last_sp + 1)); st = last_sp + 1; last_sp = -1; k = st; continue
        k += 1
    out.append((st, len(chars)))
    return out


def note_layout(note):
    """화면 줄 목록 [(문장 번호, 시작, 끝, y)] (스크롤 0 기준)"""
    size = note.get("size", 56); maxw = note["wrap"] - note["x"]; vis = []; vi = 0
    for li, ch in enumerate(note_chars(note)):
        for a, b in wrap_line(ch, size, maxw):
            vis.append((li, a, b, note["date_top"] + note.get("date_gap", 78) + vi * note.get("line_gap", 80))); vi += 1
    return vis


def note_scroll(note, n):
    """보이는 글의 마지막 줄이 노트 아래 끝 안에 들어오도록 위로 올릴 양"""
    size = note.get("size", 56); bottom = 0
    for li, a, b, y in note_layout(note):
        if n[li] > a:
            bottom = y + size * 1.15
    return max(0, int(round(bottom - (note["bottom"] - note.get("pad_bottom", 14)))))


def draw_note_wrap(note, n, cur, caret, im, off, hl=0):
    top, bot = note["top"], note["bottom"]; clip_top = top + 44
    lay = Image.new("RGBA", (W, H), (0, 0, 0, 0)); d = ImageDraw.Draw(lay); dx = note.get("dx", 0)
    d.text((note["x"] + dx, note["date_top"] - off), note["date"], font=arial(True, note.get("date_size", 40)), fill=(0, 0, 0, 255), anchor="lt")
    size = note.get("size", 56); fr, fb = arial(False, size), arial(True, size); asc = fr.getmetrics()[0]
    chars = note_chars(note); caret_xy = None
    HL = note.get("highlight")  # Google Docs 노란 형광펜: {"line", "from", "to", "start", "end"} — start~end 동안 왼쪽부터 칠해짐
    for li, a, b, y in note_layout(note):
        y -= off; x0 = x = note["x"] + dx; e = min(b, n[li])
        if HL and hl > 0 and HL["line"] == li and n[li] >= HL["to"]:
            ha, hb = max(a, HL["from"]), min(b, HL["to"])
            if ha < hb:
                hx0 = x0 + run_width(chars[li][a:ha], size); hx1 = x0 + run_width(chars[li][a:hb], size)
                tot = run_width(chars[li][HL["from"]:HL["to"]], size); done = run_width(chars[li][HL["from"]:ha], size)
                w = min(hx1 - hx0, max(0, hl * tot - done))
                if w > 0:
                    d.rectangle([hx0, y - 2, hx0 + w, y + int(size * 1.12)], fill=(255, 255, 0, 255))
        k = a
        while k < e:
            j = k
            while j < e and chars[li][j][1] == chars[li][k][1]:
                j += 1
            part = "".join(c for c, _ in chars[li][k:j]); red = chars[li][k][1] == "red"; f = fb if red else fr
            d.text((x, y + asc), part, font=f, fill=(*DOC_RED, 255) if red else (0, 0, 0, 255), anchor="ls"); x += f.getlength(part); k = j
        if cur and cur[0] == li and (a < cur[1] <= b or cur[1] == a == 0):
            caret_xy = (x + 2, y)
    KO = note.get("ko_note")  # 형광펜 옆(또는 아래)에 작은 한국어 뜻: {"line", "from", "text", "size", "pos": side|below} — 형광펜이 다 칠해지면 나타남
    if KO and HL and hl >= 1:
        vrow = [v for v in note_layout(note) if v[0] == KO["line"]]
        li, a, b, y = vrow[-1] if KO.get("pos", "side") == "side" else next(v for v in vrow if v[1] <= KO["from"] < v[2])
        fk = M.font("SemiBold", KO.get("size", 28)); y -= off
        if KO.get("pos", "side") == "side":
            kx = note["x"] + dx + run_width(chars[li][a:b], size) + KO.get("gap", 14); ky = y + asc - 2
        else:
            kx = note["x"] + dx + run_width(chars[li][a:KO["from"]], size); ky = y + note.get("line_gap", 80) + KO.get("size", 28) * 0.55 + KO.get("dy", 0)
        d.text((kx, ky), KO["text"], font=fk, fill=tuple(KO.get("color", (95, 99, 104))) + (255,), anchor="ls")
    if caret and caret_xy:
        x, y = caret_xy; d.rectangle([x, y - 4, x + 2, y + int(size * 1.08)], fill=(0, 0, 0, 255))
    clip = Image.new("L", (W, H), 0); ImageDraw.Draw(clip).rectangle([0, clip_top, W, bot], fill=255)
    lay.putalpha(Image.composite(lay.split()[3], Image.new("L", (W, H), 0), clip))
    im.alpha_composite(lay)
    return im


def scroll_track(note, sched, nfr):
    """프레임마다 스크롤 양: 새 줄로 넘어가면 0.3초 동안 부드럽게 올라감"""
    out = []; cur = 0.0; frm = 0.0; tgt = 0; t0 = -9
    for i in range(nfr):
        t = i / FPS; n = note_state(note, sched, t)[0]; nt = note_scroll(note, n)
        if nt != tgt:
            frm = cur; tgt = nt; t0 = t
        p = min(1, (t - t0) / 0.3); cur = frm + (tgt - frm) * (0.5 - 0.5 * __import__("math").cos(__import__("math").pi * p))
        out.append(int(round(cur)))
    return out


def typing_clicks(note, sched, path, total, intro):
    """원본에 타이핑 소리가 없을 때만 쓰는 아주 작은 키보드 소리 (글자마다 짧은 '톡', 띄어쓰기는 조금 낮게)"""
    import numpy as np
    sr = 48000; vol = note["typing_sound"]; a = np.zeros(int((total + 1) * sr), np.float32); rnd = np.random.default_rng(3)
    chars = note_chars(note)
    for ts, ln, k in sched:
        L = int(0.012 * sr); env = np.exp(-np.arange(L) / (0.0022 * sr))
        nz = rnd.standard_normal(L).astype(np.float32); nz = np.diff(nz, prepend=0)  # 높은 소리 쪽 (딸깍)
        g = vol * rnd.uniform(0.7, 1.0) * (0.7 if chars[ln][k - 1][0] == " " else 1.0)
        s0 = int((intro + ts) * sr); a[s0:s0 + L] += (nz * env * g / 3).astype(np.float32)[:len(a) - s0]
    pcm = (np.clip(a, -1, 1) * 32767).astype("<i2")
    import wave
    with wave.open(path, "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(sr); w.writeframes(pcm.tobytes())


def note_frames(ep, scene_len, path, draft):
    """노트 부분만 영상(무손실)으로: 글자가 하나씩 쳐지고 커서가 깜빡임"""
    note = ep["note"]; sched = typing_schedule(note); top, bot = note["top"], note["bottom"]
    base = draw_note(note, [0] * len(note["lines"]), caret=False, panel_only=bool(note.get("wrap")))
    nfr = int(scene_len * FPS) + 2
    offs = scroll_track(note, sched, nfr) if note.get("wrap") else [0] * nfr
    p = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{bot - top}", "-r", str(FPS), "-i", "-",
                          "-c:v", "ffv1", path], stdin=subprocess.PIPE)
    cache = {}
    for i in range(nfr):
        t = i / FPS
        n, cur, busy = note_state(note, sched, t)
        if not any(n):
            cur = (0, 0)
        on = busy or (int(t / 0.53) % 2 == 0)  # 입력 중엔 커서 계속, 쉬는 동안 0.53초 깜빡
        H_ = note.get("highlight"); hl = min(1, max(0, (t - H_["start"]) / (H_["end"] - H_["start"]))) if H_ else 0
        key = (tuple(n), cur, on, offs[i], round(hl, 3))
        if key not in cache:
            cache.clear()
            cache[key] = draw_note(note, n, cur, on, base, off=offs[i], hl=hl).crop((0, top, W, bot)).convert("RGB").tobytes()
        p.stdin.write(cache[key])
    p.stdin.close(); p.wait()
    return sched


def bottom_area(ep):
    """노트 아래 ~ 화면 끝: 검정 (인스타·유튜브 아래 글씨가 잘 보이게)"""
    im = Image.new("RGBA", (W, H), (0, 0, 0, 0)); ImageDraw.Draw(im).rectangle([0, ep["note"]["bottom"], W, H], fill=(0, 0, 0, 255))
    return im


def place_bottom(im, bottom):
    """자막 그림을 아래 끝(bottom)에 맞춰 올림 (Emma 영상 아래쪽, 얼굴 안 가림)"""
    bb = im.getbbox()
    if not bb:
        return im
    out = Image.new("RGBA", im.size, (0, 0, 0, 0)); out.paste(im, (0, bottom - bb[3]), im)
    return out


def line_img(ln, ep):
    im = {"teacher": M.teacher_line, "answer": M.answer_bubble}[ln["type"]](ln)
    if "top" not in ln:
        im = place_bottom(im, ep.get("sub_bottom", 1262))
    return M.B.shift(im, ln.get("dx", 0))


def timer_video(ln, im, path, intro):
    """'이제 여러분 차례!' 카드: 노란 막대가 timer 시작~끝 동안 오른쪽에서 왼쪽으로 줄어듦"""
    bb = im.getbbox(); x0, y0, x1, y1 = bb; x0 -= x0 % 2; y0 -= y0 % 2; x1 += x1 % 2; y1 += y1 % 2
    card = im.crop((x0, y0, x1, y1)); bx0, by0, bx1, by1 = ln["_bar"]; dy = 0; bx0 += ln.get("dx", 0); bx1 += ln.get("dx", 0)
    ts, te = ln["timer"]; n = int((ln["end"] - ln["start"]) * FPS) + 2
    p = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgba", "-s", f"{x1 - x0}x{y1 - y0}", "-r", str(FPS), "-i", "-",
                          "-c:v", "ffv1", "-pix_fmt", "bgra", path], stdin=subprocess.PIPE)
    for i in range(n):
        t = ln["start"] + i / FPS; f = min(1, max(0, 1 - (t - ts) / (te - ts)))
        fr = card.copy(); w = (bx1 - bx0) * f
        if w >= 2:
            ImageDraw.Draw(fr).rounded_rectangle([bx0 - x0, by0 + dy - y0, bx0 - x0 + w, by1 + dy - y0], radius=7, fill=(254, 209, 0, 255))
        p.stdin.write(fr.tobytes())
    p.stdin.close(); p.wait()
    return path, (x0, y0), intro + ln["start"], intro + ln["end"]


def main():
    ep_path = sys.argv[1]
    plat = sys.argv[2] if len(sys.argv) > 2 and not sys.argv[2].startswith("--") else "유튜브"
    draft = "--draft" in sys.argv
    ep = json.load(open(ep_path, encoding="utf-8")); base = os.path.join(os.path.dirname(os.path.abspath(ep_path)), "..")
    M.BAND = ep.get("band", 560); M.INTRO = INTRO = ep.get("intro", 1.5)
    lay = os.path.join(base, "output", "layers", ep["name"]); os.makedirs(lay, exist_ok=True)
    starts, scene_len = piece_times(ep)
    scene_end = INTRO + scene_len
    C = ep["cta"]; cta_len = dur(os.path.join(base, C["voice"])); NS = ep.get("note_save")
    if NS:  # 수업 노트 저장 모션 (build_note_save.py) 뒤에 프로필 안내 화면. 홍보 음성은 모션 위에 나옴
        ns_vid = os.path.join(base, NS["video"]); ns_len = dur(ns_vid)
        cta_start = scene_end + ns_len; cta_at = scene_end + NS.get("voice_at", 0.3); total = cta_start + C.get("screen", 3.0)
    else:
        cta_start = scene_end; cta_at = cta_start + 0.15; total = cta_at + cta_len + C.get("hold", 0.4)

    # ---- 그림 레이어 (path, 시작, 끝, 페이드)
    L = []
    note_vid = f"{lay}/note.mkv"; sched = note_frames(ep, scene_len, note_vid, draft)
    p = f"{lay}/bottom.png"; bottom_area(ep).save(p); L.append((p, 0, scene_end, 0))
    p = f"{lay}/ui.png"; M.ui_layer(ep).save(p); L.append((p, 0, scene_end, 0))
    timers = []
    for i, ln in enumerate(ep["lines"]):
        p = f"{lay}/line{i}.png"; im = line_img(ln, ep); im.save(p)
        if ln.get("timer"):  # 줄어드는 타이머 막대: 이 줄은 그림 대신 짧은 영상으로
            timers.append(timer_video(ln, im, f"{lay}/line{i}.mkv", INTRO)); continue
        L.append((p, INTRO + ln["start"], INTRO + ln["end"], 0.15 if ln["type"] != "teacher" else 0))
    for k in range(3):
        p = f"{lay}/connecting{k}.png"; M.connecting(ep, base, k + 1).save(p)
        L.append((p, INTRO * k / 3, INTRO if k == 2 else INTRO * (k + 1) / 3, 0))
    prof = C["profiles"][plat]; bgc, arr = M.cta(ep, base, prof)
    p = f"{lay}/cta_{plat}.png"; bgc.save(p); L.append((p, cta_start, total + 1, 0))
    if ep.get("promo"):
        p = f"{lay}/promo.png"; M.promo(ep["promo"], size=ep.get("promo_size", 36), top=ep.get("promo_top", 251), dx=ep.get("promo_dx", 0)).save(p)
        L.append((p, cta_start, total + 1, 0))
    pa = f"{lay}/cta_arrow_{plat}.png"; arr.save(pa); L.append((pa, cta_start, total + 1, "bob"))

    # ---- 영상: 조각마다 원본에서 잘라 3:2 → 1080x720, 이음새 겹침
    V = ep["video"]; VH = V["height"]; VW = int(VH * V["aspect"]); assert VW == W
    srcs = [os.path.join(base, s["file"]) for s in ep["sources"]]
    inputs = sum((["-i", s] for s in srcs), [])
    fc = []; xf = ep.get("xf", 0.3)
    for k, pc in enumerate(ep["pieces"]):
        s = pc["src"]; sw, sh = map(int, probe(srcs[s], "stream=width,height").split(","))
        cw = int(round(sh * V["aspect"] / 2)) * 2; scale = "" if (cw, sh) == (W, VH) else f",scale={W}:{VH}:flags=lanczos"
        fc.append(f"[{s}:v]trim={pc['start']}:{pc['end']},setpts=PTS-STARTPTS,crop={cw}:{sh}:{(sw - cw) // 2}:0{scale},fps={FPS},setsar=1,format=yuv420p[pv{k}]")
        vol = ep["sources"][s].get("volume", 1.0)
        fc.append(f"[{s}:a]atrim={pc['start']}:{pc['end']},asetpts=PTS-STARTPTS,aresample=48000,aformat=channel_layouts=stereo,volume={vol}[pa{k}]")
    cv, ca = "[pv0]", "[pa0]"
    for k in range(1, len(ep["pieces"])):
        fc.append(f"{cv}[pv{k}]xfade=transition=fade:duration={xf}:offset={starts[k]:.3f}[xv{k}]")
        fc.append(f"{ca}[pa{k}]acrossfade=d={xf}[xa{k}]"); cv, ca = f"[xv{k}]", f"[xa{k}]"
    fc.append(f"{cv}pad={W}:{H}:0:{V['top']}:black,tpad=start_mode=clone:start_duration={INTRO}:stop_mode=clone:stop_duration={total - scene_end + 0.5:.3f}[v0]")
    nI = len(srcs)
    inputs += ["-i", note_vid]
    fc.append(f"[{nI}:v]setpts=PTS+{INTRO}/TB,format=yuv420p[nv]")
    fc.append(f"[v0][nv]overlay=0:{ep['note']['top']}:eof_action=repeat:enable='lt(t,{scene_end:.3f})'[vn]")
    cur = "vn"
    for q, (tv, (bx, by), st, en) in enumerate(timers):  # 타이머 카드 (서서히 나타남)
        inputs += ["-i", tv]; ti = nI + 1 + q
        fc.append(f"[{ti}:v]setpts=PTS+{st:.3f}/TB,format=yuva420p,fade=in:st={st:.3f}:d=0.15:alpha=1[tm{q}]")
        fc.append(f"[{cur}][tm{q}]overlay={bx}:{by}:eof_action=pass:enable='between(t,{st:.3f},{en - 0.001:.3f})'[tv{q}]"); cur = f"tv{q}"
    j0 = nI + 1 + len(timers)
    if NS:
        inputs += ["-i", ns_vid]; nsi = j0; j0 += 1  # 타이머 영상들 다음 입력
        fc.append(f"[{nsi}:v]setpts=PTS+{scene_end:.3f}/TB,format=yuv420p[nsv]")
        fc.append(f"[{cur}][nsv]overlay=0:0:eof_action=pass:enable='between(t,{scene_end:.3f},{cta_start - 0.001:.3f})'[nso]"); cur = "nso"
    for j, (p, st, en, fd) in enumerate(L, start=j0):
        inputs += ["-loop", "1", "-t", f"{total:.3f}", "-i", p]; s_in = f"[{j}:v]"
        if fd == "bob":
            fc.append(f"[{cur}]{s_in}overlay=x=0:y='14*sin(2*PI*1.6*(t-{st:.3f}))':eval=frame:enable='between(t,{st:.3f},{en - 0.001:.3f})'[o{j}]"); cur = f"o{j}"; continue
        if fd:
            fc.append(f"{s_in}format=rgba,fade=in:st={st:.3f}:d={fd}:alpha=1[f{j}]"); s_in = f"[f{j}]"
        fc.append(f"[{cur}]{s_in}overlay=0:0:enable='between(t,{st:.3f},{en - 0.001:.3f})'[o{j}]"); cur = f"o{j}"
    fc.append(f"[{cur}]format=yuv420p[vout]")

    # ---- 소리: 접속음 + Emma + 학생 음성 + 마지막 홍보
    n = j0 + len(L)
    fc.append("sine=f=880:d=0.12,afade=out:st=0.06:d=0.06,volume=0.25[c1];sine=f=1320:d=0.16,afade=out:st=0.08:d=0.08,volume=0.25,adelay=120|120[c2];"
              "[c1][c2]amix=inputs=2:normalize=0,aresample=48000,aformat=channel_layouts=stereo[chime]")
    ms = int(INTRO * 1000)
    fc.append(f"{ca}afade=in:d=0.02,adelay={ms}|{ms},apad=whole_dur={total:.3f}[main]")
    vo = [(s["file"], INTRO + s["at"], s.get("volume", 1.0)) for s in ep["students"]] + [(C["voice"], cta_at, C.get("volume", 1.0))]
    if ep["note"].get("typing_sound"):  # 아주 작은 타이핑 소리 (시각은 파일 안에 들어 있음)
        tk = f"{lay}/typing.wav"; typing_clicks(ep["note"], sched, tk, total, INTRO); vo.append((os.path.abspath(tk), 0, 1.0))
    mix = ["[main]", "[chime]"]
    for k, (f, at, vol) in enumerate(vo):
        inputs += ["-i", os.path.join(base, f)]; d_ = int(at * 1000)
        fc.append(f"[{n + k}:a]aresample=48000,aformat=channel_layouts=stereo,volume={vol},adelay={d_}|{d_}[x{k}]"); mix.append(f"[x{k}]")
    fc.append(f"{''.join(mix)}amix=inputs={len(mix)}:duration=first:normalize=0,alimiter=limit=0.95[aout]")

    out = os.path.join(base, "output", f"{ep['name']}_{'시안_' if draft else ''}편집본_{plat}_{W}x{H}.mp4")
    nf = int(round(total * FPS))
    common = ["ffmpeg", "-v", "error", "-y", *inputs, "-filter_complex", ";".join(fc), "-map", "[vout]", "-map", "[aout]", "-frames:v", str(nf), "-r", str(FPS)]
    if draft:
        subprocess.run(common + ["-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-shortest", out], check=True)
    else:
        venc = ["-c:v", "libx264", "-preset", "slow", "-profile:v", "high", "-pix_fmt", "yuv420p", "-b:v", "8M", "-maxrate", "12M", "-bufsize", "16M", "-passlogfile", f"{lay}/pass"]
        subprocess.run(common + venc + ["-pass", "1", "-an", "-f", "null", os.devnull], check=True)
        subprocess.run(common + venc + ["-pass", "2", "-c:a", "aac", "-b:a", "320k", "-ar", "48000", "-movflags", "+faststart", out], check=True)
    print(out, "total", round(total, 2), "scene_end", round(scene_end, 2), "cta", round(cta_start, 2))
    print("조각 시작(장면 기준):", [round(x, 2) for x in starts])
    print("노트 입력:", [(round(INTRO + a, 2), ln, k) for a, ln, k in sched[::6]])


if __name__ == "__main__":
    main()
