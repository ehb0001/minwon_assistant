"""민원 답변 도우미 API 서버(FastAPI). 원래 vite 개발 서버 안 API(dev_api.ts)를 옮긴 것.

실행: cd handoff/backend && uvicorn api.main:app --port 8774
  경로·키는 handoff/.env(env.py가 읽음). 화면(vite)은 /api 요청을 이 서버로 넘긴다(proxy). 자료는 모두 로그인 뒤 /api로만 줌.
  API 문서(자동): http://localhost:8774/docs

공통 규칙
- 로그인은 아이디만 받는다(비밀번호·기관 로그인은 운영 때 붙임). 로그인하면 쿠키 sid(HttpOnly)를 준다.
- 세션은 서버 메모리에만 있다 → 서버를 다시 띄우면 다시 로그인해야 한다.
- 실패 응답은 모두 {"error": "까닭"} 꼴(화면이 그대로 보여 줌). 상태 동작 실패에는 status(서버의 지금 상태)도 붙는다.
- 처리 함수는 모두 async(한 이벤트 루프) → 메모리 상태·DB 파일을 한 번에 한 요청만 만진다.

API 묶음
  로그인      GET /api/accounts · POST /api/login · POST /api/logout · GET /api/me
  알림        GET /api/events(SSE) · GET /api/notes · POST /api/notes/{id}/read · POST /api/notes/{id}/hide
  민원 읽기   GET /api/flow(흐름 상태) · GET /api/rows(목록용) · GET /api/rows/{cid}(열 때) · GET /api/titles · GET /api/counts · GET /api/search · GET /api/cases · GET /api/cases/{cid} · GET /api/export
  처리 흐름   POST /api/cases/{cid}/{동작}(assign·guide·take·reclass·extend·submit·reject·answer·confirm·status)
  결과 고치기 PUT /api/cases/{cid}/yoji · /scope · /law · PUT·DELETE /api/cases/{cid}/draft/{part} · PUT /api/cases/{cid}/review/{단계}
  모델 돌리기 POST /api/cases(새 민원) · POST /api/cases/{cid}/rerun
  법령 원문   GET /api/law/{뿌리}/toc · GET /api/law/{법}/art/{조}
  자료        GET /api/boot (로그인 뒤 공통 자료: 조문 원문·규칙·양식)
  시연용      POST /api/reset · GET /api/testset · GET /api/staff-answer/{cid}
"""
from __future__ import annotations

import json
import os
import re
import secrets
import time
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.staticfiles import StaticFiles
from fastapi.responses import JSONResponse, PlainTextResponse, Response, StreamingResponse

from . import dev, events, flow, runner, store

app = FastAPI(title="민원 답변 도우미 API", description="handoff/backend/api. 경로·키는 handoff/.env")
SESSIONS: dict[str, str] = {}                                    # 쿠키 sid → 계정 id(메모리)
BACKUP = Path(os.environ["LAWFLOW_BACKUP"])                      # '상태 처음으로'가 복사해 올 처음 상태 DB
LAWS_DIR = Path(os.environ["LAWS_DIR"])                          # 법령 원문 폴더
CID = re.compile(r"[A-Za-z0-9_-]+")                              # 민원 번호 꼴
REVIEW_STAGES = {"요지", "업무 판정", "과거 민원", "참고 자료", "법령", "초안"}   # 검토 탭 줄(화면 CaseViews STAGES와 같게)
LAW_TIER = ["", "시행령", "시행규칙"]                             # 뿌리 하나 = 법률·시행령·시행규칙


# ══ 공통 도우미 ══
class ApiError(Exception):
    """처리 함수 안에서 바로 실패 응답을 내고 싶을 때(던지면 {"error"}로 바뀜)."""
    def __init__(self, code: int, msg: str, **extra):
        """code = HTTP 상태 번호, msg = 화면에 띄울 까닭, extra = 오류 몸통에 더 실을 칸."""
        self.code, self.msg, self.extra = code, msg, extra


@app.exception_handler(ApiError)
async def _api_error(_req: Request, e: ApiError):
    """경로 안 어디서든 raise ApiError(…)를 하면 여기로 와서 {"error": 까닭, …extra} 몸통과 그 상태 번호로 돌려줌."""
    return err(e.code, e.msg, **e.extra)


@app.exception_handler(Exception)
async def _any_error(_req: Request, e: Exception):
    """예상 못 한 오류도 화면이 읽을 수 있게 400 {"error"}(dev_api와 같음)."""
    return err(400, str(e) or type(e).__name__)


def err(code: int, msg: str, **extra) -> JSONResponse:
    """실패 응답 {"error": msg, …}."""
    return JSONResponse({"error": msg, **extra}, status_code=code, headers={"Cache-Control": "no-store"})


def ok(body, code: int = 200, headers: dict | None = None) -> JSONResponse:
    """성공 응답. 캐시하지 않음(상태가 자주 바뀜)."""
    return JSONResponse(body, status_code=code, headers={"Cache-Control": "no-store", **(headers or {})})


def public(a: dict) -> dict:
    """계정에서 화면에 보낼 칸만 {id, name, role, dept}."""
    return {k: a[k] for k in ("id", "name", "role", "dept")}


def sid_of(req: Request) -> str:
    """요청 쿠키의 sid(32자 16진수). 없거나 꼴이 틀리면 ''."""
    s = req.cookies.get("sid", "")
    return s if re.fullmatch(r"[0-9a-f]{32}", s) else ""


def account_of_sid(sid: str) -> dict | None:
    """sid → 계정(없으면 None)."""
    return store.account(SESSIONS.get(sid))


def me(req: Request) -> dict | None:
    """쿠키로 지금 로그인한 계정. 로그인 안 했거나 서버가 다시 떠서 모르면 None."""
    return account_of_sid(sid_of(req))


def need_login(req: Request) -> dict:
    """로그인한 계정. 아니면 401."""
    a = me(req)
    if not a:
        raise ApiError(401, "로그인하지 않았어요")
    return a


def need_case(cid: str) -> dict:
    """있는 민원의 흐름 상태. 번호 꼴이 틀리거나 없으면 404."""
    it = store.state()["items"].get(cid) if CID.fullmatch(cid) else None
    if not it:
        raise ApiError(404, "민원 없음")
    return it


async def body_of(req: Request) -> dict:
    """요청 몸통 JSON(비었으면 {}). 64KB를 넘거나 JSON이 아니면 400."""
    raw = await req.body()
    # 1) 크기 제한(64KB)
    if len(raw) > 65536:
        raise ApiError(400, "몸통이 너무 큼")
    # 2) 빈 몸통은 빈 dict
    if not raw.strip():
        return {}
    # 3) JSON 풀기. dict가 아니면(목록·글자) 빈 dict로 봄
    try:
        b = json.loads(raw)
    except ValueError:
        raise ApiError(400, "JSON이 아님")
    return b if isinstance(b, dict) else {}


def nos(x) -> str:
    """빈칸을 모두 뺀 글(법 이름 열쇠)."""
    return re.sub(r"\s", "", str(x or ""))


def is_role_err(e: str) -> bool:
    """흐름 규칙의 권한 거절 문구인가('…은 고객소통처만', '배정된 부서 사람만 …') → 403."""
    return bool(re.search(r"만$|사람만", e))


def emit_after(cid: str, act: str, dept_before: str | None, notes_before: int) -> None:
    """흐름 동작 뒤 알림: 바뀐 민원(case)을 고객소통처·그 전후 부서에, 새로 생긴 알림(note)을 받는 부서(개인 알림이면 그 사람)에."""
    S = store.state()
    after, at = S["items"][cid].get("dept"), store.now_ms()
    # 1) 민원이 바뀌었다는 case 알림: 고객소통처 + 동작 전 부서 + 동작 뒤 부서(배정·반려로 부서가 바뀌면 둘 다 알아야 함)
    events.emit("case", {"cid": cid, "act": act, "at": at}, lambda a: a["dept"] in (flow.DESK, dept_before, after))
    # 2) 이번 동작으로 새로 생긴 알림(notes_before 뒤)마다 note 알림: 받는 부서, 개인 알림이면 그 사람에게만
    for i, n in enumerate(S["notes"][notes_before:]):
        events.emit("note", {"id": notes_before + i + 1, "cid": n["cid"], "kind": n["kind"], "at": n["at"], "by": n.get("by"), "toUser": n.get("toUser")},
                    lambda a, n=n: a["dept"] == n["to"] and (not n.get("toUser") or a["id"] == n["toUser"]))


events.bind(account_of_sid)


@app.on_event("startup")
async def _startup():
    """서버를 띄울 때: 그 전에 돌다 남은 모델 돌리기(steps 표 wait·run)를 실패로(다시 띄우면 도는 것은 없음)."""
    n = runner.fail_left()
    if n:
        print(f"[rerun] 서버 시작: 남아 있던 도는 중 {n}행을 실패로", flush=True)


@app.middleware("http")
async def log_requests(req: Request, call_next):
    """요청마다 한 줄 기록: KST 시각, 방법, 경로, 누가(계정·부서), 응답 코드, 걸린 ms."""
    t0, who = time.time(), me(req)                     # 1) 요청 보낸 사람(로그인 전이면 None)
    res = await call_next(req)                         # 2) 실제 처리
    kst = time.strftime("%H:%M:%S", time.gmtime(time.time() + 9 * 3600))
    tag = f"{who['id']}({who['dept']})" if who else "로그인 안 함"
    q = "?" + req.url.query if req.url.query else ""
    print(f"{kst} [api] {req.method} {req.url.path}{q} {tag} → {res.status_code} {(time.time() - t0) * 1000:.0f}ms", flush=True)
    return res                                         # 3) 응답 그대로


# ══ 로그인 ══
@app.get("/api/accounts")
async def get_accounts():
    """GET /api/accounts — 시연용 계정 고르기 목록.
    받는 값: 없음
    출력: 200 [{id, name, role, dept}]
      id = 계정 아이디(u01…), name = 보이는 이름(예 "이력관리처 담당자 A"),
      role = "고객소통처"(배정·확정 하는 쪽) 또는 "부서"(답변 쓰는 쪽), dept = 소속 부서 이름"""
    return ok([public(a) for a in store.accounts()])


@app.post("/api/login")
async def login(req: Request):
    """POST /api/login — 고른 계정으로 로그인하고 쿠키 sid를 줌(이미 로그인했으면 같은 sid를 새 계정으로 바꿈).
    받는 값(몸통): {"id": 계정 아이디(예 "u02")} — 대소문자·앞뒤 빈칸은 무시
    출력: 성공 200 {id, name, role, dept} + 쿠키 sid(HttpOnly, SameSite=Lax — 화면 스크립트는 못 읽고 브라우저가 요청마다 실어 보냄)
          실패 400 {"error": "없는 아이디예요"}"""
    b = await body_of(req)                                          # 1) 몸통
    a = store.account(str(b.get("id") or "").strip().lower())       # 2) 아이디 → 계정
    if not a:
        return err(400, "없는 아이디예요")
    sid = sid_of(req) or secrets.token_hex(16)                      # 3) 쿠키 sid가 있으면 그대로, 없으면 새로
    SESSIONS[sid] = a["id"]
    res = ok(public(a))                                             # 4) 계정 + 쿠키
    res.set_cookie("sid", sid, path="/", httponly=True, samesite="lax")
    return res


@app.post("/api/logout")
async def logout(req: Request):
    """POST /api/logout — 로그아웃하고 쿠키를 지움.
    받는 값: 없음(쿠키 sid만)
    출력: 200 {"ok": true} (로그인 안 한 상태여도 같음)"""
    SESSIONS.pop(sid_of(req), None)                                 # 1) 세션 지움
    res = ok({"ok": True})
    res.delete_cookie("sid", path="/", httponly=True, samesite="lax")   # 2) 브라우저 쿠키도
    return res


@app.get("/api/me")
async def get_me(req: Request):
    """GET /api/me — 지금 로그인한 사람.
    받는 값: 없음(쿠키 sid만)
    출력: 성공 200 {id, name, role, dept} / 로그인 안 했으면 401 {"error": "로그인하지 않았어요"}"""
    return ok(public(need_login(req)))


# ══ 알림 ══
@app.get("/api/events")
async def get_events(req: Request):
    """GET /api/events — 서버에서 오는 알림 줄(SSE). 열어 두면 상태가 바뀔 때마다 서버가 보냄.
    받는 값: 없음(쿠키 sid). 끊겼다 다시 붙을 때는 브라우저가 헤더 Last-Event-ID(마지막으로 받은 번호)를 자동으로 보냄
    출력: text/event-stream. 알림마다 "event: 종류 / data: JSON"(종류는 events.py 설명)
      처음 붙을 때 이 사람의 안 읽은·안 숨긴 알림부터 보냄. 25초마다 ': ping'
      로그인 안 했으면 401"""
    sid = sid_of(req)
    a = account_of_sid(sid)
    if not a:
        return err(401, "로그인하지 않았어요")
    # 1) 다시 붙은 연결이면 Last-Event-ID 뒤 알림을, 처음이면 안 읽은 알림을 보냄
    try:
        last = int(req.headers.get("last-event-id") or 0)
    except ValueError:
        last = 0
    first = []
    if not last:
        for i, n in enumerate(store.state()["notes"]):
            if a["id"] in (n.get("readBy") or []) or a["id"] in (n.get("hiddenBy") or []):
                continue
            if n.get("to") == a["dept"] and (not n.get("toUser") or n["toUser"] == a["id"]):
                first.append({"type": "note", "data": {"id": i + 1, "cid": n["cid"], "kind": n["kind"], "at": n["at"], "by": n.get("by"), "toUser": n.get("toUser")}})
    # 2) 흐름 열기
    return StreamingResponse(events.stream(sid, first, last), media_type="text/event-stream; charset=utf-8",
                             headers={"Cache-Control": "no-store", "Connection": "keep-alive", "X-Accel-Buffering": "no"})


@app.get("/api/notes")
async def my_notes(req: Request):
    """GET /api/notes — 나에게 온 알림 전체(읽은 것 포함, 숨긴 것 빼고). 화면 알림 서랍이 페이지를 열 때·로그인 뒤에 한 번 읽음.
    받는 값: 없음(쿠키 sid)
    출력: 200 [{id, cid, kind, at, by, toUser, read, title}] (오래된 것 먼저) — id = 알림 번호(읽음·숨김에 씀), read = 내가 읽었나 / 로그인 안 했으면 401"""
    who = need_login(req)
    title = {r["id"]: r["title"] for r in store.rows()}   # 알림 서랍에 민원 제목을 같이 보임(화면이 목록 행을 다 갖고 있지 않음)
    out = []
    for i, n in enumerate(store.state()["notes"]):
        # 1) 내 부서로 온 것만(개인 알림이면 나에게 온 것만)
        if n.get("to") != who["dept"] or (n.get("toUser") and n["toUser"] != who["id"]):
            continue
        # 2) 내가 숨긴 것은 뺌
        if who["id"] in (n.get("hiddenBy") or []):
            continue
        out.append({"id": i + 1, "cid": n["cid"], "kind": n["kind"], "at": n["at"], "by": n.get("by"), "toUser": n.get("toUser"),
                    "read": who["id"] in (n.get("readBy") or []), "title": title.get(n["cid"], "")})
    return ok(out)


def _my_note(req: Request, nid: int) -> tuple[dict, dict]:
    """알림 번호 → (알림, 나). 없으면 404, 내 부서(개인 알림이면 나)에게 온 것이 아니면 403."""
    who = need_login(req)
    notes = store.state()["notes"]
    # 1) 알림 번호는 1부터(notes.jsonl 차례) — 범위 밖이면 없는 알림
    if not (1 <= nid <= len(notes)):
        raise ApiError(404, "알림 없음")
    n = notes[nid - 1]
    # 2) 내 부서로 온 알림이고, 개인 알림이면 받는 사람이 나인지
    if n.get("to") != who["dept"] or (n.get("toUser") and n["toUser"] != who["id"]):
        raise ApiError(403, "권한이 없습니다")
    return n, who


@app.post("/api/notes/{nid}/read")
async def note_read(req: Request, nid: int):
    """POST /api/notes/{id}/read — 그 알림을 이 사람이 읽었다고 표시(사람별: notes.jsonl readBy에 계정 id를 더함).
    받는 값(경로): id = 알림 번호(note 알림의 id, 1부터)
    출력: 성공 200 {"ok": true} / 404 {"error": "알림 없음"} / 403 {"error": "권한이 없습니다"}(내게 온 알림이 아님)"""
    n, who = _my_note(req, nid)                                         # 1) 내 알림인가
    n["readBy"] = list(dict.fromkeys([*(n.get("readBy") or []), who["id"]]))   # 2) 읽은 사람에 더함(겹치지 않게)
    store.save()                                                        # 3) 저장
    return ok({"ok": True})


@app.post("/api/notes/{nid}/hide")
async def note_hide(req: Request, nid: int):
    """POST /api/notes/{id}/hide — 그 알림을 이 사람 서랍에서 지움(사람별: hiddenBy에 계정 id, 기록은 남김. 읽음도 같이).
    받는 값(경로): id = 알림 번호(1부터)
    출력: 200 {"ok": true} / 404 {"error": "알림 없음"} / 403 {"error": "권한이 없습니다"}"""
    n, who = _my_note(req, nid)
    n["hiddenBy"] = list(dict.fromkeys([*(n.get("hiddenBy") or []), who["id"]]))
    n["readBy"] = list(dict.fromkeys([*(n.get("readBy") or []), who["id"]]))
    store.save()
    return ok({"ok": True})


# ══ 민원 읽기 ══
@app.get("/api/boot")
async def boot(req: Request):
    """GET /api/boot — 화면이 로그인 뒤 처음 한 번 받는 공통 자료(민원 글 없음, .env STAFF_DATA_JS에서 서버가 읽음).
    받는 값: 없음
    출력: 200 {arts: {"법이름|조": 조문 원문}, rules: 보내기 규칙, form: 답변 양식, meta: 판 정보, demo: 시연 도장 또는 null,
               depts: [고객소통처, 부서들…]} / 로그인 안 했으면 401"""
    need_login(req)
    return ok(store.boot())


@app.get("/api/rows")
async def list_rows(req: Request, cids: str = "", list: str = "", only: str = ""):
    """GET /api/rows — 목록 화면용 민원 요약 행(내가 볼 수 있는 민원만). 원문·초안·요지 글은 없음(민원을 열 때 /api/rows/{cid}).
    받는 값(쿼리, 생략 가능): list = 목록 이름(inbox·status·due·past·mine·team, 드는 민원은 flow.list_ids가 정함)
      only = "ids"면 행 없이 번호만 [cid…](흐름이 바뀐 뒤 목록에 새로 든 것만 더 받으려고) / cids = "C001,C002" 이 민원들만
      없는 목록 이름이면 400
    출력: 200 [{id, title, body(제목에 정보가 없을 때만 본문 앞 60자), received, due, att_n, group, work_items: [{name}], yoji_n,
               need_mark, draft_done, dept, seed_status, seed_flow, partial: true}] (store.list_rows) / 401"""
    who = need_login(req)
    S = store.state()
    # 1) 내 부서가 목록에서 볼 수 있는 민원(고객소통처는 전부)
    ids = [r["id"] for r in flow.visible(S, store.rows(), who["dept"])]
    # 2) 목록 이름을 주면 그 목록에 드는 것만
    if list:
        ids = flow.list_ids(S, store.rows(), who, list)
        if ids is None:
            return err(400, "없는 목록")
        if only == "ids":
            return ok(ids)
    # 3) cids를 주면 그중 볼 수 있는 것만
    if cids:
        want = set(cids.split(","))
        ids = [c for c in ids if c in want]
    return ok(store.list_rows(ids))


@app.get("/api/flow")
async def get_flow(req: Request):
    """GET /api/flow — 내가 볼 수 있는 민원의 흐름 상태 전부(글 없음). 화면 대시보드·메뉴 숫자·권한·진행상태가 이걸로 셈.
    받는 값: 없음 / 출력: 200 {cid: {status, dept, owner, due_in, hist, ext, sub: {at…}, final: {at…} …}} — sub·final의 text는 뺌(민원을 열 때 /api/rows/{cid}) / 401"""
    who = need_login(req)
    S = store.state()
    out = {}
    for r in flow.visible(S, store.rows(), who["dept"]):     # 1) 내 부서가 볼 수 있는 민원
        it = dict(S["items"].get(r["id"]) or {})
        for k in ("sub", "final"):                            # 2) 제출·확정 글은 빼고 나머지 칸만
            if isinstance(it.get(k), dict):
                it[k] = {kk: vv for kk, vv in it[k].items() if kk != "text"}
        out[r["id"]] = it
    return ok(out)


@app.get("/api/counts")
async def get_counts(req: Request):
    """GET /api/counts — 목록 행 없이 대시보드가 쓰는 숫자. 지금은 소관 업무별 건수 하나(답변됨을 뺀, 내가 볼 수 있는 민원).
    받는 값: 없음 / 출력: 200 {biz: {소관 업무 이름: 건수}} (store.biz_counts) / 401"""
    who = need_login(req)
    S = store.state()
    ids = [r["id"] for r in flow.visible(S, store.rows(), who["dept"]) if (S["items"].get(r["id"]) or {}).get("status") != flow.ST["ANSWERED"]]
    return ok({"biz": store.biz_counts(ids)})


@app.get("/api/search")
async def search(req: Request, q: str = "", limit: int = 12):
    """GET /api/search?q=…&limit=12 — 다른 민원 열기 찾기: 번호·제목에 찾는 말이 든 민원(빈칸·대소문자 무시, 내가 볼 수 있는 것만).
    받는 값(쿼리): q = 찾는 말, limit = 최대 건수(1~50) / 출력: 200 [{id, title}] (민원 표 차례) / 401"""
    who = need_login(req)
    # 1) 찾는 말에서 빈칸을 빼고 소문자로(빈 말이면 빈 목록)
    n = re.sub(r"\s+", "", q).lower()
    if not n:
        return ok([])
    S = store.state()
    # 2) 내가 볼 수 있는 민원 중 번호나 제목(빈칸 뺌)에 그 말이 든 것, 3) 최대 건수로 자름
    out = [{"id": r["id"], "title": r["title"]} for r in flow.visible(S, store.rows(), who["dept"])
           if n in r["id"].lower() or n in re.sub(r"\s+", "", r["title"] or "").lower()]
    return ok(out[: max(1, min(limit, 50))])


@app.get("/api/titles")
async def get_titles(req: Request, cids: str = ""):
    """GET /api/titles?cids=C001,C002 — 민원 번호 → 제목(왼쪽 메뉴 '최근 연 민원'처럼 목록 행이 없는 민원 제목을 보일 때).
    받는 값(쿼리): cids = 쉼표로 이은 번호 / 출력: 200 {cid: 제목} (내가 볼 수 있는 민원만) / 401"""
    who = need_login(req)
    want = {c for c in cids.split(",") if c}
    S = store.state()
    return ok({r["id"]: r["title"] for r in flow.visible(S, store.rows(), who["dept"]) if r["id"] in want})


@app.get("/api/rows/{cid}")
async def get_row(req: Request, cid: str):
    """GET /api/rows/{cid} — 민원 하나를 열 때 받는 전체 자료(그 민원 표 전부 + 고른 과거 민원 + 옛 참고 자료).
    받는 값(경로): cid / 출력: 200 {tables, past, old: {cid: {dept, kb}}, kb_any, flow(흐름 상태, 제출·확정 글 포함)} / 401 / 403(열 권한 없음) / 404(없는 민원)"""
    who = need_login(req)
    S = store.state()
    # 1) 있는 민원인지, 열어 볼 권한이 있는지(목록과 같은 규칙 can_read)
    if cid not in S["items"]:
        return err(404, "없는 민원")
    if not flow.can_read(S, who, cid):
        return err(403, "이 민원을 열 권한이 없어요")
    out = store.lawflow_part([cid])
    out["flow"] = S["items"][cid]                          # 3) 이 민원 흐름 상태(제출·확정 글 포함 — 글은 민원을 열 때만 줌)
    return ok(out)


@app.get("/api/cases")
async def list_cases(req: Request, status: str = "", dept: str = "", mine: str = ""):
    """GET /api/cases — 내가 볼 수 있는 민원 목록(고객소통처는 전부, 부서는 자기 부서로 배정된 민원).
    받는 값(쿼리, 모두 생략 가능): status = 이 상태만(예 "부서 배정됨"), dept = 이 부서 민원만, mine=1 = 내가 담당인 것만
    출력: 200 [{cid, title, received, status, dept, owner, due_in}]
      received = 접수일(YYYY-MM-DD), status = 진행상태, dept = 배정된 부서(없으면 null), owner = 담당자 계정 id(없으면 null),
      due_in = 내부 회신기한까지 남은 날(음수면 지남) / 로그인 안 했으면 401"""
    who = need_login(req)
    S = store.state()
    out = []
    for r in flow.visible(S, store.rows(), who["dept"]):            # 1) 내 부서가 볼 수 있는 민원
        it = S["items"].get(r["id"]) or {}
        out.append({"cid": r["id"], "title": r["title"], "received": r["received"], "status": it.get("status"),
                    "dept": it.get("dept"), "owner": it.get("owner"), "due_in": it.get("due_in")})
    # 2) 쿼리로 거르기
    out = [x for x in out if (not status or x["status"] == status) and (not dept or x["dept"] == dept) and (mine != "1" or x["owner"] == who["id"])]
    return ok(out)


@app.get("/api/export")
async def export(req: Request, cid: str = ""):
    """GET /api/export?cid=C073,C027 — 고른 민원 기록을 한 번에('기록 내려받기' 창).
    받는 값(쿼리): cid = 쉼표로 이은 민원 번호(빠지면 400)
    출력: 200 {made, who: {id, dept}, cases: [{cid, flow, tables}], skipped: [cid]}
      cases의 꼴은 GET /api/cases/{cid}와 같음. skipped = 없는 민원이거나 볼 권한이 없어 뺀 번호"""
    who = need_login(req)
    ids = list(dict.fromkeys(s.strip() for s in cid.split(",") if s.strip()))     # 1) 번호들(겹침 없이)
    if not ids:
        return err(400, "민원 번호(cid)를 골라 주세요")
    S = store.state()
    okk = [c for c in ids if c in S["items"] and flow.can_read(S, who, c)]          # 2) 있고 볼 수 있는 것만
    made = time.strftime("%Y-%m-%dT%H:%M:%S.000Z", time.gmtime())
    return ok({"made": made, "who": {"id": who["id"], "dept": who["dept"]},
               "cases": [{"cid": c, "flow": S["items"][c], "tables": store.tables_of(c)} for c in okk],
               "skipped": [c for c in ids if c not in okk]})


@app.get("/api/cases/{cid}")
async def get_case(req: Request, cid: str):
    """GET /api/cases/{cid} — 민원 하나를 통째로.
    받는 값(경로): cid = 민원 번호(예 "C073")
    출력: 성공 200 {cid, flow, tables}
      flow = 처리 상태 {status, dept, owner, due_in, hist:[{at, what}], sub, final, memo, reclass, ext, sent}(있는 칸만; sub·final = {at, by} 글 없음)
      tables = lawflow DB 표 중 이 민원 행 {complaints, yoji, quotes, scope, past_picks, kb, roots, arts, lines, refs, annexes, drafts, checks, steps, init, reviews …}
               결과 표 행마다 {cid, y, id, …값 칸(지금 값), state(init·수정됨·삭제됨), by("ai"·담당자 id), at}. 기관 원답변(qa)은 뺌
      실패 401 / 404 {"error": "민원 없음"} / 403 {"error": "권한이 없습니다"}(남의 담당 민원 등)"""
    who = need_login(req)
    it = need_case(cid)                                    # 1) 있는 민원인가
    if not flow.can_read(store.state(), who, cid):         # 2) 열어 볼 권한
        return err(403, "권한이 없습니다")
    return ok({"cid": cid, "flow": it, "tables": store.tables_of(cid)})   # 3) 흐름 상태 + 결과 표


# ══ 모델 돌리기 ══
@app.post("/api/cases")
async def new_case(req: Request):
    """POST /api/cases — 새 민원을 넣고 lawflow를 처음부터 돌림(요지 → … → 초안). 고객소통처만.
    받는 값(몸통): {title, body, received_at?, dueIn?}
      title = 민원 제목, body = 본문, received_at = 접수 시각 글자(예 "2026-12-12 14:30", 없으면 지금 KST), dueIn = 내부 회신기한(없으면 7일)
    하는 일: 새 번호(N + 16진 6자리)로 '새로 들어옴' 상태를 넣고 고객소통처에 '새 민원 접수' 알림, 이어서 파이프라인을 띄움(--repeat-check:
      앞선 비슷한 민원이 있으면 원문만 넣고 AI 단계 전에 멈춤). 진행은 run 알림
    출력: 성공 202 {cid, run_id} / 400 {"error"}(제목·본문 없음) / 403 {"error"}(고객소통처만)"""
    who = need_login(req)
    b = await body_of(req)
    title, body = str(b.get("title") or "").strip(), str(b.get("body") or "").strip()
    if not title or not body:
        return err(400, "제목과 본문을 넣어 주세요")
    # 1) 새 번호로 접수(흐름 규칙)
    S, cid = store.state(), "N" + secrets.token_hex(3)
    notes_before = len(S["notes"])
    e = flow.intake(S, cid, who["dept"], b.get("dueIn", flow.MISSING), store.now_ms())
    if e:
        return err(403 if is_role_err(e) else 400, e)
    # 2) 보낸 사람 기록·저장·알림
    received_at = str(b.get("received_at") or "").strip() or time.strftime("%Y-%m-%d %H:%M", time.gmtime(time.time() + 9 * 3600))
    for n in S["notes"][notes_before:]:
        n["by"] = who["id"]
    store.save()
    # 민원 원문 행을 바로 씀(파이프라인이 요지 전에 같은 행을 다시 씀) → 목록·민원 열기가 곧바로 서버 자료로 보임
    # 주의: store.LOCK 없이 complaints 표를 읽고 다시 씀. 다른 민원을 다시 돌리는 프로세스가 같은 표를 쓰는 순간과 겹치면 한쪽이 덮일 수 있음
    store.put_table("complaints", [r for r in store.table("complaints") if r.get("cid") != cid]
                    + [{"cid": cid, "title": title, "body": body, "received_at": received_at}])
    store.drop_rows()
    emit_after(cid, "intake", None, notes_before)
    # 3) 파이프라인 띄움(알림은 고객소통처와 넣은 사람에게)
    run_id = runner.start(cid, runner.STAGES, lambda a: a["dept"] == flow.DESK or a["id"] == who["id"],
                          {"id": cid, "title": title, "body": body, "received_at": received_at}, who, True)  # 12-21 사용자 1: 넣은 사람에게도 다 마침·실패 알림
    store.drop_rows()
    return ok({"cid": cid, "run_id": run_id}, 202)


@app.post("/api/cases/{cid}/rerun")
async def rerun(req: Request, cid: str):
    """POST /api/cases/{cid}/rerun — 고른 단계만 lawflow를 다시 돌림(차례는 서버가 맞춤: 요지 → 업무 판정 → 과거 민원 → 참고 자료 → 뿌리 → 조 → 줄 → 초안).
    받는 값(몸통): {stages: ["roots", "arts", …]} — yoji·scope·past·kb·roots·arts·lines·draft 중 고른 것
      고르지 않은 단계는 그대로 두고, 각 단계는 앞 단계의 최종 값(고친 값 포함)을 읽음. 다시 돈 단계는 결과 표를 덮어씀(원본 init은 그대로)
    권한: 고칠 권한(부서 담당자) 또는 반복 의심으로 멈춘 민원에 고객소통처가 여덟 단계 모두를 줄 때('AI 이어서 돌리기')
    출력: 성공 202 {run_id} — 진행은 run 알림 {cid, run_id, stage, status: start·stage·done·error, at, error}
          400 {"error"}(단계 이름이 틀림·lawflow로 돈 적 없는 민원) / 403 {"error"} / 404 / 409 {"error": "이미 돌고 있어요"}"""
    who = need_login(req)
    it = need_case(cid)
    want = (await body_of(req)).get("stages") or []
    # 1) 권한
    resume = who["dept"] == flow.DESK and runner.held_of(cid) and isinstance(want, list) and all(x in want for x in runner.STAGES)
    if not store.can_edit(who, cid) and not resume:
        return err(403, "고칠 권한이 없습니다(내 담당·처리 중 민원만)")
    # 2) 입력 확인
    if not isinstance(want, list) or not want or any(x not in runner.STAGES for x in want):
        return err(400, "stages가 틀렸어요")
    if not runner.doc_of(cid):
        return err(400, "lawflow로 돈 적 없는 민원이에요")
    if cid in runner.running:
        return err(409, "이미 돌고 있어요")
    # 3) 띄움(알림은 고객소통처·그 부서·돌린 사람에게)
    dept_now = it.get("dept")
    run_id = runner.start(cid, [x for x in runner.STAGES if x in want],
                          lambda a: a["dept"] in (flow.DESK, dept_now) or a["id"] == who["id"], None, who)
    return ok({"run_id": run_id}, 202)


# ══ 결과 고치기 ══
@app.put("/api/cases/{cid}/review/{stage}")
async def put_review(req: Request, cid: str, stage: str):
    """PUT /api/cases/{cid}/review/{단계} — 검토 탭 한 줄(그 단계 판정·주석)을 저장.
    받는 값(경로): 단계 = 요지 · 업무 판정 · 과거 민원 · 참고 자료 · 법령 · 초안
    받는 값(몸통): {pick, note} — pick = 판정 글(맞음·고침·틀림·다른 부서·다른 기관, 빈 값이면 판정 없음), note = 주석
      DB reviews.jsonl 한 줄 {cid, id: 단계, pick, note, state: "수정됨", by, at}, 같은 민원·단계면 바꿈. 볼 권한이면 씀(고객소통처도 검토함)
    출력: 성공 200 {ok: true, at} / 403 / 404 / 400 {"error": "없는 단계"}"""
    who = need_login(req)
    need_case(cid)
    if not flow.can_read(store.state(), who, cid):
        return err(403, "권한이 없습니다")
    if stage not in REVIEW_STAGES:
        return err(400, "없는 단계")
    b, at = await body_of(req), store.now_ms()
    # 1) 새 줄로 바꿔 끼움
    row = {"cid": cid, "id": stage, "pick": str(b.get("pick") or "") or None, "note": str(b.get("note") or ""), "state": "수정됨", "by": who["id"], "at": at}
    with store.LOCK:
        store.put_table("reviews", [*[r for r in store.table("reviews") if not (r.get("cid") == cid and r.get("id") == stage)], row])
    # 2) 그 민원을 볼 수 있는 사람에게 알림
    events.emit("stage", {"cid": cid, "stage": "review", "part": stage, "by": who["id"], "at": at}, lambda a: flow.can_read(store.state(), a, cid))
    return ok({"ok": True, "at": at})


def _edit_yoji(cid: str, b: dict, by: str, at: int) -> list[int]:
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


def _edit_law(cid: str, b: dict, by: str, at: int) -> None:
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


def _edit_draft(cid: str, part: str, b: dict | None, by: str, at: int) -> None:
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


@app.api_route("/api/cases/{cid}/{stage}", methods=["PUT", "DELETE"])
@app.api_route("/api/cases/{cid}/{stage}/{part}", methods=["PUT", "DELETE"])
async def edit_stage(req: Request, cid: str, stage: str, part: str | None = None):
    """AI 결과를 고친 값으로 저장. 공통: 고칠 권한(부서 사람 + 내 담당 + 처리 중, 제출 전)이 있어야 함. 고객소통처는 못 고침.
    PUT /api/cases/{cid}/yoji   {items: [{y?, summary, quotes: [{role, text, ord}]}]}
        y = 요지 번호(다시 매기지 않음, 새 요지는 빼고 보냄 → 서버가 매김). 목록에 없는 요지·인용은 뺀 것(삭제됨). 원본과 같아지면 state init
        → 200 {ok, at, ys}(ys = 보낸 차례대로 요지 번호)
    PUT /api/cases/{cid}/scope  {relevance, group, work_items: [{name, quote}]}  — 관련·일부 관련·무관 / 축평원 답변·업무 외 / 업무와 근거
    PUT /api/cases/{cid}/law    {sel: {"<y>": {roots: [뿌리], arts: ["법이름|조번호"], lines: ["법이름|조번호|줄 글"]}}}
    PUT /api/cases/{cid}/draft/{part}  {text}  — part = intro · q1, q2… · a1, a2… · form_1~4. DELETE 같은 주소 = 그 문단을 원본(AI 처음 결과)으로
    PUT /api/cases/{cid}/draft/letter {text} — 초안 글 전체(묶음 수가 AI 초안과 달라졌을 때) / DELETE = 칸을 원본으로
    PUT /api/cases/{cid}/draft/links {links: [요지 번호|null…]} — 묶음마다 이은 요지 번호 / DELETE = 원본으로
    출력: 성공 200 {ok: true, at(, ys)} / 403 {"error": "고칠 권한이 없습니다…"} / 404 / 400 {"error"}(몸통 꼴이 틀림)
    성공하면 stage 알림을 고객소통처와 그 부서에 보냄"""
    if stage not in ("yoji", "scope", "law", "draft") or (part is not None and not re.fullmatch(r"[a-z_0-9]+", part)):
        return err(404, "없는 API")
    who = need_login(req)
    it = need_case(cid)
    # 1) 고칠 권한
    if not store.can_edit(who, cid):
        return err(403, "고칠 권한이 없습니다(내 담당·처리 중 민원만)")
    put = req.method == "PUT"
    b = await body_of(req) if put else None
    at, by, ys = store.now_ms(), who["id"], None
    # 2) 단계별 저장
    if stage == "yoji" and put and not part:
        ys = _edit_yoji(cid, b, by, at)
    elif stage == "scope" and put and not part:
        v = {"level": b.get("relevance"), "route": b.get("group"), "work": store.work_text(b.get("work_items") or [])}   # work 칸은 AI와 같은 글 꼴
        store.edit_table("scope", cid, lambda r: {**store.val_of(r), **v}, [], by, at)
        store.drop_rows()                                  # 업무 갈래(group)가 바뀌었을 수 있음
    elif stage == "law" and put and not part:
        _edit_law(cid, b, by, at)
    elif stage == "draft" and part:
        _edit_draft(cid, part, b, by, at)
    else:
        return err(404, "없는 API")
    # 3) 알림
    dept_now = it.get("dept")
    events.emit("stage", {"cid": cid, "stage": stage, "part": part, "by": by, "at": at}, lambda a: a["dept"] in (flow.DESK, dept_now))
    return ok({"ok": True, "at": at, "ys": ys} if ys is not None else {"ok": True, "at": at})


# ══ 처리 흐름 동작 ══
def _act(act: str, S: dict, cid: str, me_: dict, b: dict) -> str | None:
    """동작 하나를 흐름 규칙으로 처리. 반환 = 실패 까닭(성공이면 None).
    글(안내·제출)은 흐름 상태에 두지 않고 drafts 표 y=0 letter에 쓰고, sub·final·sent에는 때와 사람만 남김."""
    now, dept, row = store.now_ms(), me_["dept"], store.row_of(cid)
    it = S["items"][cid]
    if act == "assign":      # 보통 배정이 안 되면 '부서를 정해야 함' 배정으로
        e1 = flow.assign(S, cid, dept, b.get("dept"), b.get("dueIn", flow.MISSING), now)
        if not e1:
            return None
        e2 = flow.route(S, row, dept, b.get("dept"), b.get("dueIn", flow.MISSING), now)
        return e1 if e2 else None
    if act == "guide":
        t = str(b.get("text") or "")
        e = flow.guide(S, row, dept, t, now)
        if e:
            return e
        store.save_letter(cid, t, me_["id"])
        it["final"] = {"at": it["final"]["at"], "by": me_["id"], "guide": True}
        return None
    if act == "take":
        return flow.take(S, cid, dept, me_["id"], now)
    if act == "reclass":
        e = flow.reclass(S, cid, dept, b.get("why"), b.get("suggest") or None, now)
        if not e:
            it["reclass"][-1]["by"] = me_["id"]
        return e
    if act == "extend":
        return flow.extend(S, cid, dept, b.get("days", flow.MISSING), b.get("why"), bool(b.get("consent")), now, b.get("code"))
    if act == "submit":      # 책임 문장 확인은 화면에서 막고 보냄 → 서버는 0으로 봄
        t = str(b.get("text") or "")
        e = flow.submit(S, cid, dept, t, 0, now)
        if e:
            return e
        store.save_letter(cid, t, me_["id"])
        it["sub"] = {"at": it["sub"]["at"], "by": me_["id"]}
        return None
    if act == "reject":
        return flow.reject(S, cid, dept, b.get("memo"), now)
    if act == "answer":
        e = flow.answer(S, cid, dept, now)
        if e:
            return e
        it["sent"] = {"at": it["sent"]["at"], "by": me_["id"]}
        return None
    if act == "confirm":     # 확정 = 제출한 글(drafts letter) 그대로
        e = flow.confirm(S, cid, dept, None, now)
        if e:
            return e
        it["final"] = {"at": it["final"]["at"], "by": me_["id"]}
        return None
    if act == "status":      # 본인 것만, 짝·권한은 flow.set_status가 봄
        if str(b.get("user") or "") != me_["id"]:
            return "담당자 id가 로그인한 사람과 다름: 본인 것만"
        return flow.set_status(S, cid, dept, me_["id"], str(b["from"]) if b.get("from") else None, str(b.get("to") or ""), now)
    raise ApiError(404, "없는 API")


ACTS = ("assign", "guide", "take", "reclass", "extend", "submit", "reject", "answer", "confirm", "status")


@app.post("/api/cases/{cid}/{act}")
async def case_act(req: Request, cid: str, act: str):
    """POST /api/cases/{cid}/{동작} — 처리 흐름 동작. 성공하면 DB cases.jsonl·notes.jsonl에 쓰고 알림(case·note)을 보냄.
    받는 값(몸통)은 동작마다:
      assign  {dept, dueIn}   고객소통처: 부서 배정. dueIn = 내부 회신기한(오늘부터 며칠)
      guide   {text}          고객소통처: 업무 외 안내 확정(글 → drafts y=0 letter)
      take    {}              부서: 내가 담당자가 됨
      reclass {why, suggest}  부서: 재분류 신청. suggest = 옮길 부서(없으면 null)
      extend  {days, code, why, consent}  부서: 기한 연장. code = 법정 사유 번호 0~3, consent = 민원인 동의(2차에 필요)
      submit  {text}          부서: 초안 제출(글 → drafts y=0 letter). 제출하면 부서도 못 고침(보완 요청 뒤 다시)
      reject  {memo}          고객소통처: 보완 요청
      answer  {}              고객소통처: 승인됨 → 민원인에게 보냄(sent)
      confirm {}              고객소통처: 최종 확정
      status  {user, from, to} 상태 바꾸기(상태는 이것으로만 — 위 동작들은 상태를 안 바꾸고, 화면이 이어서 부름).
                              user = 로그인한 사람과 같아야 함, from = 화면이 보고 있던 상태(다르면 409), to = 바꿀 상태(짝·권한은 flow.STATUS_MOVES)
    출력: 성공 200 {ok: true, status(바뀐 진행상태)}
          실패 403 {error, status}(권한) / 400 {error, status}(단계가 안 맞거나 칸이 빔) / 409 {error, status}(그새 바뀜) / 404 {"error": "민원 없음"}"""
    if act not in ACTS:
        return err(404, "없는 API")
    who = need_login(req)
    need_case(cid)
    S = store.state()
    # 1) 볼 권한(배정·안내·맡기·상태 바꾸기는 규칙이 직접 봄)
    if act not in ("assign", "guide", "take", "status") and not flow.can_read(S, who, cid):
        return err(403, "권한이 없습니다")
    # 2) 동작
    dept_before, notes_before = S["items"][cid].get("dept"), len(S["notes"])
    e = _act(act, S, cid, who, await body_of(req))
    if e:
        return err(409 if e.startswith("그새") else 403 if is_role_err(e) else 400, e, status=S["items"][cid].get("status"))
    # 3) 새 알림에 보낸 사람 기록 → 저장 → 알림
    for n in S["notes"][notes_before:]:
        n["by"] = who["id"]
    store.save()
    emit_after(cid, act, dept_before, notes_before)
    return ok({"ok": True, "status": S["items"][cid].get("status")})


# ══ 법령 원문 ══
_law_files: dict[str, Path] | None = None


def law_doc(k: str) -> dict | None:
    """빈칸 뺀 법 이름 → 현행판 조문 파일(<LAWS_DIR>/<법 이름>.json) 내용. 없으면 None. 파일 목록은 처음 한 번 읽어 둠."""
    global _law_files
    if _law_files is None:
        _law_files = {nos(f.stem): f for f in LAWS_DIR.glob("*.json")}
    f = _law_files.get(nos(k))
    return json.loads(f.read_text(encoding="utf-8")) if f else None


@app.get("/api/law/{root}/toc")
async def law_toc(req: Request, root: str):
    """GET /api/law/{뿌리}/toc — 법령 고치기 창의 조 목록: 그 뿌리(법률)와 딸린 시행령·시행규칙의 현행판 조 전부(별표는 빼고).
    받는 값(경로): 뿌리 = 빈칸 뺀 법 이름(예 "가축및축산물이력관리에관한법률")
    출력: 성공 200 {root, laws: [{law: 빈칸 뺀 법 이름, name: 법 이름, arts: [{no: "26"·"8의2", title}]}]}(법률 → 시행령 → 시행규칙)
          404 {"error": "그 법령 원문이 없어요"}"""
    need_login(req)
    root = nos(root)
    docs = [d for d in (law_doc(root + t) for t in LAW_TIER) if d]
    laws = [{"law": nos(d["name"]), "name": d["name"], "arts": [{"no": str(a["no"]), "title": a.get("title") or ""} for a in d.get("articles") or []]} for d in docs]
    return ok({"root": root, "laws": laws}) if laws else err(404, "그 법령 원문이 없어요")


@app.get("/api/law/{law}/art/{no}")
async def law_art(req: Request, law: str, no: str):
    """GET /api/law/{법}/art/{조} — 조문 하나의 현행판 글.
    받는 값(경로): 법 = 빈칸 뺀 법 이름, 조 = 조 번호(예 "26", "8의2")
    출력: 성공 200 {law, name, no, title, text}(text 첫 줄 "제N조(제목)", 다음 줄부터 항마다 한 줄) / 404 {"error": "그 조문이 없어요"}"""
    need_login(req)
    d = law_doc(law)
    a = next((x for x in (d or {}).get("articles") or [] if str(x.get("no")) == no), None)
    return ok({"law": nos(d["name"]), "name": d["name"], "no": no, "title": a.get("title") or "", "text": a.get("text") or ""}) if a else err(404, "그 조문이 없어요")


# ══ 시연용(운영 전에 뺄 것): dev.py에 모음 — 상태 처음으로·시험 민원 목록·담당자 실제 답 ══
app.include_router(dev.router)


@app.api_route("/api/{rest:path}", methods=["GET", "POST", "PUT", "DELETE", "PATCH"])
async def not_found(rest: str):
    """그 밖의 /api 주소 → 404 {"error": "없는 API"}."""
    return err(404, "없는 API")


# ══ 화면 빌드판(npm run build 결과)을 같은 주소로 냄 ══
# /api 경로를 다 등록한 뒤에 붙여야 /api가 먼저 잡힌다. 폴더가 없으면(빌드 전·개발 서버만 쓸 때) 붙이지 않는다.
# 경로는 .env FRONTEND_DIST(없으면 frontend/app/dist). 화면 파일엔 민원 자료가 없고, 자료는 로그인 뒤 /api로만 준다.
DIST = Path(os.environ.get("FRONTEND_DIST") or Path(__file__).resolve().parents[2] / "frontend" / "app" / "dist")
if (DIST / "index.html").exists():
    app.mount("/", StaticFiles(directory=DIST, html=True), name="app")
