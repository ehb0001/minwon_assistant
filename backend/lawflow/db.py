"""lawflow 결과 DB 표. 표 하나 = jsonl 파일 하나(<out>/db/<표>.jsonl), 한 줄 = 한 행. run.py가 단계 결과를 쓰고 앞 단계를 읽으며, 화면·API도 이 표를 읽는다.

- 12-13 사용자 1: 결과 행은 평평하게 = 키 칸(cid·y·id) + 값 칸(지금 값) + state·by·at.
  state: "init"(처음 돌린 결과 그대로) · "수정됨"(고쳤거나 다시 돌려 바뀜, 더한 행도) · "삭제됨"(뺀 행, 값은 마지막 값 그대로 둠).
  by: 마지막으로 고친 쪽 — "ai"(모델이 돌림) 또는 담당자 계정 id. at: 그 시각. 화면은 by가 "ai"면 'AI'로 적음.
- 원본 = init.jsonl(단계 출력 하나 = 한 줄 {cid, stage, at, tables: {표: [키+값 행]}}). 처음 돌릴 때(그 민원·단계 줄이 없을 때)
  또는 fresh=True(run.py --backup = 처음 상태로 넣음)일 때만 씀, 그 밖에는 안 바뀜. 환류 = init 대 결과 표 지금 값.
- 다시 돌리면 결과 표만 고침: 키(y·id)가 같은 행은 값을 새 값으로(init과 같으면 state "init", 다르면 "수정됨"),
  새 결과에 없는 행은 init에 있던 것이면 "삭제됨", 아니면(담당자·지난 다시 돌리기가 더한 행) 뺌, 새로 생긴 행은 "수정됨"으로 더함.
  다시 돌린 단계의 담당자 수정은 덮여 사라지므로 화면이 다시 돌리기 전에 알린다. 다시 돌리지 않은 단계는 그대로(화면이 '구버전' 표시).
- 흐름 상태(민원 처리 단계·부서·담당·기한·이력, 글 없음)는 같은 폴더 cases.jsonl·알림은 notes.jsonl — API 서버(backend/api/store.py)만 씀.
- 줄 아이디 = 법에 적힌 자리 '요지|법령|제26조제4항제1호가목'(별표 줄은 '요지|법령|별표 13|b12', bN = 항목 첫 줄 번호).
  다시 돌려도 같은 줄은 같은 아이디라 값을 맞춰 덮을 수 있다. 같은 줄이 두 번 뽑히면 한 행(앞의 것). 차례는 ord 칸.
  초안 글의 [1-3]은 초안 재료 차례 번호 → drafts 행 '줄' 칸 {"1-3": 줄 아이디}가 어느 줄인지 적어 둔다.
"""
from __future__ import annotations

import json
import os
import re
import threading
from pathlib import Path

TABLES = {  # 단계 → 그 단계가 채우는 표(steps는 모든 단계가 한 행씩)
    "input": ["complaints"], "yoji": ["yoji", "quotes"], "scope": ["scope"], "past": ["past_picks"], "kb": ["kb"], "roots": ["roots"],
    "arts": ["arts"], "lines": ["lines", "refs", "annexes"], "draft": ["drafts", "checks"],
}
REVIEWS = "reviews"  # 검토 표(화면이 씀): {cid, stage, target, pick, fix, note, by, at} — cid+stage+target당 한 행, 다시 쓰면 덮어씀
_LOCK = threading.Lock()  # run.py가 민원 여럿을 스레드로 돌림: 표 파일 고쳐 쓰기를 한 번에 하나씩


KEYS = ("cid", "y", "id")
META = ("state", "by", "at")
INIT = "init"  # 원본 표 이름(init.jsonl)


def _row(cid: str, y: int | None, id_: str | None, v: dict) -> dict:
    """결과 한 행(아직 state·by·at 없음)을 만든다. cid = 민원 번호, y = 요지 번호(없으면 칸 안 둠), id_ = 행 아이디(없으면 칸 안 둠), v = 값 칸들.
    반환: {cid, y?, id?, ...v}."""
    r = {"cid": cid}
    if y is not None: r["y"] = y
    if id_ is not None: r["id"] = id_
    return r | v


def _val(r: dict) -> dict:
    """행의 값 칸만(키·state·by·at 뺌)."""
    return {k: x for k, x in r.items() if k not in KEYS and k not in META}


def value(r: dict) -> dict | None:
    """행의 지금 값(키·state·by·at 뺀 칸들). 뺀 행(state "삭제됨")은 None."""
    return None if r.get("state") == "삭제됨" else _val(r)


def line_id(y, x: dict) -> str:
    """줄 아이디 = 법에 적힌 자리. 줄 고르기가 붙인 pos(lawdata.units, 조문 차례로 매김)가 있으면 그것,
    없으면(12-13 전 결과) 줄 글로 찾음(lawdata.line_paths, 같은 글 줄이 둘이면 앞 자리). 조를 못 찾으면 '제N조|aK-L'(그 회차 표지)."""
    from .lawdata import art_no, line_paths
    law = re.sub(r"\s", "", x["law"])
    # 1) 별표 줄: '요지|법령|별표 N|bK'(bK = 그 항목 첫 줄 표지)
    if str(x["art"]).startswith("별표"): return f"{y}|{law}|{x['art']}|{x.get('tag')}"
    # 2) 줄 고르기가 붙인 자리(pos)가 있으면 그것
    if x.get("pos"): return f"{y}|{law}|{x['pos']}"
    # 3) 옛 결과: 조문 글로 자리를 찾고, 못 찾으면 '제N조|표지'
    no = str(x["art"]).rsplit(":", 1)[-1]
    return f"{y}|{law}|" + (line_paths(x["law"], no).get(str(x["line"]).strip()) or f"{art_no(no)}|{x.get('tag')}")


def _read(p: Path) -> list[dict]:
    """jsonl 표 파일 p를 행 목록으로 읽는다. 파일이 없으면 빈 목록."""
    return [json.loads(l) for l in p.read_text(encoding="utf-8").splitlines() if l.strip()] if p.exists() else []


def _write(p: Path, rows: list[dict]) -> None:
    """행 목록 rows로 표 파일 p를 통째로 다시 쓴다. 임시 파일에 쓴 뒤 바꿔 끼워, 쓰다 멈춰도 반쯤 쓴 파일이 남지 않게 한다."""
    tmp = p.with_suffix(".jsonl.tmp")
    tmp.write_text("".join(json.dumps(r, ensure_ascii=False) + "\n" for r in rows), encoding="utf-8")
    os.replace(tmp, p)


def _key(r: dict) -> tuple:
    """한 민원 안에서 행을 가리키는 키 (요지 번호, 행 아이디). 다시 돌린 결과를 기존 행과 맞출 때 씀."""
    return r.get("y"), r.get("id")


def _overwrite(old: list[dict], new: list[dict], init: list[dict], at: str | None) -> list[dict]:
    """다시 돌린 결과(new)를 이 민원의 기존 행(old)에 덮어씀. init = 그 단계 원본 행(init.jsonl), at = 다시 돌린 시각.
    반환: 이 민원의 새 행 목록(기존 행 차례 그대로 + 새로 생긴 행은 끝에)."""
    nv, iv = {_key(r): r for r in new}, {_key(r): _val(r) for r in init}
    st = lambda k, v: "init" if iv.get(k) == v else "수정됨"
    out = []
    # 기존 행마다: 새 결과에 같은 키가 있으면 그 값으로(지금 값과 같고 빠진 행도 아니면 그대로), 없으면 원본 행은 삭제됨·더한 행은 뺌
    for r in old:
        k = _key(r); n = nv.pop(k, None)
        if n is not None:
            v = _val(n)
            if v != _val(r) or r.get("state") == "삭제됨": r = {x: r[x] for x in KEYS if x in r} | v | {"state": st(k, v), "by": "ai", "at": at}
        elif k not in iv: continue
        elif r.get("state") != "삭제됨": r = r | {"state": "삭제됨", "by": "ai", "at": at}
        out.append(r)
    # 새 결과에만 있는 행
    return out + [n | {"state": st(_key(n), _val(n)), "by": "ai", "at": at} for n in nv.values()]


def _init_rows(db: Path, cid: str, stage: str) -> dict | None:
    """init.jsonl에서 이 민원·단계 원본 줄({cid, stage, at, tables}). 없으면 None."""
    return next((x for x in _read(db / f"{INIT}.jsonl") if x["cid"] == cid and x["stage"] == stage), None)


def _put(db: Path, table: str, cid: str, new: list[dict], init: list[dict] | None, at: str | None) -> None:
    """한 표에 이 민원의 단계 결과를 씀. init = None이면 처음(원본으로 갈아 끼움: state "init"), 아니면 그 원본 행과 견줘 덮어씀(_overwrite).
    db = 표 폴더, table = 표 이름, cid = 민원 번호, new = 이번 결과 행들(_row로 만든 것), at = 돌린 시각."""
    db.mkdir(parents=True, exist_ok=True)
    p = db / f"{table}.jsonl"
    with _LOCK:
        rows = _read(p); rest = [r for r in rows if r["cid"] != cid]; old = [r for r in rows if r["cid"] == cid]
        _write(p, rest + ([r | {"state": "init", "by": "ai", "at": at} for r in new] if init is None else _overwrite(old, new, init, at)))


def _replace(db: Path, table: str, drop, rows: list[dict]) -> None:
    """표에서 drop(행)이 참인 행을 빼고 rows를 붙인다(cid 순서는 신경 쓰지 않음)."""
    db.mkdir(parents=True, exist_ok=True)
    p = db / f"{table}.jsonl"
    with _LOCK: _write(p, [r for r in _read(p) if not drop(r)] + rows)


# ── 단계 결과 → 표 행 ──
def _yoji(cid, r):
    """요지 단계 결과 r(extract.parse의 items) → 요지 표(요지당 한 행, y = 1부터)와 인용 표(인용당 한 행, id = '요지-차례')."""
    Y, Q = [], []
    for i, it in enumerate(r.get("items") or [], 1):
        Y.append(_row(cid, i, None, {"summary": it["summary"], "kinds": it.get("kinds") or []}))
        Q += [_row(cid, i, f"{i}-{k}", q) for k, q in enumerate(it.get("quotes") or [], 1)]
    return {"yoji": Y, "quotes": Q}


def _past(cid, r):
    """과거 민원 단계 결과 r({"yoji": {요지: {"picks": [...]}}}) → past_picks 표(고른 과거 민원당 한 행, id = '요지-차례')."""
    out = []
    for y, v in (r.get("yoji") or {}).items():
        out += [_row(cid, int(y), f"{y}-{k}", {"past_cid": p.get("cid"), "j": p.get("j"), "summary": p.get("summary"), "why": p.get("why")})
                for k, p in enumerate(v.get("picks") or [], 1)]
    return {"past_picks": out}


def _kb(cid, r):
    """참고 자료 단계 결과 r({"yoji": {요지: {"kb": [...]}}}) → kb 표(요지마다 찾은 자료당 한 행, id = '요지|순위'). 값 칸 = rank·종류·출처·제목·위치·본문·url·날짜·score·cand_rank(로컬 후보 순위)·까닭(모델이 고른 까닭)·post(축산물이력제 글 바로 열기 POST 정보, 없으면 null)."""
    out = []
    for y, v in (r.get("yoji") or {}).items():
        out += [_row(cid, int(y), f"{y}|{g.get('rank', k)}", {x: g.get(x) for x in ("rank", "종류", "출처", "제목", "위치", "본문", "url", "날짜", "score", "cand_rank", "까닭", "post")})
                for k, g in enumerate(v.get("kb") or [], 1)]
    return {"kb": out}


def _roots(cid, r):
    """뿌리 법령 단계 결과 → roots 표(요지마다 고른 법령당 한 행, id = 법령 이름)."""
    return {"roots": [_row(cid, int(y), root, {"root": root}) for y, v in (r.get("yoji") or {}).items() for root in v.get("roots") or []]}


def _arts(cid, r):
    """조 고르기 단계 결과 → arts 표(요지마다 고른 조당 한 행, id = '법령:조 번호'). kind '조' = 고른 조, '정의' = 함께 붙인 정의 조.
    root = 그 조를 찾아낸 뿌리 법령."""
    out = []
    for y, v in (r.get("yoji") or {}).items():
        root_of = {a: rt for rt, arts in (v.get("per_root") or {}).items() for a in arts}   # 조 → 그 조를 찾아낸 뿌리 법령
        out += [_row(cid, int(y), a, {"art": a, "kind": "조", "root": root_of.get(a)}) for a in v.get("arts") or []]
        out += [_row(cid, int(y), a, {"art": a, "kind": "정의", "root": root_of.get(a)}) for a in v.get("defs") or []]
    return {"arts": out}


def _lines(cid, r):
    """줄 표: law_lines.materials와 같은 차례(고른 조 줄 → 그 별표 줄 → 가리킴 조 줄 → 그 별표 줄, ai.ord), 아이디는 법 자리(line_id).
    같은 줄이 두 번 오면(고른 조·가리킴 조 양쪽, 모델이 같은 표지를 두 번) 앞의 것만."""
    L, R = [], []
    # 요지마다: 고른 조(main) → 가리킴 조(ref) 차례로 줄을 넣고, 같은 줄 아이디는 한 번만
    for y, v in (r.get("yoji") or {}).items():
        seen = set()
        def add(ai):
            """줄 하나를 L에 더함(같은 줄 아이디가 이미 있으면 건너뜀). ord = 더한 차례."""
            i = line_id(y, ai)
            if i in seen: return
            seen.add(i); L.append(_row(cid, int(y), i, ai | {"ord": len(seen)}))
        for src in ("main", "ref"):
            part = v.get(src)
            if not part: continue
            for x in part.get("lines") or []:
                add({"src": src, "law": x["law"], "art": x["art"], "line": x["line"], "label": x.get("label"), "why": x.get("why"), "top": x.get("top"), "tag": x.get("tag")}
                    | {k: x[k] for k in ("pos", "via") if x.get(k)})  # pos = 법 자리(줄 아이디), via = 펼친 표지(v8 'a3'·'a3-4.*')
            for a in part.get("annex") or []:
                for x in a.get("lines") or []:
                    add({"src": src, "law": a["law"], "art": f"별표 {a['annex']}", "line": x["line"], "label": x.get("label"), "why": x.get("why"),
                         "top": x.get("top"), "tag": x.get("tag"), "from": a.get("from")})
        # 가리킴 조 표: 고른 조 글이 가리킨 다른 조(어디서 가리켰는지·가리킨 줄)
        R += [_row(cid, int(y), f"{y}-{k}", {"art": x["art"], "kind": x.get("kind"), "from": x.get("from"), "lines": x.get("lines")})
              for k, x in enumerate(v.get("refs") or [], 1)]
    # 별표 글 표(12-11 사용자 1: 화면이 별표를 표로 그리고 고른 칸 아래에 판단을 적음). 별표 줄의 tag 'bN' = 이 글의 빈 줄 뺀 N번째 줄
    A, seen = [], set()
    for a in L:
        if not str(a["art"]).startswith("별표") or (a["law"], a["art"]) in seen: continue
        seen.add((a["law"], a["art"]))
        t = _annex_text(a["law"], a["art"].split(" ", 1)[1])
        if t: A.append(_row(cid, None, f"{a['law']}|{a['art']}", {"law": a["law"], "annex": a["art"], "text": t}))
    return {"lines": L, "refs": R, "annexes": A}


def _annex_text(law: str, no: str) -> str:
    """별표 본문(law_lines가 줄을 자를 때 쓴 것과 같은 lawdata.annexes: 기준일 판·가는 선으로 바꾼 글, 줄 번호 bN이 이 글과 맞음). 못 찾으면 빈 글.
    12-16 사용자 1: 전에는 바깥 law_check.annexes(현행판·선 안 바꿈)를 읽어 C043 별표 5가 굵은 선 그대로 남았음."""
    try:
        from . import lawdata  # run.py가 put을 기준일(at_date) 안에서 부르므로 그날 판
        return lawdata.annexes(law).get(re.sub(r"\s", "", no)) or ""
    except Exception:
        return ""


def _draft(cid, r):
    """초안 단계 결과 r(draft.write의 반환) → drafts 표(y=0 전체 한 행 + 요지당 한 행)와 checks 표(점검 글 한 줄당 한 행, id = 'cN')."""
    p = r.get("parsed") or {}
    D = [_row(cid, 0, None, {"민원내용": p.get("민원내용"), "빠진 요지": p.get("빠진 요지"), "letter": r.get("letter")})]  # y=0: 요지 밖(민원 정리·답변서 전체)
    tab = r.get("lines") or {}  # draft.build의 {"1-3": 재료 줄(id 포함)}
    D += [_row(cid, int(y), None, {"갈래": v.get("갈래"), "질의": v.get("질의"), "답변": v.get("답변"), "결론": v.get("결론"), "쓴 줄": v.get("쓴 줄") or [],
                                   **({"까닭": v.get("까닭")} if v.get("까닭") else {}), **{c: v[c] for c in ("확인1", "확인2", "확인3") if c in v},
                                   "줄": {t: x.get("id") for t, x in tab.items() if t.startswith(f"{y}-")}})
          for y, v in (p.get("요지") or {}).items()]
    # 점검 글: '요지 2: ...'로 시작하면 그 요지 행(y=2), 아니면 y=0
    C = []
    for k, t in enumerate(r.get("check") or [], 1):
        m = re.match(r"\s*요지\s*(\d+)\s*:", t)
        C.append(_row(cid, int(m.group(1)) if m else 0, f"c{k}", {"text": t}))
    return {"drafts": D, "checks": C}


def _step(cid, stage, r, note) -> dict:
    """steps 표 한 행: 모델·지시문·비용·시각 + 모델 원래 출력(raw) + 나머지 기록(extra).
    cid = 민원 번호, stage = 단계 이름, r = 그 단계 결과, note = run.py가 붙인 기록({"done": 마친 시각}).
    반환: steps 한 행(status = 'done')."""
    log = dict(r.get("log") or {})
    # 모델 원래 출력: 보통 한 덩이, 과거 민원은 요지마다, 줄 고르기는 요지마다 고른 조·가리킴 조 둘
    raw = r.get("raw", log.pop("raw", None))
    if stage == "past": raw = {y: v.get("raw") for y, v in (r.get("yoji") or {}).items()}
    if stage == "lines": raw = {y: {s: (v.get(s) or {}).get("raw") for s in ("main", "ref")} for y, v in (r.get("yoji") or {}).items()}
    # 나머지 기록: log에서 위 칸으로 뺀 것 말고 전부 + 결과의 문제·잘림·건너뜀·빈 결과 표시
    extra = {k: v for k, v in log.items() if k not in ("model", "prompt", "cost", "secs")}
    for k in ("problems", "truncated", "skipped", "empty"):
        if k in r: extra[k] = r[k]
    if stage == "arts":  # 줄 고르기가 가리킴 조를 찾을 때 쓰는 뿌리별 후보(arts 표에는 최종 고른 조만 남음) — run.py가 다시 읽음
        extra["per_root"] = {y: v.get("per_root") or {} for y, v in (r.get("yoji") or {}).items()}
    if stage in ("past", "lines"):  # 요지마다 '없음' 까닭
        why = {y: (v.get("none_why") if stage == "past" else {s: (v.get(s) or {}).get("none_why") for s in ("main", "ref")}) for y, v in (r.get("yoji") or {}).items()}
        extra["none_why"] = why
    if stage == "lines":  # 12-13 사용자 1: 별표 고르기(2차)도 모델 원래 출력·'없음' 까닭·고른 항목 수를 남김(고른 것 0이 '없음'인지 '못 읽음'인지 가리려고)
        extra["annex"] = {y: {s: [{"law": a.get("law"), "annex": a.get("annex"), "from": a.get("from"), "raw": a.get("raw"),
                                   "none_why": a.get("none_why"), "n": len(a.get("lines") or [])} for a in (v.get(s) or {}).get("annex") or []]
                              for s in ("main", "ref")} for y, v in (r.get("yoji") or {}).items()}
    return {"cid": cid, "stage": stage, "model": log.get("model"), "prompt": log.get("prompt"), "cost": log.get("cost"),
            "secs": log.get("secs"), "done": (note or {}).get("done"), "raw": raw, "extra": extra, "status": "done"}


def save(db: str | Path, cid: str, stage: str, r: dict, note: dict | None = None, fresh: bool = False) -> None:
    """한 민원의 한 단계 결과를 표들에 쓴다. 그 단계 원본(init.jsonl 줄)이 없거나 fresh면 원본으로 씀(init 줄 + 결과 표 state "init"),
    아니면 결과 표만 덮어씀(_put). steps 행은 늘 갈아 끼움(기록). stage='input'이면 r = 민원 원본(complaints 표, state 없음)."""
    db = Path(db)
    # 쓰는 차례: (원본이 없으면) init 줄 → 결과 표들(표마다 따로) → 맨 끝에 steps 행.
    #  표마다 잠금·갈아 끼우기를 따로 하므로 중간에 죽으면 표 일부만 새 값일 수 있다. 이때 steps는 마침(done)으로 바뀌지 않아
    #  API 서버가 그 단계를 실패로 표시하고(runner.fail_left), 그 단계를 다시 돌리면 init과 견줘 맞춰 덮는다.
    # 민원 원본은 complaints 표에 그대로
    if stage == "input":
        _replace(db, "complaints", lambda x: x["cid"] == cid, [{"cid": cid} | {k: v for k, v in r.items() if k != "id"}])
        return
    conv = {"yoji": _yoji, "past": _past, "kb": _kb, "roots": _roots, "arts": _arts, "lines": _lines, "draft": _draft,
            "scope": lambda c, x: {"scope": [_row(c, None, None, {"level": x.get("level"), "work": x.get("work"), "route": x.get("route")})] if "route" in x else []}}[stage]
    # 단계 결과 → 표별 행(건너뛰었거나 빈 결과면 그 단계 표들을 빈 목록으로: 다시 돌린 것이면 원본 행이 삭제됨)
    tabs = conv(cid, r) if not (r.get("skipped") or r.get("empty")) else {t: [] for t in TABLES[stage]}
    if stage == "draft" and r.get("letter") and not tabs.get("drafts"):  # 업무 외 정형 안내
        tabs["drafts"] = [_row(cid, 0, None, {"민원내용": None, "빠진 요지": None, "letter": r["letter"]})]
    at = (note or {}).get("done")
    init = None if fresh else _init_rows(db, cid, stage)
    if init is None:  # 원본 줄을 (다시) 씀
        line = {"cid": cid, "stage": stage, "at": at, "tables": {t: [{k: v for k, v in x.items() if k != "cid"} for x in tabs.get(t, [])] for t in TABLES[stage]}}
        _replace(db, INIT, lambda x: x["cid"] == cid and x["stage"] == stage, [line])
    for t in TABLES[stage]:
        _put(db, t, cid, tabs.get(t, []), None if init is None else [{"cid": cid} | x for x in init["tables"].get(t, [])], at)
    _replace(db, "steps", lambda x: x["cid"] == cid and x["stage"] == stage, [_step(cid, stage, r, note)])


STATUS = ("wait", "run", "done", "fail")  # steps 행 status: 기다림·도는 중·마침·실패(칸 없음 = 마침, 12-13 전 행)


def set_status(db: str | Path, cid: str, stages: list[str], status: str, only: tuple = ()) -> None:
    """steps 표에서 이 민원의 stages 행 status만 바꿈(결과 칸은 그대로). 12-13 사용자 1: 화면이 이 칸을 보고 도는 단계 창을 덮음.
    only를 주면 지금 status가 그 안인 행만 바꿈(예: 실패 정리 = only=('wait','run')). 행이 없으면 status만 든 행을 더함(done 없음 = 결과 없음)."""
    assert status in STATUS
    db = Path(db); p = db / "steps.jsonl"
    with _LOCK:
        rows, seen = _read(p), set()
        # 있는 행은 status만 바꾸고, 없는 단계는(only가 없을 때만) status만 든 행을 더함
        for r in rows:
            if r["cid"] == cid and r.get("stage") in stages:
                seen.add(r["stage"])
                if not only or r.get("status", "done") in only: r["status"] = status
        if not only: rows += [{"cid": cid, "stage": st, "status": status} for st in stages if st not in seen]
        db.mkdir(parents=True, exist_ok=True); _write(p, rows)


def set_value(db: str | Path, table: str, cid: str, key: dict, value: dict | None, by: str, at) -> None:
    """한 행의 값을 고침(담당자 고침을 파이썬에서 쓸 때). key = 그 행을 가리키는 칸들(예: {"y": 2} 또는 {"y": 1, "id": "1|축산법|제26조제1항"}),
    value = 값 칸 전체(None이면 뺌 = state "삭제됨"), by = 고친 사람 id 또는 "ai", at = 시각.
    맞는 행이 없으면 더한 행으로 붙임(state "수정됨"). API 서버(backend/api/store.py edit_table)도 같은 규칙으로 씀."""
    db = Path(db); p = db / f"{table}.jsonl"
    with _LOCK:                                   # 읽기 → 고치기 → 쓰기를 한 번에(다른 스레드가 사이에 못 씀)
        rows, hit = _read(p), False
        # 1) key가 맞는 행: 값을 바꾸고 수정됨, value가 None이면 값은 두고 삭제됨
        for i, r in enumerate(rows):
            if r["cid"] == cid and all(r.get(k) == v for k, v in key.items()):
                rows[i] = (r if value is None else {k: r[k] for k in KEYS if k in r} | value) | {"state": "삭제됨" if value is None else "수정됨", "by": by, "at": at}
                hit = True
        # 2) 맞는 행이 없으면 더한 행으로
        if not hit and value is not None: rows.append({"cid": cid} | key | value | {"state": "수정됨", "by": by, "at": at})
        db.mkdir(parents=True, exist_ok=True); _write(p, rows)


def rows(db: str | Path, table: str, cid: str) -> list[dict]:
    """한 민원의 한 표 행들(화면·API가 읽는 자리)."""
    return [r for r in _read(Path(db) / f"{table}.jsonl") if r["cid"] == cid]
