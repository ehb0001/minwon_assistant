"""결과 고치기(PUT /api/cases/{cid}/yoji·law·draft)의 본체: 화면이 보낸 고친 값을 lawflow 결과 표 행에 씀.
경로·권한 확인은 main.py edit_stage가 하고, 여기는 표를 어떻게 바꾸는지만 정한다(행 state·by·at 규칙은 store.edit_table)."""
from __future__ import annotations

import re

from . import store
from .web import ApiError, nos


def yoji(cid: str, b: dict, by: str, at: int) -> list[int]:
    """PUT /yoji 본체: 요지와 인용을 고친 값으로. 반환 = 보낸 items 차례대로 그 요지의 번호(새 요지는 서버가 매김)."""
    items = b.get("items")
    if not isinstance(items, list):
        raise ApiError(400, "items가 없어요")
    yoji = store.table("yoji")
    # 1) 새 요지(y 없음)에 번호 매김: 지운 행 포함 가장 큰 번호 다음
    top = max([0, *[int(r.get("y") or 0) for r in yoji if r.get("cid") == cid], *[int(x["y"]) for x in items if x.get("y") is not None]])
    fixed = []
    for x in items:
        if x.get("y") is None:
            top += 1
            x = {**x, "y": top}
        fixed.append(x)
    ys = [int(x["y"]) for x in fixed]
    Y = {int(x["y"]): x for x in fixed}
    # 2) 요지 표: 목록에 없는 요지는 뺌, 있는 요지는 글만 바꿈, 표에 없던 번호는 더함
    y_adds = [{"y": y, "summary": Y[y].get("summary"), "kinds": []} for y in Y if not any(r.get("cid") == cid and r.get("y") == y for r in yoji)]
    store.edit_table("yoji", cid, lambda r: store.DELETE if r.get("y") not in Y else {**store.val_of(r), "summary": Y[r["y"]].get("summary")}, y_adds, by, at)
    # 3) 인용 표: 내용(갈래+글)으로 있던 행과 짝지음
    #    ① 같은 갈래·글인 행은 그대로(지웠던 행이면 되살림) ② 남은 행과 남은 인용은 차례로 짝지어 그 행을 고침 ③ 남은 행은 삭제, 남은 인용은 새 번호(y-그 요지 최대 번호 다음)
    quotes = [r for r in store.table("quotes") if r.get("cid") == cid]
    qkey = lambda q: f"{q.get('role')}\u0000{str(q.get('text') or '').strip()}"
    plan: dict[str, object] = {}
    q_adds: list[dict] = []
    for y in dict.fromkeys([*Y.keys(), *[r.get("y") for r in quotes]]):
        want = sorted((Y.get(y) or {}).get("quotes") or [], key=lambda q: q.get("ord") or 0)
        rows_ = [r for r in quotes if r.get("y") == y]
        live = [r for r in rows_ if r.get("state") != "삭제됨"]
        dead = [r for r in rows_ if r.get("state") == "삭제됨"]
        used: set = set()
        left: list[dict] = []
        for q in want:
            hit = next((r for r in live if r["id"] not in used and qkey(r) == qkey(q)), None) or next((r for r in dead if r["id"] not in used and qkey(r) == qkey(q)), None)
            if hit:
                used.add(hit["id"])
                plan[hit["id"]] = store.RESTORE if hit.get("state") == "삭제됨" else ...
            else:
                left.append(q)
        free = [r for r in live if r["id"] not in used]
        for k, r in enumerate(free):
            plan[r["id"]] = {**store.val_of(r), "role": left[k].get("role"), "text": left[k].get("text")} if k < len(left) else store.DELETE
        top_q = max([0, *[int(m[1]) for r in rows_ if (m := re.match(r"[^-]*-(\d+)", str(r.get("id"))))]])
        for q in left[len(free):]:
            top_q += 1
            q_adds.append({"y": y, "id": f"{y}-{top_q}", "role": q.get("role"), "text": q.get("text")})
    store.edit_table("quotes", cid, lambda r: plan.get(r.get("id"), ...), q_adds, by, at)
    return ys


def law(cid: str, b: dict, by: str, at: int) -> None:
    """PUT /law 본체: 요지별로 고른 뿌리·조·줄. 고르지 않은 행은 뺌, 다시 고르면 되살림, 표에 없던 것은 담당자가 더한 행으로."""
    sel = b.get("sel") or {}
    if not isinstance(sel, dict):
        raise ApiError(400, "sel이 없어요")
    V = store.val_of                                         # 뺀 행도 값이 그대로 남아 키를 읽음
    root_key = lambda r: nos(re.sub(r"^root:", "", str(V(r).get("root") or "")))
    def art_key(r):
        """조 행 → '법령|조 번호'(art 칸 'art:법령:조'에서 뒤 두 칸). 같은 조인지 견줄 때 씀."""
        p = str(V(r).get("art") or "").split(":")
        return f"{p[1] if len(p) > 1 else ''}|{p[2] if len(p) > 2 else ''}"
    line_key = lambda r: f"{nos(V(r).get('law'))}|{re.sub(r'^제|조$', '', str(V(r).get('art') or ''))}|{V(r).get('line')}"
    keep = lambda on: store.RESTORE if on else store.DELETE
    for ys, v in sel.items():
        y = int(ys)
        R = {nos(x) for x in (v.get("roots") or [])}
        A, L = set(v.get("arts") or []), set(v.get("lines") or [])
        has = lambda t, k: {k(r) for r in store.table(t) if r.get("cid") == cid and r.get("y") == y}
        hr, ha, hl = has("roots", root_key), has("arts", art_key), has("lines", line_key)
        fix_y = lambda f: (lambda r: f(r) if r.get("y") == y else ...)
        # 1) 뿌리
        store.edit_table("roots", cid, fix_y(lambda r: keep(root_key(r) in R)), [{"y": y, "id": "root:" + k, "root": "root:" + k} for k in R if k not in hr], by, at)
        # 2) 조
        store.edit_table("arts", cid, fix_y(lambda r: keep(art_key(r) in A)),
                         [{"y": y, "id": f"art:{k.split('|')[0]}:{k.split('|')[1]}", "art": f"art:{k.split('|')[0]}:{k.split('|')[1]}", "kind": "조"} for k in A if k not in ha], by, at)
        # 3) 줄
        l_adds = []
        for i, k in enumerate(x for x in L if x not in hl):
            law, no, *t = k.split("|")
            l_adds.append({"y": y, "id": f"{y}|{law}|담당자{at}-{i}", "law": law, "art": no, "line": "|".join(t)})
        store.edit_table("lines", cid, fix_y(lambda r: keep(line_key(r) in L)), l_adds, by, at)


def draft(cid: str, part: str, b: dict | None, by: str, at: int) -> None:
    """PUT·DELETE /draft/{part} 본체. b = None이면 DELETE(원본으로 되돌림)."""
    drafts = store.table("drafts")
    # 1) 글 전체(letter)·묶음 연결(links): y=0 행의 그 칸
    if part in ("letter", "links"):
        if b is None:
            v = None
        elif part == "letter":
            v = str(b.get("text") if b.get("text") is not None else "")
        else:
            v = [None if x is None else float(x) if not float(x).is_integer() else int(x) for x in b["links"]] if isinstance(b.get("links"), list) else None
        if b is not None and v is None:
            raise ApiError(400, "links가 없어요")
        hit = any(r.get("cid") == cid and r.get("y") == 0 for r in drafts)
        store.edit_table("drafts", cid, lambda r: ... if r.get("y") != 0 else {**store.val_of(r), part: (store.init_of("drafts", r) or {}).get(part) if v is None else v},
                         [] if hit or v is None else [{"y": 0, part: v}], by, at)
        return
    # 2) 문단 하나: intro·form_N → y=0, qN·aN → y=N 행의 그 칸(화면 글에서 양식 머리는 뗌)
    pt = store.part_of(part, cid)
    if not pt:
        raise ApiError(400, "없는 문단 이름")
    text = None if b is None else str(b.get("text") if b.get("text") is not None else "")
    if text is not None and pt["head"] and text.startswith(pt["head"]):
        text = text[len(pt["head"]):]
    hit = any(r.get("cid") == cid and r.get("y") == pt["y"] for r in drafts)
    store.edit_table("drafts", cid, lambda r: ... if r.get("y") != pt["y"] else {**store.val_of(r), pt["field"]: (store.init_of("drafts", r) or {}).get(pt["field"]) if text is None else text},
                     [] if hit or text is None else [{"y": pt["y"], pt["field"]: text}], by, at)
