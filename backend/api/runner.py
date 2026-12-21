"""모델 다시 돌리기: lawflow 파이프라인(python -m lawflow.run)을 따로 띄우고 진행을 SSE run 알림으로 보낸다. dev_api.ts startRun을 옮겼다.

따로 띄우는(subprocess) 까닭: 한 민원에 몇 분 걸리고 모델·검색 모듈을 많이 올리므로, 죽거나 멈춰도 API 서버는 살아 있게.
진행 상태는 DB steps 표 행의 status(wait 기다림·run 도는 중·done 마침·fail 실패)를 run.py가 쓰고, 여기서는 2초마다 그 표를 본다.
"""
from __future__ import annotations

import asyncio
import json
import os
import re
import secrets
import sys
import tempfile
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Callable

import env

from . import events, flow, store

STAGES = ["yoji", "scope", "past", "kb", "roots", "arts", "lines", "draft"]   # run.py ORDER와 같음
STAGE_KO = {"yoji": "요지", "scope": "업무 판정", "past": "과거 민원", "kb": "참고 자료", "roots": "법령 뿌리", "arts": "조", "lines": "줄", "draft": "초안"}
PY = os.environ.get("PYTHON_BIN") or sys.executable    # 파이프라인을 돌릴 파이썬
BACKEND = Path(env.ROOT) / "backend"                    # python -m lawflow.run 의 cwd
running: dict[str, str] = {}                            # 민원 번호 → 돌고 있는 run_id(한 민원에 하나만)
KST = timezone(timedelta(hours=9))


def fail_left(cid: str | None = None) -> int:
    """steps 표에서 status가 wait·run으로 남은 행을 fail로(cid 주면 그 민원만). 파이썬이 끝났는데 남은 것 = 죽거나 멈춘 것.
    반환 = 바꾼 행 수"""
    with store.LOCK:
        rs = store.table("steps")
        n = 0
        for r in rs:
            if (not cid or r.get("cid") == cid) and r.get("status") in ("wait", "run"):
                r["status"] = "fail"
                n += 1
        if n:
            store.put_table("steps", rs)
        return n


def doc_of(cid: str) -> dict | None:
    """민원 원본(DB complaints 표) → run.py 입력 {id, title, body, received_at, …}. 없으면 None."""
    r = next((x for x in store.table("complaints") if x.get("cid") == cid), None)
    return {"id": cid, **{k: v for k, v in r.items() if k != "cid"}} if r else None


def held_of(cid: str) -> bool:
    """반복 의심으로 AI 단계를 멈춘 민원인가: repeat 표 held이고 요지 단계를 아직 마치지 않음."""
    rp = next((x for x in store.table("repeat") if x.get("cid") == cid), None)
    return bool(rp and rp.get("held")) and not any(x.get("cid") == cid and x.get("stage") == "yoji" and x.get("done") for x in store.table("steps"))


def note_to(me: dict, cid: str, kind: str) -> None:
    """다시 돌린 사람에게 알림 하나(notes.jsonl에 쓰고 SSE note로 그 사람에게만)."""
    S, at = store.state(), store.now_ms()
    S["notes"].append({"to": me["dept"], "toUser": me["id"], "by": None, "cid": cid, "kind": kind, "at": at, "read": False})
    store.save()
    events.emit("note", {"id": len(S["notes"]), "cid": cid, "kind": kind, "at": at, "by": None, "toUser": me["id"]}, lambda a: a["id"] == me["id"])


def _done_ms(s) -> float:
    """steps 표 done 칸('YYYY-MM-DD HH:MM:SS KST') → ms. 못 읽으면 0."""
    try:
        return datetime.strptime(str(s).replace(" KST", ""), "%Y-%m-%d %H:%M:%S").replace(tzinfo=KST).timestamp() * 1000
    except ValueError:
        return 0


def start(cid: str, stages: list[str], to: Callable[[dict], bool], doc: dict | None = None, me: dict | None = None, check: bool = False) -> str:
    """run.py를 띄우고 진행을 run 알림으로 보냄. 바로 run_id를 돌려주고, 도는 일은 이벤트 루프의 작업으로 이어짐.
    인자 cid = 민원 번호, stages = 돌릴 단계(차례대로), to = 알림 받을 사람, doc = 입력(새 민원처럼 DB에 아직 없을 때만),
         me = 다시 돌린 사람(주면 단계 마칠 때·다 마침·실패 때 그 사람에게 note), check = 새 민원 접수(반복 의심이면 요지 전에 멈춤)"""
    run_id = secrets.token_hex(6)
    # 1) 입력 파일(민원 하나)을 임시 폴더에
    fd, tmp = tempfile.mkstemp(prefix=f"rerun_{run_id}_", suffix=".jsonl")
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        f.write(json.dumps(doc or doc_of(cid), ensure_ascii=False) + "\n")
    # 2) 돌고 있다고 표시하고 시작 알림
    running[cid] = run_id
    started = store.now_ms()
    events.emit("run", {"cid": cid, "run_id": run_id, "stage": None, "status": "start", "stages": stages, "at": started}, to)
    # 3) 실제 실행은 작업으로
    asyncio.get_running_loop().create_task(_run(cid, run_id, stages, to, tmp, started, me, check))
    return run_id


async def _run(cid, run_id, stages, to, tmp, started, me, check):
    """start의 뒷일: 파이썬을 띄우고, 2초마다 steps 표를 보며 단계가 끝날 때마다 알리고, 끝나면 결과를 알림."""
    args = [PY, "-m", "lawflow.run", "--input", tmp, "--ids", cid, "--stages", ",".join(stages), "--workers", "1", *(["--repeat-check"] if check else [])]
    seen: set[str] = set()
    out = b""
    try:
        # 1) 파이프라인 띄움(출력은 모아 두었다가 실패 까닭으로)
        proc = await asyncio.create_subprocess_exec(*args, cwd=str(BACKEND), env=os.environ.copy(),
                                                    stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.STDOUT)
        reader = asyncio.create_task(proc.stdout.read())
        # 2) 끝날 때까지 2초마다 steps 표를 봄: 이번에 끝난 단계면 stage 알림(+ 돌린 사람에게 note)
        while proc.returncode is None:
            try:
                await asyncio.wait_for(proc.wait(), timeout=2)
            except asyncio.TimeoutError:
                pass
            try:
                steps = [x for x in store.table("steps") if x.get("cid") == cid]
            except (ValueError, OSError):          # 표를 쓰는 중
                continue
            for st in stages:
                row = next((x for x in steps if x.get("stage") == st), None)
                if row and row.get("status") == "done" and _done_ms(row.get("done")) >= started - 1000 and st not in seen:
                    seen.add(st)
                    events.emit("run", {"cid": cid, "run_id": run_id, "stage": st, "status": "stage", "at": store.now_ms()}, to)
                    if me:
                        note_to(me, cid, f"모델 다시 돌리기: {STAGE_KO.get(st, st)} 단계 마침")
        out = await reader
        code = proc.returncode
    except OSError as e:                            # 파이썬을 못 띄움
        out, code = str(e).encode(), -1
    finally:
        running.pop(cid, None)
        Path(tmp).unlink(missing_ok=True)
        store.drop_rows()                           # 새 lawflow 결과로 민원 행을 다시 만듦
    # 3) 결과 판정: 종료 코드·남은 wait/run·출력의 '실패'
    text = out.decode("utf-8", "replace")
    left = fail_left(cid)
    bad = code != 0 or left > 0 or bool(re.search(r"실패 [1-9]|실패:", text))
    # 4) 반복 의심으로 멈춤(새 민원 접수 때만): 고객소통처에 알리고 끝
    if check and not bad and held_of(cid):
        hits = (next((x for x in store.table("repeat") if x.get("cid") == cid), None) or {}).get("hits") or []
        S, at = store.state(), store.now_ms()
        kind = "반복 의심 민원: AI를 돌리지 않았습니다"
        events.emit("run", {"cid": cid, "run_id": run_id, "stage": None, "status": "held", "hits": hits, "at": at}, to)
        S["notes"].append({"to": flow.DESK, "toUser": None, "by": None, "cid": cid, "kind": kind, "at": at, "read": False})
        store.save()
        events.emit("note", {"id": len(S["notes"]), "cid": cid, "kind": kind, "at": at, "by": None, "toUser": None}, lambda a: a["dept"] == flow.DESK)
        return
    # 5) 다 마침 / 실패 알림
    tail = " / ".join(text.strip().split("\n")[-3:])[:400] if bad else None
    events.emit("run", {"cid": cid, "run_id": run_id, "stage": None, "status": "error" if bad else "done", "at": store.now_ms(), "error": tail}, to)
    if me:
        note_to(me, cid, "모델 다시 돌리기 실패" if bad else "모델 다시 돌리기 다 마침")
