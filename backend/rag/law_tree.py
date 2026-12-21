"""법령 나무(법 조문 파이프라인 0단계, CONSTRAINTS 52장). 모델 호출 없음.

뿌리(법령 계열) → 장 → 절 → 법률 조 → 위임받은 시행령·시행규칙 조.
  python -m rag.law_tree fetch          # 법제처 위임조문 3단비교 받기 → data/laws_v2/thd/
  python -m rag.law_tree build          # 나무 만들기·바닥 확인 → data/laws_v2/tree/tree.json
  python -m rag.law_tree show <id> [깊이] # 가지 하나 보기
쓰는 쪽: load() → {"nodes": {id: 마디}, "roots": [id], "stats": {...}}, children(id), node(id).
마디: {"id", "kind": root|ch|sec|art|rule, "law", "title", "kids": [id]}
  고시 등 행정규칙(rule)만: "parents": [법 조 id], 제1조가 근거로 든 법 조 밑에 통째로 달린다(못 찾으면 root)
  조(art)만: "no"('11의2' 꼴, laws.norm_no), "parents": [id], "how": 3단|법 인용|영 인용|남는 조|장절|머리 없음
  뿌리만: "desc"(제1조 목적 글, 없으면 "")
조 글은 담지 않는다: laws.article(law, no)로 읽는다.
"""
from __future__ import annotations

import glob
import hashlib
import json
import os
import re
import sys
import urllib.parse
import urllib.request
from collections import Counter
from functools import lru_cache
from pathlib import Path

from rag import laws as L

DATA = Path(L.LAWDIR)
THD = DATA / "thd"
OUT = DATA / "tree" / "tree.json"  # LAW_DIR/*.json은 laws.py가 법령으로 읽으므로 하위 폴더에
NORM = L.NORM
DOT = lambda s: re.sub(r"[·ㆍ・‧]", "ㆍ", NORM(s))  # 원자료 폴더와 말뭉치의 가운뎃점이 다르다(소ㆍ돼지 / 소·돼지)
SUBS = ("시행령", "시행규칙")
DELETED = re.compile(r"^제\d+조(의\d+)?\s*(삭제\s*(<[^>]*>\s*)*)?$")  # '삭제' 표기 없이 '제46조'뿐인 빈 조도 삭제로 본다(52장 덧붙임)
CITE_LAW = re.compile(r"(?<![가-힣])법\s*제(\d+)조(의\d+)?")
CITE_DEC = re.compile(r"(?<![가-힣])영\s*제(\d+)조(의\d+)?")
CHAIN = r"제\d+조(?:의\d+)?(?:\s*(?:ㆍ|·|,|및|또는)\s*제\d+조(?:의\d+)?)*"  # '제15조ㆍ제107조 또는 제138조'


def _upcites(text: str, root_name: str, word: str = "법") -> tuple[set, str]:
    """'법 제n조'와 「뿌리 이름」(이하 "법"…) 제n조, 이어 쓴 번호까지 → ({조}, 그 인용을 지운 글)."""
    t = re.sub(r"「" + re.escape(root_name) + r"」\s*(\([^)]*\))?\s*(?=제\d+조)", word + " ", text)
    out = set()
    for m in re.finditer(r"(?<![가-힣])" + word + r"\s*(" + CHAIN + ")", t):
        out |= {_no(a, b or 0) for a, b in re.findall(r"제(\d+)조(?:의(\d+))?", m.group(1))}
    return out, re.sub(r"(?<![가-힣])" + word + r"\s*" + CHAIN, "", t)
HEAD = re.compile(r"^제\s*(\d+)\s*(편|장|절|관)(?:의\s*(\d+))?\s*(.*)$")


def _list(x) -> list:
    return x if isinstance(x, list) else ([x] if x else [])


def _key(no: str) -> tuple:
    m = re.match(r"(\d+)(?:의(\d+))?", no or "")
    return (int(m.group(1)), int(m.group(2) or 0)) if m else (10**6, 0)


def _no(num, branch) -> str:
    n, b = int(num), int(branch or 0)
    return f"{n}의{b}" if b else str(n)


# ---------- 재료 ----------
def families() -> dict:
    """뿌리 NORM 이름 → [뿌리, 시행령, 시행규칙 …](말뭉치에 있는 것만). 이름 앞부분이 같은 법령에 붙는다."""
    have = L.laws(); fam = {}
    for n in sorted(have):
        base = next((n[: -len(s)] for s in SUBS if n.endswith(s) and n[: -len(s)] in have), None)
        fam.setdefault(base or n, []).append(n)
    order = lambda r: (lambda x: (x != r, not x.endswith("시행령"), x))
    return {r: sorted(m, key=order(r)) for r, m in fam.items()}


@lru_cache(None)
def _api_dirs() -> dict:
    return {DOT(Path(p).name): p for p in glob.glob(str(DATA / "api" / "*"))}


def _api_doc(norm: str) -> dict | None:
    """말뭉치와 같은 시행일의 원자료(없으면 가장 늦은 것)."""
    p = _api_dirs().get(DOT(norm))
    if not p: return None
    fs = sorted(glob.glob(p + "/*.json")); want = L.laws()[norm].get("시행일자")
    f = next((f for f in fs if Path(f).stem == want), fs[-1] if fs else None)
    return json.loads(Path(f).read_text(encoding="utf-8")) if f else None


def _units(doc) -> list:
    def find(x):
        if isinstance(x, dict):
            if "조문단위" in x: return _list(x["조문단위"])
            for v in x.values():
                r = find(v)
                if r: return r
        if isinstance(x, list):
            for v in x:
                r = find(v)
                if r: return r
    return find(doc) or [] if doc else []


def _kind(norm: str) -> str:
    b = (_api_doc(norm) or {}).get("기본정보", {}); k = b.get("법종구분")
    return (k.get("content") if isinstance(k, dict) else k) or ""


def _pairs(root: str, members: list) -> tuple[dict, Counter]:
    """3단비교 → {(아래 법령 NORM, 조): {법 조}}. 계열 밖·말뭉치 밖 짝은 세기만 한다."""
    p = THD / f"{root}.json"; out = {}; miss = Counter()
    if not p.exists(): return out, miss
    s = json.loads(p.read_text(encoding="utf-8")).get("LspttnThdCmpLawXService", {})
    for row in _list(s.get("위임조문삼단비교", {}).get("법률조문")):
        up = _no(row["조번호"], row.get("조가지번호"))
        for col in ("시행령조문", "시행규칙조문"):
            for x in _list(row.get(col)):
                law = NORM(x.get("법령명", ""))
                if law not in members: miss["계열 밖"] += 1; continue
                no = _no(x["조번호"], x.get("조가지번호"))
                if not L.article(law, no): miss["말뭉치에 없는 조"] += 1; continue
                if not L.article(root, up): miss["말뭉치에 없는 법 조"] += 1; continue
                out.setdefault((law, no), set()).add(up)
    return out, miss


# ---------- 만들기 ----------
def build() -> dict:
    nodes, roots, dropped = {}, [], set()
    st = {"how": Counter(), "thd_miss": Counter(), "multi_parent": 0, "set_diff": {}, "heads": Counter()}
    live = {(NORM(a["law"]), a["no"]): a for a in L.arts() if not DELETED.match(a["text"].strip())}
    aid = lambda law, no: f"art:{law}:{no}"

    def put_art(law, no, parent, how):
        i = aid(law, no)
        if i not in nodes:
            a = live[(law, no)]
            nodes[i] = {"id": i, "kind": "art", "law": a["law"], "no": no, "title": a["title"], "kids": [], "parents": [], "how": how}
            st["how"][how] += 1
        if parent not in nodes[i]["parents"]:
            nodes[i]["parents"].append(parent); nodes[parent]["kids"].append(i)

    for root, mem in families().items():
        rid = f"root:{root}"; roots.append(rid)
        first = live.get((root, "1"))
        nodes[rid] = {"id": rid, "kind": "root", "law": L.laws()[root]["name"], "title": L.laws()[root]["name"], "kids": [],
                      "desc": re.sub(r"\s+", " ", first["text"]).strip() if first and first["title"] == "목적" else ""}
        # 뿌리 법령: 원자료 머리 순서대로 장·절, 그 뒤 조
        units = _units(_api_doc(root)); ch = sec = None; seen = set()
        for u in units:
            if u.get("조문여부") == "전문":
                m = HEAD.match(re.sub(r"\s+", " ", u.get("조문내용", "")).strip())
                if not m: continue
                n, kind, br, name = m.groups(); tag = _no(n, br); st["heads"][kind] += 1
                if kind in ("편", "장"):
                    ch = f"ch:{root}:{tag}"; sec = None
                    nodes[ch] = {"id": ch, "kind": "ch", "law": nodes[rid]["law"], "title": f"제{tag.replace('의', '장의')}{'장' if '의' not in tag else ''} {name}".strip(), "kids": []}
                    nodes[rid]["kids"].append(ch)
                else:  # 절·관
                    up = ch or rid; sec = f"sec:{root}:{(ch or '').split(':')[-1]}:{tag}"
                    nodes[sec] = {"id": sec, "kind": "sec", "law": nodes[rid]["law"], "title": f"제{tag.replace('의', '절의')}{'절' if '의' not in tag else ''} {name}".strip(), "kids": []}
                    nodes[up]["kids"].append(sec)
            elif u.get("조문여부") == "조문":
                no = _no(u["조문번호"], u.get("조문가지번호")); seen.add(no)
                if (root, no) in live: put_art(root, no, sec or ch or rid, "장절" if (sec or ch) else "머리 없음")
        corp = {no for (law, no) in live if law == root}
        if units:  # 바닥 ④: 원자료 조 집합 = 말뭉치 조 집합(삭제 조 빼고)
            api_live = {n for n in seen if L.article(root, n) is None or (root, n) in live}
            dif = {"원자료에만": sorted(api_live - corp, key=_key), "말뭉치에만": sorted(corp - seen, key=_key)}
            if dif["원자료에만"] or dif["말뭉치에만"]: st["set_diff"][root] = dif
        for no in sorted(corp - seen, key=_key):  # 원자료 머리가 없거나 원자료에 없는 조: 뿌리 아래
            put_art(root, no, rid, "머리 없음")
        # 아래 법령: 위임해 준 뿌리 조 밑에
        pairs, miss = _pairs(root, mem); st["thd_miss"].update(miss)
        rk = _kind(root); pending = []
        for sub in mem[1:]:
            for no in sorted([no for (law, no) in live if law == sub], key=_key):
                text = live[(sub, no)]["text"]
                ups = sorted(pairs.get((sub, no), ()), key=_key); how = "3단"
                if not ups and rk == "법률":
                    ups = sorted(_upcites(text, L.laws()[root]["name"])[0] & {n for (l, n) in live if l == root}, key=_key); how = "법 인용"
                if not ups and sub.endswith("시행규칙"):
                    decs = {_no(m.group(1), (m.group(2) or "").replace("의", "") or 0) for m in CITE_DEC.finditer(text)}
                    if rk == "대통령령":  # 직제: '영'이 곧 뿌리
                        ups = sorted(decs & {n for (l, n) in live if l == root}, key=_key)
                    else:
                        dec = next((m for m in mem if m.endswith("시행령")), None)
                        ups = sorted({p.split(":")[-1] for d in decs if dec and aid(dec, d) in nodes for p in nodes[aid(dec, d)]["parents"] if p.startswith("art:")}, key=_key)
                    how = "영 인용"
                if not ups and rk == "대통령령" and live[(sub, no)]["title"]:  # 직제 시행규칙: 같은 제목의 직제 조(52장 덧붙임)
                    t = live[(sub, no)]["title"]
                    ups = sorted([n for (l, n), a in live.items() if l == root and a["title"] == t], key=_key); how = "이름 맞춤"
                if ups:
                    for up in ups: put_art(sub, no, aid(root, up), how)
                else:
                    pending.append((sub, no))
        dropped |= _place_rest(pending, rid, live, nodes, put_art)
    st["rules"] = _hang_rules(nodes, roots, live)
    # 순서 고정: 조 밑 아이들은 시행령 → 시행규칙 → 고시 등, 번호순
    rank = lambda n: 2 if n["kind"] == "rule" else (0 if n["law"].endswith("시행령") else 1)
    for n in nodes.values():
        if n["kind"] == "art" and n["kids"]:
            n["kids"].sort(key=lambda i: (rank(nodes[i]), nodes[i]["law"], _key(nodes[i].get("no"))))
    st["multi_parent"] = sum(1 for n in nodes.values() if n["kind"] == "art" and len(n["parents"]) > 1)
    st["dropped"] = len(dropped)
    st["check"] = _check(nodes, {k: v for k, v in live.items() if k not in dropped})
    st["depth"] = _depths(nodes, roots)
    st["count"] = Counter(n["kind"] for n in nodes.values())
    return {"nodes": nodes, "roots": roots, "stats": json.loads(json.dumps(st, ensure_ascii=False, default=dict))}


def _hang_rules(nodes, roots, live) -> dict:
    """고시·예규 등 행정규칙을 통째로(마디 하나 + 그 조들) 제1조가 근거로 든 법 조 밑에 단다(52장 덧붙임 4).
    근거가 시행령·시행규칙 조면 그 조가 매달린 법 조 밑. 근거를 못 찾으면 제 뿌리로 남긴다."""
    flat = lambda s: re.sub(r"\s", "", s or "").replace("·", "ㆍ")
    names = sorted(L.laws(), key=len, reverse=True)  # NORM 이름
    alt = "|".join(re.escape(flat(n)) for n in names)
    chain = r"제\d+조(?:의\d+)?(?:(?:ㆍ|,|및|또는)제\d+조(?:의\d+)?)*"
    pat = re.compile(r"(?:「?(" + alt + r")」?|같은법(시행령|시행규칙)?)(?:\([^)]*\))?(" + chain + ")")
    out = {}
    for rid in list(roots):
        law = rid.split(":", 1)[1]
        if L.laws()[law].get("kind") != "행정규칙": continue
        first = live.get((law, "1")) or next((a for (l, n), a in sorted(live.items(), key=lambda x: _key(x[0][1])) if l == law), None)
        if not first: continue
        ups, last = [], None
        for m in pat.finditer(flat(first["text"])):
            if m.group(1): src = m.group(1); last = re.sub(r"(시행령|시행규칙)$", "", src) if src.endswith(SUBS) else src
            elif last: src = last + (m.group(2) or "")
            else: continue
            src = next((n for n in names if flat(n) == src), None)
            if not src or src == law or L.laws()[src].get("kind") == "행정규칙": continue  # 고시 밑에 고시는 달지 않는다
            for a, b in re.findall(r"제(\d+)조(?:의(\d+))?", m.group(3)):
                i = f"art:{src}:{_no(a, b or 0)}"
                if i not in nodes: continue
                ps = [i] if not src.endswith(SUBS) or not [p for p in nodes[i]["parents"] if p.startswith("art:")] else [p for p in nodes[i]["parents"] if p.startswith("art:")]
                ups += [p for p in ps if p not in ups]
        if not ups: out[law] = "뿌리"; continue
        new = f"rule:{law}"; n = nodes.pop(rid); n.update(id=new, kind="rule", parents=ups); nodes[new] = n
        for k in n["kids"]: nodes[k]["parents"] = [new if p == rid else p for p in nodes[k]["parents"]]
        for p in ups: nodes[p]["kids"].append(new)
        roots.remove(rid); out[law] = [nodes[p]["law"] + " " + nodes[p]["no"] for p in ups]
    return out


def _place_rest(pending, rid, live, nodes, put_art):
    """3단비교·인용으로 안 달린 아래 법령 조(52장 덧붙임 2, 결과를 본 뒤 더함):
    ① 같은 법령 안 '제n조'가 가리키는 조가 법 조 밑에 있으면 그 법 조들 밑(how='같은 법령 인용', 되풀이)
    ② 아니면 같은 법령의 앞·뒤 조가 같은 장·절 밑 법 조에 달려 있으면 그 장·절 밑(how='이웃 장')
    ③ 아니면 뿌리 밑(how='남는 조'). 목적·규제의 재검토는 나무에 넣지 않고 그 키를 돌려준다."""
    aid = lambda law, no: f"art:{law}:{no}"
    ups_of = lambda law, no: [p for p in nodes.get(aid(law, no), {}).get("parents", []) if p.startswith("art:")]
    skip = lambda law, no: live[(law, no)]["title"] == "목적" or "재검토" in live[(law, no)]["title"]
    left = [x for x in pending if not skip(*x)]
    changed = True
    while changed:
        changed = False
        for law, no in list(left):
            text = _upcites(live[(law, no)]["text"], nodes[rid]["law"])[1]  # 뿌리 법 인용(이어 쓴 번호까지)을 지운다
            for w in ("영", "규칙"): text = _upcites(text, "\0", w)[1]
            text = re.sub(r"「[^」]*」\s*(\([^)]*\))?\s*" + CHAIN, "", text)  # 다른 법령 인용도 뺀다
            refs = {_no(m.group(1), (m.group(2) or "").replace("의", "") or 0) for m in re.finditer(r"제(\d+)조(의\d+)?", text)} - {no}
            ups = sorted({p for r in refs for p in ups_of(law, r)})
            if ups:
                for p in ups: put_art(law, no, p, "같은 법령 인용")
                left.remove((law, no)); changed = True
    for law, no in left:
        order = sorted([n for (l, n) in live if l == law], key=_key); i = order.index(no)
        def box(j, step):
            while 0 <= j < len(order):
                ups = ups_of(law, order[j])
                if ups: return {nodes[nodes[p]["parents"][0]]["id"] for p in ups if nodes[p].get("parents")}
                j += step
            return set()
        a, b = box(i - 1, -1), box(i + 1, 1)
        same = a & b
        if len(same) == 1 and next(iter(same)) != rid: put_art(law, no, next(iter(same)), "이웃 장")
        else: put_art(law, no, rid, "남는 조")
    return {(law, no) for law, no in pending if skip(law, no)}  # 목적·규제의 재검토: 말뭉치에는 두고 나무에서는 뺀다(52장 덧붙임 3)


def _check(nodes, live) -> dict:
    arts = {(NORM(n["law"]), n["no"]) for n in nodes.values() if n["kind"] == "art"}
    return {"덮음_빠진 조": sorted(f"{l} {n}" for l, n in set(live) - arts),
            "실재_없는 조": sorted(f"{l} {n}" for l, n in arts if not L.article(l, n)),
            "부모 없는 조": sorted(n["id"] for n in nodes.values() if n["kind"] == "art" and not n["parents"])}


def _depths(nodes, roots) -> dict:
    c = Counter(); stack = [(r, 0) for r in roots]
    while stack:
        i, d = stack.pop(); n = nodes[i]
        if n["kind"] == "art": c[d] += 1
        stack += [(k, d + 1) for k in n["kids"]]
    return dict(sorted(c.items()))


# ---------- 쓰는 쪽 ----------
@lru_cache(None)
def load() -> dict:
    return json.loads(OUT.read_text(encoding="utf-8"))


def node(i: str) -> dict:
    return load()["nodes"][i]


def children(i: str) -> list[dict]:
    return [node(k) for k in node(i)["kids"]]


def label(n: dict) -> str:
    if n["kind"] == "art":
        no = f"제{n['no'].replace('의', '조의') + ('' if '의' in n['no'] else '조')}({n['title']})"
        if L.laws().get(NORM(n["law"]), {}).get("kind") == "행정규칙": return no
        short = n["law"].replace(re.sub(r"\s*(시행령|시행규칙)$", "", n["law"]), "").strip() or "법"
        return f"{short} {no}"
    return f"{n['title']} [행정규칙]" if n["kind"] == "rule" else n["title"]


def show(i: str, depth: int = 3, _d: int = 0) -> str:
    n = node(i); out = ["  " * _d + label(n) + (f"  [{n['how']}]" if n["kind"] == "art" and n["how"] not in ("장절", "머리 없음") else "")]
    if _d < depth:
        for k in n["kids"]: out.append(show(k, depth, _d + 1))
    return "\n".join(out)


def _fetch():
    oc = os.environ.get("LAW_OC", "")  # handoff/.env LAW_OC
    if not oc: sys.exit("LAW_OC가 없다")
    THD.mkdir(exist_ok=True)
    for root, mem in families().items():
        if len(mem) < 2 and _kind(root) != "법률": continue  # 53장 ③: 모든 법률 + 하위 법령이 있는 계열(직제)
        lid = (_api_doc(root) or {}).get("기본정보", {}).get("법령ID")
        if not lid: print("법령ID 없음", root); continue
        q = urllib.parse.urlencode({"OC": oc, "target": "thdCmp", "type": "JSON", "ID": lid, "knd": 2})
        with urllib.request.urlopen(urllib.request.Request(f"https://www.law.go.kr/DRF/lawService.do?{q}", headers={"User-Agent": "Mozilla/5.0"}), timeout=60) as r:
            j = json.loads(r.read().decode("utf-8"))
        (THD / f"{root}.json").write_text(json.dumps(j, ensure_ascii=False, indent=1), encoding="utf-8")
        print(root, lid, "법률조문", len(_list(j.get("LspttnThdCmpLawXService", {}).get("위임조문삼단비교", {}).get("법률조문"))))
    print("말뭉치에 없는 같은 계열 하위 법령:", missing_subs())


def missing_subs() -> dict:
    """3단비교 짝이 가리키는데 말뭉치에 없는 같은 계열(<뿌리> 시행령|시행규칙) 법령 → 짝 수(53장 ③)."""
    c = Counter()
    for p in THD.glob("*.json"):
        root = p.stem
        for row in _list(json.loads(p.read_text(encoding="utf-8")).get("LspttnThdCmpLawXService", {}).get("위임조문삼단비교", {}).get("법률조문")):
            for col in ("시행령조문", "시행규칙조문"):
                for x in _list(row.get(col)):
                    n = DOT(x.get("법령명", ""))
                    if n in (DOT(root) + s for s in SUBS) and n not in {DOT(k) for k in L.laws()}: c[n] += 1
    return dict(c)


def _dump(t) -> str:
    return json.dumps(t, ensure_ascii=False, sort_keys=True, indent=0)


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else ""
    if cmd == "fetch": _fetch()
    elif cmd == "build":
        a, b = _dump(build()), _dump(build())
        t = json.loads(a); t["stats"]["check"]["결정성"] = a == b
        OUT.parent.mkdir(exist_ok=True); OUT.write_text(_dump(t), encoding="utf-8")
        print(json.dumps(t["stats"], ensure_ascii=False, indent=1))
        print("sha256", hashlib.sha256(OUT.read_bytes()).hexdigest()[:12])
    elif cmd == "show":
        print(show(sys.argv[2], int(sys.argv[3]) if len(sys.argv) > 3 else 3))
    else: print(__doc__)
