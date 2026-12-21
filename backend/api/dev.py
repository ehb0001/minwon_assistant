"""시연·개발용 코드 모음(운영 전에 이 파일과 main.py의 include_router 한 줄을 통째로 뺀다).

- 가상 계정(accounts): 부서마다 하나 + 이력관리처 두 사람. 기관 로그인을 붙이면 뺌
- 담당자 나누기(set_owners): DB에 담당자 칸이 없는 민원만 해시로 정함
- 새 민원 처음 상태(seed_new): 내부 회신기한을 해시로 정함(실제로는 고객소통처가 배정할 때 정함)
- 시연용 경로: POST /api/reset(상태 처음으로) · GET /api/testset(시험 민원 목록) · GET /api/staff-answer/{cid}(담당자 실제 답)
화면 쪽 시연용 코드는 frontend/app/src/dev/에 모여 있다.
"""
from __future__ import annotations

import os
import shutil
from pathlib import Path

from fastapi import APIRouter, Request

from . import events, flow, runner, store
from .flow import DESK, G, ST, js_hash

router = APIRouter()
COMPLAINTS = Path(os.environ.get("COMPLAINTS_FILE", ""))         # 민원 원문(시험 민원·담당자 답)
REPEAT_DEMO = ["C070"]                                           # 반복 의심 시연용 개발 민원(시험 민원 목록에 같이 냄)

# ── 시연 계정 규칙(옛 화면 dev_demo.js를 옮긴 것) ──
TEAM = {"이력관리처": 2}   # 사람이 둘인 부서(A = 원래 계정, B = 맨 뒤 새 번호)
PER_PERSON = 10            # 여러 사람 부서에서 사람마다 맡기는 민원 수(해시 순), 나머지는 담당자 없음



def accounts(depts: list[str]) -> list[dict]:
    """부서 목록 → 시연 계정 목록. 부서마다 하나(u01…, 부서 순서대로), TEAM 부서는 사람을 더해 맨 뒤 번호로.
    인자 depts = [고객소통처, 그 밖 부서(민원 많은 순)…] / 반환 = [{id, name, dept, role}]"""
    uid = lambda n: f"u{n:02d}"
    # 1) 부서마다 첫 계정(여러 사람 부서면 이름 끝에 ' A')
    out = [{"id": uid(i + 1), "name": d + " 담당자" + (" A" if TEAM.get(d, 1) > 1 else ""), "dept": d} for i, d in enumerate(depts)]
    # 2) 여러 사람 부서의 두 번째 사람부터 맨 뒤 번호로
    n = len(depts)
    for d in depts:
        for k in range(1, TEAM.get(d, 1)):
            n += 1
            out.append({"id": uid(n), "name": f"{d} 담당자 {'ABCDEFGH'[k]}", "dept": d})
    # 3) 역할: 고객소통처면 배정·확정 하는 쪽, 아니면 답변 쓰는 쪽
    for a in out:
        a["role"] = "고객소통처" if a["dept"] == DESK else "부서"
    return out


def _fit_owner(cid: str, it: dict) -> None:
    """부서 손 상태를 담당자 유무와 맞춤(담당자 있으면 답변 작성 중, 없으면 부서 배정됨·담당자 배정 중 중 해시로 하나)."""
    if it.get("status") == ST["OWNER_SET"]:      # 옛 저장분 → 답변 작성 중
        it["status"] = ST["WRITING"]
    if it.get("status") not in G["IN_DEPT"]:
        return
    pair = [ST["WRITING"], ST["WRITING"]] if it.get("owner") else [ST["DEPT_SET"], ST["OWNER_PENDING"]]
    if it["status"] not in pair:
        it["status"] = pair[js_hash(cid + ":stage") % 2]


def set_owners(S: dict, depts: list[str]) -> dict:
    """흐름 상태 S에 계정 표(부서 → 아이디들)를 심고, 담당자 칸이 아예 없는 민원만 담당자를 정한다(정해 둔 담당자는 지킴).
    인자 S = {'items': {cid: 흐름 상태}, 'notes': [...]}, depts = 부서 목록 / 반환 = 같은 S(고쳐서)"""
    # 1) 옛 저장분의 '담당자 배정됨' → '답변 작성 중'
    for it in S["items"].values():
        if it.get("status") == ST["OWNER_SET"]:
            it["status"] = ST["WRITING"]
    # 2) 부서 → 계정 아이디들
    S["owners"] = {}
    for a in accounts(depts):
        S["owners"].setdefault(a["dept"], []).append(a["id"])
    # 3) 여러 사람 부서: 그 부서 민원을 해시 순으로 늘어놓고 앞에서부터 사람마다 PER_PERSON건, 나머지는 담당자 없음
    pick: dict[str, str | None] = {}
    for d, ids in S["owners"].items():
        if len(ids) < 2:
            continue
        cids = sorted((c for c, it in S["items"].items() if it.get("dept") == d), key=lambda c: (js_hash(c + ":owner"), c))
        for i, c in enumerate(cids):
            pick[c] = ids[i // PER_PERSON] if i < len(ids) * PER_PERSON else None
    # 4) 담당자 칸이 없는 민원만 채움(한 사람 부서는 그 사람, 여러 사람 부서는 3)에서 고른 사람)
    for c, it in S["items"].items():
        if "owner" in it:
            continue
        ids = S["owners"].get(it.get("dept") or "", [])
        it["owner"] = pick.get(c) if len(ids) > 1 else (ids[0] if ids else None)
    # 5) 상태를 담당자 유무와 맞춤
    for c, it in S["items"].items():
        _fit_owner(c, it)
    return S


def seed_new(cid: str, now_ms: int) -> dict:
    """DB cases 표에 없는 민원(새로 넣은 민원 등)의 처음 흐름 상태 = 새로 들어옴(부서 없음).
    인자 cid = 민원 번호, now_ms = 지금 시각(ms) / 반환 = 흐름 상태 한 건 {status, dept, due_in, hist}"""
    h = js_hash(cid)
    return {"status": ST["NEW"], "dept": None, "due_in": (h >> 4) % 9 - 2, "hist": [{"at": now_ms, "what": "처음 상태(dev): " + ST["NEW"]}]}



def _main():
    """main.py 도우미(로그인 확인·응답 꼴·처음 상태 폴더). main이 이 파일을 부르므로 부를 때 가져옴."""
    from . import main
    return main


@router.post("/api/reset")
async def reset(req: Request):
    """POST /api/reset — '상태 처음으로': 처음 상태 DB(.env LAWFLOW_BACKUP)를 지금 DB에 통째로 덮어씀.
    고친 값·다시 돌린 결과·진행상태·담당자·알림이 전부 그때로. 모든 계정에 돌아감 → 열린 연결 전부에 reset 알림.
    받는 값: 없음(로그인한 사람이면 누구나)
    출력: 성공 200 {ok: true, n: 민원 수} / 401 / 409(모델이 도는 중) / 500 {"error"}(백업 폴더 없음)"""
    M = _main()
    who = M.need_login(req)
    if runner.running:
        return M.err(409, "모델을 다시 돌리는 중이라 처음으로 돌릴 수 없어요(끝난 뒤에 다시)")
    if not M.BACKUP.is_dir():
        return M.err(500, f"백업 폴더가 없어요: {M.BACKUP}")
    # 1) 지금 DB를 지우고 처음 상태로 복사
    with store.LOCK:
        shutil.rmtree(store.DB, ignore_errors=True)
        shutil.copytree(M.BACKUP, store.DB)
        store.reset_cache()
        store.state()                                  # 2) 덮어쓴 표로 다시 읽음
    events.recent.clear()                              # 3) 지난 알림을 다시 붙은 연결에 또 보내지 않게
    events.emit("reset", {"by": who["id"], "at": store.now_ms()}, lambda a: True)
    return M.ok({"ok": True, "n": len(store.state()["items"])})


@router.get("/api/testset")
async def testset(req: Request):
    """GET /api/testset — 민원 넣기 화면에서 고를 시험 민원(.env COMPLAINTS_FILE의 split=test) + 반복 의심 시연용 C070.
    받는 값: 없음 / 출력: 200 [{id, title, body, received_at("YYYY-MM-DD HH:MM")}](번호 차례) / 403 {"error": "고객소통처만"}"""
    M = _main()
    who = M.need_login(req)
    if who["dept"] != flow.DESK:
        return M.err(403, "고객소통처만")
    out = [{"id": r["id"], "title": r.get("title"), "body": r.get("body"), "received_at": str(r.get("received_at") or "")[:16]}
           for r in store.read_jsonl(COMPLAINTS) if r.get("split") == "test" or r.get("id") in REPEAT_DEMO]
    return M.ok(sorted(out, key=lambda r: r["id"]))


@router.get("/api/staff-answer/{cid}")
async def staff_answer(req: Request, cid: str):
    """GET /api/staff-answer/{cid} — 그 민원에 기관 담당자가 실제로 보낸 답(검토 화면 '담당자 답변(dev)' 창).
    찾기: DB 원답변 표 answers → 없으면 민원 원문 파일의 answer_full(같은 번호, 없으면 본문이 같은 민원 — 민원 넣기로 넣어 번호가 N…인 것)
    받는 값(경로): cid / 출력: 200 {cid, answer, notified_at, src(원래 민원 번호)} / 404 {"error": "담당자 답변 없음"}"""
    M = _main()
    M.need_login(req)
    a = next((r for r in store.table("answers") if r.get("cid") == cid), None)
    o = None
    # 1) DB 원답변에 없으면 원문 파일에서(번호 → 본문)
    if not a or not (a.get("answer") or a.get("answer_body")):
        src = store.read_jsonl(COMPLAINTS)
        c = next((r for r in store.table("complaints") if r.get("cid") == cid), None)
        o = next((r for r in src if r.get("id") == cid), None) or (next((r for r in src if str(r.get("body") or "").strip() == str(c.get("body") or "").strip()), None) if c else None)
    answer = (a and (a.get("answer") or a.get("answer_body"))) or (o and (o.get("answer_full") or o.get("answer_body"))) or ""
    if not answer:
        return M.err(404, "담당자 답변 없음")
    return M.ok({"cid": cid, "answer": answer, "notified_at": (a and a.get("notified_at")) or (o and o.get("notified_at")) or "", "src": o["id"] if o else cid})


