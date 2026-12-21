"""lawflow 공통: 설정(config.json)·지시문(prompts/)·작은 데이터(.env LAWFLOW_DATA) 읽기. 이 폴더 밖 코드는 부르지 않는다."""
from __future__ import annotations

import hashlib
import json
import os
from functools import lru_cache
from pathlib import Path

HERE = Path(__file__).resolve().parent


@lru_cache(None)
def cfg() -> dict:
    """lawflow/config.json(단계별 모델·지시문 이름·경로)을 읽어 dict로 준다. 한 번 읽으면 캐시."""
    c = json.loads((HERE / "config.json").read_text(encoding="utf-8"))
    # handoff/.env가 경로를 정한다(env.py가 lawflow import 때 읽어 둠): 법령 원문 폴더, 과거 민원 후보를 읽을 DB
    if os.environ.get("LAWS_DIR"): c["data"]["laws_dir"] = os.environ["LAWS_DIR"]
    if os.environ.get("LAWFLOW_DB"): c.setdefault("past", {})["db"] = os.environ["LAWFLOW_DB"]
    return c


def path(p: str) -> Path:
    """config에 적힌 경로: 절대 경로면 그대로, "data/…"면 handoff/.env LAWFLOW_DATA 폴더(db/lawflow_data) 기준, 그 밖은 lawflow 폴더 기준."""
    q = Path(p)
    if q.is_absolute():
        return q
    # 1) 작은 데이터(법령 꼬리표·요약, 축평원 게시판 목록)는 db 쪽 폴더에서
    if q.parts and q.parts[0] == "data" and os.environ.get("LAWFLOW_DATA"):
        return Path(os.environ["LAWFLOW_DATA"]).joinpath(*q.parts[1:])
    # 2) 그 밖(지시문 등)은 lawflow 폴더 기준
    return HERE / q


@lru_cache(None)
def prompt(name: str) -> tuple[str, str]:
    """(지시문, 해시 8자)."""
    t = (HERE / "prompts" / f"{name}.md").read_text(encoding="utf-8")
    return t, hashlib.sha1(t.encode()).hexdigest()[:8]


@lru_cache(None)
def read_json(p: str):
    """config에 적힌 경로 p(path 규칙)의 JSON 파일을 읽어 준다. 한 번 읽으면 캐시."""
    return json.loads(path(p).read_text(encoding="utf-8"))
