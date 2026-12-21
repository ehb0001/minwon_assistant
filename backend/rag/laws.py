"""법령 조문 색인과 검색(S4 고정판의 법령 부분). 법제처 JSON(LAW_DIR)의 현행판 + (있으면) 판별 조문(versions/, CONSTRAINTS 18.1).
조문 실재(4.5)는 article()이 None이 아닌지로 본다. 사다리: 조문 글에 '법 제n조'·'영 제n조'가 나오면 같은 계열의 위 법령 조문을 붙인다.
판 고르기(18.1, 11-10): article_at(법령, 조, 'YYYY-MM-DD')는 그날 시행 중이던 판의 조문(판 구간 [시행일, 종료일), 조문별 시행일이 더 늦으면 앞 판)."""
from __future__ import annotations

import glob
import json
import os
import re
from functools import lru_cache
from pathlib import Path

LAWDIR = os.environ.get("LAWS_DIR", "")  # handoff/.env LAWS_DIR(법령 원문 폴더)  # 18.1(11-10 채택): 시행일 기준 현행판 + versions/ 판별 조문(results/kb_clean_1110). 옛것: LAW_DIR=/workspace/data/laws
NORM = lambda s: re.sub(r"\s", "", s or "")

@lru_cache(None)
def laws() -> dict:
    out = {}
    for p in glob.glob(f"{LAWDIR}/*.json"):
        d = json.loads(Path(p).read_text(encoding="utf-8")); out[NORM(d["name"])] = d
    return out

@lru_cache(None)
def arts() -> list[dict]:
    return [{"key": (n, a["no"]), "law": d["name"], "no": a["no"], "title": a["title"] or "", "text": a["text"]}
            for n, d in laws().items() for a in d["articles"]]

@lru_cache(None)
def _index() -> dict:
    return {a["key"]: a for a in arts()}

def norm_no(no: str | int | None) -> str:
    """'제35조의 2' → '35의2', '38조' → '38'."""
    s = re.sub(r"\s", "", str(no)).replace("제", "").replace("조", "")
    return s

def article(law: str, no: str):
    return _index().get((NORM(re.sub(r"[「」｢｣『』]", "", law)), norm_no(no)))

def parent(law: str) -> str | None:
    n = NORM(law)
    for suf in ("시행규칙", "시행령"):
        if n.endswith(suf):
            base = n[: -len(suf)]; return base if base in laws() else None
    return None

def ladder(a: dict) -> list[dict]:
    """조문 글에 '법 제n조'(시행령·시행규칙에서 위 법을 가리킴)가 있으면 그 조문을 돌려준다(깊이 1)."""
    p = parent(a["law"]); out = []
    if not p: return out
    for m in re.finditer(r"(?<![가-힣])법\s*제(\d+)조(의\d+)?", a["text"]):
        x = article(p, m.group(1) + (m.group(2) or ""))
        if x and x not in out: out.append(x)
    return out

_bm = None
def search(query: str, k: int = 5) -> list[dict]:
    global _bm
    from rank_bm25 import BM25Okapi

    from rag.refs import toks
    if _bm is None: _bm = BM25Okapi([toks(a["law"] + " " + a["title"] + " " + a["text"]) for a in arts()])
    s = _bm.get_scores(toks(query)); A = arts()
    return [A[i] for i in sorted(range(len(A)), key=lambda i: -s[i])[:k]]


@lru_cache(None)
def _cited_index() -> dict:
    """역참조: (법률 이름, 조) → 그 조를 '법 제n조'로 인용하는 시행령·시행규칙 조문들."""
    idx = {}
    for a in arts():
        p = parent(a["law"])
        if not p: continue
        for m in re.finditer(r"(?<![가-힣])법\s*제(\d+)조(의\d+)?", a["text"]):
            idx.setdefault((p, m.group(1) + (m.group(2) or "")), []).append(a)
    return idx

def cited_by(a: dict) -> list[dict]:
    """법률 조문을 인용하는 아래 규정(시행령·시행규칙) 조문. 결정적(코드)으로 사다리를 아래로 따라간다."""
    seen, out = set(), []
    for x in _cited_index().get((NORM(a["law"]), a["no"]), []):
        if x["key"] not in seen: seen.add(x["key"]); out.append(x)
    return out


# --- 판 고르기(CONSTRAINTS 18.1 ⑤, 11-10): LAW_DIR/versions/_index.json = {NORM(이름): [{시행일, 종료일, file}]} ---
@lru_cache(None)
def _vers() -> dict:
    p = Path(LAWDIR) / "versions" / "_index.json"
    return json.load(open(p, encoding="utf-8")) if p.exists() else {}

@lru_cache(None)
def _ver_doc(file: str):
    d = json.loads(Path(Path(LAWDIR) / "versions" / file).read_text(encoding="utf-8"))
    return d, {norm_no(a["no"]): a for a in d["articles"]}

def has_versions(law: str) -> bool:
    return NORM(re.sub(r"[「」｢｣『』]", "", law)) in _vers()

def versions(law: str) -> list[dict]:
    return _vers().get(NORM(re.sub(r"[「」｢｣『』]", "", law)), [])

def article_at(law: str, no: str | None, date: str):
    """date('YYYY-MM-DD')에 시행 중이던 판의 조문. 판이 없거나 그때 없던 조문이면 None. 돌려주는 칸: law, no, title, text, 시행일, 종료일."""
    vs = versions(law); n = norm_no(no)
    for i in range(len(vs) - 1, -1, -1):
        v = vs[i]
        if v["시행일"] > date or (v["종료일"] and date >= v["종료일"]): continue
        for j in range(i, -1, -1):  # 조문별 시행일이 그날보다 늦으면 그 앞 판의 글
            d, idx = _ver_doc(vs[j]["file"]); a = idx.get(n)
            if a is None: return None
            if not a.get("시행일") or a["시행일"] <= date:
                return {"law": d["name"], "no": a["no"], "title": a.get("title") or "", "text": a["text"], "시행일": vs[j]["시행일"], "종료일": vs[j]["종료일"]}
        return None
    return None
