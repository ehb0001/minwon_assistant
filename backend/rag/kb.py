"""공개 자료 근거(CONSTRAINTS 10.4, 2026-11-09). 11-01에 모은 색인(축평원·이력제 누리집 편람·지침·안내·FAQ, 법령·별표·서식,
법령 해석례, 타기관 국민신문고 답변)에서 요지마다 1개를 찾는다. 색인은 handoff/.env KB_DIR(CONSTRAINTS 18.1 청소판: 같은 본문 합침, 날짜 출처 date_src,
  법령·고시 판별 시행 구간, 대체된 판 종료일; results/kb_clean_1110). 옛 색인은 넘기지 않음.
- 빼는 것: '과거 답변'(rag/refs 창고가 따로 맡음), '뉴스'(언론사 저작권).
- 시간 규칙: 날짜가 있는 글은 그 민원 접수일 전 것만, 법령은 접수일에 시행 중인 판만(누설 0).
- 찾기: bge-m3(로컬 Ollama) + Kiwi BM25(가중 0.15) 상위 30 → KURE 재순위(rag/rerank) → k개.
- 학습 민원을 다시 돌릴 때만: 그 민원 담당자 답과 4글자 조각 50% 넘게 겹치는 조각은 뺀다(새 민원에는 담당자 답이 없음)."""
from __future__ import annotations

import json
import os
import pickle
import re
import threading
import urllib.request
from pathlib import Path
from typing import cast

import numpy as np

from rag import refs as R
from rag.rerank import rerank

KBDIR = Path(os.environ.get("KB_DIR", ""))  # handoff/.env KB_DIR(참고자료 색인 폴더)  # 11-18 순서표 16번: 안·예고·판 불명·중복을 뺀 kb_v4(23장 바닥 통과, 근거 덮음 12.8→12.9%). 되돌리기: KB_DIR=/workspace/data/kb_v2
HOST = os.environ.get("OLLAMA_HOST", "127.0.0.1:11434")
TAGS = {"NNG", "NNP", "NNB", "NR", "VV", "VA", "XR", "SL", "SN", "SH", "MAG"}
OFF = {"과거 답변", "뉴스"}
_LOCK = threading.Lock(); _S = None; _kiwi = None


class BM25:  # 색인을 만든 쪽(legacy core/rag/index.py)과 같은 모양이어야 pickle이 읽힌다
    n: int; post: dict; idf: dict; k1: float; b: float; len: np.ndarray; avg: float  # pickle이 채우는 칸(형 표시만, 값 없음)

    def scores(self, q):
        s = np.zeros(self.n, dtype=np.float32)
        for t in set(q):
            if t not in self.post: continue
            ids, tf = self.post[t]
            s[ids] += self.idf[t] * tf * (self.k1 + 1) / (tf + self.k1 * (1 - self.b + self.b * self.len[ids] / self.avg))
        return s


class _Load(pickle.Unpickler):
    def find_class(self, module, name):
        return BM25 if name == "BM25" else super().find_class(module, name)


def tokens(text: str) -> list[str]:
    global _kiwi
    if _kiwi is None:
        from kiwipiepy import Kiwi
        _kiwi = Kiwi()
    return [t.form.lower() for t in cast(list, _kiwi.tokenize(text[:4000])) if t.tag in TAGS]


def embed(text: str) -> np.ndarray:
    body = json.dumps({"model": "bge-m3", "input": [text[:2000]]}).encode()
    req = urllib.request.Request(f"http://{HOST}/api/embed", data=body, headers={"Content-Type": "application/json"})
    v = np.asarray(json.loads(urllib.request.urlopen(req, timeout=120).read())["embeddings"][0], dtype=np.float32)
    return v / max(float(np.linalg.norm(v)), 1e-9)


def _load():
    global _S
    with _LOCK:
        if _S is None:
            with open(KBDIR / "chunks.jsonl", encoding="utf-8") as fh:
                rows = [json.loads(l) for l in fh]
            with open(KBDIR / "bm25.pkl", "rb") as f: bm = _Load(f).load()
            dense = np.load(KBDIR / "dense.npy").astype(np.float32)
            date = np.array([known_date(r) for r in rows])
            _S = {"rows": rows, "bm": bm, "dense": dense, "date": date, "off": np.array([r["종류"] in OFF for r in rows]),
                  "start": np.array([r.get("시행일") or "" for r in rows]), "end": np.array([r.get("종료일") or "" for r in rows])}
    return _S


CRAWLED = "2026-11-01"  # 색인 수집일(11-01). 날짜를 알 수 없는 글은 이날 알려진 것으로 본다


def known_date(r: dict) -> str:
    """이 조각을 알 수 있게 된 날(YYYY-MM-DD). ISO 날짜 → 그대로, '[시행 Y. M. D.]' → 시행일(현행판이라 그 전 민원엔 안 씀),
    날짜 없음 → 수집일. 11-09 리뷰: 첫 판은 ISO 날짜만 걸러 법령·날짜 없는 글이 학습 민원에 그대로 새었다."""
    d = r.get("날짜") or ""
    if (m := re.match(r"(\d{4})-(\d{2})-(\d{2})", d)): return m.group(0)
    if (m := re.search(r"시행\s*(\d{4})\.\s*(\d{1,2})\.\s*(\d{1,2})", d)): return f"{m.group(1)}-{int(m.group(2)):02d}-{int(m.group(3)):02d}"
    return CRAWLED


_norm = lambda x: (x - x.min()) / (x.max() - x.min() + 1e-9)
_g4 = lambda s: {s[i:i + 4] for i in range(len(s) - 3)}


def search(cid: str, query: str, k: int = 1) -> list[dict]:
    """그 민원(cid) 접수일 기준으로 쓸 수 있는 공개 자료 k개. 돌려주는 칸: 종류, 출처, 제목, 위치, 본문, url, 날짜."""
    S = _load(); d = R.doc_of(cid); rec = R.norm_time(d["received_at"])[:10]
    ok = ~S["off"] & (S["date"] < rec)  # 모든 조각에 알게 된 날이 있다(known_date)
    ok &= ((S["start"] == "") | (S["start"] <= rec)) & ((S["end"] == "") | (S["end"] > rec))
    score = _norm(S["dense"] @ embed(query)) + 0.15 * _norm(S["bm"].scores(tokens(query)))
    score = np.where(ok, score, -1e9); top = np.argsort(-score)[:30]
    own = _g4(R.KEEP(d.get("answer_body") or ""))
    cand = []
    for j in top:
        r = S["rows"][int(j)]
        g = _g4(R.KEEP(r["본문"]))
        if own and g and len(g & own) / len(g) >= 0.5: continue  # 학습 민원 재실행 때 자기 답 누설 막기
        cand.append(r)
    ranked, _ = rerank(query, cand, rr_text)
    return [{x: r.get(x) for x in ("종류", "출처", "제목", "위치", "본문", "url", "날짜", "쟁점") if x != "쟁점" or r.get(x)} for r in ranked[:k]]


def rr_text(r: dict) -> str:
    """재순위 글. 18.2(11-10): 쟁점 제목이 있는 행(data/kb_v3)은 머리말 뒤에 제목을 넣는다. 제목 없는 행은 18.1 판과 같은 글."""
    return (r.get("머리말") or "") + (" " + r["쟁점"] if r.get("쟁점") else "") + " " + r["본문"]


def doc_text(r: dict) -> str:
    """색인(BM25·bge-m3) 글. legacy core/rag/index.py와 같은 '머리말\n본문'에, 18.2 쟁점 제목이 있으면 그 사이에 한 줄."""
    return f"{r['머리말']}\n" + (f"{r['쟁점']}\n" if r.get("쟁점") else "") + f"{r.get('검색글') or r['본문']}"
