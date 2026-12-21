"""API 공통 도구: 응답 꼴, 실패(ApiError), 로그인 세션, 몸통 읽기. main.py와 dev.py가 같이 쓴다.
세션은 서버 메모리에만 있다(SESSIONS) → 서버를 다시 띄우면 다시 로그인해야 한다."""
from __future__ import annotations

import json
import re

from fastapi import Request
from fastapi.responses import JSONResponse

from . import store

SESSIONS: dict[str, str] = {}                                    # 쿠키 sid → 계정 id(메모리)
CID = re.compile(r"[A-Za-z0-9_-]+")                              # 민원 번호 꼴


class ApiError(Exception):
    """처리 함수 안에서 바로 실패 응답을 내고 싶을 때(던지면 {"error"}로 바뀜)."""
    def __init__(self, code: int, msg: str, **extra):
        """code = HTTP 상태 번호, msg = 화면에 띄울 까닭, extra = 오류 몸통에 더 실을 칸."""
        self.code, self.msg, self.extra = code, msg, extra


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
