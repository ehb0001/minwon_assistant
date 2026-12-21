"""법령 원문 읽기(pipeline/rag/laws.py·rag/law_tree.py·law_check.py에서 쓰는 부분만 옮김, 2026-12-07).
원문은 옮기지 않고 config data.laws_dir(laws_v2)를 읽는다: <dir>/*.json 현행판 조문, <dir>/tree/tree.json 법령 나무, <dir>/api/ 법제처 원자료(별표),
<dir>/versions/ 시행일별 판(law_refresh.py가 채움).

기준일(12-14 사용자 1: 초안은 그 민원 시기에 시행 중이던 법령으로): `with at_date("2024-03-15"):` 안에서는 article·units·line_paths·annexes가
그날 시행 중이던 판의 글을 준다(versions/_index.json 구간 [시행일, 종료일), 조문별 시행일이 그날보다 늦으면 앞 판 글).
판 목록이 없는 법령은 현행판 그대로. 법령 나무(tree)·목차·조 제목은 늘 현행판 구조 — 그날 없던 조는 article이 None(글 빈 조)."""
from __future__ import annotations

import glob
import json
import re
from contextlib import contextmanager
from contextvars import ContextVar
from functools import lru_cache
from pathlib import Path

from .common import cfg

NORM = lambda s: re.sub(r"\s", "", s or "")
DOT = lambda s: re.sub(r"[·ㆍ・‧]", "ㆍ", NORM(s))  # 원자료 폴더와 말뭉치의 가운뎃점이 다르다


def _dir() -> Path:
    """법령 자료 폴더(config data.laws_dir)."""
    return Path(cfg()["data"]["laws_dir"])


@lru_cache(None)
def laws() -> dict:
    """현행판 법령 전부 {빈칸 뺀 법령 이름: 법령 JSON(name·kind·시행일자·articles…)}. 한 번 읽으면 캐시."""
    out = {}
    for p in glob.glob(f"{_dir()}/*.json"):
        d = json.loads(Path(p).read_text(encoding="utf-8")); out[NORM(d["name"])] = d
    return out


@lru_cache(None)
def _index() -> dict:
    """조 찾기 색인 {(빈칸 뺀 법령 이름, 조 번호): {law, no, title, text}}."""
    return {(n, a["no"]): {"law": d["name"], "no": a["no"], "title": a["title"] or "", "text": a["text"]} for n, d in laws().items() for a in d["articles"]}


def norm_no(no) -> str:
    """조 번호 꼴 맞추기: '제26조의2'·'26 의2' → '26의2'(색인 키 꼴)."""
    return re.sub(r"\s", "", str(no)).replace("제", "").replace("조", "")


_DV: ContextVar[str | None] = ContextVar("law_date", default=None)  # 기준일 'YYYY-MM-DD'(None = 현행판). 스레드(민원)마다 따로


@contextmanager
def at_date(d: str | None):
    """이 안에서는 d('YYYY-MM-DD', 앞 10자만 봄)에 시행 중이던 판으로 읽는다. None이면 현행판. 끝나면 앞 기준일로 돌아감.
    run.py는 민원을 스레드로 함께 돌리므로 전역 변수가 아니라 ContextVar(스레드마다 따로)."""
    tok = _DV.set(d[:10] if d else None)
    try: yield
    finally: _DV.reset(tok)


def law_date() -> str | None:
    """지금 기준일('YYYY-MM-DD') 또는 None(현행판)."""
    return _DV.get()


@lru_cache(None)
def _vers() -> dict:
    """시행일별 판 목록 {빈칸 뺀 법령 이름: [{시행일, 종료일, file, 예정?}…]}(versions/_index.json, 없으면 빈 것)."""
    p = _dir() / "versions" / "_index.json"
    return json.loads(p.read_text(encoding="utf-8")) if p.exists() else {}


@lru_cache(None)
def _ver_doc(file: str) -> dict:
    """판 파일 하나 → {조 번호: 조}(versions/<이름>/<시행일>.json)."""
    d = json.loads((_dir() / "versions" / file).read_text(encoding="utf-8"))
    return {"name": d["name"], "arts": {norm_no(a["no"]): a for a in d["articles"]}}


def version(law: str, date: str | None = None) -> dict | None:
    """date(기본 = 기준일)에 시행 중이던 판 {시행일, 종료일, file, 예정?}. 기준일이 없거나 판 목록이 없거나 그날 판이 없으면 None."""
    d = date or law_date()
    if not d: return None
    for v in reversed(_vers().get(NORM(re.sub(r"[「」｢｣『』]", "", law)), [])):
        if v["시행일"] <= d and (not v["종료일"] or d < v["종료일"]): return v
    return None


def article(law: str, no: str):
    """법령 law(낫표·빈칸 있어도 됨)의 조 no. 반환: {law, no, title, text} 또는 없으면 None.
    기준일이 있으면 그날 시행 중이던 판의 글(조 제목은 그 판 것, 그 판에 없던 조면 None, 판 목록이 없는 법령은 현행판)."""
    key = (NORM(re.sub(r"[「」｢｣『』]", "", law)), norm_no(no))
    cur = _index().get(key)
    if not law_date(): return cur
    vs = _vers().get(key[0])
    if not vs: return cur
    v = version(law)
    if not v: return None  # 그날 시행 중인 판이 없음(법령이 아직 없었음)
    i = vs.index(v)
    for j in range(i, -1, -1):  # 조문별 시행일이 그날보다 늦으면 그 앞 판의 글
        a = _ver_doc(vs[j]["file"])["arts"].get(key[1])
        if a is None: return None
        if not a.get("시행일") or a["시행일"] <= law_date():
            return {"law": (cur or {}).get("law") or _ver_doc(vs[j]["file"])["name"], "no": a["no"], "title": a.get("title") or "", "text": a["text"]}
    return None


@lru_cache(None)
def tree() -> dict:
    """법령 나무(tree/tree.json): {"roots": [뿌리 마디 아이디…], "nodes": {아이디: {kind, law, no?, title, kids}}}. 한 번 읽으면 캐시."""
    return json.loads((_dir() / "tree" / "tree.json").read_text(encoding="utf-8"))


def label(n: dict) -> str:
    """목차에 보일 이름(rag/law_tree.label 그대로)."""
    if n["kind"] == "art":
        no = f"제{n['no'].replace('의', '조의') + ('' if '의' in n['no'] else '조')}({n['title']})"
        if laws().get(NORM(n["law"]), {}).get("kind") == "행정규칙": return no
        short = n["law"].replace(re.sub(r"\s*(시행령|시행규칙)$", "", n["law"]), "").strip() or "법"
        return f"{short} {no}"
    return f"{n['title']} [행정규칙]" if n["kind"] == "rule" else n["title"]


def nodes_of(aid: str) -> list[dict]:
    """조 하나 + 밑에 달린 조(행정규칙 아래 조 포함). law_check._nodes 그대로."""
    N = tree()["nodes"]; n = N[aid]; nodes = [n]
    for k in n["kids"]:
        m = N[k]
        if m["kind"] == "art": nodes.append(m)
        elif m["kind"] == "rule": nodes += [N[kk] for kk in m["kids"] if N[kk]["kind"] == "art"]
    return nodes


@lru_cache(None)
def _api_dirs() -> dict:
    """법제처 원자료 폴더 {가운뎃점 맞춘 법령 이름: 폴더 경로}."""
    return {DOT(Path(p).name): p for p in glob.glob(str(_dir() / "api" / "*"))}


def _api_doc(norm: str, date: str | None = None):
    """원자료 한 판: date가 있으면 그날 시행 중이던 판(파일 이름 = 시행일, 그날 이하 중 가장 늦은 것), 없으면 말뭉치와 같은 시행일(없으면 가장 늦은 것)."""
    p = _api_dirs().get(DOT(norm))
    if not p: return None
    fs = sorted(glob.glob(p + "/*.json"))
    if date:
        v = version(norm, date)
        want = v["file"].rsplit("/", 1)[-1][:-5] if v else None
        f = next((f for f in fs if Path(f).stem == want), None) if want else None
        if f is None:
            ok = [f for f in fs if Path(f).stem <= date.replace("-", "")]
            f = ok[-1] if ok else None
    else:
        want = laws()[norm].get("시행일자")
        f = next((f for f in fs if Path(f).stem == want), fs[-1] if fs else None)
    return json.loads(Path(f).read_text(encoding="utf-8")) if f else None


def annexes(law: str) -> dict:
    """법제처 원문의 별표: {'13': '[법령 별표 13] 본문'}(기준일이 있으면 그날 판의 별표). law_check.annexes 그대로."""
    return _annexes(law, law_date())


# 12-16 사용자 1(C043 등급판정 세부기준 별표 5): 굵은 선·겹선·섞인 선 상자 표(┏┃┣┗, ╔║ 등)를 가는 선(┌│├└)으로 바꿈.
#  별표 나누기(annex_units)와 화면(CaseViews.parseAnnex, 같은 표)이 가는 선만 표로 알아봐서, 굵은 선 표가 통째로 항목 하나가 되던 것. 글자 하나씩 바꾸므로 줄 번호는 그대로
BOX_LIGHT = str.maketrans({**{c: "┌" for c in "┏┍┎╔╒╓"}, **{c: "┐" for c in "┓┑┒╗╕╖"}, **{c: "└" for c in "┗┕┖╚╘╙"},
                           **{c: "┘" for c in "┛┙┚╝╛╜"}, **{c: "│" for c in "┃║"}, **{c: "─" for c in "━═"},
                           **{c: "├" for c in "┣┝┞┟┠┡┢╠╞╟"}, **{c: "┤" for c in "┫┥┦┧┨┩┪╣╡╢"},
                           **{c: "┬" for c in "┳┯┰┱┲┭┮╦╤╥"}, **{c: "┴" for c in "┻┷┸┹┺┵┶╩╧╨"},
                           **{c: "┼" for c in "╋┿╂╀╁╃╄╅╆╇╈╉╊┽┾╬╪╫"}})


@lru_cache(None)
def _annexes(law: str, date: str | None) -> dict:
    amax = cfg()["lines"]["annex_max"]
    doc = _api_doc(NORM(law), date); out = {}
    def find(x):
        """원자료 JSON 어디에 있든 첫 '별표단위' 값을 찾아 줌(없으면 None)."""
        if isinstance(x, dict):
            if "별표단위" in x: return x["별표단위"]
            for v in x.values():
                r = find(v)
                if r: return r
        return None
    # 별표 단위마다: 본문을 이어 붙이고 '[별표 N]' 번호를 읽어, 너무 짧은 것은 빼고 너무 긴 것은 제목만
    us = find(doc) or []
    for u in us if isinstance(us, list) else [us]:
        c = u.get("별표내용") or []
        body = "\n".join(t.rstrip() for row in c for t in (row if isinstance(row, list) else [row])).strip().translate(BOX_LIGHT)
        m = re.search(r"\[별표\s*(\d+(?:의\s*\d+)?)\]", body[:300])
        if not m or len(body) <= 50: continue
        head = f"[{law} 별표 {m.group(1)}] {u.get('별표제목문자열', '')}"
        out.setdefault(re.sub(r"\s", "", m.group(1)), f"{head}\n{body}" if len(body) <= amax else f"{head} (본문 {len(body)}자, 길어서 생략)")
    return out


_MARK = re.compile(r"^(\d+\.|[가-힣]\.|\d+\)|[가-힣]\)|[①-⑳]|\(\d+\)|※|비고|\[별표)\s?")
_BOX = re.compile(r"^[┌├└│┝┠╞]")


def annex_units(text: str, prefix: bool = True) -> dict:
    """별표 글 → {'bN': 항목 글}. 법제처 원문은 약 50자로 끊긴 줄이라 목(가.·1)·(1) 등) 하나가 여러 줄로 갈림
    → 항목 표시로 시작하는 줄부터 다음 항목 앞까지 이어 붙임(law_check.annex_units 그대로. 12-13 사용자 1, C205 별표 13 라목이 끊겨 놓침).
    항목 시작 = 표시로 시작하고, 이어지는 줄보다 더 들여 썼거나 앞 줄이 . : ) 」로 끝남.
    상자 표(┌…└)는 행·칸으로 나눠 칸마다 항목을 만듦(12-13, _table_units): 표 칸 항목은 bN-c(c = 몇째 칸), 표 밖 글은 bN.
    N = 그 항목 첫 줄이 빈 줄 뺀 몇째 줄인지(화면 CaseViews.AnnexBody와 lawflow DB annexes 표가 이 번호로 별표 안 자리를 찾음).
    prefix=False면 표 칸 항목 앞의 [칸 머리 · 행 이름]을 붙이지 않음(글자 손실 점검용)."""
    # 이어지는 줄(항목 표시 없는 줄)에 가장 흔한 들여쓰기를 기준으로 잡음
    bl = [y.rstrip() for y in text.splitlines() if y.strip()]
    ind = lambda y: len(y) - len(y.lstrip())
    cont = {}
    for y in bl[1:]:
        if not _MARK.match(y.strip()) and not _BOX.match(y.strip()): cont[ind(y)] = cont.get(ind(y), 0) + 1
    base = max(cont, key=cont.get) if cont else 0  # 이어지는 줄의 들여쓰기(가장 흔한 것)
    # 줄마다: 상자 표(┌로 시작하는 연달은 표 줄)는 행·칸으로 묶어 칸 항목으로, 항목 시작이면 새 항목, 아니면 앞 항목에 이어 붙임
    units, prev, i = [], "", 0
    while i < len(bl):
        y = bl[i]; s = y.strip()
        if _BOX.match(s):
            j = i
            while j < len(bl) and _BOX.match(bl[j].strip()): j += 1
            block = [(k + 1, bl[k].strip()) for k in range(i, j)]
            if s.startswith("┌"): units += [[key, t, True] for key, t in _table_units(block, prefix)]
            else: units += [[f"b{n}", t, True] for n, t in block]  # ┌ 없이 시작한 표 줄(드묾)은 전처럼 한 줄씩
            prev, i = block[-1][1], j
            continue
        if not units or units[-1][2] or (_MARK.match(s) and (ind(y) > base or re.search(r"[.:)」]$", prev))): units.append([f"b{i + 1}", s, False])
        else: units[-1][1] += (" " if re.search(r"[,.)」]$", units[-1][1]) else "") + s  # 글자 수로 끊긴 줄이라 붙여 이음
        prev, i = s, i + 1
    return {k: s for k, s, _ in units}


# ── 상자 표(12-13 사용자 1: 표 꼴 별표가 한 줄씩 모델에 들어가 칸 글이 문장 중간에서 끊기고 옆 칸이 섞이던 것) ──
# 화면 CaseViews.parseAnnex와 같은 규칙으로 행·칸을 나눈다(칸 수 = 테두리의 ┬·┼ 수 + 1, 칸보다 │가 많은 줄은 넘치는 것을 마지막 칸으로,
# 칸 수가 바뀌거나 ├ 줄이 오면 새 행). 그래야 표지 bN-c(N = 항목 첫 줄 번호, c = 몇째 칸)로 화면이 같은 칸을 찾는다.
_CELL_MARK = re.compile(r"^(\d+\.|[가-힣]\.|\d+\)|[가-힣]\)|[①-⑳]|\(\d+\))\s?")  # 화면 MARK와 같음
_CELL_BOX = re.compile(r"^[┌├└│]")


def _table_rows(block: list[tuple[int, str]]) -> list[list[list[tuple[int, str]]]]:
    """[(줄 번호, 줄)] → 행 → 칸 → [(줄 번호, 칸 글)]."""
    cols = lambda b: len(re.findall(r"[┬┼]", b)) + 1
    rows, cur, row = [], 0, None
    for n, s in block:
        if re.match(r"^[┌├└┝┠╞]", s):
            if not s.startswith("└"): cur = cols(s)
            row = None
            rest = s[re.match(r"^[┌├└┝┠╞][─━┬┼┐┤┘┴┯┿┓┫┛┷╋]*", s).end():].strip()
            if rest: rows.append([[(n, rest)]])  # 테두리 뒤에 글이 붙은 줄(원문 줄바꿈 빠짐): 글을 한 칸 항목으로 살림
            continue
        if not s.startswith("│") or not cur: continue
        body = re.sub(r"│$", "", s[1:])
        allp = body.split("│")
        parts = allp[:cur - 1] + ["│".join(allp[cur - 1:])] if len(allp) > cur else allp
        if row is None or len(row) != len(parts): row = [[] for _ in parts]; rows.append(row)
        for k, p in enumerate(parts): row[k].append((n, p.strip()))
    return rows


def _gap(prev: str) -> str:
    return " " if re.search(r"[,.)」]$", prev) else ""  # 화면 gap과 같음: 글자 수로 끊긴 줄이라 붙여 잇고 문장부호 뒤만 띄움


def _small_table(lines: list[tuple[int, str]]) -> str:
    """칸 안의 작은 표 줄 → '[표: 칸 | 칸 / 칸 | 칸]' 한 줄 글."""
    rs = _table_rows(lines)
    rt = [" | ".join(c for c in ("".join(t for _, t in cell) for cell in r) if c) for r in rs]
    return "[표: " + " / ".join(x for x in rt if x) + "]" if any(rt) else ""


def _cell_items(cell: list[tuple[int, str]]) -> list[list]:
    """칸 하나 → [[첫 줄 번호, 항목 글]]. 화면 isStart와 같이 항목 표시로 시작하고 앞 줄이 . : ) 」로 끝났거나 표 줄이면 새 항목.
    칸 안의 작은 표 줄은 모아 '[표: …]'로 바로 앞 항목에 붙임."""
    items, prev, k = [], None, 0
    while k < len(cell):
        n, s = cell[k]
        if not s: k += 1; continue
        if _CELL_BOX.match(s):
            m = k
            while m < len(cell) and (not cell[m][1] or _CELL_BOX.match(cell[m][1])): m += 1
            tb = _small_table([x for x in cell[k:m] if x[1]])
            if tb:
                if items: items[-1][1] += " " + tb
                else: items.append([n, tb])
            prev, k = cell[m - 1][1], m
            continue
        if not items or (_CELL_MARK.match(s) and (prev is None or re.search(r"[.:)」]$", prev) or _CELL_BOX.match(prev))): items.append([n, s])
        else: items[-1][1] += _gap(items[-1][1]) + s
        prev, k = s, k + 1
    return items


def _table_units(block: list[tuple[int, str]], prefix: bool = True) -> list[tuple[str, str]]:
    """표 하나(┌…└, 이어진 표 여럿도) → [(표지, 항목 글)]. 표지 = bN-c(N = 항목 첫 줄 번호, c = 1부터 센 칸 차례).
    모델이 어느 행·업종의 규정인지 알게 칸 항목 앞에 [칸 머리 · 행 이름]을 붙인다(칸이 셋 이상인 표는 첫 행을 칸 머리로 봄)."""
    tables, out = [], []
    for n, s in block:  # ┌마다 표 하나(칸 머리는 표마다 따로)
        if s.startswith("┌") or not tables: tables.append([])
        tables[-1].append((n, s))
    for tb in tables:
        rows = _table_rows(tb)
        ncol = max((len(r) for r in rows), default=0)
        head = ["".join(t for _, t in c) for c in rows[0]] if rows and ncol >= 3 else []
        for ri, r in enumerate(rows):
            is_head = ncol >= 3 and ri == 0
            label = "".join(t for _, t in r[0]) if len(r) >= 2 else ""
            for ci, cell in enumerate(r):
                if ci == 0 and len(r) >= 2 and not is_head and prefix: continue  # 행 이름은 옆 칸 항목 앞에 붙임
                for n, t in _cell_items(cell):
                    pre = []
                    if prefix and not is_head and ci > 0:
                        if len(r) == ncol and ci < len(head) and head[ci]: pre.append(head[ci])
                        if label: pre.append(label)
                    out.append((f"b{n}-{ci + 1}", (f"[{' · '.join(pre)}] " if pre else "") + t))  # 표 칸은 늘 -c(화면이 칸을 추정 없이 찾음)
    return out


_HANG = "①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳"


def art_no(no: str) -> str:
    """조 번호 '26' · '26의2' → '제26조' · '제26조의2'."""
    m = re.match(r"(\d+)(?:의(\d+))?$", str(no))
    return f"제{m.group(1)}조" + (f"의{m.group(2)}" if m.group(2) else "") if m else str(no)


# 줄 머리 표지 → (단계, 표지 글 조각, 법 자리 이름). 단계가 클수록 아래(항 > 호 > 목 > 세목 1) > 가) > (1) > (가))
_RANKS = (
    (0, re.compile(r"[①-⑳]"), lambda m: (str(_HANG.index(m.group(0)) + 1), f"제{_HANG.index(m.group(0)) + 1}항")),
    (0, re.compile(r"<(\d+)>"), lambda m: (m.group(1), f"제{m.group(1)}항")),  # 항이 ⑳을 넘으면 <21> 꼴(직제 시행규칙)
    (3, re.compile(r"(\d+)\)"), lambda m: (m.group(1), f"{m.group(1)})")),
    (1, re.compile(r"(\d+)(?:의(\d+))?\."), lambda m: (m.group(1) + (f"의{m.group(2)}" if m.group(2) else ""), f"제{m.group(1)}호" + (f"의{m.group(2)}" if m.group(2) else ""))),
    (4, re.compile(r"([가-힣])\)"), lambda m: (m.group(1), f"{m.group(1)})")),
    (2, re.compile(r"([가-힣])(?:의(\d+))?\."), lambda m: (m.group(1) + (f"의{m.group(2)}" if m.group(2) else ""), f"{m.group(1)}목" + (f"의{m.group(2)}" if m.group(2) else ""))),
    (5, re.compile(r"\((\d+)\)"), lambda m: (m.group(1), f"({m.group(1)})")),
    (6, re.compile(r"\(([가-힣])\)"), lambda m: (m.group(1), f"({m.group(1)})")),
)
_TITLE = re.compile(r"제\d+조(?:의\d+)?\s*(?:\([^)]*\))?\s*(?:[<\[][^>\]]*[>\]]\s*)*")


def units(law: str, no: str) -> tuple:
    """_units를 기준일과 함께 부름(캐시가 판마다 따로)."""
    return _units(law, no, law_date())


@lru_cache(4096)
def _units(law: str, no: str, date: str | None) -> tuple:
    """조문을 위에서 아래로 훑어 줄마다 계층 자리를 매긴다(12-13 사용자 1 B안: 글자 말고 차례로, 같은 글 줄이 둘이어도 제 자리).
    반환: 줄마다 {i: 빈 줄 뺀 몇째 줄(0 = 첫 줄), text, seg: 표지 꼬리('4.1.가', 첫 줄 본문은 '0'), parent: 윗 줄 seg|None,
    pos: 법 자리 '제26조제4항제1호가목'}. 첫 줄이 조 제목뿐이면 넣지 않고, 제목 뒤에 본문 글이 있으면 seg '0'(조 머리 글).
    표지 없는 줄(표·그림)은 앞 줄 자리에 딸려 seg·pos 끝에 '·2', '·3'. 조가 없으면 빈 튜플."""
    t = article(law, no)
    lines = [x.strip() for x in (t["text"] if t else "").splitlines() if x.strip()]
    out, stack, used = [], [], {}  # stack = [(단계, 표지 조각, 법 자리 조각)]
    def add(i, x, segs, poss):
        seg = ".".join(segs) or "0"; pos = art_no(no) + "".join(poss)
        used[seg] = used.get(seg, 0) + 1
        if used[seg] > 1: seg, pos = f"{seg}·{used[seg]}", f"{pos}·{used[seg]}"
        parent = ".".join(segs[:-1]) or ("0" if segs and out and out[0]["seg"] == "0" else None) if segs else None
        out.append({"i": i, "text": x, "seg": seg, "parent": parent, "pos": pos})
    for i, x in enumerate(lines):
        if i == 0 and len(lines) > 1:
            # 첫 줄: '제N조(제목)'뿐이면 건너뛰고, 뒤에 글이 있으면 조 머리 글(seg '0')
            if _TITLE.sub("", x, count=1).strip(): add(0, x, [], [])
            continue
        hit = next(((r, f(m)) for r, rx, f in _RANKS if (m := rx.match(x))), None)
        if hit:
            # 같거나 아래 단계 표지는 걷어 내고 이 표지를 얹음
            r, (seg, pos) = hit
            while stack and stack[-1][0] >= r: stack.pop()
            stack.append((r, seg, pos))
        add(i, x, [s for _, s, _ in stack], [p for _, _, p in stack])
    return tuple(out)


def line_paths(law: str, no: str) -> dict:
    """_line_paths를 기준일과 함께 부름(캐시가 판마다 따로)."""
    return _line_paths(law, no, law_date())


@lru_cache(4096)
def _line_paths(law: str, no: str, date: str | None) -> dict:
    """조문 줄 글 → 법에 적힌 자리 '제26조제4항제1호가목'(units에서 만듦). 글이 같은 줄이 둘이면 앞의 것 —
    글로 찾는 옛 길(자리 칸 pos가 없는 옛 결과)에서만 쓰고, 새 결과는 units의 pos를 그대로 씀. 조 제목 줄은 '제N조'."""
    t = article(law, no)
    first = next((x.strip() for x in (t["text"] if t else "").splitlines() if x.strip()), None)
    out = {}
    for u in units(law, no): out.setdefault(u["text"], u["pos"])
    if first: out.setdefault(first, art_no(no))
    return out


def annex_refs(text: str) -> list[str]:
    """조 본문이 가리키는 같은 법령 별표 번호. law_check._annex_refs 그대로."""
    out = []
    for m in re.finditer(r"별표\s*(\d+(?:의\s*\d+)?)", text):
        # 앞 40자에 「다른 법」이나 '영·법'이 붙어 있으면 다른 법령 별표라 뺌
        pre = text[max(0, m.start() - 40):m.start()]
        if "」" in pre or re.search(r"(?<![가-힣])(영|법)\s*$", pre): continue
        k = re.sub(r"\s", "", m.group(1))
        if k not in out: out.append(k)
    return out
