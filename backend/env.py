"""handoff/.env를 읽어 os.environ에 채운다(이미 정해진 환경 변수가 이긴다). 패키지 lawflow·rag가 import될 때 먼저 불린다.
경로 변수(PATH_KEYS)는 상대 경로면 handoff 폴더 기준 절대 경로로 바꾼다. 따로 깔 것 없이 KEY=VALUE 줄만 읽는다(# 뒤는 주석)."""
from __future__ import annotations

import os
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent  # handoff/
PATH_KEYS = ("DB_DIR", "STAFF_DATA_JS", "LAWFLOW_DB", "LAWFLOW_BACKUP", "LAWS_DIR", "KB_DIR", "REFS_TITLES", "COMPLAINTS_FILE", "LAWFLOW_DATA", "FRONTEND_DIST")


def _load(f: Path = ROOT / ".env") -> None:
    if f.exists():
        for line in f.read_text(encoding="utf-8").splitlines():
            line = line.split(" #", 1)[0].strip()
            if not line or line.startswith("#") or "=" not in line: continue
            k, v = (s.strip() for s in line.split("=", 1))
            if v and k not in os.environ: os.environ[k] = v.strip('"').strip("'")
    for k in PATH_KEYS:
        if os.environ.get(k) and not Path(os.environ[k]).is_absolute():
            os.environ[k] = str(ROOT / os.environ[k])


def get(key: str, default: str = "") -> str:
    """환경 변수 값(.env 포함). 없으면 default."""
    return os.environ.get(key) or default


_load()
