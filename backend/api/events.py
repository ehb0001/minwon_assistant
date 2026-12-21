"""서버 → 화면 알림(SSE). dev_api.ts의 emit·clients·recent를 옮겼다.

연결마다 쿠키 sid만 들고, 보낼 때마다 그 sid의 지금 계정을 다시 본다(같은 탭에서 계정을 바꿔도 맞게).
알림 종류(event 이름)와 data:
  case  {cid, act, at}                 민원 처리 상태가 바뀜(act = 동작 이름). 화면은 그 민원을 다시 받음
  note  {id, cid, kind, at, by, toUser} 이 사람(부서)에게 온 알림(id = notes.jsonl 번호, 1부터)
  stage {cid, stage, part, by, at}      AI 결과를 누가 고침
  run   {cid, run_id, stage, status, …} 모델 돌리기 진행(start·stage·done·error·held)
  reset {by, at}                        상태 처음으로(받은 화면은 새로고침)
FastAPI 처리 함수는 모두 async라 한 이벤트 루프(한 스레드)에서 돈다 → asyncio.Queue에 바로 넣어도 된다.
"""
from __future__ import annotations

import asyncio
import json
import time
from typing import Callable

clients: set = set()          # 열린 연결 {(queue, sid)}
recent: list[dict] = []       # 끊겼다 다시 붙은 연결에 다시 보낼 최근 알림 200개 {id, type, data, to}
_ev_id = 0
_account_of_sid: Callable[[str], dict | None] = lambda sid: None   # main.py가 정해 줌(sid → 계정)


def bind(account_of_sid: Callable[[str], dict | None]) -> None:
    """sid → 계정 찾기 함수를 받아 둠(세션은 web.py SESSIONS, 묶는 것은 main.py)."""
    global _account_of_sid
    _account_of_sid = account_of_sid


def frame(ev: dict) -> str:
    """알림 하나 → SSE 글 조각('id: …\\nevent: …\\ndata: …\\n\\n'). id가 없으면 id 줄을 안 씀."""
    head = f"id: {ev['id']}\n" if ev.get("id") else ""
    return head + f"event: {ev['type']}\ndata: {json.dumps(ev['data'], ensure_ascii=False)}\n\n"


def emit(typ: str, data: dict, to: Callable[[dict], bool]) -> None:
    """알림 하나를 받을 사람(to(계정)이 참)의 열린 연결로 보냄. 최근 목록에도 남김.
    인자 typ = 알림 종류, data = 몸통, to = 받는 사람 고르기"""
    global _ev_id
    # 1) 번호 붙여 최근 목록에
    _ev_id += 1
    ev = {"id": _ev_id, "type": typ, "data": data, "to": to}
    recent.append(ev)
    if len(recent) > 200:
        recent.pop(0)
    # 2) 받을 사람의 연결마다 넣음
    n = 0
    for q, sid in list(clients):
        a = _account_of_sid(sid)
        if a and to(a):
            q.put_nowait(ev)
            n += 1
    kst = time.strftime("%H:%M:%S", time.gmtime(time.time() + 9 * 3600))
    print(f"{kst} [sse] {typ} {json.dumps(data, ensure_ascii=False)[:160]} → 연결 {n}개", flush=True)


async def stream(sid: str, first: list[dict], last_id: int):
    """SSE 연결 하나의 글 흐름(StreamingResponse에 넘김).
    인자 sid = 쿠키 sid, first = 처음 붙을 때 보낼 안 읽은 알림들(Last-Event-ID가 없을 때), last_id = 브라우저가 보낸 Last-Event-ID(없으면 0)
    25초마다 ': ping'으로 연결을 살려 둠. 연결이 끊기면 목록에서 뺌."""
    q: asyncio.Queue = asyncio.Queue()
    me = (q, sid)
    clients.add(me)
    try:
        # 1) 다시 붙을 때 기다릴 시간(3초)
        yield "retry: 3000\n\n"
        # 2) 다시 붙은 연결이면 놓친 알림, 처음이면 안 읽은 알림
        a = _account_of_sid(sid)
        if last_id:
            for ev in recent:
                if ev["id"] > last_id and a and ev["to"](a):
                    yield frame(ev)
        else:
            for ev in first:
                yield frame(ev)
        # 3) 그 뒤로는 들어오는 대로, 25초 동안 없으면 ping
        while True:
            try:
                ev = await asyncio.wait_for(q.get(), timeout=25)
                yield frame(ev)
            except asyncio.TimeoutError:
                yield ": ping\n\n"
    finally:
        clients.discard(me)
