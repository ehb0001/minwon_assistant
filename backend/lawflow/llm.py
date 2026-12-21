"""lawflow 모델 호출 한 곳(pipeline/llm.py의 Claude 부르는 부분만 옮김, 2026-12-07).
ANTHROPIC_API_KEY가 있으면 Anthropic SDK, 없으면 이 컴퓨터의 claude 실행 파일(LLM_BACKEND=api|cli로 강제). 로컬 LLM은 쓰지 않는다."""
from __future__ import annotations

import glob
import json
import os
import re
import subprocess
import threading
import time

CLAUDE_IDS = {"haiku": "claude-haiku-5-5", "sonnet": "claude-sonnet-5-5", "opus": "claude-opus-5-5"}
PRICE = {"haiku": (0.10, 0.50), "sonnet": (2.00, 10.00), "opus": (4.00, 20.00)}  # USD / 100만 토큰(입력, 출력), pipeline/llm.py와 같은 표
_API = None
_SERVED = threading.local()  # 12-21: 실제로 답한 모델 이름을 스레드(= 민원 하나)마다 모음. run.py가 단계 끝에 take_served()로 꺼내 steps extra.served에 남김


def _served(name: str) -> None:
    """답한 모델 이름 하나를 이 스레드 목록에 더함(대체 모델이 답하면 그 이름, 같은 입력 저장에서 꺼내면 'memo')."""
    d = getattr(_SERVED, "d", None)
    if d is None: d = _SERVED.d = {}
    d[name] = d.get(name, 0) + 1


def take_served() -> dict:
    """이 스레드에 모인 {모델 이름: 부른 횟수}를 돌려주고 비움. 모델을 안 불렀으면 {}."""
    d = getattr(_SERVED, "d", None) or {}
    _SERVED.d = {}
    return d


def backend() -> str:
    """모델을 부를 길: 'api'(Anthropic SDK) 또는 'cli'(claude 실행 파일). LLM_BACKEND가 있으면 그것, 없으면 API 키가 있을 때 'api'."""
    return os.environ.get("LLM_BACKEND") or ("api" if os.environ.get("ANTHROPIC_API_KEY") else "cli")


def _claude_bin() -> str:
    """claude 실행 파일 경로. CLAUDE_BIN이 있으면 그것, 없으면 VS Code 확장에 깔린 것 중 판 번호가 가장 높은 것. 못 찾으면 RuntimeError."""
    if os.environ.get("CLAUDE_BIN"):
        return os.environ["CLAUDE_BIN"]
    ver = lambda p: tuple(int(x) for x in m.groups()) if (m := re.search(r"claude-code-(\d+)\.(\d+)\.(\d+)", p)) else (0,)
    found = sorted(glob.glob(os.path.expanduser("~/.vscode-server/extensions/anthropic.claude-code-*/resources/native-binary/claude")), key=ver)
    if not found:
        raise RuntimeError("claude 실행 파일을 찾지 못함(CLAUDE_BIN을 정할 것)")
    return found[-1]


def _ask_api(system: str, user: str, model: str) -> tuple[str, float, float]:
    """Anthropic SDK로 한 번 부른다. system = 지시문, user = 입력 글, model = haiku|sonnet|opus.
    반환: (출력 글, 걸린 초, 비용 USD). 모델이 거절하면 RuntimeError(다시 시도는 SDK가 3번)."""
    global _API
    if _API is None:
        import anthropic
        _API = anthropic.Anthropic(max_retries=3)
    # 부르기: opus·sonnet은 서버 쪽 대체 모델을 켜고 부름
    t0 = time.time(); kw = {"model": CLAUDE_IDS[model], "max_tokens": 16000, "system": system, "messages": [{"role": "user", "content": user}]}
    if model in ("opus", "sonnet"):
        r = _API.beta.messages.create(**kw, betas=["server-side-fallback-2026-07-01"], fallbacks="default")
    else:
        r = _API.messages.create(**kw)
    _served(getattr(r, "model", None) or CLAUDE_IDS[model])  # 대체 모델이 답했으면 r.model이 부른 이름과 다름
    if r.stop_reason == "refusal":
        raise RuntimeError(f"모델이 거절함: {getattr(r.stop_details, 'category', None)}")
    # 출력 글만 모으고, 비용 = 입력(캐시 쓰기 1.25배·캐시 읽기 0.1배) + 출력 토큰 × 단가
    text = "".join(b.text for b in r.content if getattr(b, "type", "") == "text")
    u = r.usage; pin, pout = PRICE[model]
    cost = ((u.input_tokens or 0) + 1.25 * (getattr(u, "cache_creation_input_tokens", 0) or 0) + 0.1 * (getattr(u, "cache_read_input_tokens", 0) or 0)) * pin / 1e6 + (u.output_tokens or 0) * pout / 1e6
    return text, round(time.time() - t0, 1), round(cost, 6)


def _memo_path():
    """같은 입력 저장 파일(config.json llm.memo, 비었거나 LAWFLOW_FRESH=1이면 None = 저장 안 씀)."""
    from .common import cfg, path
    m = (cfg().get("llm") or {}).get("memo")
    return None if not m or os.environ.get("LAWFLOW_FRESH") == "1" else path(m)


def _memo_key(system: str, user: str, model: str) -> str:
    import hashlib
    return hashlib.sha256("\0".join((CLAUDE_IDS[model], system, user)).encode("utf-8")).hexdigest()


def _memo_get(p, key: str) -> str | None:
    """저장 파일에서 key의 출력(없으면 None). 한 줄 = {key, model, out, at}. 같은 key가 여럿이면 처음 것(처음 내린 판단을 지킴)."""
    if not p.exists(): return None
    with open(p, encoding="utf-8") as f:
        for line in f:
            if key in line and (r := json.loads(line))["key"] == key: return r["out"]
    return None


def _memo_put(p, key: str, model: str, out: str) -> None:
    import fcntl
    p.parent.mkdir(parents=True, exist_ok=True)
    with open(p, "a", encoding="utf-8") as f:  # 여러 프로그램이 함께 써도 줄이 섞이지 않게 잠그고 한 줄
        fcntl.flock(f, fcntl.LOCK_EX)
        if _memo_get(p, key) is None: f.write(json.dumps({"key": key, "model": model, "out": out, "at": time.strftime("%Y-%m-%d %H:%M:%S")}, ensure_ascii=False) + "\n")
        fcntl.flock(f, fcntl.LOCK_UN)


def ask(system: str, user: str, model: str, retries: int = 3) -> tuple[str, float, float]:
    """모델을 한 번 부른다. system = 지시문, user = 입력 글, model: haiku | sonnet | opus, retries = CLI일 때 다시 시도 횟수.
    반환: (출력, 초, 비용 USD). 끝내 실패하면 RuntimeError.
    12-14 사용자 1(결 고정): config llm.memo가 있으면 같은 모델·지시문·입력 글은 처음 출력을 다시 씀(초·비용 0) — 다시 돌려도 판단이 주사위를
    다시 굴리지 않고, 입력(요지·줄)이 바뀔 때만 새로 묻는다. 흔들림을 재는 시험은 LAWFLOW_FRESH=1로 끄고 부른다."""
    if model not in CLAUDE_IDS:
        raise ValueError(f"모델 이름 {model!r}: {tuple(CLAUDE_IDS)} 중 하나")
    mp = _memo_path()
    if mp is not None:
        key = _memo_key(system, user, model)
        if (hit := _memo_get(mp, key)) is not None:
            _served("memo"); return hit, 0.0, 0.0  # 처음 출력을 다시 씀(그때 답한 모델은 저장 파일 model 칸)
        out, secs, cost = _ask_raw(system, user, model, retries)
        _memo_put(mp, key, model, out)
        return out, secs, cost
    return _ask_raw(system, user, model, retries)


def _ask_raw(system: str, user: str, model: str, retries: int = 3) -> tuple[str, float, float]:
    """저장을 거치지 않고 모델을 한 번 부른다(ask 설명과 같음)."""
    if backend() == "api":
        return _ask_api(system, user, model)
    # CLI: 도구·설정·세션 저장 없이 한 번 묻고 JSON 결과를 읽음. 실패하면 5·10·15초 쉬고 retries번까지
    t0, err = time.time(), ""
    for k in range(retries):
        try:
            p = subprocess.run([_claude_bin(), "-p", "--model", CLAUDE_IDS[model], "--system-prompt", system, "--tools", "", "--no-session-persistence",
                                "--setting-sources", "", "--strict-mcp-config", "--output-format", "json"], input=user, capture_output=True, text=True, timeout=900, cwd="/tmp", check=False)
            d = json.loads(p.stdout)
            if not d.get("is_error"):
                for m in (d.get("modelUsage") or {CLAUDE_IDS[model]: 1}): _served(m)  # CLI는 쓴 모델별 사용량 칸의 이름
                return d["result"], round(time.time() - t0, 1), d.get("total_cost_usd", 0.0)
            err = str(d.get("result"))[:200]
        except Exception as e:  # noqa: BLE001 — CLI 호출 실패는 무엇이든 다시 시도
            err = repr(e)[:200]
        time.sleep(5 * (k + 1))
    raise RuntimeError(f"{model} 호출 실패: {err}")
