"""법령 뿌리·조 고르기(pipeline/law_tree_search.py에서 채택판 경로만 옮김, 2026-12-07).
뿌리: law_pick_root_v2zb + 꼬리표 v10 + 요지의 근거·전제 인용, 요지당 3. 조: law_pick_art_v2u + 목차 요약 v3, 뿌리당 5·요지당 15, 법률 정의 조 붙임.
조 고르기 가족 판(arts.mode=fam, 12-16): 가족 목차 → 고른 가족 본문 펼쳐 요지당 조 5개 + 정의 조(CONSTRAINTS 64장).
가리킴 조(ref_parts)는 줄 고르기에서 쓴다."""
from __future__ import annotations

import re
from collections import defaultdict

from . import lawdata as L
from .common import cfg, prompt, read_json
from .llm import ask


def yoji_block(rows: list[dict], quotes: tuple = ()) -> str:
    """요지 줄들. quotes에 든 칸(근거·전제…)의 인용만 붙인다(뿌리 고르기 입력)."""
    out = []
    for j, r in enumerate(rows, 1):
        q = "".join(f'\n  {x["role"]}: "{x["text"]}"' for x in r.get("quotes") or [] if x["role"] in quotes) if quotes else ""
        out.append(f"요지{j}: {r['summary']}" + q)
    return "<요지들>\n" + "\n".join(out) + "\n</요지들>"


def roots_block() -> tuple[str, dict]:
    """뿌리 고르기 입력의 법령 목록: 뿌리 법령마다 'L번호. 법령: [꼬리표] 요약'(꼬리표·요약 = config roots.labels).
    반환: (입력 글, {'L3': 뿌리 마디 아이디})."""
    nodes, tags, lines = L.tree()["nodes"], {}, []
    lab = read_json(cfg()["roots"]["labels"])
    for j, rid in enumerate(L.tree()["roots"], 1):
        n = nodes[rid]; tags[f"L{j}"] = rid
        lines.append(f"L{j}. {n['law']}: [{', '.join(lab[rid]['words'])}] {lab[rid]['sum']}")
    return "<법령>\n" + "\n".join(lines) + "\n</법령>", tags


def toc_block(rid: str) -> tuple[str, dict]:
    """조 고르기 입력의 목차: 뿌리 rid 아래 장·절·조를 들여쓰기로, 마디마다 [aN] 표지 + 목차 요약(config arts.summary).
    반환: (입력 글, {'aN': 마디 아이디}). 표지는 장·절에도 붙지만 고른 것 중 조만 씀(pick_arts)."""
    nodes, tags, lines = L.tree()["nodes"], {}, []
    summ = read_json(cfg()["arts"]["summary"])
    def walk(i, d):
        """마디 i(깊이 d)를 적고 아이들로 내려감. 뿌리 자신(d=0)은 적지 않음."""
        n = nodes[i]
        if d > 0:
            t = f"a{len(tags) + 1}"; tags[t] = i
            sm = summ.get(i) or {}
            sm = (f" — [{', '.join(sm['kinds'])}] " if sm.get("kinds") else " — ") + sm["sum"] if sm.get("sum") else ""
            lines.append("  " * (d - 1) + f"[{t}] {L.label(n)}" + sm)
        for k in n["kids"]: walk(k, d + 1)
    walk(rid, 0)
    return f"<목차 법령=\"{nodes[rid]['law']}\">\n" + "\n".join(lines) + "\n</목차>", tags


def parse_lines(out: str, prefix: str, n_yoji: int) -> tuple[dict, int]:
    """'요지j: L3, L1' → {j: [태그]}, 형식에 안 맞는 태그 수."""
    res, bad = {}, 0
    for line in out.splitlines():
        m = re.match(r"\s*요지\s*(\d+)\s*[:：]\s*(.*)$", line)
        if not m or not (1 <= int(m.group(1)) <= n_yoji): continue
        toks = [t.strip() for t in re.split(r"[,\s]+", m.group(2)) if t.strip()]
        good = [t for t in toks if re.fullmatch(prefix + r"\d+", t)]
        bad += len([t for t in toks if t not in good and t != "없음"])
        res[int(m.group(1))] = good
    return res, bad


def pick_roots(rows: list[dict]) -> dict:
    """{yoji: {j: {summary, roots}}, log}."""
    c = cfg()["roots"]; sysp, h = prompt(c["prompt"])
    rb, rtags = roots_block()
    # 모든 요지를 한 번에 묻고, 요지마다 아는 표지만 n_root개까지
    out, secs, cost = ask(sysp, yoji_block(rows, tuple(c["quotes"])) + "\n" + rb, c["model"])
    picks, bad = parse_lines(out, "L", len(rows))
    bad += sum(1 for j in picks for t in picks[j] if t not in rtags)
    yoji = {str(j): {"summary": rows[j - 1]["summary"], "roots": [rtags[t] for t in picks.get(j, []) if t in rtags][:c["n_root"]]} for j in range(1, len(rows) + 1)}
    return {"yoji": yoji, "log": {"model": c["model"], "prompt": f"{c['prompt']}:{h}", "cost": cost, "secs": secs, "bad": bad, "raw": out}}


def definition_art(rid: str) -> str | None:
    """뿌리(계열)의 법률 '정의' 조. 없으면 None."""
    N = L.tree()["nodes"]; law = N[rid]["law"]; stack, seen = [rid], set()
    while stack:
        i = stack.pop()
        if i in seen: continue
        seen.add(i); n = N[i]
        if n["kind"] == "art" and n["law"] == law and n.get("title") == "정의": return i
        if n["kind"] in ("root", "ch", "sec"): stack += n["kids"]
    return None


def pick_arts(rows: list[dict], roots: dict) -> dict:
    """roots = pick_roots 결과의 yoji. {yoji: {j: {summary, roots, per_root, arts, defs}}, log}.
    config arts.mode가 'fam'이면 가족 고르기 판(pick_arts_fam), 아니면 목차에서 조 고르기(v2u)."""
    if cfg()["arts"].get("mode") == "fam": return pick_arts_fam(rows, roots)
    c = cfg()["arts"]; sysp, h = prompt(c["prompt"]); nodes = L.tree()["nodes"]
    R = {j: list(roots[str(j)]["roots"]) for j in range(1, len(rows) + 1)}
    # 뿌리마다 그 뿌리를 고른 요지들을 모아 한 번에 묻기(목차가 길어 뿌리마다 한 번)
    by_root = defaultdict(list)
    for j, rs in R.items():
        for r in rs: by_root[r].append(j)
    per_root, log = defaultdict(dict), {"model": c["model"], "prompt": f"{c['prompt']}:{h}", "cost": 0.0, "secs": 0.0, "bad": 0, "non_art": 0, "raw": {}}
    for rid, js in by_root.items():
        tb, atags = toc_block(rid)
        out, secs, cost = ask(sysp, yoji_block([rows[j - 1] for j in js]) + "\n" + tb, c["model"])
        log["cost"] += cost; log["secs"] += secs; log["raw"][rid] = out
        got, bad = parse_lines(out, "a", len(js)); log["bad"] += bad
        for local, j in enumerate(js, 1):
            arts = []
            for t in got.get(local, []):
                i = atags.get(t)
                if i is None: log["bad"] += 1; continue
                if nodes[i]["kind"] != "art": log["non_art"] += 1; continue
                arts.append(i)
            per_root[j][rid] = arts[:c["k_art"]]
    # 요지마다: 뿌리 차례대로 고른 조를 겹침 없이 합쳐 max_out개까지 + 뿌리별 법률 정의 조(이미 고른 것 뺌)
    yoji = {}
    for j in range(1, len(rows) + 1):
        seen, arts = set(), []
        for rid in R[j]:
            for a in per_root[j].get(rid, []):
                if a not in seen: seen.add(a); arts.append(a)
        arts = arts[:c["max_out"]]
        defs = [d for d in (definition_art(r) for r in R[j]) if d and d not in arts]
        yoji[str(j)] = {"summary": rows[j - 1]["summary"], "roots": R[j], "per_root": per_root[j], "arts": arts + defs, "defs": defs}
    return {"yoji": yoji, "log": log}


# --- 가족 고르기 판(CONSTRAINTS 64장, 팀원 시험 results/anal_1216/famx/run.py를 옮김, 12-16 사용자 1 "요지 끝나면 요지당 조 5개 버전으로") ---
# ① 뿌리마다 '조 가족' 목차(법 조 하나 + 그 조가 위임한 시행령·시행규칙·고시 조)에서 요지마다 가족 k_fam개까지
# ② 요지마다 뿌리 차례로 번갈아 max_fam가족을 골라 조문 본문을 펼치고(조마다 body_art자, 가족마다 body_fam자까지, 가리키는 별표 첫머리 annex_head자)
#    '답·예외·대상 범위' 조를 순서대로 → 앞 k_out개(시험 결과 상위5 = 기준선과 같은 정답, 3개면 적음)
def _parents() -> dict:
    """마디 → 부모 마디."""
    par = {}
    for p, n in L.tree()["nodes"].items():
        for k in n["kids"]: par.setdefault(k, p)
    return par


def _fam_top(i: str, par: dict) -> str:
    """조 i가 속한 가족의 맨 위 조(위로 올라가며 만나는 가장 높은 조)."""
    N, t = L.tree()["nodes"], i
    while i in par:
        i = par[i]
        if N[i]["kind"] == "art": t = i
    return t


def _fam_members(f: str) -> list[str]:
    """가족 f(맨 위 조)와 그 아래 조들, 나무 차례."""
    N, out = L.tree()["nodes"], []
    def w(i):
        if N[i]["kind"] == "art": out.append(i)
        for k in N[i]["kids"]: w(k)
    w(f); return out


def _sum(i: str, summ: dict) -> str:
    s = summ.get(i) or {}
    return ((f" [{', '.join(s['kinds'])}] " if s.get("kinds") else " ") + s["sum"]) if s.get("sum") else ""


def fam_toc(rid: str) -> tuple[str, dict]:
    """뿌리 rid의 가족 목차. 반환: (입력 글, {'fN': 가족 맨 위 조})."""
    N, par, summ = L.tree()["nodes"], _parents(), read_json(cfg()["arts"]["summary"])
    lines, tags = [], {}
    def walk(i, d):
        n = N[i]
        if n["kind"] == "art":
            if _fam_top(i, par) == i:
                t = f"f{len(tags) + 1}"; tags[t] = i
                sub = [m for m in _fam_members(i) if m != i]
                subs = ", ".join(L.label(N[m])[:24] for m in sub[:10]) + (f" 외 {len(sub) - 10}" if len(sub) > 10 else "")
                lines.append("  " * d + f"[{t}] {L.label(n)} —{_sum(i, summ)}" + (f" | 하위: {subs}" if sub else ""))
            return
        if d > 0: lines.append("  " * d + L.label(n))
        for k in n["kids"]: walk(k, d + 1)
    walk(rid, 0)
    return f"<가족목차 법령=\"{N[rid]['law']}\">\n" + "\n".join(lines) + "\n</가족목차>", tags


def fam_body(fams: list[str]) -> tuple[str, list[str]]:
    """고른 가족들의 조문 본문. 반환: (입력 글, [bN 차례의 조 아이디])."""
    c, N, summ = cfg()["arts"], L.tree()["nodes"], read_json(cfg()["arts"]["summary"])
    tags, parts = [], []
    for f in fams:
        used, blk = 0, []
        for m in _fam_members(f):
            t = f"b{len(tags) + 1}"; tags.append(m)
            _, law, no = m.split(":", 2)
            if used < c["body_fam"]:
                a = L.article(law, no); txt = (a["text"] if a else "")[:c["body_art"]]; used += len(txt)
                try: A = L.annexes(law)
                except Exception: A = {}
                ann = "".join(f"\n  (별표 {r} 첫머리) " + re.sub(r"\s+", " ", A[r][:c["annex_head"]]) for r in L.annex_refs(txt) if r in A)
                blk.append(f"[{t}] {L.label(N[m])}\n{txt}{ann}")
            else:
                blk.append(f"[{t}] {L.label(N[m])} —{_sum(m, summ)} (본문 생략)")
        parts.append(f"<가족 {L.label(N[f])}>\n" + "\n".join(blk) + "\n</가족>")
    return "<조문>\n" + "\n\n".join(parts) + "\n</조문>", tags


def pick_arts_fam(rows: list[dict], roots: dict) -> dict:
    """가족 고르기 판. 반환 꼴은 pick_arts와 같음(per_root = 고른 조를 그 조가 나온 뿌리별로)."""
    c = cfg()["arts"]; spA, hA = prompt(c["fam_prompt"]); spB, hB = prompt(c["famart_prompt"])
    R = {j: list(roots[str(j)]["roots"]) for j in range(1, len(rows) + 1)}
    by_root = defaultdict(list)
    for j, rs in R.items():
        for r in rs: by_root[r].append(j)
    log = {"model": c["model"], "prompt": f"{c['fam_prompt']}:{hA},{c['famart_prompt']}:{hB},k={c['k_out']}",
           "cost": 0.0, "secs": 0.0, "bad": 0, "raw": {}, "fams": {}}
    fams, root_of = defaultdict(dict), {}  # j → rid → [가족], 가족 → 뿌리
    for rid, js in by_root.items():  # ① 뿌리마다 그 뿌리를 고른 요지들을 한 번에
        tb, tg = fam_toc(rid)
        out, secs, cost = ask(spA, yoji_block([rows[j - 1] for j in js]) + "\n" + tb, c["model"])
        log["cost"] += cost; log["secs"] += secs; log["raw"][rid] = out
        got, bad = parse_lines(out, "f", len(js)); log["bad"] += bad
        for local, j in enumerate(js, 1):
            fams[j][rid] = [tg[t] for t in got.get(local, []) if t in tg][:c["k_fam"]]
            log["bad"] += sum(1 for t in got.get(local, []) if t not in tg)
            for f in fams[j][rid]: root_of.setdefault(f, rid)
    yoji = {}
    for j in range(1, len(rows) + 1):  # ② 요지마다: 뿌리 차례로 번갈아 가족을 모아 본문을 펼치고 조 고르기
        lists, pick = [fams[j].get(rid, []) for rid in R[j]], []
        for k in range(c["k_fam"]):
            for xs in lists:
                if k < len(xs) and xs[k] not in pick: pick.append(xs[k])
        pick = pick[:c["max_fam"]]; arts = []
        if pick:
            body, tags = fam_body(pick)
            out, secs, cost = ask(spB, yoji_block([rows[j - 1]]) + "\n" + body, c["model"])
            log["cost"] += cost; log["secs"] += secs; log["raw"][f"요지{j}"] = out
            for t in re.findall(r"b(\d+)", out[out.find("고른 조"):] if "고른 조" in out else out.split("\n")[-1]):
                k = int(t) - 1
                if 0 <= k < len(tags) and tags[k] not in arts: arts.append(tags[k])
                elif not 0 <= k < len(tags): log["bad"] += 1
        arts = arts[:c["k_out"]]
        log["fams"][str(j)] = pick
        par = _parents(); per_root = defaultdict(list)
        for a in arts: per_root[root_of.get(_fam_top(a, par), R[j][0] if R[j] else "")].append(a)
        defs = [d for d in (definition_art(r) for r in R[j]) if d and d not in arts]
        yoji[str(j)] = {"summary": rows[j - 1]["summary"], "roots": R[j], "per_root": dict(per_root), "arts": arts + defs, "defs": defs}
    return {"yoji": yoji, "log": log}


# --- 가리킴 조(62장 H40): 고른 조 본문이 가리키는 위 법 조·다른 법 조와 그 항·호 ---
_NUM = r"제(\d+)조(?:의(\d+))?"
_TAIL = r"((?:\s*제\d+항)?(?:(?:\s*(?:,|ㆍ|·|및|또는)?\s*제\d+호(?:의\d+)?)+)?)"
_CIRC = "①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳"


def ref_cites(aid: str) -> list[tuple[str, str, int | None, list[str]]]:
    """조 aid 본문이 가리키는 다른 조들. 시행령·시행규칙의 '법 제N조'·'영 제N조'(위 법 조)와 「다른 법」 제N조.
    반환: [(가리킨 조 아이디, '위 법 조'|'다른 법', 항 번호|None, [호 번호…])]. 나무에 없는 조·자기 자신은 뺌."""
    N = L.tree()["nodes"]; n = N[aid]
    a = L.article(n["law"], n["no"]); text = a["text"] if a else ""
    law = aid.split(":", 2)[1]; fam = re.sub(r"(시행령|시행규칙)$", "", law)
    art = lambda lw, x, m: f"art:{lw}:{x}" + (f"의{m}" if m else "")
    # 가리킴 글 찾기: 시행령·시행규칙이면 '법·영 제N조', 어디서나 「법령」 제N조
    out = []
    if law != fam:
        for w, x, m, tail in re.findall(r"(?<![가-힣」])(법|영)\s*" + _NUM + _TAIL, text):
            out.append((art(fam if w == "법" else fam + "시행령", x, m), "위 법 조", tail))
    for nm, x, m, tail in re.findall(r"「([^」]+)」\s*" + _NUM + _TAIL, text):
        out.append((art(re.sub(r"\s", "", nm), x, m), "다른 법", tail))
    # 꼬리 글(제N항 제M호…)에서 항·호 번호를 뽑음
    res = []
    for i, kind, tail in out:
        if i not in N or i == aid: continue
        h = re.search(r"제(\d+)항", tail)
        res.append((i, kind, int(h.group(1)) if h else None, re.findall(r"제(\d+(?:의\d+)?)호", tail)))
    return res


def cited_idx(aid: str, h: int | None, hos: list[str]) -> list[int] | None:
    """조 aid에서 가리킨 부분의 줄들. h = 항 번호, hos = 호 번호들. 둘 다 없으면 None(조 전체).
    항은 ①·② 원문자 줄부터 다음 원문자 줄 전까지, 호는 'N.' 줄부터 다음 호 전까지(목 포함).
    항과 호를 함께 가리키면 항 머리 줄을 앞에 붙임. 찾지 못하면 None(조 전체로).
    반환: 가리킨 줄이 조문(빈 줄 뺌)의 몇째 줄인지(0 = 조 제목 줄, lawdata.units의 i) — 글이 같은 줄이 둘이어도 헷갈리지 않게(12-13)."""
    if h is None and not hos: return None
    n = L.tree()["nodes"][aid]; a = L.article(n["law"], n["no"])
    body = [x for x in (a["text"] if a else "").splitlines() if x.strip()][1:]
    scope = list(range(len(body)))  # body 안 차례
    # 항으로 좁히기
    if h is not None and h <= len(_CIRC):
        idx = [k for k, x in enumerate(body) if x[:1] in _CIRC]
        st = [k for k in idx if body[k][0] == _CIRC[h - 1]]
        if st:
            nx = [k for k in idx if k > st[0]]; scope = scope[st[0]:nx[0] if nx else len(body)]
    # 호로 좁히기
    if hos:
        keep = []
        for ho in hos:
            st = [k for k, x in enumerate(scope) if re.match(re.escape(ho) + r"\.", body[x])]
            if st:
                nx = [k for k in range(st[0] + 1, len(scope)) if re.match(r"\d+(의\d+)?\.", body[scope[k]])]
                keep += scope[st[0]:nx[0] if nx else len(scope)]
        if keep: scope = ([scope[0]] if h is not None and scope and body[scope[0]][:1] in _CIRC and scope[0] not in keep else []) + keep
    return [k + 1 for k in scope] or None


def cited_lines(aid: str, h: int | None, hos: list[str]) -> list[str] | None:
    """cited_idx의 줄 글. 가리킨 부분이 없으면 None(조 전체)."""
    ix = cited_idx(aid, h, hos)
    if ix is None: return None
    n = L.tree()["nodes"][aid]; a = L.article(n["law"], n["no"])
    lines = [x for x in (a["text"] if a else "").splitlines() if x.strip()]
    return [lines[k] for k in ix]


def ref_parts(arts: list[str], have: set) -> list[dict]:
    """고른 조들이 가리키는 조 가운데 have에 없는 것. [{art, kind, from, lines: None(통째) | [줄…], idx: None | [조문 몇째 줄…]}]."""
    got = {}
    for a in arts:
        for i, kind, h, hos in ref_cites(a):
            if i in have: continue
            e = got.setdefault(i, {"art": i, "kind": kind, "from": [], "parts": []})
            if a not in e["from"]: e["from"].append(a)
            e["parts"].append(cited_idx(i, h, hos))
    # 한 조를 여러 곳이 가리키면 가리킨 부분을 합침. 하나라도 조 전체(None)면 조 전체
    out = []
    for e in got.values():
        ps = e.pop("parts")
        # idx = 조문 몇째 줄(lawdata.units의 i), lines = 그 줄 글(화면·옛 꼴)
        e["idx"] = None if any(p is None for p in ps) else list(dict.fromkeys(x for p in ps for x in p))
        if e["idx"] is None: e["lines"] = None
        else:
            n = L.tree()["nodes"][e["art"]]; a = L.article(n["law"], n["no"])
            al = [x for x in (a["text"] if a else "").splitlines() if x.strip()]
            e["lines"] = [al[k] for k in e["idx"]]
        out.append(e)
    return out
