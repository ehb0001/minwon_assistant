"""반복 의심(12-13 사용자 1, 옛 pipeline/repeat.py를 DB 표로 옮김). 모델 없음, 민원인 신원 안 씀.
새 민원의 제목+본문 글자 3개 묶음(빈칸 뺌)을 같은 DB complaints 표에서 접수가 앞선 민원과 자카드로 견준다.
config repeat.th(0.5) 이상인 앞선 민원이 repeat.min_prior(2)건 이상이면 반복 의심 = run.py --repeat-check가 요지 전에 멈춘다(원문만 complaints 표에).
결과는 DB repeat 표 {cid, hits: [{cid, j}], held, at}. 화면이 제목 아래에 '반복 의심 민원'과 'AI 이어서 돌리기'(고객소통처)를 띄운다.
12-14 사용자 1: 시연용 규칙이다. 운영 때는 ① 같은 민원인(지금 데이터는 민원인이 가려져 못 봄) ② 글자 대신 요지 비교(임베딩 후보 → 재순위·Claude 확인)
③ 앞선 민원에 결과 통지 2회 이상 — 법 제23조·민원사무 처리지침 제17조 기준으로 바꾼다. 자세한 것은 README '--repeat-check'의 '운영 때 바꿀 것'."""
from __future__ import annotations

import json
import re
from pathlib import Path

from . import db
from .common import HERE, cfg

TABLE = "repeat"
_K = lambda s: re.sub(r"\s+", "", s or "")
_g = lambda s: frozenset(s[i:i + 3] for i in range(len(s) - 2))


def find(d: Path, doc: dict) -> list[dict]:
    """DB 폴더 d의 complaints 표에서 doc(id·title·body·received_at)보다 접수가 앞서고 비슷한 민원: [{cid, j(자카드, 소수 둘째 자리)}] 높은 순."""
    th = cfg()["repeat"]["th"]
    me, at = _g(_K(doc.get("title")) + _K(doc.get("body"))), (doc.get("received_at") or "9999")[:16]
    if not me: return []
    out = []
    for r in db._read(Path(d) / "complaints.jsonl"):
        # 앞선 민원 = 접수가 더 이르거나, 같은 시각이면 민원 번호가 앞선 것(같은 글이 같은 초에 두 번 들어온 경우, C152·C153)
        if r["cid"] == doc.get("id") or ((r.get("received_at") or "")[:16], r["cid"]) >= (at, doc.get("id") or ""): continue
        g = _g(_K(r.get("title")) + _K(r.get("body")))
        if g and (j := len(me & g) / len(me | g)) >= th: out.append({"cid": r["cid"], "j": round(j, 2)})
    return sorted(out, key=lambda x: -x["j"])


# ── 악성 의심(12-17 사용자 1): 데이터에 악성 라벨이 없어 단순하게 낱말 목록(prompts/abuse_words.json)에 든 말이 있으면 표시만. AI는 멈추지 않음 ──
WORDS = HERE / "prompts" / "abuse_words.json"


def abuse(doc: dict) -> list[dict]:
    """doc 제목+본문(빈칸 뺌)에 든 악성 낱말: [{kind(욕설·비하·협박 등 파일의 칸 이름), word}]. '빼기' 말 안에서 걸린 것은 지움.
    파일을 못 읽으면(쉼표 빠짐 등) ValueError — 부르는 쪽이 반복 확인은 그대로 돌게 잡는다."""
    try: lists = json.loads(WORDS.read_text(encoding="utf-8"))
    except json.JSONDecodeError as e: raise ValueError(f"{WORDS.name} {e.lineno}째 줄을 읽지 못함: {e.msg}") from e
    t = _K(doc.get("title")) + "\n" + _K(doc.get("body"))
    for x in lists.get("빼기", []): t = t.replace(_K(x), "□" * len(_K(x)))
    return [{"kind": k, "word": w} for k, ws in lists.items() if k not in ("설명", "빼기") and isinstance(ws, list) for w in ws if _K(w) and _K(w) in t]


def _abuse_or_note(doc: dict) -> dict:
    try: return {"abuse": abuse(doc)}
    except (ValueError, OSError) as e: return {"abuse": [], "abuse_error": str(e)}


def mark_abuse(d: Path, doc: dict, at: str) -> dict:
    """악성 의심만 repeat 표 그 민원 행에 씀(반복 확인을 안 하는 일괄 실행·다시 돌리기용). 이미 있는 hits·held는 그대로 둠."""
    old = next((x for x in db._read(Path(d) / f"{TABLE}.jsonl") if x["cid"] == doc["id"]), None)
    row = (old or {"cid": doc["id"], "hits": [], "held": False}) | _abuse_or_note(doc) | {"at": at}
    if "abuse_error" not in row: row.pop("abuse_error", None)
    db._replace(Path(d), TABLE, lambda x: x["cid"] == doc["id"], [row])
    return row


def check(d: Path, doc: dict, at: str) -> dict:
    """find 결과를 DB repeat 표에 씀(그 민원 행을 갈아 끼움). 반환: 그 행 {cid, hits, held, abuse, at}. held = 반복 의심이라 AI 단계를 멈춤.
    abuse = 악성 의심 낱말(표시만, held에 안 들어감)."""
    hits = find(d, doc)
    row = {"cid": doc["id"], "hits": hits, "held": len(hits) >= cfg()["repeat"]["min_prior"]} | _abuse_or_note(doc) | {"at": at}
    db._replace(Path(d), TABLE, lambda x: x["cid"] == doc["id"], [row])
    return row
