"""① 요지 분석: 글(앞 8,000자)을 주고 `-`/`--` 목록을 받아 읽는다.
  - 목적 요지 한 줄            → items[i]["kinds"], ["summary"]
  -- 근거: "인용" / 관련: "인용" → items[i]["quotes"]
요지가 없으면 모델이 `없음`만 쓴다(items가 빈 목록)."""
from __future__ import annotations

import re

KINDS = ("문의", "불만·항의", "제안", "신고", "요구·청구")
MAX_BODY_CHARS = 100000  # 11-17 순서표 11번: 8,000은 Gemma(Ollama) 시절 제한. 지금 요지는 opus라 사실상 풀었다(개발 241건 중 8,000자 넘는 4건이 잘리던 것)
HEAD = re.compile(r"^-\s+([^:：]+?)\s*(?:[:：]\s*(.*?))?\s*$")
INPUT_LABEL = re.compile(r"^(?:제목|본문)\s*[:：]\s*")  # build_input이 붙인 칸 이름
QUOTE = re.compile(r'^--\s*(근거|상태|상황|이해|관련|처지|사정|이미 한 것|전제|짚은 근거|답변 방식)\s*[:：]\s*["“](.*)["”]\s*$')  # 11-17 27장 이름 칸; 12-16 사용자 1: extract_v6d는 근거·상태·이해 셋(옛 이름은 옛 결과 읽기용)


TAGS = re.compile(r"<\s*/?\s*민원\s*>")


def safe(s: str) -> str:
    """11-18 순서표 28번: 민원 글 안의 <민원>·</민원>을 전각 꺾쇠로 바꿔, 글이 지시문 구획을 끝내지 못하게 한다(원문 대조는 원문으로 하므로 이 꼴이 인용에 들어가면 대조가 '다름'으로 잡힌다)."""
    return TAGS.sub(lambda m: m.group(0).replace("<", "＜").replace(">", "＞"), s or "")


def build_input(title: str, body: str) -> tuple[str, bool]:
    """민원 제목·본문을 <민원> 구획에 넣어 모델 입력을 만든다. 본문은 MAX_BODY_CHARS자까지.
    반환: (AI에 줄 글, 앞부분만 줬는가)."""
    return f"<민원>\n제목: {safe(title)}\n본문: {safe(body[:MAX_BODY_CHARS])}\n</민원>", len(body) > MAX_BODY_CHARS


def parse(raw: str) -> tuple[list[dict], list[str]]:
    """모델 출력 → (요지 목록, 형식에 안 맞는 줄 설명). 안 맞는 줄은 버리지 않고 problems에 남긴다."""
    items, problems = [], []
    for ln in raw.splitlines():
        ln = ln.strip()
        if not ln or ln == "없음":
            continue
        # '-- 근거: "…"' 줄: 바로 앞 요지의 인용으로 붙임
        m = QUOTE.match(ln)
        if m:
            if items:
                t = m.group(2).replace('\\"', '"')  # 안쪽 따옴표를 \"로 쓴 것을 푼다
                t = INPUT_LABEL.sub("", t)  # 12-04 CONSTRAINTS 63장: build_input의 칸 이름('제목: ')까지 옮긴 인용(C223)
                items[-1]["quotes"].append({"role": m.group(1), "text": t})
            else:
                problems.append(f"요지 줄 없이 시작: {ln[:40]}")
            continue
        # '- 문의, 제안: 요지 한 줄' 줄: 새 요지(모르는 종류 이름은 빼고 problems에 적음)
        m = None if ln.startswith("--") else HEAD.match(ln)
        if not m:
            problems.append(f"알 수 없는 줄: {ln[:50]}")
            continue
        names = [k.strip() for k in m.group(1).split(",")]
        bad = [k for k in names if k not in KINDS]
        if bad:
            problems.append(f"모르는 종류 {bad}: {ln[:40]}")
        items.append({"kinds": [k for k in names if k in KINDS], "summary": (m.group(2) or "").strip(), "quotes": []})
    return items, problems
