"""업무 외 판정(pipeline/relevance.py·flow.route_of·flags에서 옮김, 2026-12-07). 축평원 업무와 관계없는 민원을 가른다.
원문 + 요지 단계 원래 출력을 주고 관련성(관련/일부 관련/무관)을 받는다(relevance 지시문, opus = flow 채택판 CONSTRAINTS 19.1).
'무관'이면 업무 외: 법령 단계를 건너뛰고 정형 안내(모델 안 부름) + 담당자 확인 메모. 이관(타기관 안내)이 아니다.
예외 둘(flow 그대로): 관련 업무를 적었는데 무관이면 모순이라 답변으로, 첨부만 있고 제목·본문에 내용이 없으면 '판단할 재료 없음'이라 답변으로."""
from __future__ import annotations

import re

from . import extract
from .common import cfg, prompt, read_json
from .llm import ask

LEVEL = re.compile(r"^[\s*#]*관련성[\s*]*[:：]\s*(.+)$", re.MULTILINE)
WORK = re.compile(r"^\s*관련업무\s*[:：]\s*(.+)$", re.MULTILINE)
SHORT_BODY = 40
POINTS_TO_ATTACHMENT = re.compile(
    r"첨부\S{0,6}\s*(내용\s*)?(을|를)?\s*(참조|참고|확인해|보시면|봐)"
    r"|(파일|자료|내용)\S{0,3}\s*첨부\s*(했|합니다|하였|드립|하오니|하니)"
    r"|상세\s*(내용|사항)\S{0,3}\s*(은|는)?\s*(첨부|파일)"
    r"|첨부\S{0,6}(?:\s+\S{1,4}){0,2}\s*(?:참조|참고|확인)\s*(?:부탁|바랍|해\s*주|하여\s*주)|첨부\S{0,4}\s*(?:해\s*두었|하였으니|했으니)"
    r"|(사진|그림|캡처|캡쳐|이미지|스크린샷)\S{0,3}\s*(을|를)?\s*(참조|참고|확인|보시면|봐)")
_ATT_WORDS = re.compile(r"첨부\S*|붙임\S*|별첨\S*|파일\S*|참조\S*|참고\S*|확인\S*|사진\S*|이미지\S*|캡[처쳐]\S*|스크린샷\S*|hwpx?|pdf|docx?|jpe?g|png", re.IGNORECASE)
_GENERIC = re.compile(r"민원서|민원|질의서|질의|문의|건의|요청|신청서|신청|드립니다|합니다|바랍니다|부탁\S*|내용|입니다")


def parse(raw: str) -> tuple[str, str]:
    """(관련성, 관련업무 줄). 못 읽으면 관련성은 빈 문자열(relevance.parse 그대로)."""
    m = LEVEL.findall(raw)
    r = re.split(r"[(（\[]", m[0])[0].strip() if m else ""
    neg = re.search(r"무관하지\s*않|관련이?\s*없지\s*않", r)
    level = "일부 관련" if "일부" in r else "관련" if neg else "무관" if ("무관" in r or "없" in r or "아님" in r) else "관련" if "관련" in r else ""
    w = WORK.findall(raw)
    return level, (w[0].strip() if w else "")


def needs_attachment(body: str, has_attachment: bool) -> bool:
    """첨부를 봐야 내용을 알 수 있나: 첨부가 있고, 본문이 SHORT_BODY자(공백 뺌)보다 짧거나 본문이 첨부를 가리킴('첨부 참조' 등)."""
    return has_attachment and (len(re.sub(r"\s", "", body)) < SHORT_BODY or bool(POINTS_TO_ATTACHMENT.search(body)))


def content_empty(title: str, body: str) -> bool:
    """제목·본문에 판단할 내용이 없나: 첨부 낱말('첨부·파일·pdf' 등)과 흔한 말('민원·문의·합니다' 등)을 지우고 남은 한글이 2자 미만."""
    t = _GENERIC.sub(" ", _ATT_WORDS.sub(" ", f"{title or ''} {body or ''}"))
    return len(re.findall(r"[가-힣]", t)) < 2


def route_of(level: str, work: str, doc: dict) -> str:
    """갈래를 정한다. level = 관련성(관련/일부 관련/무관), work = 모델이 적은 관련업무 줄, doc = 민원 원본(title·body·attachments).
    반환: '업무 외' 또는 '축평원 답변'. 무관이어도 예외 둘(모듈 설명)은 '축평원 답변'."""
    route = "업무 외" if level == "무관" else "축평원 답변"
    # 예외 1: 무관인데 관련업무를 적음(없음·해당 없음이 아님) → 모순이라 답변으로
    if route == "업무 외" and work and not re.match(r"\s*(없음|해당\s*없|-|없다)", work):
        route = "축평원 답변"
    # 예외 2: 첨부를 봐야 하고 제목·본문에 내용이 없음 → 판단할 재료 없음이라 답변으로
    if route == "업무 외" and needs_attachment(doc.get("body", ""), bool(doc.get("attachments"))) and content_empty(doc.get("title", ""), doc.get("body", "")):
        route = "축평원 답변"
    return route


def judge(doc: dict, yoji_raw: str) -> dict:
    """업무 외 판정 한 번. doc = 민원 원본, yoji_raw = 요지 단계 모델 원래 출력(입력에 덧붙임).
    반환: {level, work, route, raw, log}."""
    c = cfg()["scope"]; sysp, h = prompt(c["prompt"])
    user = extract.build_input(doc["title"], doc["body"])[0] + "\n\n[요지 분석]\n" + (yoji_raw.strip() or "없음")
    raw, secs, cost = ask(sysp, user, c["model"])
    level, work = parse(raw)
    return {"level": level, "work": work, "route": route_of(level, work, doc), "raw": raw,
            "log": {"model": c["model"], "prompt": f"{c['prompt']}:{h}", "cost": cost, "secs": secs}}


def letter(title: str) -> str:
    """업무 외 정형 안내(draft.out_of_scope 그대로, 양식 글자는 templates.json)."""
    T = read_json(cfg()["draft"]["templates"])
    t = re.sub(r"\s+", " ", title or "").strip()
    t = t if len(t) <= 20 else re.sub(r"\[[^\]]*$", "", t[:20]).rstrip(" ,") + "~"  # 가림 표시 '[이름]' 중간에서 자르지 않음
    return "\n".join([T["form_1"], T["out_2"], T["out_3"].format(t=t), T["form_4"], T["out_note"]])
