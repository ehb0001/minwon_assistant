"""모델 다시 돌리기: lawflow 파이프라인(python -m lawflow.run)을 따로 띄우고 진행을 SSE run 알림으로 보낸다. dev_api.ts startRun을 옮겼다.

따로 띄우는(subprocess) 까닭: 한 민원에 몇 분 걸리고 모델·검색 모듈을 많이 올리므로, 죽거나 멈춰도 API 서버는 살아 있게.
진행: run.py가 단계 결과를 DB 표에 다 쓰면 '@@단계끝 <민원> <단계>' 한 줄을 찍고, 여기서는 그 줄을 읽는 즉시 그 단계 결과 표를 실어 run 알림을 한 번 보낸다.
steps 표 status(wait·run·done·fail)는 run.py가 쓰며, 새로고침한 화면이 도는 단계를 덮는 데 쓴다.
"""
from __future__ import annotations

import asyncio
import json
import os
import re
import secrets
import sys
import tempfile
from datetime import timedelta, timezone
from pathlib import Path
from typing import Callable

import env

from . import events, flow, store

STAGE_MARK = "@@단계끝"   # lawflow/run.py STAGE_MARK와 같음(단계를 마쳤다는 출력 줄 머리)

STAGES = ["yoji", "scope", "past", "kb", "roots", "arts", "lines", "draft"]   # run.py ORDER와 같음
STAGE_KO = {"yoji": "요지", "scope": "업무 판정", "past": "과거 민원", "kb": "참고 자료", "roots": "법령 뿌리", "arts": "조", "lines": "줄", "draft": "초안"}
PY = os.environ.get("PYTHON_BIN") or sys.executable    # 파이프라인을 돌릴 파이썬
BACKEND = Path(env.ROOT) / "backend"                    # python -m lawflow.run 의 cwd
running: dict[str, str] = {}                            # 민원 번호 → 돌고 있는 run_id(한 민원에 하나만)
KST = timezone(timedelta(hours=9))


def fail_left(cid: str | None = None) -> int:
    """steps 표에서 status가 wait·run으로 남은 행을 fail로(cid 주면 그 민원만). 파이썬이 끝났는데 남은 것 = 죽거나 멈춘 것.
    반환 = 바꾼 행 수"""
    with store.LOCK:                     # 읽기 → 고치기 → 쓰기를 API 요청과 겹치지 않게
        rs = store.table("steps")
        n = 0
        # 1) 아직 기다림·도는 중으로 남은 행을 실패로
        for r in rs:
            if (not cid or r.get("cid") == cid) and r.get("status") in ("wait", "run"):
                r["status"] = "fail"
                n += 1
        # 2) 바꾼 것이 있을 때만 다시 씀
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
    # 1) 메모리 알림 목록에 더하고 저장, 2) 알림 번호(= 목록 길이)로 그 사람에게만 보냄
    S, at = store.state(), store.now_ms()
    S["notes"].append({"to": me["dept"], "toUser": me["id"], "by": None, "cid": cid, "kind": kind, "at": at, "read": False})
    store.save()
    events.emit("note", {"id": len(S["notes"]), "cid": cid, "kind": kind, "at": at, "by": None, "toUser": me["id"]}, lambda a: a["id"] == me["id"])


def start(cid: str, stages: list[str], to: Callable[[dict], bool], doc: dict | None = None, me: dict | None = None, check: bool = False) -> str:
    """run.py를 띄우고 진행을 run 알림으로 보냄. 바로 run_id를 돌려주고, 도는 일은 이벤트 루프의 작업으로 이어짐.
    인자 cid = 민원 번호, stages = 돌릴 단계(차례대로), to = 알림 받을 사람, doc = 입력(새 민원처럼 DB에 아직 없을 때만),
         me = 다시 돌린 사람(주면 다 마침·실패 때 그 사람에게 note 한 번), check = 새 민원 접수(반복 의심이면 요지 전에 멈춤)"""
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
    """start의 뒷일: 파이썬을 띄우고, 출력에서 '@@단계끝' 줄이 나올 때마다 그 단계 결과를 알리고, 끝나면 결과를 알림."""
    args = [PY, "-m", "lawflow.run", "--input", tmp, "--ids", cid, "--stages", ",".join(stages), "--workers", "1", *(["--repeat-check"] if check else [])]
    lines: list[str] = []
    try:
        # 1) 파이프라인 띄움(출력은 모아 두었다가 실패 까닭으로)
        proc = await asyncio.create_subprocess_exec(*args, cwd=str(BACKEND), env=os.environ.copy(),
                                                    stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.STDOUT, limit=1 << 22)  # 줄 하나 4MB까지
        # 2) 출력을 줄마다 읽음: 단계를 마친 줄이면 그 단계 결과 표를 실어 stage 알림 한 번(+ 돌린 사람에게 note)
        async for raw in proc.stdout:
            line = raw.decode("utf-8", "replace").rstrip("\n")
            m = re.match(rf"{STAGE_MARK} (\S+) (\S+)$", line)
            if not m:
                lines.append(line)
                continue
            if m.group(1) != cid:
                continue
            st = m.group(2)
            store.drop_rows()                       # 이 민원 요약 행을 새 결과로 다시 만들게
            # 화면은 받은 표만 캐시에 든 이 민원 자료에 갈아 끼우고 다시 그림(store_core.js applyPart)
            events.emit("run", {"cid": cid, "run_id": run_id, "stage": st, "status": "stage", "at": store.now_ms(), "part": store.stage_part(cid, [st])}, to)
            # 12-21 사용자 1: 단계마다 알림은 남기지 않음 — 알림은 아래 다 마침·실패 때 한 번만
        code = await proc.wait()
    except OSError as e:                            # 파이썬을 못 띄움
        lines, code = [str(e)], -1
    finally:
        running.pop(cid, None)
        Path(tmp).unlink(missing_ok=True)
        store.drop_rows()                           # 새 lawflow 결과로 민원 행을 다시 만듦
    # 3) 결과 판정: 종료 코드·남은 wait/run·출력의 '실패'
    text = "\n".join(lines)
    left = fail_left(cid)
    bad = code != 0 or left > 0 or bool(re.search(r"실패 [1-9]|실패:", text))
    # 4) 반복 의심으로 멈춤(새 민원 접수 때만): 고객소통처에 알리고 끝
    if check and not bad and held_of(cid):
        hits = (next((x for x in store.table("repeat") if x.get("cid") == cid), None) or {}).get("hits") or []
        S, at = store.state(), store.now_ms()
        kind = "반복 의심 민원: AI를 돌리지 않았습니다"
        events.emit("run", {"cid": cid, "run_id": run_id, "stage": None, "status": "held", "hits": hits, "at": at, "part": store.stage_part(cid, [])}, to)
        S["notes"].append({"to": flow.DESK, "toUser": None, "by": None, "cid": cid, "kind": kind, "at": at, "read": False})
        store.save()
        events.emit("note", {"id": len(S["notes"]), "cid": cid, "kind": kind, "at": at, "by": None, "toUser": None}, lambda a: a["dept"] == flow.DESK)
        return
    # 5) 다 마침 / 실패 알림
    tail = " / ".join(text.strip().split("\n")[-3:])[:400] if bad else None
    # 끝·실패 알림에는 steps·repeat만 실음(단계 결과는 단계마다 이미 보냄)
    events.emit("run", {"cid": cid, "run_id": run_id, "stage": None, "status": "error" if bad else "done", "at": store.now_ms(), "error": tail,
                         "part": store.stage_part(cid, [])}, to)
    if me:
        what = "새 민원 AI 돌리기" if check else "모델 다시 돌리기"   # 민원 넣기(check)와 다시 돌리기를 알림 글로 가름
        note_to(me, cid, f"{what} 실패" if bad else f"{what} 다 마침")
