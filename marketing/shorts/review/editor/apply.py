#!/usr/bin/env python3
"""검수·편집 화면에서 저장한 값을 편집 설정(json)에 넣기 (12/1).

사용: python3 apply.py 저장값.json [--dry]
  저장값.json = 아티팩트 db 의 edits/<편 이름> 문서 그대로
  {"patches": [{"file": "marketing/shorts/.../ep04-shut-up.json", "path": ["subs", 0, "ko", 0], "from": "옛 값", "value": "새 값"}, ...],
   "siblings": ["같은 편의 다른 판 json 경로", ...]}
- 각 값은 그 파일에 넣는다. 같은 편의 다른 판(인스타용·유튜브용)에 같은 자리 값이 '옛 값'과 같으면 거기도 같이 바꾼다.
- 렌더링은 하지 않는다 (대표 승인 뒤에만).
"""
import json, os, sys

REPO = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "..", ".."))
MISSING = object()


def get(o, path):
    for k in path:
        try:
            o = o[k]
        except (KeyError, IndexError, TypeError):
            return MISSING
    return o


def put(o, path, v):
    for k in path[:-1]:
        if isinstance(o, dict) and k not in o:
            o[k] = {}
        o = o[k]
    if v is None and isinstance(o, dict):
        o.pop(path[-1], None)
    else:
        o[path[-1]] = v


def main():
    doc = json.load(open(sys.argv[1], encoding="utf-8")); dry = "--dry" in sys.argv
    files = {}

    def js(p):
        if p not in files:
            raw = open(os.path.join(REPO, p), encoding="utf-8").read()
            files[p] = [json.loads(raw), raw.endswith("\n"), False]
        return files[p][0]
    sib = doc.get("siblings", [])
    for pt in doc["patches"]:
        targets = [pt["file"]] + [s for s in sib if s != pt["file"]]
        for f in targets:
            cur = get(js(f), pt["path"])
            if f != pt["file"]:  # 다른 판: 같은 자리가 옛 값과 같을 때만
                if cur is MISSING or cur != pt.get("from"):
                    continue
            if cur == pt["value"]:
                continue
            print(f"{os.path.basename(f)} {'.'.join(map(str, pt['path']))}: {json.dumps(None if cur is MISSING else cur, ensure_ascii=False)} → {json.dumps(pt['value'], ensure_ascii=False)}")
            put(js(f), pt["path"], pt["value"]); files[f][2] = True
    for p, (o, nl, changed) in files.items():
        if changed and not dry:
            open(os.path.join(REPO, p), "w", encoding="utf-8").write(json.dumps(o, ensure_ascii=False, indent=2) + ("\n" if nl else ""))


if __name__ == "__main__":
    main()
