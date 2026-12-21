"""lawflow 실행: 민원 원본 → 요지 → 업무 외 판정 → (과거 민원 찾기) → 뿌리 → 조 → 줄 → 초안. 이 폴더 안 코드·지시문·설정만 쓴다.
업무 외면 과거 찾기·법령을 건너뛰고 정형 안내(담당자 확인). 법령 원문만 config data.laws_dir를 읽는다.
결과는 DB 표(<out>/db/<표>.jsonl, db.py)에만 쓰고, 다시 돌릴 때 앞 단계도 표에서 읽는다(12-12 사용자 1: 민원별 단계 파일 폴더 없앰).
  <out> 기본 lawflow/runs(git에 넣지 않음). 단계마다 끝난 시각·모델·비용은 steps 표.
run_one(doc, out, start=단계 | stages=[…])로 그 단계부터(또는 고른 단계만) 다시 돌린다. 화면의 모델 돌리기 API가 이 함수를 부른다.
--backup: 같은 결과를 <out>/backup/db 에도 씀 = 화면 '가상 상태 처음으로'가 되돌아갈 처음 상태로 넣음(12-12 사용자 1).
  이때는 두 곳 모두 원본(init.jsonl 줄 + 결과 표 state "init")으로 갈아 끼움. 안 주면(화면에서 다시 돌리기) <out>/db 결과 표에만 덮어씀(원본은 그대로, db.py).
  흐름 상태(cases.jsonl·notes.jsonl)는 건드리지 않음.
--repeat-check(화면 새 민원 접수 때만, 12-13 사용자 1): 요지부터 돌릴 때 원문을 넣은 뒤 반복 의심(repeat.py)을 보고, 반복 의심이면 AI 단계를 돌리지 않고 멈춤.
  이어서 돌리기 = 화면 'AI 이어서 돌리기'가 --stages 일곱 단계로 다시 부름(이 옵션 없이).
  python -m lawflow.run --input 민원.jsonl [--out 폴더] [--ids C001,C002] [--from roots] [--stages a,b] [--workers 4] [--backup] [--repeat-check]
"""
from __future__ import annotations

import argparse
import json
import os
import re
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path

from . import db, draft, extract, kbsearch, law_lines, law_search, lawdata, llm, past, repeat, scope, verify
from .common import cfg, prompt
from .llm import ask

AFTER = {  # 이 단계부터 다시 돌리면 함께 다시 도는 단계(차례대로)
    "yoji": ["yoji", "scope", "past", "kb", "roots", "arts", "lines", "draft"],
    "scope": ["scope", "past", "kb", "roots", "arts", "lines", "draft"],
    "past": ["past"],
    "kb": ["kb"],
    "roots": ["roots", "arts", "lines", "draft"],
    "arts": ["arts", "lines", "draft"],
    "lines": ["lines", "draft"],
    "draft": ["draft"],
}
KST = timezone(timedelta(hours=9))
RUNS = None  # 결과 폴더를 안 주면(None) handoff/.env의 LAWFLOW_DB(지금 DB)·LAWFLOW_BACKUP(처음 상태)에 읽고 씀


def _now() -> str:
    """지금 한국 시각 'YYYY-MM-DD HH:MM:SS KST'(steps 표 done 칸·수정본 at)."""
    return datetime.now(KST).strftime("%Y-%m-%d %H:%M:%S KST")


def _db(out: str | Path | None) -> Path:
    """DB 표 폴더: out을 주면 <out>/db, 안 주면 .env LAWFLOW_DB."""
    return Path(os.environ["LAWFLOW_DB"]) if out is None else Path(out) / "db"


def _backup(out: str | Path | None) -> Path:
    """처음 상태 DB 폴더: out을 주면 <out>/backup/db, 안 주면 .env LAWFLOW_BACKUP."""
    return Path(os.environ["LAWFLOW_BACKUP"]) if out is None else Path(out) / "backup" / "db"


def _step(out: str | Path, cid: str, stage: str) -> dict:
    """steps 표에서 이 민원·단계 행(없으면 앞 단계부터 돌리라고 멈춤)."""
    r = next((x for x in db.rows(_db(out), "steps", cid) if x["stage"] == stage), None)
    if r is None or not r.get("done"): raise FileNotFoundError(f"{cid}: DB에 {stage} 단계 결과 없음 — 앞 단계부터 돌릴 것")  # status만 든 행(돌다 실패) = 결과 없음
    return r


def _cur(out: str | Path, table: str, cid: str) -> list[dict]:
    """한 표에서 이 민원의 지금 값 행(12-13: 수정본 있으면 그것, 없으면 원본. 빠진 행 뺌, 더한 행 넣음), 표에 적힌 차례 그대로.
    행 = 키 칸(y·id) + v(지금 값)."""
    return [{"y": x.get("y"), "id": x.get("id"), "v": v} for x in db.rows(_db(out), table, cid) if (v := db.value(x)) is not None]


def load_doc(out: str | Path, cid: str) -> dict:
    """민원 원본(complaints 표) → run_one 입력 doc {id, title, body, received_at, …}."""
    rs = db.rows(_db(out), "complaints", cid)
    if not rs: raise FileNotFoundError(f"{cid}: DB complaints 표에 없음 — 요지부터 돌릴 것")
    return {"id": cid} | {k: v for k, v in rs[0].items() if k != "cid"}


def load_yoji(out: str | Path, cid: str) -> dict:
    """요지 단계 지금 값(수정본 있으면 그것)을 표에서 되살림: {items:[{y, summary, kinds, quotes}], raw}. raw = 모델 원래 출력(업무 판정 입력)."""
    st = _step(out, cid, "yoji")
    Q = _cur(out, "quotes", cid)
    qn = lambda q: int(m.group(1)) if (m := re.search(r"-(\d+)$", str(q.get("id")))) else 10 ** 6
    items = [{"y": y["y"], "summary": y["v"].get("summary") or "", "kinds": y["v"].get("kinds") or [],
              "quotes": [q["v"] for q in sorted((q for q in Q if q["y"] == y["y"]), key=qn)]}
             for y in sorted(_cur(out, "yoji", cid), key=lambda r: r["y"])]
    return {"items": items, "raw": st.get("raw")}


def load_route(out: str | Path, cid: str) -> dict:
    """업무 판정 지금 값(scope 표, 수정본 있으면 그것) → {route, level, work}."""
    _step(out, cid, "scope")
    rs = _cur(out, "scope", cid)
    if not rs: raise ValueError(f"{cid}: 업무 판정에 갈래(route)가 없음")
    return rs[0]["v"]


def load_roots(out: str | Path, cid: str, n: int) -> dict:
    """뿌리 단계 결과의 yoji: {"j": {roots:[…]}}(조 고르기 입력). 요지 1..n 모두 채움(없으면 빈 목록)."""
    _step(out, cid, "roots")
    rs = _cur(out, "roots", cid)
    return {str(j): {"roots": [r["v"]["root"] for r in rs if r["y"] == j]} for j in range(1, n + 1)}


def load_arts(out: str | Path, cid: str, rows: list[dict]) -> dict:
    """조 단계 결과의 yoji(줄 고르기 입력): {"j": {summary, arts, defs, per_root}}.
    arts 표: kind '조' 행 = 원래 arts(정의 조 포함, 그 차례), kind '정의' 행 = defs. per_root는 steps 표 extra(12-12부터 저장)."""
    st = _step(out, cid, "arts")
    pr = (st.get("extra") or {}).get("per_root")
    if pr is None: raise ValueError(f"{cid}: DB arts 단계에 per_root가 없음(12-12 전 저장분) — 조부터 다시 돌릴 것")
    rs = _cur(out, "arts", cid)  # 담당자가 더한 조는 kind가 없으면 '조'
    return {str(j): {"summary": rows[j - 1]["summary"],
                     "arts": [r["v"]["art"] for r in rs if r["y"] == j and r["v"].get("kind", "조") == "조"],
                     "defs": [r["v"]["art"] for r in rs if r["y"] == j and r["v"].get("kind") == "정의"],
                     "per_root": pr.get(str(j)) or {}} for j in range(1, len(rows) + 1)}


def load_materials(out: str | Path, cid: str, j: int) -> list[dict]:
    """초안 재료(law_lines.materials와 같은 꼴·차례): lines 표의 요지 j 줄(지금 값)을 ord 차례로 [{id, law, art, line, label}].
    id = 줄 아이디(법 자리) → 초안 drafts 행 '줄' 칸에 [j-n] ↔ id로 남음. 더한 줄(ord 없음)은 뒤에."""
    _step(out, cid, "lines")
    return [{"id": r["id"], "law": r["v"]["law"], "art": r["v"]["art"], "line": r["v"]["line"], "label": r["v"].get("label")}
            for r in sorted((r for r in _cur(out, "lines", cid) if r["y"] == j), key=lambda r: r["v"].get("ord") or 10 ** 6)]


def load_annex_notes(out: str | Path, cid: str, j: int, mats: list[dict]) -> list[str]:
    """요지 j에서 별표를 보고도 고른 항목이 0인 별표마다 초안 입력에 넣을 한 줄(12-13 사용자 1).
    재료 = steps lines 행 extra.annex(12-13부터 저장, 그 전 행이면 []). 그 별표 줄이 이미 재료에 있으면(담당자가 더함 등) 뺌.
    반환: ['「법령」 별표 N 확인함: 이 요지에 해당하는 항목 없음(까닭: …)', …]."""
    ann = ((_step(out, cid, "lines").get("extra") or {}).get("annex") or {}).get(str(j)) or {}
    have = {(x["law"], x["art"]) for x in mats}
    notes, seen = [], set()
    for s in ("main", "ref"):
        for a in ann.get(s) or []:
            k = (a.get("law"), f"별표 {a.get('annex')}")
            if a.get("n") or k in have or k in seen: continue
            seen.add(k); why = (a.get("none_why") or "").strip()
            notes.append(f"「{k[0]}」 {k[1]} 확인함: 이 요지에 해당하는 항목 없음" + (f"(까닭: {why})" if why else ""))
    return notes


def stage_yoji(doc: dict) -> dict:
    """요지 단계 한 번: 입력 만들기 → 모델 → 읽기 → 인용이 원문에 있는지 표시(verify.mark).
    doc = 민원 원본. 반환: {items, problems, truncated, raw, log}."""
    c = cfg()["yoji"]; sysp, h = prompt(c["prompt"])
    user, trunc = extract.build_input(doc["title"], doc["body"])
    raw, secs, cost = ask(sysp, user, c["model"])
    items, probs = extract.parse(raw)
    verify.mark(items, {"title": doc["title"], "body": doc["body"]})
    return {"items": items, "problems": probs, "truncated": trunc, "raw": raw,
            "log": {"model": c["model"], "prompt": f"{c['prompt']}:{h}", "cost": cost, "secs": secs}}


def rows_of(yoji: dict) -> list[dict]:
    """요지 단계 결과 → 법령 단계 입력 줄(summary·quotes·kinds)."""
    return [{"i": i, "summary": it["summary"], "quotes": it["quotes"], "kinds": it["kinds"]} for i, it in enumerate(yoji["items"])]


ORDER = ["yoji", "scope", "past", "kb", "roots", "arts", "lines", "draft"]  # 단계 차례(stages로 고른 것만 이 차례로 돎)


def final_rows(out: str | Path, cid: str, yoji: dict) -> list[dict]:
    """다음 단계 입력 줄: load_yoji가 이미 지금 값(수정본 있으면 그것, 빠진 요지·인용 뺌, 더한 것 넣음)이라 그 차례대로.
    (요지를 빼면 뒤 요지가 한 칸씩 당겨 j번이 됨 — 12-12와 같음)"""
    return rows_of(yoji)


def final_route(out: str | Path, cid: str, scope_r: dict) -> str:
    """업무 판정 갈래(축평원 답변·업무 외): load_route가 이미 지금 값(수정본 있으면 그것)."""
    return scope_r["route"]


def run_one(doc: dict, out: str | Path = RUNS, start: str = "yoji", stages: list[str] | None = None, backup: bool = False, repeat_check: bool = False) -> dict:
    """한 민원을 start 단계부터 끝까지, 또는 stages(고른 단계만, ORDER 차례로). 결과 meta(이번에 돈 단계·비용)를 돌려준다.
    stages를 주면 고르지 않은 단계는 다시 돌지 않고 DB 표의 지금 값을 그대로 쓴다(12-12 사용자 1: 모델 돌리기 창에서 체크한 것만).
    읽기·쓰기 모두 <out>/db 표. backup=True면 같은 결과를 <out>/backup/db 에도 씀(처음 상태로 넣음).
    repeat_check=True면 원문을 넣은 뒤 반복 의심을 보고(repeat 표), 반복 의심이면 돌지 않고 meta {"held": 비슷한 민원들}로 돌아감."""
    # 돌릴 단계 정하기와 입력 확인
    plan = [x for x in ORDER if x in set(stages)] if stages else AFTER[start]
    if not plan: raise ValueError("돌릴 단계가 없음")
    start = plan[0]
    for k in ("id", "title", "body", "received_at"):
        if not doc.get(k): raise ValueError(f"{doc.get('id')}: 입력 칸 {k} 없음")
    # 쓸 곳(<out>/db, --backup이면 <out>/backup/db도)과 쓰기·상태 표시 도우미
    cid, dbs = doc["id"], [_db(out)] + ([_backup(out)] if backup else [])
    put = lambda st, r, note=None: [db.save(p, cid, st, r, note, fresh=backup) for p in dbs]  # --backup = 처음 상태(원본 init)로 넣음, 아니면 결과 표에 덮어씀
    meta = {"id": cid, "stages": {}}
    mark = lambda sts, status, only=(): [db.set_status(p, cid, sts, status, only) for p in dbs]  # steps status(12-13: 화면이 도는 단계 창을 덮음)
    # 요지부터면 민원 원본을 새로 넣고, 아니면 표에 있는 원본을 씀. 돌릴 단계를 모두 '기다림'으로 둔 뒤 차례로 돎
    if start == "yoji": put("input", doc)
    else: doc = load_doc(out, cid)
    if repeat_check and start == "yoji":  # 화면 새 민원 접수: 반복 의심이면 AI 단계 전에 멈춤(원문은 위에서 넣음)
        rr = repeat.check(_db(out), doc, _now())
        if rr["held"]: return meta | {"held": rr["hits"], "cost": 0.0}
    elif start == "yoji": repeat.mark_abuse(_db(out), doc, _now())  # 12-17: 일괄 실행에서도 악성 의심(낱말, 모델 없음)은 표시
    mark(plan, "wait")
    try:
        _run_plan(out, cid, doc, plan, put, mark, meta)
    except BaseException:
        mark(plan, "fail", ("wait", "run")); raise  # 못 마친 단계 = 실패(결과 칸은 그 전 값 그대로)
    meta["cost"] = round(sum(s.get("cost") or 0.0 for s in meta["stages"].values()), 4)
    return meta


def law_date(doc: dict) -> str | None:
    """이 민원 법령의 기준일 'YYYY-MM-DD'(12-14 사용자 1: 그 시기에 시행 중이던 법령으로 답함).
    config data.law_date: '접수일'(기본, 민원 received_at) · '오늘'(KST) · '현행'(None = 현행판 그대로, 12-14 전 동작)."""
    how = cfg()["data"].get("law_date", "접수일")
    if how == "현행": return None
    if how == "오늘": return _now()[:10]
    return (doc.get("received_at") or _now())[:10]


def later_changes(out: str | Path, cid: str, d: str | None) -> list[str]:
    """고른 조(arts 표) 가운데 기준일 d 뒤에 시행되는(된) 판에서 글이 바뀌는 조 → 점검 글('법령 개정 알림: …').
    담당자가 답을 보내기 전에 바뀐 조문을 확인하게 함(법령이 개정돼도 고른 조 글이 같으면 알리지 않음). 판 목록은 law_refresh.py가 채움."""
    if not d: return []
    N, seen, out_ = lawdata.tree()["nodes"], set(), []
    for r in _cur(out, "arts", cid):
        n = N.get(r.get("art") or r.get("id")) or {}
        if n.get("kind") != "art" or (n["law"], n["no"]) in seen: continue
        seen.add((n["law"], n["no"]))
        with lawdata.at_date(d): base = (lawdata.article(n["law"], n["no"]) or {}).get("text")
        hits = []
        for v in lawdata._vers().get(lawdata.NORM(n["law"]), []):
            if v["시행일"] <= d: continue
            with lawdata.at_date(v["시행일"]): t = (lawdata.article(n["law"], n["no"]) or {}).get("text")
            if t != base: hits.append(v["시행일"] + (" 시행 예정" if v.get("예정") else " 시행")); base = t
        if hits:
            out_.append(f"법령 개정 알림: 「{n['law']}」 {lawdata.art_no(n['no'])}({n.get('title') or ''}) — 기준일({d}) 뒤 {', '.join(hits)}에 글이 바뀜. 보내는 날 시행 중인 조문으로 확인 필요")
    return out_


STAGE_MARK = "@@단계끝"   # 단계를 마쳤다는 출력 줄 머리(api/runner.py가 읽음)


def _run_plan(out, cid, doc, plan, put, mark, meta) -> None:
    """plan 단계를 차례대로 돌려 put으로 씀(쓰면 status = done). 단계마다 시작할 때 status = run.
    법령을 읽는 단계(roots·arts·lines·draft)는 기준일(law_date)에 시행 중이던 판으로 읽고, 기준일을 log '법령 기준일'에 남김."""
    d = law_date(doc)
    with lawdata.at_date(d):
        _run_stages(out, cid, doc, plan, put, mark, meta, d)


def _run_stages(out, cid, doc, plan, put, mark, meta, d) -> None:
    """_run_plan의 몸통(기준일 안에서 돎)."""
    for st in plan:
        mark([st], "run")
        llm.take_served()  # 앞 단계에서 남은 것 비움
        if st == "yoji":
            r = stage_yoji(doc)
        elif st == "scope":
            r = scope.judge(doc, load_yoji(out, cid)["raw"])
        else:
            # 뒤 단계: 요지·업무 판정의 지금 값을 읽어, 업무 외·요지 없음이면 모델 없이 건너뜀
            rows, route = final_rows(out, cid, load_yoji(out, cid)), final_route(out, cid, load_route(out, cid))
            if route == "업무 외":  # 법령·과거 찾기를 건너뛰고 정형 안내(모델 안 부름), 담당자 확인
                r = {"skipped": "업무 외", "log": {"cost": 0.0}}
                if st == "draft": r["letter"] = scope.letter(doc["title"])
            elif not rows:  # 요지 없음: 법령·초안을 돌리지 않고 담당자에게
                r = {"empty": "요지 없음", "log": {"cost": 0.0}}
            elif st == "past":
                r = past.search(doc, [x["summary"] for x in rows])
            elif st == "kb":  # 12-14 사용자 1: 참고 자료(공개 자료) 요지마다 최대 k개(로컬 후보 → Opus 고르기)
                r = kbsearch.search(doc, [x["summary"] for x in rows])
            elif st == "roots":
                r = law_search.pick_roots(rows)
            elif st == "arts":
                r = law_search.pick_arts(rows, load_roots(out, cid, len(rows)))
            elif st == "lines":
                r = law_lines.pick_lines(load_arts(out, cid, rows))
            elif st == "draft":
                mats = [load_materials(out, cid, j) for j in range(1, len(rows) + 1)]
                r = draft.write(doc, rows, mats, [load_annex_notes(out, cid, j, mats[j - 1]) for j in range(1, len(rows) + 1)])
        if st in ("roots", "arts", "lines", "draft"): r.setdefault("log", {})["법령 기준일"] = d or "현행"
        if st == "draft" and isinstance(r.get("check"), list): r["check"] = r["check"] + later_changes(out, cid, d)
        r.setdefault("log", {})["served"] = llm.take_served()  # 12-21: 실제로 답한 모델 {이름: 횟수} → steps extra.served
        # 마친 시각을 붙여 표에 씀(다음 단계는 표에서 다시 읽음)
        meta["stages"][st] = (r.get("log") or {}) | {"done": _now()}
        put(st, r, meta["stages"][st])
        print(f"{STAGE_MARK} {cid} {st}", flush=True)  # 표에 다 쓴 뒤 한 줄: API 서버(api/runner.py)가 읽는 즉시 이 단계 결과를 화면에 보냄


def main() -> None:
    """명령줄 실행(모듈 설명의 사용법). 민원 jsonl에서 고른 민원을 스레드 workers개로 run_one 하고 건수·비용을 찍는다."""
    ap = argparse.ArgumentParser(description="lawflow: 법 기반 초안 파이프라인")
    ap.add_argument("--input", required=True, help="민원 jsonl(줄마다 id·title·body·received_at)")
    ap.add_argument("--out", default=None, help="결과 폴더(<out>/db). 안 주면 .env LAWFLOW_DB·LAWFLOW_BACKUP")
    ap.add_argument("--ids", default="")
    ap.add_argument("--from", dest="start", default="yoji", choices=list(AFTER))
    ap.add_argument("--stages", default="", help="고른 단계만 차례대로(쉼표, 예 roots,arts,draft). 주면 --from은 안 씀")
    ap.add_argument("--workers", type=int, default=4)
    ap.add_argument("--backup", action="store_true", help="결과를 <out>/backup/db 에도 씀(화면 '가상 상태 처음으로'의 처음 상태). 안 주면 <out>/db 에만")
    ap.add_argument("--repeat-check", action="store_true", help="요지부터 돌 때 반복 의심이면 AI 단계 전에 멈춤(화면 새 민원 접수)")
    a = ap.parse_args()
    # 돌릴 민원 고르기(--ids 없으면 전부)
    want = set(a.ids.split(",")) - {""}
    docs = [r for r in map(json.loads, open(a.input, encoding="utf-8")) if not want or r["id"] in want]
    t0 = time.time()
    def go(doc):
        """민원 하나를 돌림. 실패하면 멈추지 않고 {id, error}를 돌려줌."""
        try: return run_one(doc, a.out, a.start, [x for x in a.stages.split(",") if x] or None, a.backup, a.repeat_check)
        except Exception as e:  # noqa: BLE001 — 한 건 실패로 전체를 멈추지 않고 기록
            print(f"  {doc['id']} 실패: {e!r}", flush=True); return {"id": doc["id"], "error": repr(e)}
    with ThreadPoolExecutor(a.workers) as ex: res = list(ex.map(go, docs))
    ok = [r for r in res if "error" not in r]
    held = [r["id"] for r in ok if r.get("held")]
    print(f"민원 {len(res)}, 끝 {len(ok)}, 실패 {len(res) - len(ok)}, 비용 ${sum(r['cost'] for r in ok):.3f}, {time.time() - t0:.0f}초" + (f", 반복 의심으로 멈춤 {len(held)}({','.join(held)})" if held else ""))


if __name__ == "__main__":
    main()
