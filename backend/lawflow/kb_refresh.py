"""참고 자료 단계(run.py 단계 'kb')를 여러 민원에 한꺼번에 다시 돌리는 명령줄(12-14 사용자 1). 하는 일은 run.py --stages kb 와 같고(kbsearch.search → db.save),
민원이 많을 때 한 프로세스로 모델(임베딩·재순위)을 한 번만 올려 돌리려고 둔다. 요지마다 Opus가 후보에서 고르므로(config kb) 돈이 든다(12-15: 민원당 약 $0.14).
  cd handoff/backend && python -m lawflow.kb_refresh [--ids C027,C176] [--out 폴더] [--backup]
--backup: 같은 결과를 <out>/backup/db 에도 씀(화면 '가상 상태 처음으로' 복원 때 지워지지 않게). 요지가 DB yoji 표에 있는 민원만 돈다."""
from __future__ import annotations

import argparse
import json
import time
from pathlib import Path

from . import run


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--ids", default="", help="쉼표로 구분한 민원 번호(없으면 DB complaints 표의 전부)")
    ap.add_argument("--out", default=None); ap.add_argument("--backup", action="store_true")
    a = ap.parse_args()
    db = run._db(a.out)  # 안 주면 .env LAWFLOW_DB
    want = [x for x in a.ids.split(",") if x]
    cids = want or sorted({json.loads(l)["cid"] for l in (db / "complaints.jsonl").read_text(encoding="utf-8").splitlines() if l.strip()})
    t0, bad = time.time(), 0
    for i, cid in enumerate(cids, 1):
        try:
            run.run_one(run.load_doc(a.out, cid), a.out, stages=["kb"], backup=a.backup)
        except Exception as e:  # noqa: BLE001 — 한 건 실패로 전체를 멈추지 않고 기록
            print(f"  {cid} 실패: {e!r}", flush=True); bad += 1
        if i % 25 == 0: print(f"  {i}/{len(cids)} ({time.time() - t0:.0f}초)", flush=True)
    p = db / "kb.jsonl"
    n = sum(1 for l in p.read_text(encoding="utf-8").splitlines() if l.strip() and json.loads(l).get("state") != "삭제됨") if p.exists() else 0
    print(f"민원 {len(cids)}건, 실패 {bad}건, 표에 남은 자료 {n}건, {time.time() - t0:.0f}초")


if __name__ == "__main__":
    main()
