"""DB 폴더(handoff/.env LAWFLOW_DB) 읽기·쓰기와 서버 메모리 상태. frontend/app/dev_api.ts의 같은 부분을 옮겼다.

DB 폴더 = lawflow 결과 표(<표>.jsonl, 한 줄 = 한 행) + 흐름 상태 cases.jsonl + 알림 notes.jsonl.
- 결과 표 행: {cid, y, id, …값 칸, state(init·수정됨·삭제됨), by("ai"·담당자 id), at}
- cases.jsonl 한 줄: {cid, status, dept, owner, due_in, hist, memo, reclass, ext, sub, final} (글 없음)
- notes.jsonl 한 줄: {id, to, toUser, by, cid, kind, at, read}
서버 하나가 DB를 혼자 쓴다고 본다(여러 프로세스로 띄우지 않음). 쓰기는 임시 파일에 쓰고 이름을 바꿔 한 번에 갈아 끼운다.
"""
from __future__ import annotations

import json
import re
import os
import threading
import time
from pathlib import Path

import env  # noqa: F401 — handoff/.env를 os.environ에 채움

from . import flow

DB = Path(os.environ["LAWFLOW_DB"])                         # 지금 DB 폴더
STAFF_DATA = Path(os.environ.get("STAFF_DATA_JS", ""))     # 옛 민원 자료(추천 부서를 여기서 읽음)
NOT_TABLE = {"cases.jsonl", "notes.jsonl", "answers.jsonl"}  # lawflow 결과 표가 아닌 것(흐름 상태·알림·기관 원답변)
HIDE_KEYS = {"qa"}                                         # 화면 API로 내보내지 않는 칸(기관 원답변)
LOCK = threading.RLock()                                   # 메모리 상태·파일 쓰기를 한 번에 한 요청만

_rows: list[dict] | None = None   # 민원 행 캐시(처음 한 번 표에서 만듦)
_S: dict | None = None            # 흐름 상태 캐시 {'items': {cid: …}, 'notes': [...], 'owners': {...}}


def now_ms() -> int:
    """지금 시각(ms, JS Date.now()와 같은 꼴)."""
    return int(time.time() * 1000)


def read_jsonl(f: Path) -> list[dict]:
    """jsonl 파일 → 행 목록. 파일이 없으면 빈 목록."""
    if not f.exists():
        return []
    return [json.loads(l) for l in f.read_text(encoding="utf-8").splitlines() if l.strip()]


def write_jsonl(f: Path, xs: list[dict]) -> None:
    """행 목록 → jsonl 파일. 임시 파일(.tmp)에 다 쓴 뒤 이름을 바꿔 한 번에 갈아 끼움(쓰다 죽어도 반쪽 파일이 안 남게)."""
    f.parent.mkdir(parents=True, exist_ok=True)
    tmp = f.with_name(f.name + ".tmp")
    tmp.write_text("".join(json.dumps(x, ensure_ascii=False) + "\n" for x in xs), encoding="utf-8")
    os.replace(tmp, f)


def _old_depts() -> dict[str, dict]:
    """옛 민원 자료(data.js의 STAFF)에서 민원 번호 → 추천 부서 {'부서', '사업'}.
    lawflow에는 부서 고르기 단계가 없어 화면과 같이 이 값을 쓴다. 파일이 없으면 빈 dict(모두 고객소통처로 봄)."""
    return {r["id"]: r.get("dept") for r in data_js().get("STAFF", []) if r.get("id")}


def rows() -> list[dict]:
    """민원 행 목록(화면 lawflow_rows.js 행에서 서버가 쓰는 칸만): [{id, title, received, received_at, dept, group}].
    complaints 표 차례 그대로. dept = 추천 부서 {'부서', '사업'} 또는 None. 한 번 만들면 캐시(reset 때 비움)."""
    global _rows
    if _rows is None:
        old = _old_depts()
        # 업무 갈래(group): scope 표 지금 값의 route가 '업무 외'면 업무 외, 아니면 답변(고객소통처가 안내로 끝낼 민원 가리기)
        route = {r["cid"]: r.get("route") for r in read_jsonl(DB / "scope.jsonl")}
        _rows = [{"id": c["cid"], "title": c.get("title", ""), "received": str(c.get("received_at") or "")[:10],
                  "received_at": c.get("received_at") or "", "dept": old.get(c["cid"]),
                  "group": "업무 외" if route.get(c["cid"]) == "업무 외" else "답변"}
                 for c in read_jsonl(DB / "complaints.jsonl")]
    return _rows


def depts() -> list[str]:
    """부서 목록 = [고객소통처] + 민원 담당 부서(민원 많은 순, 같으면 처음 나온 순). 계정 번호(u01…)가 이 순서로 정해짐."""
    names = [flow.dept_of(r) for r in rows()]
    order = list(dict.fromkeys(d for d in names if d != flow.DESK))   # 처음 나온 순서
    order.sort(key=lambda d: -names.count(d))                           # 많은 순(파이썬 sort는 안정 정렬 → 같으면 처음 나온 순)
    return [flow.DESK, *order]


def accounts() -> list[dict]:
    """시연 계정 목록 [{id, name, dept, role}](dev.py, 기관 로그인을 붙이면 바꿈)."""
    from . import dev  # dev가 store를 부르므로 부를 때 가져옴
    return dev.accounts(depts())


def account(uid: str | None) -> dict | None:
    """계정 아이디 → 계정. 없으면 None."""
    return next((a for a in accounts() if a["id"] == uid), None) if uid else None


def state() -> dict:
    """흐름 상태(처음 한 번 DB cases.jsonl·notes.jsonl에서 읽어 캐시).
    표에 없는 민원(새로 들어온 lawflow 민원)은 '새로 들어옴'으로 심고, 담당자를 맞춘 뒤 표로 다시 씀."""
    global _S
    with LOCK:
        if _S is not None:
            return _S
        # 1) 표에서 읽음(cases: 민원 번호 → 흐름 상태, notes: id 칸은 버리고 차례로)
        items = {r["cid"]: {k: v for k, v in r.items() if k != "cid"} for r in read_jsonl(DB / "cases.jsonl")}
        notes = [{k: v for k, v in n.items() if k != "id"} for n in read_jsonl(DB / "notes.jsonl")]
        _S = {"items": items, "notes": notes}
        # 2) 표에 없는 민원은 새로 들어옴으로 심음
        from . import dev  # 시연용 처음 상태·담당자 나누기(dev.py)
        t = now_ms()
        for r in rows():
            if r["id"] not in items:
                items[r["id"]] = dev.seed_new(r["id"], t)
        # 3) 담당자 칸이 없는 민원만 담당자를 정하고 상태를 담당자 유무와 맞춤
        dev.set_owners(_S, depts())
        # 4) 바뀐 것을 표로 씀
        save()
        return _S


def save() -> None:
    """메모리 흐름 상태 → DB cases.jsonl·notes.jsonl(알림 id는 1부터 차례로 다시 붙임)."""
    with LOCK:
        S = _S or {"items": {}, "notes": []}
        # 두 파일을 차례로 씀. 파일마다는 한 번에 갈아 끼우지만, 둘 사이에 서버가 죽으면 cases는 새것·notes는 옛것일 수 있음
        write_jsonl(DB / "cases.jsonl", [{"cid": c, **it} for c, it in S["items"].items()])
        write_jsonl(DB / "notes.jsonl", [{"id": i + 1, **n} for i, n in enumerate(S["notes"])])


def tables_of(cid: str) -> dict[str, list[dict]]:
    """lawflow DB 표에서 이 민원 행만 모음 → {표 이름: [행…]} (원본 init 줄 포함, 기관 원답변 qa 칸은 뺌).
    흐름 상태·알림·기관 원답변 표는 결과 표가 아니라서 안 실음."""
    out: dict[str, list[dict]] = {}
    if not DB.is_dir():
        return out
    for f in sorted(DB.iterdir()):
        # 1) 결과 표 파일만
        if f.suffix != ".jsonl" or f.name in NOT_TABLE:
            continue
        # 2) 이 민원 행만, 숨길 칸 빼고
        xs = [{k: v for k, v in r.items() if k not in HIDE_KEYS} for r in read_jsonl(f) if r.get("cid") == cid or r.get("id") == cid]
        if xs:
            out[f.stem] = xs
    return out


def reset_cache() -> None:
    """민원 행·흐름 상태 캐시를 비움(DB를 통째로 바꿨거나 lawflow가 새 민원을 썼을 때). 다음 rows()·state()가 표에서 다시 읽음."""
    global _rows, _S
    with LOCK:
        _rows = None
        _S = None


def drop_rows() -> None:
    """민원 행 캐시만 비움(흐름 상태는 그대로). lawflow가 complaints·scope 표를 새로 쓴 뒤."""
    global _rows
    _rows = None


def row_of(cid: str) -> dict | None:
    """민원 번호 → 민원 행(없으면 None)."""
    return next((r for r in rows() if r["id"] == cid), None)


def can_edit(me: dict, cid: str) -> bool:
    """AI 결과를 고치거나 다시 돌릴 수 있나: 부서 사람 + 그 민원 부서 + 내 담당 + 처리 안 끝남 + 제출 전(보완 요청 받으면 다시 됨).
    고객소통처는 읽기만."""
    it = state()["items"].get(cid)
    if not it:
        return False
    return (me["dept"] != flow.DESK and it.get("dept") == me["dept"] and it.get("owner") == me["id"]
            and it.get("status") not in flow.G["CLOSED"] and it.get("status") != flow.ST["SUBMITTED"])


# ════════════════════════════════════════════════════════════════════
# 결과 표 고치기(dev_api.ts editTable과 같은 규칙, lawflow/db.py와도 같은 꼴)
#  행 = 키(cid·y·id) + 값 칸(지금 값) + state("init" 처음 돌린 결과 그대로 · "수정됨" · "삭제됨") + by("ai" 또는 담당자 id) + at
#  원본(처음 돌린 결과)은 init.jsonl {cid, stage, at, tables: {표: [키+값 행]}}에 따로 있고 안 바뀜
#  → 고친 값이 원본과 같으면 state "init", 다르면 "수정됨". 더한 행(원본에 없음)은 늘 "수정됨"
# ════════════════════════════════════════════════════════════════════
KEY_F = ("cid", "y", "id")
META_F = ("state", "by", "at")
STAGE_OF = {"yoji": "yoji", "quotes": "yoji", "scope": "scope", "past_picks": "past", "kb": "kb", "roots": "roots", "arts": "arts",
            "lines": "lines", "refs": "lines", "annexes": "lines", "drafts": "draft", "checks": "draft"}   # 표 → 그 표를 쓰는 단계(init 줄 찾기)
DELETE = {"deleted": True}    # 고치기 지시: 이 행을 뺌(state 삭제됨, 값은 그대로 둠)
RESTORE = {"restore": True}   # 고치기 지시: 뺀 행을 되살림


def table(t: str) -> list[dict]:
    """DB 표 하나 전체(<t>.jsonl)."""
    return read_jsonl(DB / f"{t}.jsonl")


def put_table(t: str, xs: list[dict]) -> None:
    """DB 표 하나를 통째로 씀. 잠금은 잡지 않음 — 읽고 고쳐 쓰는 쪽(edit_table·put_review·runner.fail_left)이 LOCK 안에서 부름."""
    write_jsonl(DB / f"{t}.jsonl", xs)


def val_of(r: dict | None) -> dict:
    """행의 값 칸만(키·state·by·at 뺌)."""
    return {k: v for k, v in (r or {}).items() if k not in KEY_F and k not in META_F}


def keys_of(r: dict) -> dict:
    """행의 키 칸만(cid·y·id 중 있는 것)."""
    return {k: r[k] for k in KEY_F if k in r}


def init_of(t: str, r: dict, init: list[dict] | None = None) -> dict | None:
    """원본 값: init.jsonl에서 이 행과 키(y·id)가 같은 원본 행의 값 칸. 원본에 없던 행이면 None."""
    init = table("init") if init is None else init
    L = next((x for x in init if x.get("cid") == r.get("cid") and x.get("stage") == STAGE_OF.get(t)), None)
    o = next((x for x in ((L or {}).get("tables") or {}).get(t, []) if x.get("y") == r.get("y") and x.get("id") == r.get("id")), None) if L else None
    return val_of(o) if o else None


def edit_table(t: str, cid: str, fix, adds: list[dict], by: str, at: int) -> None:
    """표 t에서 이 민원 행을 고치고 새 행을 더해 씀.
    fix(행) → 바라는 값 칸 전체(dict) | None(원본 값으로 되돌림) | DELETE | RESTORE | ... (Ellipsis = 그대로 둠)
    바라는 값이 지금 값과 같으면 그대로(by도 안 바뀜). adds = 표에 없던 행 [{y, id, …값}] → state "수정됨"."""
    with LOCK:
        xs, init = table(t), table("init")
        for i, r in enumerate(xs):
            # 1) 이 민원 행만, 고칠 지시가 있는 것만
            if r.get("cid") != cid:
                continue
            w = fix(r)
            if w is ...:
                continue
            iv = init_of(t, r, init)
            put = lambda v, i=i, r=r, iv=iv: xs.__setitem__(i, {**keys_of(r), **v, "state": "init" if iv is not None and v == iv else "수정됨", "by": by, "at": at})
            # 2) 빼기 / 되살리기
            if isinstance(w, dict) and w.get("deleted"):
                if r.get("state") != "삭제됨":
                    xs[i] = {**r, "state": "삭제됨", "by": by, "at": at}
                continue
            if isinstance(w, dict) and w.get("restore"):
                if r.get("state") == "삭제됨":
                    put(val_of(r))
                continue
            # 3) 값 고치기(None이면 원본 값으로). 지금 값과 같으면 그대로
            want = iv if w is None else val_of(w)
            if want is None:          # 원본이 없는 행을 되돌리라면 할 일 없음(JS처럼 빈 값 {}는 그대로 씀)
                continue
            if r.get("state") != "삭제됨" and want == val_of(r):
                continue
            put(want)
        # 4) 새 행 더하기
        for a in adds:
            xs.append({"cid": cid, **a, "state": "수정됨", "by": by, "at": at})
        put_table(t, xs)


def save_letter(cid: str, text: str, by: str) -> None:
    """제출·안내 글을 drafts 표 y=0 행 letter에 씀(지금 글과 같으면 그대로). 답변 글은 여기에만 둔다."""
    if not text:
        return
    hit = any(r.get("cid") == cid and r.get("y") == 0 for r in table("drafts"))
    edit_table("drafts", cid, lambda r: ... if r.get("y") != 0 else {**val_of(r), "letter": text}, [] if hit else [{"y": 0, "letter": text}], by, now_ms())


def templates() -> dict:
    """답변 양식 머리 글(backend/lawflow/templates.json)."""
    return json.loads((Path(env.ROOT) / "backend" / "lawflow" / "templates.json").read_text(encoding="utf-8"))


def part_of(part: str, cid: str) -> dict | None:
    """초안 문단 이름 → {y: drafts 표 행, field: 칸 이름, head: 화면 글에서 떼어 낼 양식 머리}. 모르는 이름이면 None.
    intro = 민원내용 문단(y=0), form_1~4 = 양식 문단(y=0), qN·aN = 요지 N의 질의·답변(y=N)."""
    import re as _re
    t = templates()
    ny = sum(1 for r in table("drafts") if r.get("cid") == cid and (r.get("y") or 0) > 0)   # 요지가 하나면 머리에 번호를 안 붙임
    if part == "intro":
        return {"y": 0, "field": "민원내용", "head": t["form_2"]}
    if _re.fullmatch(r"form_[1-4]", part):
        return {"y": 0, "field": part, "head": ""}
    m = _re.fullmatch(r"([qa])(\d+)", part)
    if m:
        mark = t["q_mark"] if m[1] == "q" else t["a_mark"]
        return {"y": int(m[2]), "field": "질의" if m[1] == "q" else "답변", "head": str(mark).replace("{n}", m[2] if ny > 1 else "") + " "}
    return None


# 화면에 보내는 민원 원문 칸(complaints 표의 나머지: 기관 원답변·전문·문답 등은 화면에 안 보냄)
SHOW_C = ("cid", "title", "body", "received_at", "due_date", "attachments")
_data_js: dict | None = None       # 옛 민원 자료(data.js) 줄별 캐시 {'STAFF': [...], 'STAFF_ARTS': {...}, …}


def data_js() -> dict:
    """옛 민원 자료(.env STAFF_DATA_JS)의 'window.X = …;' 줄들 → {X: 값}. 서버만 읽고 화면엔 필요한 것만 나눠 줌. 파일이 없으면 {}."""
    global _data_js
    if _data_js is None:                              # 한 번 읽으면 캐시
        out = {}
        if STAFF_DATA.is_file():
            # 'window.STAFF = [...];' 꼴 줄만: 이름 = 값(JSON, 끝 ; 뺌)
            for line in STAFF_DATA.read_text(encoding="utf-8").split("\n"):
                if line.startswith("window.") and "=" in line:
                    k, v = line[len("window."):].split("=", 1)
                    out[k.strip()] = json.loads(v.strip().rstrip(";"))
        _data_js = out
    return _data_js


# 파이프라인 단계 → 그 단계가 채우는 표(backend/lawflow/db.py TABLES와 같음). 단계를 마칠 때 화면에 이 표만 보냄(runner)
STAGE_TABLES = {"yoji": ["yoji", "quotes"], "scope": ["scope"], "past": ["past_picks"], "kb": ["kb"], "roots": ["roots"],
                "arts": ["arts"], "lines": ["lines", "refs", "annexes"], "draft": ["drafts", "checks"]}


def stage_part(cid: str, stages: list[str]) -> dict:
    """단계를 마친 민원의 그 단계 결과만(run 알림에 실어 화면 캐시에 갈아 끼움). stages가 비면(멈춤) steps·repeat만.
    반환: lawflow_part 꼴 {tables, past, old, kb_any} — tables = 그 단계들 표 + steps·repeat + init(그 단계들 원본 줄만)"""
    only = {t for st in stages for t in STAGE_TABLES.get(st, [])} | {"steps", "repeat"} | ({"init"} if stages else set())
    out = lawflow_part([cid], only)
    if "init" in out["tables"]:
        out["tables"]["init"] = [x for x in out["tables"]["init"] if x.get("stage") in stages]
    return out


def lawflow_part(cids: list[str], only: set[str] | None = None) -> dict:
    """민원을 열 때 화면 행 만들기(frontend/staff/lawflow_rows.js build)에 넣을 꼴 {tables, past, old, kb_any}을 이 민원들 것만 만듦.
    인자: cids = 민원 번호들(보통 하나), only = 이 표들만(없으면 전부; 과거 민원 답 past는 past_picks를 실을 때만)
    반환: tables = 표 이름 → 그 민원들 행(알림·기관 원답변 표는 안 실음, complaints는 SHOW_C 칸만)
          past = 고른 과거 민원의 제목·원문·접수일·답·통지일
          old = 민원 번호 → 옛 자료의 {dept(추천 부서), kb(참고 자료)}"""
    from datetime import datetime, timezone, timedelta
    want_c = set(cids)
    # 1) 표마다 이 민원들 행만
    tables: dict[str, list] = {}
    if DB.is_dir():
        for f in sorted(DB.iterdir()):
            t = f.stem
            if f.suffix != ".jsonl" or t in ("notes", "answers") or (only is not None and t not in only):
                continue
            xs = [r for r in read_jsonl(f) if r.get("cid") in want_c]
            if t == "complaints":
                xs = [{k: r[k] for k in SHOW_C if k in r} for r in xs]
            tables[t] = xs
    # 2) 고른 과거 민원만 답을 붙여 past로(과거 민원은 다른 민원이라 complaints·drafts·cases를 그 번호로 따로 읽음)
    want = {r.get("past_cid") for r in tables.get("past_picks", []) if r.get("past_cid")}
    past: dict[str, dict] = {}
    if want:
        orig = {r["cid"]: r for r in read_jsonl(DB / "answers.jsonl")}
        flow_ = {r["cid"]: r for r in read_jsonl(DB / "cases.jsonl")}
        letter = {r["cid"]: r.get("letter") or "" for r in read_jsonl(DB / "drafts.jsonl") if r.get("y") == 0 and r.get("state") != "삭제됨"}
        kst = lambda ms: datetime.fromtimestamp(ms / 1000, timezone(timedelta(hours=9))).strftime("%Y-%m-%d %H:%M")
        for c in read_jsonl(DB / "complaints.jsonl"):
            if c["cid"] not in want:
                continue
            fin, o = (flow_.get(c["cid"]) or {}).get("final") or {}, orig.get(c["cid"]) or {}
            mine = fin.get("at") and not fin.get("seeded") and not fin.get("guide") and letter.get(c["cid"])   # 화면에서 최종 확정한 답
            past[c["cid"]] = {"title": c.get("title"), "body": c.get("body") or "", "received_at": c.get("received_at"),
                              "notified_at": kst(fin["at"]) if mine else (o.get("notified_at") or c.get("notified_at")),
                              "answer": letter[c["cid"]] if mine else (o.get("answer") or c.get("answer_full") or c.get("answer_body") or "")}
    # 3) 옛 자료에서 추천 부서·참고 자료(lawflow에 부서 고르기가 없고, kb 표가 없으면 옛 참고 자료를 씀)
    old = {}
    for r in data_js().get("STAFF", []):
        if r.get("id") in want_c:
            old[r["id"]] = {"dept": r.get("dept"), "kb": r.get("kb") or {}}
    # 4) kb 표가 DB에 하나라도 있으면 화면은 옛 참고 자료 대신 그 표를 씀(이 민원 것이 없어도) — 표를 나눠 보내도 같게 알림
    kb_any = (DB / "kb.jsonl").is_file() and bool(read_jsonl(DB / "kb.jsonl"))
    return {"tables": tables, "past": past, "old": old, "kb_any": kb_any}


_WEAK_NAME = re.compile(r"^(?:민원|민원서|질의서|문의|질의|건의|문의드립니다|민원입니다)[.!?\s]*$")
_NEED = re.compile(r"\[(?:확인\s*필요|담당자\s*기입)")


def _weak_title(t: str) -> bool:
    """정보가 없는 제목인가(화면 CaseTitle.tsx weakTitle과 같은 규칙: 한글 3자 이하이거나 '민원서'처럼 이름뿐)."""
    return len(re.findall(r"[가-힣]", str(t))) <= 3 or bool(_WEAK_NAME.match(str(t).strip()))


def work_text(items: list) -> str:
    """담당자가 고친 관련 업무 [{name, quote, why?}] → scope 표 work 칸 글(AI가 쓰는 꼴 '이름(짚은 원문) → 까닭', ' / '로 이음).
    work 칸은 늘 이 글 꼴로 둔다. 목록 그대로 저장하면 목록 셈(_work_names)과 화면(lawflow_rows.js works)이 글로 읽다가 깨진다."""
    out = []
    for w in items or []:
        w = w if isinstance(w, dict) else {"name": w}
        name, quote, why = (str(w.get(k) or "").strip() for k in ("name", "quote", "why"))
        if name:
            out.append(f"{name}({quote}) → {why}".rstrip() if quote or why else name)
    return " / ".join(out)


def _work_names(work: str | list | None) -> list[dict]:
    """scope 표 work 칸('업무 이름(짚은 원문) → 까닭' / …)에서 업무 이름만 [{name}] (화면 lawflow_rows.js works의 name과 같음, 짚은 원문·까닭은 뺌).
    옛 저장분에 목록 꼴([{name, quote}])이 남아 있어도 읽는다."""
    if isinstance(work, list):
        work = work_text(work)
    if not work:
        return []
    out = []
    for w in re.split(r"\s+/\s+", work):          # 업무는 ' / '로 나뉨
        # '이름(짚은 원문) → 까닭' 꼴이면 이름만, 꼴이 다르면 통째로 이름
        m = re.match(r"^([^(]*)\((.*)\)\s*→\s*([\s\S]*)$", w)
        out.append({"name": (m.group(1) if m else w).strip()})
    return out


def list_rows(cids: list[str]) -> list[dict]:
    """목록 화면용 민원 요약 행(원문·초안·요지 글 없음). 민원을 열면 화면이 GET /api/rows/{cid}로 전체 행을 받아 바꿈.
    인자: cids = 민원 번호들(complaints 표 차례로 냄)
    반환: [{id, title, body, received, received_at, due, att_n, group, relevance, work_items: [{name}], yoji_n, need_mark,
            draft_done, dept, seed_status, seed_flow, partial: True}]
      body = 제목에 정보가 없을 때만 본문 앞 60자(목록 제목 옆 힌트), 아니면 None / att_n = 첨부 개수 / yoji_n = 요지 수(지운 것 뺌)
      need_mark = 지금 초안에 '[확인 필요]'·'[담당자 기입]'이 있나 / draft_done = 초안 단계를 마친 시각(완료일 셈)
      dept = 옛 자료의 추천 부서 / seed_flow = 흐름 상태(cases 표, 글 없음)"""
    want = set(cids)
    def group(t: str) -> dict[str, list]:
        """표 t에서 고른 민원(want) 행만 민원 번호별로 모음 → {cid: [행…]}."""
        g: dict[str, list] = {}
        for r in read_jsonl(DB / f"{t}.jsonl"):
            if r.get("cid") in want:
                g.setdefault(r["cid"], []).append(r)
        return g
    # 1) 필요한 표만 민원별로 묶음
    scope, yoji, drafts, steps, cases = group("scope"), group("yoji"), group("drafts"), group("steps"), group("cases")
    old = _old_depts()
    out = []
    for c in read_jsonl(DB / "complaints.jsonl"):
        cid = c["cid"]
        if cid not in want:
            continue
        s = (scope.get(cid) or [None])[0] or {}
        d0 = next((r for r in drafts.get(cid, []) if r.get("y") == 0), None)   # 화면 store.text와 같은 글(고친 글이 있으면 그것)
        st = next((r for r in steps.get(cid, []) if r.get("stage") == "draft"), None)
        flow_ = {k: v for k, v in (cases.get(cid) or [{}])[0].items() if k != "cid"} or None
        title = c.get("title") or ""
        # 2) 요약 칸만(글은 제목·힌트뿐)
        out.append({"id": cid, "title": title, "body": re.sub(r"\s+", " ", c.get("body") or "")[:60] if _weak_title(title) else None,
                    "received": str(c.get("received_at") or "")[:10], "received_at": c.get("received_at") or "",
                    "due": str(c.get("due_date") or "")[:10], "att_n": len(c.get("attachments") or []),
                    "group": "업무 외" if s.get("route") == "업무 외" else "답변", "relevance": s.get("level") or "",
                    "work_items": _work_names(s.get("work")), "yoji_n": sum(1 for r in yoji.get(cid, []) if r.get("state") != "삭제됨"),
                    "need_mark": bool(d0 and _NEED.search(d0.get("letter") or "")), "draft_done": (st or {}).get("done"),
                    "dept": old.get(cid), "seed_status": (flow_ or {}).get("status") or "새로 들어옴", "seed_flow": flow_, "partial": True})
    return out


# 소관 업무 묶기(화면 screens/Home.tsx WORKS·worksOf와 같은 규칙): 이름 앞머리 → 낱말 순으로 맞춤
WORKS = [("축산물 이력관리", r"이력관리"), ("축산물 품질평가", r"품질평가|등급판정|등급제|인증"), ("축산 유통 혁신", r"유통 혁신|원패스|수출입|축산물 유통"),
         ("스마트축산", r"스마트축산"), ("위생·안전 및 AI 전환", r"위생·안전|AI 전환"), ("기관 관련", r"기관 관련")]
QA, NONE = "민원·질의 응대", "관련 업무 없음"


def works_of(names: list[str]) -> set[str]:
    """업무 이름들 → 소관 업무 묶음(화면 worksOf와 같음). 아무것도 안 맞으면 빈 set."""
    out = set()
    for name in names:
        for x in re.split(r",|또는", str(name or "")):   # 한 이름에 업무가 여럿이면 쉼표·'또는'으로 나눔
            t = x.strip()
            if not t:
                continue
            # 1) 묶음 이름으로 시작하면 그 묶음
            head = next((k for k in [QA, *[k for k, _ in WORKS]] if t.startswith(k)), None)
            if head:
                out.add(head)
                continue
            # 2) 아니면 묶음마다 정한 낱말(WORKS 정규식)이 들어 있는 첫 묶음
            hit = next((k for k, rx in WORKS if re.search(rx, t)), None)
            if hit:
                out.add(hit)
    return out


def biz_counts(cids: list[str]) -> dict[str, int]:
    """이 민원들의 소관 업무별 건수(한 민원에 여럿이면 각각, 하나도 없으면 '관련 업무 없음'). 대시보드 ④가 목록 행 없이 씀.
    업무 이름은 목록 요약 행(list_rows의 work_items)과 같은 것을 씀."""
    out: dict[str, int] = {}
    for r in list_rows(cids):
        for w in works_of([x["name"] for x in r["work_items"]]) or {NONE}:
            out[w] = out.get(w, 0) + 1
    return out


def boot() -> dict:
    """화면이 로그인 뒤 처음 한 번 받는 공통 자료(민원 글 없음): 조문 원문 모음·보내기 규칙·답변 양식·판 정보·시연 도장·부서 목록."""
    d = data_js()
    return {"arts": d.get("STAFF_ARTS") or {}, "rules": d.get("STAFF_RULES"), "form": d.get("STAFF_FORM"),
            "meta": d.get("STAFF_META") or {}, "demo": d.get("STAFF_DEMO"), "depts": depts()}
