"""참고 자료(공개 자료) 단계(12-14 사용자 1): 요지마다 편람·공지·내규·법령 해석 같은 공개 자료를 최대 k개(0~2) 붙인다. run.py 단계 이름 'kb', 결과 표 kb(db.py _kb).
1) 후보 찾기 = pipeline/rag/kb 색인(그 민원 접수일 전 자료만, 법령·고시는 접수일에 시행 중인 판) — bge-m3(로컬 Ollama) + Kiwi BM25 상위 30 → KURE 재순위, 쓸 수 없는 조각
   (글자 깨진 PDF 추출, 이미지 링크만 남은 글)을 빼고 위에서 n_cand개.
2) 고르기 = 모델(config kb.model, 지시문 kb_pick_v1)이 요지 하나와 후보를 보고 최대 k개 고르고 까닭 한 줄. 맞는 자료가 없으면 0개.
   12-14 사용자 1: 로컬 점수 하한만으로 고르면 품질이 떨어지면 안 됨 → Opus로, 매번 3개 채우지 말고 1~2개. (Sonnet 최대 3개 시험은 거의 늘 3개를 채움: 104개/36요지)
- 새 민원(옛 말뭉치에 없는 민원)도 돈다: 접수일·(있으면) 담당자 답은 doc에서 읽는다. 새 민원에는 담당자 답이 없다.
설정: config.json 'kb' {model, prompt, k, n_cand}. 요지 단계(yoji 표)가 있어야 돈다(요지 글이 찾는 말). 과거 민원·법령 단계와는 독립."""
from __future__ import annotations

import json
import re
import sys
import time
from functools import lru_cache
from pathlib import Path

from .common import cfg, path

_PIPE = str(Path(__file__).resolve().parent.parent)  # pipeline/ (rag 패키지가 있는 곳)


def _rag():
    """rag 모듈은 무거워서(색인·모델) 단계가 처음 돌 때만 불러온다. lawflow 폴더 밖 코드는 이 한 곳에서만 부른다."""
    if _PIPE not in sys.path: sys.path.insert(0, _PIPE)
    import numpy as np
    from rag import kb, rerank
    from rag import refs as R
    return kb, rerank, R, np


def junk(r: dict) -> bool:
    """쓸 수 없는 조각: 글자가 깨진 PDF 추출(한글·영문·숫자·흔한 기호가 아닌 글자가 많음), 이미지 링크만 남아 읽을 글이 거의 없음."""
    body = re.sub(r"!\[[^\]]*\]\([^)]*\)", "", r.get("본문") or "")
    txt = re.sub(r"\s", "", body)
    if len(txt) < 40: return True
    ok = sum(1 for ch in txt if "가" <= ch <= "힣" or ch.isascii() or ch in "ㆍ·「」『』“”‘’…※○●■□◆◇▶▷☞①②③④⑤⑥⑦⑧⑨⑩─│┌┐└┘├┤┬┴┼—–")
    return ok / len(txt) < 0.8


def search_scored(doc: dict, query: str, n: int = 12) -> list[tuple[float, dict]]:
    """한 민원(doc: received_at 필수, answer_body 선택)의 요지 글(query)로 찾은 자료를 재순위 점수 큰 순으로 n개. 후보는 rag.kb.search와 같다
    (접수일 전, 시행 구간, bge-m3 + BM25 상위 30, 학습 민원은 자기 답과 4글자 조각 50% 넘게 겹치는 조각 뺌). 재순위 모델이 없으면 빈 목록."""
    kb, rerank, R, np = _rag()
    S = kb._load(); rec = R.norm_time(doc["received_at"])[:10]
    ok = ~S["off"] & (S["date"] < rec)
    ok &= ((S["start"] == "") | (S["start"] <= rec)) & ((S["end"] == "") | (S["end"] > rec))
    score = kb._norm(S["dense"] @ kb.embed(query)) + 0.15 * kb._norm(S["bm"].scores(kb.tokens(query)))
    score = np.where(ok, score, -1e9); top = np.argsort(-score)[:30]
    own = kb._g4(R.KEEP(doc.get("answer_body") or "")); cand = []
    for j in top:
        r = S["rows"][int(j)]; g = kb._g4(R.KEEP(r["본문"]))
        if own and g and len(g & own) / len(g) >= 0.5: continue
        cand.append(r)
    m = rerank._model()
    if m is None or not cand: return []
    with rerank._LOCK:
        sc = m.predict([(query[:400], kb.rr_text(c)[:800]) for c in cand], batch_size=32)
    out = sorted(zip((float(x) for x in sc), cand), key=lambda t: -t[0])[:n]
    return [(x, {k: r.get(k) for k in ("종류", "출처", "제목", "위치", "본문", "url", "날짜")}) for x, r in out]


# 축산물이력제 누리집 게시판 글 바로 열기(12-14 사용자 1): 색인의 url이 게시판 '목록' 주소라 링크가 목록으로 갔다.
# 그 누리집은 글을 POST /bbs/bbsView.do(boardNo = 글 키, boardInfoNo = 게시판 고정값, mid, srchBbsSeCd)로만 연다(GET은 405).
# 글 키는 수집 원본(legacy …/raw/mtrace/posts.jsonl)에만 있어 data/mtrace_posts.jsonl(게시판·키·제목·작성일·첨부 이름)로 옮겨 두고,
# 자료 제목(글 제목 또는 첨부 이름)과 작성일이 하나의 글로만 이어질 때만 붙인다(이름이 같은 글이 여럿이거나 못 찾으면 안 붙임).
MTRACE_VIEW = "https://www.mtrace.go.kr/bbs/bbsView.do"
MTRACE_BOARD = {"REF": ("KO04040000", "1991"), "NOT": ("KO04010000", "1992"), "PRO": ("KO04060000", "1993")}  # 게시판: (mid, boardInfoNo) — 12-14 누리집 목록에서 확인
_nz = lambda s: re.sub(r"[\s_\-·ㆍ()\[\]「」.,]", "", s or "").lower()


@lru_cache(None)
def _posts() -> dict:
    """(이름, 작성일) → 글 후보들, 이름 → 글 후보들. 이름 = 글 제목과 첨부 파일 이름(확장자 뺌)."""
    by_nd, by_n = {}, {}
    p = path(cfg().get("kb", {}).get("mtrace_posts", "data/mtrace_posts.jsonl"))
    if not p.exists(): return {"nd": by_nd, "n": by_n}
    for l in p.read_text(encoding="utf-8").splitlines():
        if not l.strip(): continue
        r = json.loads(l)
        for nm in [r.get("title")] + list(r.get("files") or []):
            if not nm: continue
            by_nd.setdefault((_nz(nm), r.get("date") or ""), set()).add((r["board"], r["key"]))
            by_n.setdefault(_nz(nm), set()).add((r["board"], r["key"]))
    return {"nd": by_nd, "n": by_n}


def post_of(g: dict) -> dict | None:
    """자료 g가 축산물이력제 게시판 목록 주소면 그 글을 바로 여는 POST 정보 {action, params}. 하나의 글로 안 이어지면 None."""
    if "mtrace.go.kr/bbs/bbsList" not in (g.get("url") or ""): return None
    P, nm = _posts(), _nz(g.get("제목"))
    c = P["nd"].get((nm, g.get("날짜") or "")) or P["n"].get(nm) or set()
    if len(c) != 1: return None
    board, key = next(iter(c))
    if board not in MTRACE_BOARD: return None
    mid, info = MTRACE_BOARD[board]
    return {"action": MTRACE_VIEW, "params": {"boardNo": key, "boardInfoNo": info, "mid": mid, "srchBbsSeCd": board}}


def parse_pick(out: str, n: int, k: int) -> list[tuple[int, str]]:
    """모델 출력 'K3 | 까닭: …' 줄들 → [(후보 번호 1부터, 까닭)] 최대 k개. 후보에 없는 번호·같은 번호 되풀이는 뺌, '없음'이면 []."""
    got, seen = [], set()
    for m in re.finditer(r"^\s*\[?K(\d+)\]?\s*\|\s*까닭\s*[:：]\s*(.*)$", out, re.M):
        i = int(m.group(1))
        if 1 <= i <= n and i not in seen: seen.add(i); got.append((i, m.group(2).strip()))
    return got[:k]


def choose(doc: dict, query: str, k: int, n_cand: int, model: str, prompt_name: str) -> tuple[list[dict], float]:
    """요지 하나: 로컬 후보 n_cand개 → 모델이 최대 k개 고름. 반환 ([자료 dict(rank·score·post·까닭 포함)], 비용 USD). 후보가 없으면 모델을 부르지 않음."""
    from .common import prompt
    from .llm import ask
    cand = [(x, g) for x, g in search_scored(doc, query) if not junk(g)][:n_cand]
    if not cand: return [], 0.0
    sysp, _ = prompt(prompt_name)
    txt = "\n\n".join(f"[K{i}] {g['출처']} · {g['제목']} · {g.get('위치') or ''}\n{(g.get('본문') or '')[:700]}" for i, (x, g) in enumerate(cand, 1))
    raw, _secs, cost = ask(sysp, f"<물음>\n{query}\n</물음>\n<자료>\n{txt}\n</자료>", model)
    out = [dict(cand[i - 1][1], rank=r, score=round(cand[i - 1][0], 2), cand_rank=i, 까닭=why, post=post_of(cand[i - 1][1]))
           for r, (i, why) in enumerate(parse_pick(raw, len(cand), k), 1)]
    return out, cost


def search(doc: dict, items: list[str]) -> dict:
    """items = 이 민원 요지 문장들. {yoji: {j: {kb: [{rank, 종류, 출처, 제목, 위치, 본문, url, 날짜, score, cand_rank, 까닭, post}]}}, log}. past.search와 같은 꼴."""
    c = cfg().get("kb", {}); k, n, model, pn = int(c.get("k", 2)), int(c.get("n_cand", 12)), c.get("model", "opus"), c.get("prompt", "kb_pick_v1")
    from .common import prompt
    t0 = time.time(); yoji = {}; cost = 0.0
    for j, s in enumerate(items, 1):
        got, c1 = choose(doc, s, k, n, model, pn); cost += c1
        yoji[str(j)] = {"kb": got}
    return {"yoji": yoji, "log": {"model": f"bge-m3+BM25→KURE 후보 {n} → {model}", "prompt": f"{pn}:{prompt(pn)[1]},k={k}", "cost": round(cost, 4), "secs": round(time.time() - t0, 1)}}
