"""법령 판 새로 받기(12-14 사용자 1: 초안은 그 민원 시기에 맞는 법령으로, 시행 예정 개정도 미리 받아 둠).

  python -m lawflow.law_refresh            # 받을 것만 셈(쓰지 않음)
  python -m lawflow.law_refresh --write    # 받아서 씀

하는 일:
- laws_dir/hist/_index.json의 법령·행정규칙마다 법제처 Open API(lawSearch eflaw / admrul)로 판 목록을 다시 받는다.
  옛 도구(results/kb_clean_1110/law_hist.py)와 달리 시행일이 오늘 뒤인 판(시행 예정)도 넣는다.
- 본문이 없는 판(종료일이 2023-01-01 뒤이거나 시행 예정)은 lawService로 받아 api/<이름>/<시행일>.json·.txt에 쓴다.
- versions/<이름>/<시행일>.json(조문)과 versions/_index.json(판 구간)에 판을 더한다. 있던 판은 다시 쓰지 않는다.
- 오늘 시행 중인 판이 현행판(<laws_dir>/<이름>.json)보다 새로우면 현행판을 그 판으로 바꾸고, 이어서 (12-14 사용자 1: 법령 갱신마다
  사람이 목차를 따로 만들면 유지보수가 안 됨 → 이 명령 하나로 끝)
  ① 바뀐 법령 계열의 위임조문 3단비교(thd/)를 다시 받고 ② 법령 나무(tree/tree.json)를 rag.law_tree build로 다시 만들며(모델 없음, 두 번 만들어 같은지 확인)
  ③ 새로 생긴 조·글이 바뀐 조를 적고, --summarize면 그 조만 목차 요약(config arts.summary, pipeline/law_summary.py, Sonnet)을 다시 만든다.
  뿌리 라벨(config roots.labels)은 새 뿌리가 생길 때만 알린다(뿌리 29개, 바뀌는 일이 드묾).
쓰기 전 hist/_index.json·versions/_index.json·tree.json·바뀌는 현행판·요약 파일은 같은 폴더에 .before_<날짜>로 둔다.
질의에는 법령 이름과 판 번호만 들어간다(민원 내용 없음). 키는 handoff/.env의 LAW_OC."""
from __future__ import annotations

import argparse
import json
import re
import shutil
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

from .common import cfg, path

SITE = "https://www.law.go.kr"
SINCE = "20230101"  # 민원 접수가 2023-01-05부터라 그 앞에 끝난 판은 본문을 받지 않음(옛 도구와 같음)
UA = {"User-Agent": "Mozilla/5.0 (capstone research)"}
_list = lambda x: [] if x is None else x if isinstance(x, list) else [x]
_n = lambda s: re.sub(r"[\s·ㆍ]", "", s or "")
NORM = lambda s: re.sub(r"\s", "", s or "")
iso = lambda d: f"{d[:4]}-{d[4:6]}-{d[6:8]}" if d and len(d) == 8 else ""
CALLS = 0


def _oc() -> str:
    """법제처 OC(키). 환경 변수 LAW_OC(handoff/.env)."""
    import os
    return os.environ.get("LAW_OC", "")  # handoff/.env LAW_OC


def call(kind: str, target: str, **p) -> dict:
    """법제처 DRF 호출 하나(0.5초 쉼). kind = lawSearch|lawService. 거부 답이면 멈춤."""
    global CALLS
    q = urllib.parse.urlencode({"OC": _oc(), "target": target, "type": "JSON", **p})
    time.sleep(0.5); CALLS += 1
    with urllib.request.urlopen(urllib.request.Request(f"{SITE}/DRF/{kind}.do?{q}", headers=UA), timeout=90) as r:
        d = json.loads(r.read().decode("utf-8"))
    if "result" in d and "msg" in d: sys.exit(f"법제처 API 거부: {d['result']} {d['msg']}")
    return d


def versions(stem: str, kind: str) -> list[dict]:
    """이름이 정확히 같은 모든 판(시행 예정 포함), 시행일 차례. 판 = {시행일, key, target, 이름, 발령번호, 공포일, 종료일, 예정}.
    같은 시행일에 판이 둘이면 일련번호가 큰 것. 판 i의 시행 구간 = [시행일_i, 시행일_{i+1})."""
    rule = kind == "행정규칙"
    target, box, item, name_k, key_k = (("admrul", "AdmRulSearch", "admrul", "행정규칙명", "행정규칙일련번호") if rule
                                         else ("eflaw", "LawSearch", "law", "법령명한글", "법령일련번호"))
    got, page = {}, 1
    q = re.sub(r"(법률|법)(시행령|시행규칙)$", r"\1 \2", stem)
    while True:
        d = call("lawSearch", target, query=q, display=100, page=page, **({"nw": "2"} if rule else {"nw": "1,2,3"}))[box]
        hits = _list(d.get(item))
        for h in hits:
            if _n(h[name_k]) == _n(stem):
                ef = h["시행일자"]
                if ef not in got or int(h[key_k]) > int(got[ef][key_k]): got[ef] = h
        if page * 100 >= int(d.get("totalCnt") or 0) or not hits: break
        page += 1
    today = time.strftime("%Y%m%d", time.gmtime(time.time() + 9 * 3600))
    vs = [{"시행일": ef, "key": ({"ID": h[key_k]} if rule else {"MST": h[key_k], "efYd": ef}), "target": target,
           "이름": h[name_k], "발령번호": h.get("발령번호") or h.get("공포번호") or "", "공포일": h.get("발령일자") or h.get("공포일자") or "",
           "예정": ef > today} for ef, h in sorted(got.items())]
    for i, v in enumerate(vs): v["종료일"] = vs[i + 1]["시행일"] if i + 1 < len(vs) else ""
    return vs


def _flat(x): return [y for z in _list(x) for y in (_flat(z) if isinstance(z, list) else [z])]
def _date(s): return f"{int(s[:4])}. {int(s[4:6])}. {int(s[6:8])}." if s and len(s) == 8 else s


def law_text(d: dict) -> str:
    """법령 원자료 → 화면 글(.txt). results/kb_clean_1110/law_hist.law_text 그대로."""
    info = d["기본정보"]
    kind = info["법종구분"]["content"] if isinstance(info.get("법종구분"), dict) else info.get("법종구분", "")
    out = ["법령", f"- {info['법령명_한글']}", "", f"[시행 {_date(info['시행일자'])}] [{kind} 제{info['공포번호']}호, {_date(info['공포일자'])}, {info['제개정구분']}]", ""]
    for u in _list(d.get("조문", {}).get("조문단위")):
        out.append(" " + u["조문내용"].strip())
        for h in _list(u.get("항")):
            if h.get("항내용"): out.append(h["항내용"].strip())
            for ho in _list(h.get("호")):
                out.append(ho["호내용"].strip())
                for m in _list(ho.get("목")): out += [x.strip() for x in _flat(m.get("목내용"))]
    out.append("부칙")
    for b in _list(d.get("부칙", {}).get("부칙단위")): out += [x.strip() for x in _flat(b.get("부칙내용"))]
    return "\n".join(out) + "\n"


def rule_text(d: dict) -> str:
    """행정규칙 원자료 → 화면 글(.txt). law_hist.rule_text 그대로."""
    info = d["행정규칙기본정보"]
    out = ["행정규칙", f"- {info['행정규칙명']}", "", f"[시행 {_date(info['시행일자'])}] [{info['소관부처명']}{info['행정규칙종류']} 제{info['발령번호']}호, "
           f"{_date(info['발령일자'])}, {info['제개정구분명']}]", ""]
    for line in _flat(d.get("조문내용")):
        line = re.sub(r"(?<=[다.])(?=\d{1,2}\.\s?\S)", "\n", line.strip())
        out.append((" " if re.match(r"제\d+(조|장|절)", line) else "") + line)
    out.append("부칙")
    out += [x.strip() for x in _flat(d.get("부칙", {}).get("부칙내용"))]
    return "\n".join(out) + "\n"


def law_articles(d: dict):
    """법령 원자료 → (이름, 조 목록 {no, title, text, 시행일}). results/kb_clean_1110/laws_corpus.law_articles 그대로."""
    arts = []
    for a in _list(d.get("조문", {}).get("조문단위")):
        if a.get("조문여부") != "조문": continue
        txt = [a.get("조문내용") or ""]
        for h in _list(a.get("항")):
            txt.append(h.get("항내용") or "")
            for ho in _list(h.get("호")):
                txt.append(ho.get("호내용") or "")
                for mo in _list(ho.get("목")): txt += _flat(mo.get("목내용"))
        no = a["조문번호"] + ("의" + a["조문가지번호"] if a.get("조문가지번호") else "")
        arts.append({"no": no, "title": a.get("조문제목") or "", "text": "\n".join(t.strip() for t in txt if t and t.strip()), "시행일": iso(a.get("조문시행일자") or "")})
    return d["기본정보"]["법령명_한글"], arts


ART = re.compile(r"^제(\d+)조(?:의(\d+))?\s*\(([^)]{1,60})\)")


def rule_articles(d: dict):
    """행정규칙 원자료 → (이름, 조 목록). laws_corpus.rule_articles 그대로."""
    arts, cur = [], None
    for line in _flat(d.get("조문내용")):
        line = line.strip(); m = ART.match(line)
        if m:
            cur = {"no": m.group(1) + (f"의{m.group(2)}" if m.group(2) else ""), "title": m.group(3), "text": line, "시행일": ""}; arts.append(cur)
        elif re.match(r"제\d+(장|절)\s", line): cur = None
        elif cur and line: cur["text"] += "\n" + line
    return d["행정규칙기본정보"]["행정규칙명"], arts


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--write", action="store_true", help="받아서 씀(없으면 셈만)")
    ap.add_argument("--only", nargs="*", help="이 법령 이름들만(빈칸 뺀 꼴)")
    ap.add_argument("--summarize", action="store_true", help="새 조·글 바뀐 조의 목차 요약을 다시 만듦(모델 비용 듦, 조 8개당 Sonnet 한 번)")
    a = ap.parse_args()
    root = Path(cfg()["data"]["laws_dir"]); api, ver = root / "api", root / "versions"
    hist_p, vidx_p = root / "hist" / "_index.json", ver / "_index.json"
    hist, vidx = json.loads(hist_p.read_text(encoding="utf-8")), json.loads(vidx_p.read_text(encoding="utf-8"))
    if a.write:
        tag = time.strftime("%m%d", time.gmtime(time.time() + 9 * 3600))
        for p in (hist_p, vidx_p): _bak(p, tag)
    new_bodies, new_vers, stale = 0, 0, []
    for stem, info in hist.items():
        if a.only and stem not in a.only: continue
        vs = versions(stem, info["kind"])
        if not vs: print(stem, "판 없음(그대로 둠)", flush=True); continue
        old = {v["시행일"] for v in info["판"]}
        for v in vs: v["본문"] = (not v["종료일"]) or v["종료일"] > SINCE
        # 받을 본문: 본문 대상인데 api 원자료가 없는 판
        need = [v for v in vs if v["본문"] and not (api / stem / f"{v['시행일']}.json").exists()]
        added = [v["시행일"] + ("(예정)" if v["예정"] else "") for v in vs if v["시행일"] not in old]
        if need or added: print(stem, "새 판", added, "받을 본문", [v["시행일"] for v in need], flush=True)
        if not a.write: new_bodies += len(need); continue
        (api / stem).mkdir(parents=True, exist_ok=True)
        for v in need:
            d = call("lawService", v["target"], **v["key"])
            body = d["법령"] if v["target"] == "eflaw" else d["AdmRulService"]
            (api / stem / f"{v['시행일']}.json").write_text(json.dumps(body, ensure_ascii=False), encoding="utf-8")
            (api / stem / f"{v['시행일']}.txt").write_text((law_text if v["target"] == "eflaw" else rule_text)(body), encoding="utf-8")
            new_bodies += 1
        # 판 구간 다시 매김(versions/_index): 본문 있는 판마다, 조문 파일이 없으면 만들어 씀
        out, name = [], None
        for v in vs:
            if not v["본문"]: continue
            body = json.loads((api / stem / f"{v['시행일']}.json").read_text(encoding="utf-8"))
            name, arts = (law_articles if info["kind"] == "법령" else rule_articles)(body)
            if not arts: continue
            f = ver / NORM(name) / f"{v['시행일']}.json"
            if not f.exists():
                f.parent.mkdir(parents=True, exist_ok=True)
                f.write_text(json.dumps({"name": name, "시행일자": v["시행일"], "종료일자": v["종료일"], "발령번호": v.get("발령번호", ""),
                                         "kind": info["kind"], "예정": v["예정"], "articles": arts}, ensure_ascii=False, indent=1), encoding="utf-8")
                new_vers += 1
            out.append({"시행일": iso(v["시행일"]), "종료일": iso(v["종료일"]), "file": f"{NORM(name)}/{v['시행일']}.json", "예정": v["예정"]})
        if out: vidx[NORM(name)] = out
        info["판"] = vs
        # 현행판이 낡았나: 오늘 시행 중인 판(예정 아닌 마지막)과 <이름>.json 시행일자 비교
        cur_p = root / f"{name}.json"
        live = [v["시행일"] for v in vs if not v["예정"]]
        if cur_p.exists() and live and json.loads(cur_p.read_text(encoding="utf-8")).get("시행일자") != live[-1]:
            stale.append((name, json.loads(cur_p.read_text(encoding="utf-8")).get("시행일자"), live[-1]))
    if a.write:
        hist_p.write_text(json.dumps(hist, ensure_ascii=False, indent=1), encoding="utf-8")
        vidx_p.write_text(json.dumps(vidx, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"API 호출 {CALLS}, 본문 {'받음' if a.write else '받을 것'} {new_bodies}, 새 조문 판 {new_vers}")
    for s in stale: print("현행판 낡음:", *s)
    if a.write and stale: rebuild(root, vidx, [s[0] for s in stale], tag, a.summarize)


def _bak(p: Path, tag: str) -> None:
    """p를 같은 폴더 <이름>.before_<tag>로 복사(이미 있으면 그대로 — 그날 첫 앞판을 지킴)."""
    b = p.with_name(f"{p.name}.before_{tag}")
    if p.exists() and not b.exists(): shutil.copy2(p, b)


def rebuild(root: Path, vidx: dict, names: list[str], tag: str, summarize: bool) -> None:
    """현행판 바꾸기 → 3단비교 다시 받기 → 나무 다시 만들기 → 바뀐 조 요약. names = 현행판이 낡은 법령 이름(띄어 쓴 꼴)."""
    import subprocess
    pipe = Path(__file__).resolve().parents[1]
    old_text = {}
    # 1) 현행판: versions의 '예정 아닌 마지막 판'으로 바꿈(꼴은 results/kb_clean_1110/laws_corpus.py 현행판과 같음)
    for name in names:
        cur_p = root / f"{name}.json"; old = json.loads(cur_p.read_text(encoding="utf-8"))
        old_text.update({(NORM(name), a["no"]): a["text"] for a in old["articles"]})
        vs = vidx[NORM(name)]; live = [v for v in vs if not v.get("예정")][-1]
        rec = json.loads((root / "versions" / live["file"]).read_text(encoding="utf-8"))
        _bak(cur_p, tag)
        cur_p.write_text(json.dumps({"name": rec["name"], "시행일자": rec["시행일자"], "현행": "현행(시행일 기준, eflaw)", "kind": rec["kind"],
                                     "articles": [{k: x[k] for k in ("no", "title", "text")} for x in rec["articles"]],
                                     "판": [{k: v[k] for k in ("시행일", "종료일", "file")} for v in vs if not v.get("예정")]}, ensure_ascii=False, indent=1), encoding="utf-8")
        print("현행판 바꿈:", name, old.get("시행일자"), "→", rec["시행일자"])
    # 2) 3단비교: 바뀐 법령이 든 계열의 뿌리마다 다시 받음(법률 계열·하위 법령 있는 계열만 — law_tree._fetch와 같은 기준)
    sys.path.insert(0, str(pipe))
    from rag import law_tree as T
    fam = T.families(); roots_ = sorted({r for r, mem in fam.items() for m in mem if m in {NORM(n) for n in names}})
    for r in roots_:
        if len(fam[r]) < 2 and T._kind(r) != "법률": continue
        lid = (T._api_doc(r) or {}).get("기본정보", {}).get("법령ID")
        if not lid: print("  3단비교: 법령ID 없음", r); continue
        d = call("lawService", "thdCmp", ID=lid, knd=2)
        _bak(T.THD / f"{r}.json", tag); (T.THD / f"{r}.json").write_text(json.dumps(d, ensure_ascii=False, indent=1), encoding="utf-8")
        print("  3단비교 다시 받음:", r)
    # 3) 나무: rag.law_tree build(새 프로세스 — 바뀐 현행판을 처음부터 읽음)
    tree_p = root / "tree" / "tree.json"; old_tree = json.loads(tree_p.read_text(encoding="utf-8")); _bak(tree_p, tag)
    p = subprocess.run([sys.executable, "-m", "rag.law_tree", "build"], cwd=pipe, capture_output=True, text=True)
    if p.returncode: sys.exit("나무 만들기 실패:\n" + p.stderr[-2000:])
    new_tree = json.loads(tree_p.read_text(encoding="utf-8"))
    print("  나무 다시 만듦, 결정성:", new_tree["stats"]["check"].get("결정성"))
    on, nn = old_tree["nodes"], new_tree["nodes"]
    gone, born = sorted(set(on) - set(nn)), sorted(set(nn) - set(on))
    print(f"  마디 {len(on)} → {len(nn)}, 없어진 {len(gone)} {gone[:8]}, 새로 {len(born)} {born[:8]}")
    new_roots = [r for r in new_tree["roots"] if r not in old_tree["roots"]]
    if new_roots: print("  새 뿌리(뿌리 라벨 config roots.labels에 넣을 일):", new_roots)
    # 4) 요약 다시 만들 조: 새 조 + 글 바뀐 조(바뀐 법령 안에서)
    cur = {NORM(n): {a["no"]: a["text"] for a in json.loads((root / f"{n}.json").read_text(encoding="utf-8"))["articles"]} for n in names}
    redo = [i for i, n in nn.items() if n["kind"] == "art" and NORM(n["law"]) in cur
            and (i not in on or old_text.get((NORM(n["law"]), n["no"])) != cur[NORM(n["law"])].get(n["no"]))]
    print(f"  요약 다시 만들 조 {len(redo)}:", redo[:12])
    if not redo: return
    summ_p = path(cfg()["arts"]["summary"])  # .env LAWFLOW_DATA 기준
    if not summarize: print("  (요약은 --summarize로 다시 만듦. 지금은 옛 요약 또는 제목만 보임)"); return
    summ = json.loads(summ_p.read_text(encoding="utf-8")); _bak(summ_p, tag)
    tmp_ids, tmp_out = summ_p.with_name("_redo_ids.json"), summ_p.with_name("_redo_out.json")
    tmp_ids.write_text(json.dumps(redo, ensure_ascii=False), encoding="utf-8")
    tmp_out.write_text(json.dumps({k: v for k, v in summ.items() if k not in set(redo)}, ensure_ascii=False), encoding="utf-8")
    p = subprocess.run([sys.executable, "law_summary.py", str(tmp_ids), "--out", str(tmp_out)], cwd=pipe, capture_output=True, text=True)
    print("  " + (p.stdout.strip().splitlines() or [""])[-1])
    if p.returncode: sys.exit("요약 실패:\n" + p.stderr[-2000:])
    shutil.move(tmp_out, summ_p); tmp_ids.unlink()


if __name__ == "__main__":
    main()
