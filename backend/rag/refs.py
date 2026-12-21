"""과거 답변 레퍼런스 창고와 검색(S4 고정판의 과거 답 부분). 2026-11-08.
- 단위: train 민원의 (질의 줄, 답변) 쌍. 질문 칸이 빈 민원은 (제목, 답변 본문) 한 단위.
- 시간 규칙은 이 모듈 안에서만 건다: pool(cid)은 그 민원 접수 시각보다 통지가 앞선 단위만, 자기 민원은 뺀다.
  호출하는 쪽(모델·사람)이 날짜를 넘길 수 없게 cid만 받는다(누설 0, CONSTRAINTS 4.2)."""
from __future__ import annotations

import json
import math
import os
import re
import threading
from collections import Counter
from datetime import datetime
from functools import lru_cache
from pathlib import Path
from typing import cast

DATA = Path(os.environ.get("COMPLAINTS_FILE", ""))  # handoff/.env COMPLAINTS_FILE(민원 원문)
KEEP = lambda s: re.sub(r"[^0-9A-Za-z가-힣]", "", s or "")
OUT_RX = re.compile(r"업무에 해당하지 않|소관\s*업\S{0,2}\s*아님|업무 범위에 해당하지 않|처리할 권한이 없|처리할 수 없는 사항")  # 담당자가 업무 외로 끝낸 답(CONSTRAINTS 8c). 11-09 역추적: 오타 꼴 '소관업가 아님'(C010)도 잡음, '소관업무가 아니라 … 다만'(타기관 안내 답)은 그대로 둠
# 11-11: '우리원 업무에 해당하지 않'(C144)·'처리할 권한이 없'·'처리할 수 없는 사항'(C299)을 더함. 299건 실제 답에서 더 걸리는 답은 이 둘뿐, 빠지는 답 0, 문장 단위로도 이 두 답의 업무 외 문장만(results/c299_check/결과.md 6절).
KEEP_OUT = os.environ.get("REFS_KEEP_OUT") == "1"  # 8c 이전 창고로 다시 잴 때만
TITLES = Path(os.environ.get("REFS_TITLES", ""))  # 18.2 쟁점 제목(uid → 한 줄, Haiku가 단위 글만 보고 씀, results/kb_split_1110/titles.py)
USE_TITLE = os.environ.get("REFS_USE_TITLE", "0") == "1"  # 18.2: 쟁점 제목을 BM25 글에 넣을지(채택 판정에 따라 기본값을 정함)


@lru_cache(None)
def docs() -> dict:
    return {r["id"]: r for r in map(json.loads, open(DATA, encoding="utf-8")) if r.get("split") != "test"}


# 민원 단위 칸(담당자가 민원 하나에 붙인 라벨). 같은 민원의 모든 질의 줄 단위에 같은 값이 복사된다.
# 라벨 감사(results/label_audit_1110, 11-10): 질의 줄이 2개 이상인 민원의 31%는 줄마다 맞는 라벨이 갈리고,
# 같은 물음 22쌍 중 7쌍이 라벨이 다르며, related_laws는 답이 인용한 조문의 16%만 담는다.
# 그래서 물음(요지·질의 줄) 단위 검색·채점에 쓰지 않는다(시험 test_label_unit.py가 막음). 화면에 '민원 정보'로 보이는 것만 허용.
COMPLAINT_LEVEL = ("민원_분류", "민원_세부분류", "민원_관련법령", "민원_처리부서")


def _meta(d: dict) -> dict:
    """원본 민원의 분류 칸(CONSTRAINTS 18.1, 11-10). 기존 칸(uid·cid·q·a·notified_at)은 그대로 두고 더하기만 한다. 통지일은 notified_at.
    11-10 라벨 감사: 민원 단위 값이라는 것이 이름에 드러나게 '민원_' 머리를 붙임(옛 이름 category·subcategory·related_laws·dept)."""
    rl = d.get("related_laws") or []
    return dict(zip(COMPLAINT_LEVEL, (d.get("category") or "", d.get("subcategory") or "",
                                      list(rl) if isinstance(rl, (list, tuple)) else [str(rl)], d.get("handling_dept") or "")))


@lru_cache(None)
def _titles() -> dict:
    return json.loads(TITLES.read_text(encoding="utf-8")) if TITLES.exists() else {}


@lru_cache(None)
def units() -> list[dict]:
    """창고 단위. 18.2(11-10): 쟁점 제목 파일이 있으면 '쟁점' 칸을 더한다(uid·기존 칸은 그대로, 화면에 보일 수 있게)."""
    out = []
    for c, d in docs().items():
        if not KEEP_OUT and OUT_RX.search(d.get("answer_body") or ""):
            continue  # 업무 외 답은 창고에 넣지 않는다(8c)
        qs = [q for q in d.get("qa") or [] if (q.get("question") or "").strip() and (q.get("answer") or "").strip()]
        if qs:
            for i, q in enumerate(qs, 1):
                out.append({"uid": f"{c}-{i}", "cid": c, "q": q["question"].strip(), "a": q["answer"].strip(), "notified_at": d["notified_at"], **_meta(d)})
        elif (d.get("answer_body") or "").strip():
            out.append({"uid": f"{c}-0", "cid": c, "q": d["title"], "a": d["answer_body"].strip(), "notified_at": d["notified_at"], **_meta(d)})
    T = _titles()
    if T:
        for u in out: u["쟁점"] = T.get(u["uid"], "")
    return out


_EXTRA: dict = {}
_LOCK = threading.Lock()


def norm_time(s: str) -> str:
    """접수·통지 시각을 'YYYY-MM-DD HH:MM'으로 맞춘다. 못 읽으면 ValueError(누설을 막으려고 거부)."""
    s = (s or "").strip().replace("T", " ").replace("/", "-")
    for f in ("%Y-%m-%d %H:%M:%S", "%Y-%m-%d %H:%M", "%Y-%m-%d"):
        try: return datetime.strptime(s[:19] if f.endswith("%S") else s[:16] if "%M" in f else s[:10], f).strftime("%Y-%m-%d %H:%M")
        except ValueError: pass
    raise ValueError(f"시각을 읽지 못함: {s!r}")


def register(doc: dict) -> None:
    """새 민원(학습 데이터 밖)을 시간 규칙 계산에 쓰도록 따로 둔다. 창고(units)와 docs()는 건드리지 않는다.
    학습 데이터 id와 겹치는데 제목·본문이 다르면 막는다(옛 글로 초안을 쓰게 되는 결함). 같은 글이면 학습 데이터 쪽을 쓴다."""
    old = docs().get(doc["id"])
    if old and (old.get("title"), old.get("body")) != (doc.get("title"), doc.get("body")):
        raise ValueError(f"id {doc['id']}가 학습 데이터와 겹치는데 글이 다름: 새 id를 쓸 것")
    d = dict(doc, received_at=norm_time(doc["received_at"]))
    with _LOCK:
        prev = _EXTRA.get(doc["id"])
        if prev and (prev.get("title"), prev.get("body")) != (doc.get("title"), doc.get("body")):
            raise ValueError(f"id {doc['id']}가 이미 등록된 새 민원과 겹치는데 글이 다름(11-09 리뷰 5)")
        _EXTRA[doc["id"]] = d


def doc_of(cid: str) -> dict:
    return docs().get(cid) or _EXTRA[cid]


def pool(cid: str) -> list[dict]:
    t = norm_time(doc_of(cid)["received_at"])
    return [u for u in units() if u["cid"] != cid and u["notified_at"] and norm_time(u["notified_at"]) < t]


def grams(s: str, n=4) -> set:
    k = KEEP(s)
    return {k[i:i + n] for i in range(len(k) - n + 1)}


# --- 기준선 ① 최근 ---
def recent(cid: str, k: int) -> list[dict]:
    return sorted(pool(cid), key=lambda u: u["notified_at"], reverse=True)[:k]


# --- 기준선 ② 글자 n-gram TF-IDF 코사인(질의 줄 기준) ---
def _chars(s):
    k = KEEP(s); return Counter(k[i:i + n] for n in (2, 3, 4) for i in range(len(k) - n + 1))


@lru_cache(None)
def _df():
    df = Counter()
    for u in units(): df.update(set(_chars(u["q"])))
    return df


def _vec(s):
    df, N = _df(), len(units())
    v = {g: c * math.log((N + 1) / (df.get(g, 0) + 1)) for g, c in _chars(s).items()}
    n = math.sqrt(sum(x * x for x in v.values())) or 1
    return {g: x / n for g, x in v.items()}


def ngram(cid: str, query: str, k: int) -> list[dict]:
    qv = _vec(query)
    sc = [(sum(qv.get(g, 0) * x for g, x in _vec(u["q"]).items()), u) for u in pool(cid)]
    return [u for s, u in sorted(sc, key=lambda t: -t[0])[:k]]


# --- 고정판: Kiwi 형태소 BM25(질의 줄 + 답변) ---
_kiwi = None
def toks(s):
    global _kiwi
    if _kiwi is None:
        from kiwipiepy import Kiwi
        _kiwi = Kiwi()
    return [t.form for t in cast(list, _kiwi.tokenize(s or "")) if t.tag[0] in "NVXSM" and len(t.form) > 1 or t.tag in ("SL", "SN")]


@lru_cache(None)
def _utoks(use_title: bool = False):
    """질의 줄 두 번(가중) + 답. 18.2: use_title이면 쟁점 제목을 앞에 한 번 더한다."""
    return {u["uid"]: toks((u.get("쟁점", "") + " " if use_title else "") + u["q"] + " " + u["q"] + " " + u["a"]) for u in units()}


def bm25(cid: str, query: str, k: int, use_title: bool | None = None) -> list[dict]:
    from rank_bm25 import BM25Okapi
    P = pool(cid)
    if not P: return []
    T = _utoks(USE_TITLE if use_title is None else use_title); m = BM25Okapi([T[u["uid"]] for u in P])
    s = m.get_scores(toks(query))
    return [P[i] for i in sorted(range(len(P)), key=lambda i: -s[i])[:k]]
