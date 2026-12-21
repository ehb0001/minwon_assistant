"""줄 고르기(pipeline/law_lines.py에서 채택판 v6 경로만 옮김, 2026-12-07).
요지마다 후보 조 묶음(고른 조 + 밑에 달린 조)의 원문 줄에 [aN-k]를 달아 직접·근거 줄을 받는다. 고른 줄이 같은 법령 별표를 가리키면 별표를 펼쳐 한 번 더.
가리킴 조(고른 조가 가리키는 조)는 따로 한 번 더 고른다(62장 H40)."""
from __future__ import annotations

import re

from . import lawdata as L
from .common import cfg, prompt
from .law_search import ref_parts
from .llm import ask


def nid(n: dict) -> str:
    """조 마디 n({law, no})의 아이디 'art:법령(빈칸 뺌):조 번호'(lawdata.tree 마디 아이디와 같은 꼴)."""
    return f"art:{re.sub(r'\s', '', n['law'])}:{n['no']}"


def hier() -> bool:
    """줄 표지를 계층(a3-4.1.가)으로 쓰나: 줄 고르기 지시문 v8부터(12-13 사용자 1 B안). v7까지는 차례 표지(a3-2) 그대로."""
    m = re.search(r"_v(\d+)", cfg()["lines"]["prompt"])
    return bool(m) and int(m.group(1)) >= 8


def _article_block(an: str, n: dict, hz: bool, only: list[int] | None = None) -> tuple[list[str], dict]:
    """조 하나를 입력 줄들로. an = 조 표지('a3'), n = 조 마디({law, no}), hz = 계층 표지인가, only = 보일 줄(조문 몇째 줄, None이면 전부).
    반환: (입력 줄들, {표지: {art, law, line, pos, seg}}). 줄이 없으면 ([], {}).
    계층: '[a3] [법령] 제N조(제목)' 다음 줄마다 '[a3-4.1.가]', 제목 뒤 본문 글이 있으면 '[a3-0]'.
    차례(옛 꼴): 첫 줄을 조 머리로, 나머지 줄마다 '[a3-k]'(한 줄 조는 그 줄이 a3-1). pos = 법 자리(lawdata.units)."""
    t = L.article(n["law"], n["no"])
    lines = [x for x in (t["text"] if t else "").splitlines() if x.strip()]
    if not lines: return [], {}
    i, U = nid(n), {u["i"]: u for u in L.units(n["law"], n["no"])}
    out, tags = [], {}
    if hz:
        # 제목 줄: 본문 글이 붙어 있으면(seg '0') 제목만 떼어 머리로, 본문 글은 [a3-0]으로
        m = L._TITLE.match(lines[0]); title = (m.group(0).strip() if m else "") if 0 in U else lines[0]
        out.append(f"[{an}] [{n['law']}] {title or L.art_no(n['no'])}" + (" (가리킨 부분만)" if only is not None else ""))
        for u in L.units(n["law"], n["no"]):
            if only is not None and u["i"] not in only: continue
            tg = f"{an}-{u['seg']}"
            tags[tg] = {"art": i, "law": n["law"], "line": lines[u["i"]], "pos": u["pos"], "seg": u["seg"]}
            out.append(f"[{tg}] {lines[u['i']]}")
        return out, tags
    # 옛 꼴: 첫 줄 = 조 머리(표지 없이 고를 수 없음), 나머지 줄에 차례 번호
    head, start = (lines[0], 1) if len(lines) > 1 else (f"제{n['no']}조", 0)
    ks = list(range(start, len(lines))) if only is None else only
    out.append(f"[{an}] [{n['law']}] {head}" + (" (가리킨 부분만)" if only is not None else ""))
    for m, k in enumerate(ks, 1):
        tags[f"{an}-{m}"] = {"art": i, "law": n["law"], "line": lines[k], "pos": (U.get(k) or {}).get("pos")}
        out.append(f"[{an}-{m}] {lines[k]}")
    return out, tags


def numbered(arts: list[str], hz: bool | None = None) -> tuple[str, dict]:
    """고른 조 묶음을 모델 입력 글로 펼친다. arts = 고른 조 아이디들(각 조 + 밑에 달린 조까지, lawdata.nodes_of).
    조마다 [aN] 머리, 줄마다 표지(hz: 계층이면 [aN-4.1.가], 아니면 [aN-k]; None이면 지시문 판으로 정함, hier). 같은 조는 한 번만.
    반환: (입력 글, {표지: {art, law, line, pos, seg?}})."""
    hz = hier() if hz is None else hz
    seen, out, tags = set(), [], {}
    for a in arts:
        for n in L.nodes_of(a):
            i = nid(n)
            if i in seen: continue
            o, t = _article_block(f"a{len(seen) + 1}", n, hz)
            if not o: continue
            seen.add(i); out += o; tags |= t
    return "\n".join(out), tags


def numbered_refs(refs: list[dict], hz: bool | None = None) -> tuple[str, dict]:
    """가리킴 조들을 모델 입력 글로 펼친다. refs = law_search.ref_parts 결과({art, idx, lines}; idx가 None이면 조 전체, 있으면 가리킨 줄만).
    반환: (입력 글, {표지: {art, law, line, pos, seg?}}). numbered와 같은 꼴, 가리킨 부분만이면 머리에 '(가리킨 부분만)'."""
    hz = hier() if hz is None else hz
    N, out, tags = L.tree()["nodes"], [], {}
    for k, r in enumerate(refs, 1):
        o, t = _article_block(f"a{k}", N[r["art"]], hz, None if r.get("lines") is None else r.get("idx"))
        out += o; tags |= t
    return "\n".join(out), tags


_TAG_FLAT = r"\d+(?:-\d+)?"
_TAG_HIER = r"\d+(?:-[0-9가-힣·]+(?:\.[0-9가-힣·]+)*(?:\.\*)?)?"  # a3 · a3-4 · a3-4.1.가 · a3-4.* · a3-4·2


def parse(out: str, prefix: str, hz: bool = False) -> list[dict] | None:
    """'관련: a3-2 | 판정: 직접|근거 | 까닭: …' 줄들 + '상위: …' → [{tag, label, why, top}]. '관련: 없음'이면 [], 못 읽으면 None.
    hz = 계층 표지(v8: a3 = 조 전체, a3-4.* = 그 줄과 아래 줄도 표지로 읽음, 펼치기는 resolve)."""
    tag = prefix + (_TAG_HIER if hz else _TAG_FLAT)
    got = re.findall(r"관련\s*[:：]\s*(" + tag + r")\s*(?:\|\s*판정\s*[:：]\s*(직접|근거|절차)\s*)?(?:\|\s*까닭\s*[:：]\s*(.*))?", out)
    if not got: return [] if re.search(r"관련\s*[:：]\s*없음", out) else None
    m = re.search(r"^\s*상위\s*[:：]\s*(.+)$", out, re.M)
    top = set(re.findall(tag, m.group(1))) if m else None
    res = [{"tag": k, "label": lab or None, "why": w.strip(), "top": None if top is None else k in top} for k, lab, w in got]
    # v7(12-13 사용자 1): 까닭이 '{a3-2}'면 그 줄과 같은 까닭 → 그 줄 까닭 글을 채우고 same(따른 줄 표지)을 남김.
    # 12-13 사용자 1: '{a3-2 그 줄을 풀어 쓴 글}'처럼 번호 뒤에 글이 붙어도 번호만 보고 같게 처리(붙은 글은 버림).
    # 가리킨 줄이 같은 출력에 없으면 중괄호·번호를 벗긴 글을 까닭으로 남김(글이 없으면 원래 글 그대로)
    ref = r"\{\s*(" + tag + r")(?:\s+[^{}]*?)?\s*\}"
    why = {x["tag"]: x["why"] for x in res if not re.fullmatch(ref, x["why"])}
    for x in res:
        m = re.fullmatch(ref, x["why"])
        if not m: continue
        if m.group(1) in why: x["why"], x["same"] = why[m.group(1)], m.group(1)
        else:
            rest = x["why"].strip()[1:-1].strip()[len(m.group(1)):].strip()
            if rest: x["why"] = rest
    return res


def resolve(got: list[dict], tags: dict, hz: bool = False) -> list[dict]:
    """parse 결과를 줄 재료로: 표지를 입력 줄(tags)과 합침. 입력에 없는 표지는 버림. 같은 줄이 두 번 오면 앞의 것.
    hz(계층, v8)면 펼침(12-13 사용자 1 (나)): 'a3' = 그 조에 보인 줄 전부, 'a3-4.*' = 그 줄과 그 아래 줄('a3-0.*' = 조 전체).
    펼친 줄은 판정·까닭을 고른 표지에서 받고(상위는 머리 줄에만) via = 고른 표지. 반환: [parse 칸 | 줄 칸(art·law·line·pos…) | {tag, via?}]."""
    by_art: dict[str, list[str]] = {}
    for t in tags: by_art.setdefault(t.split("-", 1)[0], []).append(t)
    out, seen = [], set()
    for x in got:
        t = x["tag"]
        if not hz: ts = [t] if t in tags else []
        elif "-" not in t: ts = by_art.get(t, [])
        elif t.endswith(".*"):
            an, seg = t[:-2].split("-", 1)
            ts = [] if t[:-2] not in tags else by_art.get(an, []) if seg == "0" else \
                [k for k in by_art.get(an, []) if (s := k.split("-", 1)[1]) == seg or s.startswith((seg + ".", seg + "·"))]
        else: ts = [t] if t in tags else []
        for j, k in enumerate(ts):
            if k in seen: continue
            # 상위 표시는 고른 줄 하나(펼친 머리 줄, 조 전체면 첫 줄)에만 — 펼친 아래 줄까지 상위로 세지 않게
            lead = k == t or k == t[:-2] or (j == 0 and "-" not in t)
            top = x["top"] if lead or x["top"] is None else False
            seen.add(k); out.append(x | tags[k] | {"tag": k, "top": top} | ({"via": t} if k != t else {}))
    return out


def none_why(out: str) -> str | None:
    """모델 출력 '관련: 없음 | 까닭: …'의 까닭 글. 없거나 까닭을 안 적었으면 None."""
    m = re.search(r"관련\s*[:：]\s*없음\s*(?:\|\s*까닭\s*[:：]\s*(.*))?", out)
    return m.group(1).strip() if m and m.group(1) else None


def pick(summary: str, body_tags: tuple[str, dict]) -> dict:
    """요지 하나 × 펼친 조문 줄 → 고른 줄 + 별표 2차. 물음은 조문 앞뒤에 둘 다 둔다(v6)."""
    c = cfg()["lines"]; model = c["model"]
    q = f"<물음>\n요지: {summary}\n</물음>"
    body, tags = body_tags
    out, secs, cost = ask(prompt(c["prompt"])[0], f"{q}\n<조문>\n{body}\n</조문>\n{q}", model)
    hz = hier(); got = parse(out, "a", hz)
    # 1차: 고른 표지를 줄 재료(art·law·line·pos)와 합침(입력에 없는 표지는 버림, v8은 조 전체·아래 줄까지 펼침)
    res = {"raw": out, "bad": got is None, "lines": resolve(got or [], tags, hz), "annex": [], "n_lines": len(tags), "chars": len(body), "none_why": none_why(out)}
    # 2차: 고른 줄이 같은 법령 별표를 가리키면 그 별표를 항목 단위로 펼쳐 한 번 더 묻기(같은 별표는 한 번)
    seen = set()
    for x in list(res["lines"]):
        for b in L.annex_refs(x["line"]):
            t = L.annexes(x["law"]).get(b)
            if not t or (x["law"], b) in seen: continue
            seen.add((x["law"], b))
            btags = L.annex_units(t)  # 목 단위(물리 줄 아님), 표지 bN = 항목 첫 줄 번호
            u = f"{q}\n<가리킨 줄>\n[{x['law']}] {x['line']}\n</가리킨 줄>\n<별표>\n" + "\n".join(f"[{k}] {y}" for k, y in btags.items()) + f"\n</별표>\n{q}"
            o2, s2, c2 = ask(prompt(c["annex_prompt"])[0], u, model); cost += c2; secs += s2
            g2 = parse(o2, "b") or []
            res["annex"].append({"law": x["law"], "annex": b, "from": x["tag"], "raw": o2, "none_why": none_why(o2),
                                 "lines": [y | {"line": btags[y["tag"]]} for y in g2 if y["tag"] in btags]})
    res["cost"], res["secs"] = cost, secs
    return res


def pick_lines(arts: dict) -> dict:
    """arts = pick_arts 결과의 yoji. 요지마다 {main: 고른 조 줄 고르기, refs: 가리킴 조 목록, ref: 가리킴 조 줄 고르기|None}."""
    c = cfg()["lines"]; yoji, cost, secs = {}, 0.0, 0.0
    # 요지마다: 고른 조 줄 고르기 → 고른 조가 가리키는 조(이미 고른 조 뺌) 찾기 → 가리킴 조 줄 고르기
    for j, y in arts.items():
        main = pick(y["summary"], numbered(y["arts"])) if y["arts"] else None
        have = {nid(n) for a in y["arts"] for n in L.nodes_of(a)}
        refs = ref_parts([a for v in y["per_root"].values() for a in v], have)  # 가리키는 쪽은 모델이 고른 조만(정의 조 뺌)
        ref = pick(y["summary"], numbered_refs(refs)) if refs else None
        for r in (main, ref):
            if r: cost += r["cost"]; secs += r["secs"]
        yoji[j] = {"summary": y["summary"], "main": main, "refs": refs, "ref": ref}
    p, ap = prompt(c["prompt"]), prompt(c["annex_prompt"])
    return {"yoji": yoji, "log": {"model": c["model"], "prompt": f"{c['prompt']}:{p[1]},{c['annex_prompt']}:{ap[1]}", "cost": cost, "secs": secs}}


def materials(lines: dict, j: str) -> list[dict]:
    """초안 재료: 요지 j의 고른 줄(조 줄·별표 줄)을 고른 조 → 가리킴 조 차례로. [{law, art, line, label}]."""
    y, out = lines["yoji"][j], []
    for r in (y["main"], y["ref"]):
        if not r: continue
        out += [{"law": x["law"], "art": x["art"], "line": x["line"], "label": x.get("label")} for x in r["lines"]]
        for a in r["annex"]:
            out += [{"law": a["law"], "art": f"별표 {a['annex']}", "line": x["line"], "label": x.get("label")} for x in a["lines"]]
    return out
