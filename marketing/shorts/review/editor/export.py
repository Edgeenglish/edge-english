#!/usr/bin/env python3
"""쇼츠 검수·편집 화면(아티팩트)에 올릴 자료 만들기 (12/1).

사용:
  python3 export.py                      # 기본: 지금 작업 중인 편 (ShutUp, HowHaveYouBeen)
  python3 export.py 편설정.json [편설정2.json ...]

결과: review/editor/build/ (git 에 안 올림)
  index.html · data.json(편 설정 원본 + 장면 목록) · bg/*.jpg(글자 없는 배경) · cap/*.jpg(프로필 캡처)
  · fonts/*.woff2(Pretendard) · overlays/*.png(인스타·유튜브 UI, 검수용)
글자(제목·자막·선택지·홍보 문구)는 화면에서 편 설정값으로 직접 그린다 → 고치면 바로 보임.
같은 'name' 의 편 설정(예: ShutUp 인스타용·유튜브용)은 한 편으로 묶는다.
"""
import importlib.util, json, os, shutil, subprocess, sys, tarfile, tempfile
from PIL import Image, ImageDraw, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
SHORTS = os.path.abspath(os.path.join(HERE, "..", ".."))
REPO = os.path.abspath(os.path.join(SHORTS, "..", ".."))
OUT = os.path.join(HERE, "build")
W, H = 1080, 1920
BW, BH = 720, 1280  # 배경 그림 크기 (화면에서 1080x1920 으로 늘려 그림)
DEFAULT = ["situation-series/episodes/ep04-shut-up.json", "situation-series/episodes/ep04-shut-up-youtube.json",
           "mini-lesson/episodes/how-have-you-been.json", "mini-lesson/episodes/how-was-your-day.json", "mini-lesson/episodes/realtime-correction.json"]
WEIGHTS = ["Black", "ExtraBold", "Bold", "SemiBold", "Medium"]


def load(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m); return m


B = load("b", os.path.join(SHORTS, "situation-series", "build.py"))
B.FONT_DIR = B.ensure_fonts()
M = load("m", os.path.join(SHORTS, "mini-lesson", "build_lesson.py"))


def grab(src, t, vf=None):
    tmp = tempfile.mktemp(suffix=".png")
    cmd = ["ffmpeg", "-v", "error", "-y", "-ss", f"{max(t, 0):.3f}", "-i", src, "-frames:v", "1"]
    subprocess.run(cmd + (["-vf", vf] if vf else []) + [tmp], check=True)
    im = Image.open(tmp).convert("RGB"); os.remove(tmp); return im


def save_bg(im, key):
    p = f"bg/{key}.jpg"
    im.convert("RGB").resize((BW, BH), Image.LANCZOS).save(os.path.join(OUT, p), quality=86)
    return p


def save_cap(base_dir, prof, key):
    raw = Image.open(os.path.join(base_dir, prof["capture"])).convert("RGB")
    for r in prof.get("hide", []):
        ImageDraw.Draw(raw).rectangle(r, fill=(255, 255, 255))
    x0, y0, x1, y1 = prof["crop"]; cap = raw.crop((x0, y0, x1, y1))
    p = f"cap/{key}.jpg"; cap.save(os.path.join(OUT, p), quality=90)
    return {"img": p, "w": cap.width, "h": cap.height, "crop": prof["crop"], "link": prof["link"]}


def rel(p):
    return os.path.relpath(p, REPO)


def situation(files, key):
    """상황극 시리즈 (outro.style = learn). files[0] 이 기본 편 설정, 나머지는 같은 편의 다른 판(유튜브용 등)"""
    ep = files[0]["json"]; base = os.path.join(os.path.dirname(files[0]["abs"]), "..")
    if ep.get("outro", {}).get("style") != "learn":
        raise SystemExit(f"{files[0]['path']}: 학습 화면 style 'learn' 만 편집 화면에 넣을 수 있어요")
    if ep.get("retime"):
        print("주의: retime(느리게 구간)이 있는 편은 배경 장면 시각이 조금 어긋날 수 있어요")
    src = os.path.join(base, ep["source"]); band = ep.get("title_band") or 0
    vf = f"scale={W}:{H}:flags=lanczos" + (f",pad={W}:{H + band}:0:{band}:black,crop={W}:{H}:0:0" if band else "")
    scenes = []
    marks = [("sub", i, s) for i, s in enumerate(ep["subs"])] + [("badge", i, b) for i, b in enumerate(ep.get("badges", []))]
    marks.sort(key=lambda x: x[2]["start"])
    nsub = nbad = 0
    for kind, i, x in marks:
        t = (x["start"] + x["end"]) / 2
        els = [{"kind": "st_title", "f": 0}]
        els += [{"kind": "st_sub", "f": 0, "i": j} for j, s in enumerate(ep["subs"]) if s["start"] <= t < s["end"]]
        els += [{"kind": "st_badge", "f": 0, "i": j} for j, b in enumerate(ep.get("badges", [])) if b["start"] <= t < b["end"]]
        if kind == "sub":
            nsub += 1; label = ("제목 · " if nsub == 1 else "") + f"대화 자막 {nsub}"
        else:
            nbad += 1; label = f"코믹 자막 {nbad}"
        im = grab(src, t, vf)
        z = ep.get("zoom")
        if z and t > z["start"]:  # 부드러운 확대 (build.py 와 같은 계산, 그 순간 값)
            import math
            p = min(max((t - z["start"]) / (z["end"] - z["start"]), 0), 1)
            zz = 1 + (z["scale"] - 1) * (0.5 - 0.5 * math.cos(math.pi * p)); fx, fy = z["focus"]
            big = im.resize((int(W * zz / 2) * 2, int(H * zz / 2) * 2), Image.LANCZOS)
            ox, oy = fx * (big.width / W - 1), fy * (big.height / H - 1)
            im = big.crop((int(ox), int(oy), int(ox) + W, int(oy) + H))
        scenes.append({"label": label, "t": round(t, 2), "bg": save_bg(im, f"{key}-{len(scenes)}"), "els": els})
    # 학습 화면: 마지막 장면을 흐리게(블러 40, 밝기 0.65)
    last = grab(src, ep["scene_end"] - 0.1, f"scale={W}:{H}").filter(ImageFilter.GaussianBlur(40))
    last = Image.eval(last, lambda px: int(px * 0.65))
    lbg = save_bg(last, f"{key}-learn")
    names = {"intro": "학습 화면 · 도입", "end": "학습 화면 · 마무리"}
    for j, st in enumerate(ep["outro"]["steps"]):
        label = names.get(st["type"]) or f"학습 화면 · 표현 {st.get('n', j)}"
        els = [{"kind": "st_learn", "f": 0, "i": j}]
        if ep.get("top_promo"):
            els.insert(0, {"kind": "st_promo", "f": 0})
        scenes.append({"label": label, "bg": lbg, "els": els})
    for k, f in enumerate(files):  # 마지막 링크 화면 (판마다 다름)
        lc = f["json"]["outro"].get("link_card")
        if lc:
            cap = save_cap(base, lc["profile"], f"{key}-{k}")
            scenes.append({"label": f"마지막 홍보 ({lc.get('label', '')}용)", "bg": None,
                           "els": [{"kind": "st_link", "f": k, "cap": cap}]})
    return scenes


def lesson(files, key):
    """미니 수업 (Emma)"""
    ep = files[0]["json"]; base = os.path.join(os.path.dirname(files[0]["abs"]), "..")
    M.BAND = ep.get("band", 300)
    src = os.path.join(base, ep["source"])
    VZ, VX, VY = ep["video"]["zoom"], ep["video"]["x0"], ep["video"]["y0"]
    SW, SH = int(W * VZ / 2) * 2, int(H * VZ / 2) * 2
    CROP_H = min(H - M.BAND, SH - (M.BAND - VY)); FILL = H - M.BAND - CROP_H
    ui = M.ui_layer(dict(ep, title=[])); icons = M.icons_layer(ep)

    def frame(t, with_icons):
        im = grab(src, t, f"scale={SW}:{SH}:flags=lanczos").crop((-VX, M.BAND - VY, -VX + W, M.BAND - VY + CROP_H))
        out = Image.new("RGBA", (W, H), (0, 0, 0, 255)); out.paste(im, (0, M.BAND))
        if FILL > 0:
            row = im.crop((0, CROP_H - 1, W, CROP_H)).resize((W, FILL)); out.paste(row, (0, M.BAND + CROP_H))
        out.alpha_composite(ui)
        if with_icons:
            out.alpha_composite(icons)
        return out
    scenes = []; n = {"teacher": 0}
    for i, ln in enumerate(ep["lines"]):
        t = (ln["start"] + ln["end"]) / 2
        if ln["type"] == "teacher":
            n["teacher"] += 1; label = ("제목 · " if i == 0 else "") + f"강사 자막 {n['teacher']}"
        else:
            label = {"answer": "내 대답", "choices": "답변 선택지"}[ln["type"]]
        kind = {"teacher": "ml_teacher", "answer": "ml_answer", "choices": "ml_choices"}[ln["type"]]
        scenes.append({"label": label, "t": round(t, 2), "bg": save_bg(frame(t, ln["type"] != "choices"), f"{key}-{i}"),
                       "els": [{"kind": "ml_title", "f": 0}, {"kind": kind, "f": 0, "i": i}]})
    els = [{"kind": "ml_review", "f": 0}] + ([{"kind": "ml_promo", "f": 0}] if ep.get("promo") else [])
    scenes.append({"label": "복습 화면", "bg": None, "els": els})
    for k, f in enumerate(files):
        for plat, prof in f["json"]["cta"]["profiles"].items():
            cap = save_cap(base, prof, f"{key}-{k}-{len(scenes)}")
            scenes.append({"label": f"마지막 홍보 ({plat}용)", "bg": None, "els": [{"kind": "ml_cta", "f": k, "plat": plat, "cap": cap}]})
    return scenes


def correction(files, key):
    """미니 수업 '실시간 교정'(Emma 3편~): 가로 Emma 영상 여러 개 + Google Docs 클래스노트"""
    ep = files[0]["json"]; base = os.path.join(os.path.dirname(files[0]["abs"]), "..")
    C = load("c", os.path.join(SHORTS, "mini-lesson", "build_correction.py")); C.M.BAND = M.BAND = ep.get("band", 560)
    starts, _ = C.piece_times(ep); V = ep["video"]; note = ep["note"]; sched = C.typing_schedule(note)
    ui = M.ui_layer(dict(ep, title=[])); panel = C.draw_note(note, [0] * len(note["lines"]), caret=False, panel_only=True)
    panel.alpha_composite(C.bottom_area(ep))

    def frame(t):
        k = max(i for i, s in enumerate(starts) if s <= t); pc = ep["pieces"][k]; src = os.path.join(base, ep["sources"][pc["src"]]["file"])
        sw, sh = map(int, C.probe(src, "stream=width,height").split(",")); cw = int(round(sh * V["aspect"] / 2)) * 2
        im = grab(src, pc["start"] + t - starts[k], f"crop={cw}:{sh}:{(sw - cw) // 2}:0,scale={W}:{V['height']}:flags=lanczos")
        out = Image.new("RGBA", (W, H), (0, 0, 0, 255)); out.paste(im, (0, V["top"])); out.alpha_composite(panel); out.alpha_composite(ui)
        return out
    scenes = []; nt = 0
    for i, ln in enumerate(ep["lines"]):
        t = (ln["start"] + ln["end"]) / 2
        if ln["type"] == "teacher":
            nt += 1; label = ("제목 · " if i == 0 else "") + f"강사 자막 {nt}"
        else:
            label = ln.get("label") or "내 대답"
        n = C.note_state(note, sched, t)[0]
        hl = 1 if note.get("highlight") and t >= note["highlight"]["end"] else 0  # 형광펜·한국어 뜻(2편~)이 칠해진 뒤 장면
        els = [{"kind": "ml_title", "f": 0}, {"kind": "ml_" + ln["type"], "f": 0, "i": i}, {"kind": "ml_note", "f": 0, "n": n, "hl": hl}]
        scenes.append({"label": label + (" · 노트 입력 중" if 0 < sum(n) < sum(len(x) for x in C.note_chars(note)) else ""), "t": round(t, 2),
                       "bg": save_bg(frame(t), f"{key}-{i}"), "els": els})
    for k, f in enumerate(files):
        for plat, prof in f["json"]["cta"]["profiles"].items():
            cap = save_cap(base, prof, f"{key}-{k}-{len(scenes)}")
            els = [{"kind": "ml_cta", "f": k, "plat": plat, "cap": cap}] + ([{"kind": "ml_promo", "f": k}] if f["json"].get("promo") else [])
            scenes.append({"label": f"마지막 홍보 ({plat}용)", "bg": None, "els": els})
    if ep.get("thumb"):  # 썸네일(표지): 글자 없는 바탕 + 제목·문제·작은 안내 (build_thumb_correction.py 와 같은 배치)
        TB = load("tb", os.path.join(SHORTS, "mini-lesson", "build_thumb_correction.py"))
        scenes.append({"label": "썸네일", "bg": save_bg(TB.base_img(ep), f"{key}-thumb"),
                       "els": [{"kind": "th_title", "f": 0}, {"kind": "th_q", "f": 0}, {"kind": "th_hint", "f": 0}]})
    return scenes


def fonts():
    os.makedirs(os.path.join(OUT, "fonts"), exist_ok=True)
    if all(os.path.exists(os.path.join(OUT, "fonts", f"Pretendard-{w}.woff2")) for w in WEIGHTS):
        return
    tmp = tempfile.mkdtemp()
    subprocess.run(["npm", "pack", "pretendard@1.3.9"], cwd=tmp, check=True, capture_output=True)
    with tarfile.open(os.path.join(tmp, "pretendard-1.3.9.tgz")) as t:
        t.extractall(tmp, filter="data")
    for w in WEIGHTS:
        shutil.copy(os.path.join(tmp, "package", "dist", "web", "static", "woff2", f"Pretendard-{w}.woff2"), os.path.join(OUT, "fonts"))
    shutil.rmtree(tmp)


def doc_fonts():
    """클래스노트(Google Docs) 글꼴: Arial 과 폭이 같은 Liberation Sans"""
    for w in ["Regular", "Bold"]:
        shutil.copy(f"/usr/share/fonts/truetype/liberation/LiberationSans-{w}.ttf", os.path.join(OUT, "fonts"))


def main():
    paths = sys.argv[1:] or DEFAULT
    for d in ["bg", "cap", "overlays"]:
        shutil.rmtree(os.path.join(OUT, d), ignore_errors=True); os.makedirs(os.path.join(OUT, d))
    fonts(); doc_fonts()
    for n in ["instagram-reels-ui.png", "youtube-shorts-ui.png"]:
        shutil.copy(os.path.join(SHORTS, "review", "overlays", n), os.path.join(OUT, "overlays", n))
    groups = {}
    for p in paths:
        ab = os.path.abspath(os.path.join(SHORTS, p) if not os.path.isabs(p) and not os.path.exists(p) else p)
        js = json.load(open(ab, encoding="utf-8"))
        tpl = "correction" if "pieces" in js else "lesson" if "lines" in js else "situation"
        label = (js.get("outro", {}).get("link_card") or {}).get("label") or "/".join((js.get("cta") or {}).get("profiles", {}).keys())
        groups.setdefault(js.get("name") or js.get("id"), {"tpl": tpl, "files": []})["files"].append(
            {"path": rel(ab), "abs": ab, "label": label, "json": js})
    eps = []
    for k, (name, g) in enumerate(groups.items()):
        key = f"e{k}"
        scenes = {"lesson": lesson, "correction": correction, "situation": situation}[g["tpl"]](g["files"], key)
        eps.append({"id": name, "name": name, "tpl": g["tpl"], "scenes": scenes,
                    "files": [{"path": f["path"], "label": f["label"], "json": f["json"]} for f in g["files"]]})
        print(name, g["tpl"], len(scenes), "장면")
    json.dump({"episodes": eps}, open(os.path.join(OUT, "data.json"), "w", encoding="utf-8"), ensure_ascii=False)
    shutil.copy(os.path.join(HERE, "index.html"), os.path.join(OUT, "index.html"))
    print(OUT)


if __name__ == "__main__":
    main()
