"""과거 민원 찾기(pipeline/past_search.py와 rag/refs.py 시간 규칙에서 옮김, 2026-12-07). 담당자 확인용으로만 보여 주고 초안 재료로 쓰지 않는다.
시간 규칙(코드): 자기 민원·업무 외로 끝낸 답·이 민원 접수 시각 이후 통지된 민원을 뺀다. 남은 과거 민원의 요지 목록에서 요지마다 따로 Claude가 고른다(past_pick_v6, 상한 10).
후보를 어디서 읽나 = config past.source(12-13 사용자 1: DB만 보게 바꿈):
  "db"    — DB 표(config past.db, 기본 runs/db): complaints 표 민원 중 답이 있고 업무 외 답이 아니며 그 답이 나간 민원.
            답·나간 시각 = 화면에서 최종 확정했으면 drafts 표 y=0 letter·cases.jsonl final.at(업무 외 안내 확정은 뺌),
            아니면 원답변 표 answers({cid, answer, answer_body, notified_at}, 기관이 실제로 보낸 답) → 없으면 complaints 표의 같은 칸.
            answers 표는 run.py가 쓰지 않는다(파이프라인 입력에 원답변을 넣지 않으려고 complaints와 따로). 넣기: python -m lawflow.past --import-answers.
            요지 = yoji 표 지금 값(담당자가 고친 요지 포함). 시험 DB에서 돌려도 이 DB(개발)를 봄.
  "stock" — 따로 만든 파일: 과거 요지 목록 data/past_yoji.jsonl({id, yoji: [요지 문장…]}), 창고·통지 시각 data/past_stock.jsonl({id, notified_at})."""
from __future__ import annotations

import json
import os
import re
from datetime import datetime, timedelta, timezone
from functools import lru_cache
from pathlib import Path

from . import db
from .common import cfg, path, prompt
from .llm import ask

def norm_time(s: str) -> str:
    """시각 글 s를 'YYYY-MM-DD HH:MM'으로 맞춘다(초는 버림, 날짜만이면 00:00). T·/ 꼴도 읽음. 못 읽으면 ValueError."""
    s = (s or "").strip().replace("T", " ").replace("/", "-")
    for f in ("%Y-%m-%d %H:%M:%S", "%Y-%m-%d %H:%M", "%Y-%m-%d"):
        try: return datetime.strptime(s[:19] if f.endswith("%S") else s[:16] if "%M" in f else s[:10], f).strftime("%Y-%m-%d %H:%M")
        except ValueError: pass
    raise ValueError(f"시각을 읽지 못함: {s!r}")


# 담당자가 업무 외로 끝낸 답(rag/refs.py OUT_RX와 같은 글, lawflow 폴더 밖 코드를 안 쓰려고 옮김)
OUT_RX = re.compile(r"업무에 해당하지 않|소관\s*업\S{0,2}\s*아님|업무 범위에 해당하지 않|처리할 권한이 없|처리할 수 없는 사항")
_KST_MS = lambda ms: datetime.fromtimestamp(ms / 1000, timezone(timedelta(hours=9))).strftime("%Y-%m-%d %H:%M")  # 화면 서버 시각(ms) → KST 글


ANSWERS = "answers"  # DB 원답변 표 이름(answers.jsonl)


def import_answers(src: str | Path, dbs: list[Path], split: str = "train") -> int:
    """원본 민원 파일 src(jsonl, id·answer_full·answer_body·notified_at·split)에서 split 민원의 원답변을 DB 폴더들(dbs)의 answers 표로 옮긴다(통째로 갈아 끼움).
    행 = {cid, answer(답변서 전체, 없으면 질문·답변 부분), answer_body, notified_at}. 반환: 넣은 행 수."""
    rows = [{"cid": r["id"], "answer": r.get("answer_full") or r.get("answer_body") or "", "answer_body": r.get("answer_body") or "", "notified_at": r.get("notified_at")}
            for r in map(json.loads, open(src, encoding="utf-8")) if r.get("split") == split]
    for d in dbs: db._replace(Path(d), ANSWERS, lambda x: True, rows)
    return len(rows)


@lru_cache(None)
def db_pool() -> dict:
    """DB 표에서 과거 민원 후보: {id: {notified_at 'YYYY-MM-DD HH:MM', answer, yoji: [요지 문장…]}}(source "db", 모듈 설명).
    cases.jsonl final: 화면에서 최종 확정(at = ms) — guide면 업무 외 안내라 뺌, seeded(처음 상태로 심은 답변됨)는 글이 없어 원답변을 씀."""
    d = path(cfg()["past"].get("db", "runs/db"))
    flow = {r["cid"]: r for r in db._read(d / "cases.jsonl")}
    letters = {r["cid"]: db.value(r) for r in db._read(d / "drafts.jsonl") if r.get("y") in (0, "0")}
    yoji: dict = {}
    for r in sorted(db._read(d / "yoji.jsonl"), key=lambda r: int(r.get("y") or 0)):
        if (v := db.value(r)) is not None and (v.get("summary") or "").strip(): yoji.setdefault(r["cid"], []).append(v["summary"])
    orig = {r["cid"]: r for r in db._read(d / f"{ANSWERS}.jsonl")}
    out = {}
    for c in db._read(d / "complaints.jsonl"):
        cid, fin = c["cid"], (flow.get(c["cid"]) or {}).get("final") or {}
        if fin.get("guide"): continue
        if fin.get("at") and not fin.get("seeded") and (letters.get(cid) or {}).get("letter"):
            ans, at, body = letters[cid]["letter"], _KST_MS(fin["at"]), letters[cid]["letter"]
        else:
            o = orig.get(cid) or {"answer": c.get("answer_full") or c.get("answer_body"), "answer_body": c.get("answer_body"), "notified_at": c.get("notified_at")}
            ans, at, body = o.get("answer") or "", o.get("notified_at"), o.get("answer_body") or ""  # 질문·답변 부분이 빈 원답변은 뺌(stock과 같은 거르기)
        if not ans.strip() or not body.strip() or not at or OUT_RX.search(body): continue
        try: at = norm_time(at)
        except ValueError: continue
        out[cid] = {"notified_at": at, "answer": ans, "yoji": yoji.get(cid, [])}
    return out


@lru_cache(None)
def stock() -> dict:
    """과거 민원 창고: {id: 통지 시각}. source "db"면 db_pool에서, "stock"이면 data/past_stock.jsonl
    (만들 때 test 민원·업무 외 답(OUT_RX)·답 없는 민원을 뺐다, rag/refs.units와 같은 거르기, 2026-12-07 218건)."""
    if cfg()["past"].get("source", "stock") == "db": return {c: v["notified_at"] for c, v in db_pool().items()}
    return {r["id"]: norm_time(r["notified_at"]) for r in map(json.loads, open(path(cfg()["past"]["stock_file"]), encoding="utf-8"))}


@lru_cache(None)
def past_yoji() -> dict:
    """과거 민원 요지 목록 {과거 민원 id: [요지 문장…]}. source "db"면 db_pool(yoji 표 지금 값), "stock"이면 data/past_yoji.jsonl. 한 번 읽으면 캐시."""
    if cfg()["past"].get("source", "stock") == "db": return {c: v["yoji"] for c, v in db_pool().items()}
    return {r["id"]: r["yoji"] for r in map(json.loads, open(path(cfg()["past"]["yoji_file"]), encoding="utf-8"))}


def past_list(doc: dict) -> list[dict]:
    """이 민원(doc)에 보여 줄 수 있는 과거 요지들: 자기 민원과 접수 시각 이후 통지된 민원을 뺀 창고 민원의 요지마다 한 항목.
    반환: [{tag 'P1'…, cid, j(그 민원 요지 번호), summary}] (민원 id 차례)."""
    t, Y = norm_time(doc["received_at"]), past_yoji()
    ok = sorted(c for c, at in stock().items() if c != doc["id"] and at < t)
    out = []
    for c in ok:
        for j, s in enumerate(Y.get(c, []), 1):
            out.append({"tag": f"P{len(out) + 1}", "cid": c, "j": j, "summary": s})
    return out


def user_text(items: list[str], past: list[dict]) -> str:
    """모델 입력 글: items = 이 민원 요지 문장들(<물음들>), past = past_list 결과(<과거 물음>, [P번호] 요지)."""
    q = "\n".join(f"요지{j}: {s}" for j, s in enumerate(items, 1))
    p = "\n".join(f"[{x['tag']}] {x['summary']}" for x in past)
    return f"<물음들>\n{q}\n</물음들>\n<과거 물음>\n{p}\n</과거 물음>"


def parse(out: str, tags: set) -> tuple[dict, int]:
    """모델 출력 '요지1 | P3 | 까닭: …' 줄들을 읽는다. 요지 하나씩 부르므로 요지1 줄만 봄. tags = 입력에 준 P 표지들.
    반환: ({"picks": [(표지, 까닭)], "none_why": '없음'의 까닭}, 입력에 없는 표지를 고른 줄 수)."""
    res, bad = {"picks": [], "none_why": None}, 0
    for line in out.splitlines():
        m = re.match(r"\s*요지\s*(\d+)\s*\|\s*(P\d+|없음)\s*(?:\|\s*까닭\s*[:：]\s*(.*))?$", line)
        if not m or int(m.group(1)) != 1: continue
        t, why = m.group(2), (m.group(3) or "").strip()
        if t == "없음": res["none_why"] = why
        elif t in tags: res["picks"].append((t, why))
        else: bad += 1
    return res, bad


def search(doc: dict, items: list[str]) -> dict:
    """items = 이 민원 요지 문장들. {yoji: {j: {summary, picks: [{cid, j, summary, why}], none_why}}, log}."""
    c = cfg()["past"]; n = c["n"]; sysp, h = prompt(c["prompt"]); sysp = sysp.replace("{N}", str(n))
    past = past_list(doc); log = {"model": c["model"], "prompt": f"{c['prompt']}:{h}", "n_past": len(past), "cost": 0.0, "secs": 0.0, "bad": 0}
    if not items or not past: return {"yoji": {}, "log": log}
    by, tags, yoji = {x["tag"]: x for x in past}, {x["tag"] for x in past}, {}
    # 까닭 글 속 'P3'을 '민원 id#요지 번호'로 바꿔 둠(표지는 이번 입력에서만 뜻이 있음)
    sub = lambda s: re.sub(r"(?<![A-Za-z0-9])P\d+(?!\d)", lambda m: f"{by[m.group()]['cid']}#{by[m.group()]['j']}" if m.group() in by else m.group(), s or "") or None
    for j, s in enumerate(items, 1):  # 요지마다 따로 불러 다른 요지에 끌려가지 않게
        out, secs, cost = ask(sysp, user_text([s], past), c["model"])
        g, b = parse(out, tags); log["cost"] += cost; log["secs"] += secs; log["bad"] += b
        yoji[str(j)] = {"summary": s, "none_why": sub(g["none_why"]), "raw": out,
                        "picks": [{"cid": by[t]["cid"], "j": by[t]["j"], "summary": by[t]["summary"], "why": sub(w)} for t, w in g["picks"][:n]]}
    return {"yoji": yoji, "log": log}


if __name__ == "__main__":
    # python -m lawflow.past --import-answers [원본 jsonl] [--db runs/db,runs/backup/db] — 원답변 표를 DB에 넣음(모델 안 부름)
    import argparse
    ap = argparse.ArgumentParser(description="과거 민원: DB 원답변 표 넣기")
    ap.add_argument("--import-answers", nargs="?", const=os.environ.get("COMPLAINTS_FILE", ""), required=True)  # 기본 .env COMPLAINTS_FILE
    ap.add_argument("--db", default=f"{os.environ.get('LAWFLOW_DB', '')},{os.environ.get('LAWFLOW_BACKUP', '')}")  # 기본 .env 지금 DB·처음 상태
    a = ap.parse_args()
    print("answers 표", import_answers(a.import_answers, [path(x) for x in a.db.split(",") if x]), "행")
