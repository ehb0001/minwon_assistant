"""S4 재순위(CONSTRAINTS 8장 E2 채택, 11-08): BM25 상위 30 → 로컬 교차 인코더(기본 KURE-Reranker-base) → 위에서부터.
모델은 config/models.json의 'rerank'(로컬 이름). 모델·GPU를 쓸 수 없으면 BM25 순서를 그대로 쓰고 used=False를 돌려준다."""
from __future__ import annotations

import json
import os
import threading
from pathlib import Path

_CE = None; _LOCK = threading.Lock(); _ERR = ""
_NAME = json.loads((Path(__file__).resolve().parent.parent / "config/models.json").read_text(encoding="utf-8")).get("rerank", "")


def model_name() -> str:
    """재순위 모델 이름. 다른 단계처럼 LLM_MODEL_RERANK로 한 번만 바꿀 수 있다(옛 RERANK_MODEL도 받음)."""
    return os.environ.get("LLM_MODEL_RERANK") or os.environ.get("RERANK_MODEL") or _NAME


def error() -> str:
    """불러오기 실패 이유(없으면 빈 글). flow가 확인 사유로 올린다."""
    return _ERR

def _model():
    global _CE, _ERR
    with _LOCK:
        if _CE is None and not _ERR:
            try:
                from sentence_transformers import CrossEncoder
                _CE = CrossEncoder(model_name(), max_length=512)
            except Exception as e:  # noqa: BLE001 — 로컬 모델이 없는 환경: BM25 순서로 대신
                _ERR = repr(e)[:200]
    return _CE

def rerank(query: str, cands: list[dict], text_of) -> tuple[list[dict], bool]:
    m = _model() if cands else None
    if m is None:
        return cands, False
    with _LOCK:  # GPU 모델 하나를 스레드가 나눠 씀
        sc = m.predict([(query[:400], text_of(c)[:800]) for c in cands], batch_size=32)
    return [c for _, c in sorted(zip(sc, cands), key=lambda t: -t[0])], True
