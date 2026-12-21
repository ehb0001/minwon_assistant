"""② 인용 검증(코드): 모델이 가져온 인용이 원문 어디에 있고, 다르면 어떻게 다른가.
비교는 글자·숫자만 본다(공백·문장부호·기호는 PDF에서 뽑을 때 자주 달라진다). 대신 숫자·등급 표기(1++, 1~4, ①, %, ㎡)와
부정어(안·못·않·없·있·아니)는 따로 엄격하게 본다. 모델이 문장을 `", "`로 이어 붙였으면 문장별로 본다.
인용마다 `exact`(글자·숫자가 원문에 그대로 있나), `status`(STATUS 다섯 가지), `match`(원문에서 찾은 글자 비율),
`spans`(원문 위치 {f: title|body, a, b}), `notes`(무엇이 다른지)를 붙인다. 화면(site)과 analysis.md는 spans로 원문을 보여 준다."""
from __future__ import annotations

import itertools
import re
from difflib import SequenceMatcher

KEEP_RX = re.compile(r"[0-9A-Za-z가-힣]")
SPLIT = re.compile(r'"\s*,\s*"')
MIN_PIECE = 4   # 원문 전체에서 찾을 때 이보다 짧게 맞는 것은 우연으로 본다
NEAR = 100      # 옆 조각에서 이만큼 안쪽 원문에서는 더 짧은 조각(2~3자 전부)도 받는다(예: "현재 [돌아가신] 아버지")
SMALL = 3       # 한 자리에서 이 글자 수 이하로 다르면 '글자 차이', 넘으면 '원문과 다름'
NEG = ("안", "않", "못", "없", "있", "아니")
NUM = re.compile(r"\d+(?:[.,~～\-]\d+)*\+{0,2}|[%①-⑳㎡㎏℃]")
TAIL = "+%㎡㎏℃"  # 인용 끝 글자 뒤에 붙은 이 기호는 원문 자리에 넣어 같이 본다(1 → 1++)
STATUS = ["그대로", "생략 있음", "글자 차이", "원문과 다름", "뜻 위험"]  # 뒤로 갈수록 무겁다


def KEEP(s: str) -> str:
    """글 s에서 글자·숫자(KEEP_RX)만 남긴 문자열(비교용)."""
    # 모델이 줄바꿈을 글자 그대로 `\\n`으로 쓰는 일이 있어, 줄바꿈으로 보고 뺀다
    return "".join(KEEP_RX.findall(s.replace("\\n", " ")))


def _index(text: str) -> tuple[str, list[int]]:
    """글자·숫자만 남긴 문자열과, 그 글자들이 원문에서 몇 번째였는지."""
    pos = [i for i, c in enumerate(text) if KEEP_RX.match(c)]
    return "".join(text[i] for i in pos), pos


def _pieces(s: str, k: str, off: int = 0, prev: int | None = None, nxt: int | None = None) -> list[tuple[int, int, int]]:
    """인용 s(글자·숫자만)를 원문 k에서 찾은 조각들로 나눈다. (인용 안 위치, 원문 안 위치, 길이)를 인용 순서대로.
    가장 길게 맞는 덩어리를 먼저 잡고 그 앞뒤 남은 글을 다시 찾는다. 남은 글은 양옆 조각(prev 끝, nxt 시작) 근처를 먼저 보고,
    원문 전체에서 그보다 더 길게 맞을 때만 먼 곳을 고른다(같은 낱말이 원문 다른 데 또 있어도 붙어 있던 자리를 고르게)."""
    if not s:
        return []
    sm = SequenceMatcher(None, k, s, autojunk=False)
    best = None
    near = ([(prev, prev + NEAR + len(s), False)] if prev is not None else []) + ([(nxt - NEAR - len(s), nxt, True)] if nxt is not None else [])
    for lo, hi, last in near:
        lo, hi = max(0, lo), min(len(k), hi)
        m = sm.find_longest_match(lo, hi, 0, len(s))
        if (m.size >= MIN_PIECE or m.size == len(s) >= 2) and (best is None or m.size > best.size):
            if last:  # 다음 조각 앞쪽 창에서는 같은 글이 여럿이면 다음 조각에 가장 가까운 자리
                m = m._replace(a=k.rfind(s[m.b:m.b + m.size], lo, hi))
            best = m
    g = sm.find_longest_match(0, len(k), 0, len(s))
    if g.size >= MIN_PIECE and (best is None or g.size > best.size):
        best = g
    if best is None:
        return []
    a, b, n = best.a, best.b, best.size
    return _pieces(s[:b], k, off, prev, a) + [(off + b, a, n)] + _pieces(s[b + n:], k, off + b + n, a + n, nxt)


def _groups(ps: list[tuple[int, int, int]]) -> list[list[tuple[int, int, int]]]:
    """원문에서 거의 붙어 있는 조각(사이가 인용 쪽보다 2자 넘게 길지 않음)을 한 자리로 묶는다. 나머지 틈은 건너뜀이나 순서 바뀜."""
    gs: list[list[tuple[int, int, int]]] = []
    for p in ps:
        if gs:
            q = gs[-1][-1]
            og, qg = p[1] - (q[1] + q[2]), p[0] - (q[0] + q[2])
            if 0 <= og <= qg + 2:
                gs[-1].append(p)
                continue
        gs.append([p])
    return gs


def _tail(t: str, i: int) -> int:
    """i부터 붙은(띄어쓰기 하나 사이도) 단위·등급 기호까지 넘긴 위치."""
    while i < len(t) and (t[i] in TAIL or (t[i] == " " and i + 1 < len(t) and t[i + 1] in TAIL)):
        i += 1
    return i


def _say(o: str, q: str) -> str:
    """다른 곳 한 군데를 사람 말로: o = 원문 쪽 글, q = 인용 쪽 글. 빠짐·더함·바뀜 중 하나."""
    return f"'{o}' 빠짐" if not q else f"'{q}' 더함" if not o else f"'{o}' → '{q}'"


def _part(raw: str, text: str, k: str, pos: list[int]) -> dict:
    """인용 한 문장을 원문과 맞춘다. spans는 원문(text) 글자 위치."""
    s, qpos = _index(raw)
    gs = _groups(_pieces(s, k))
    level, notes, spans, found = 0, [], [], 0
    if not gs:
        return {"level": 3, "notes": ["원문에서 못 찾음"], "spans": [], "found": 0, "total": len(s)}
    # 1) 원문 자리마다: 위치를 남기고, 자리 안에서 다른 글자를 무게(글자 차이·다름·뜻 위험)로 매기고, 숫자·등급 표기를 따로 맞춤
    covered = [False] * len(s)
    for g in gs:
        ka0, ka1, qa0, qa1 = g[0][1], g[-1][1] + g[-1][2], g[0][0], g[-1][0] + g[-1][2]
        found += sum(n for _, _, n in g)
        covered[qa0:qa1] = [True] * (qa1 - qa0)
        lo, hi = pos[ka0], _tail(text, pos[ka1 - 1] + 1)
        spans.append((lo, hi))
        for t, i1, i2, j1, j2 in SequenceMatcher(None, k[ka0:ka1], s[qa0:qa1], autojunk=False).get_opcodes():
            if t != "equal":
                o, q = k[ka0:ka1][i1:i2], s[qa0:qa1][j1:j2]
                risky = any(w in o or w in q for w in NEG) or re.search(r"\d", o + q)
                lv = 4 if risky else 2 if max(len(o), len(q)) <= SMALL else 3
                level = max(level, lv)
                notes.append(("부정어·숫자가 바뀜: " if risky else "") + _say(o, q))
        qhi = _tail(raw, qpos[qa1 - 1] + 1)
        on, qn = NUM.findall(text[lo:hi]), NUM.findall(raw[qpos[qa0]:qhi])
        if on != qn:
            level = 4
            notes.append(f"숫자·등급 표기 다름: 원문 {' '.join(on) or '없음'} / 인용 {' '.join(qn) or '없음'}")
    # 2) 어느 자리에도 안 든 인용 글자
    i = 0
    while i < len(s):  # 어느 자리에도 들지 않은 인용 글자 = 원문에 없는 글
        if covered[i]:
            i += 1
            continue
        j = i
        while j < len(s) and not covered[j]:
            j += 1
        u = s[i:j]
        risky = any(w in u for w in NEG) or re.search(r"\d", u)
        level = max(level, 4 if risky else 2 if len(u) <= SMALL else 3)
        notes.append(("부정어·숫자가 바뀜: " if risky else "") + f"'{u}' 원문에 없음")
        i = j
    # 3) 자리 사이: 뒤 자리가 앞 자리보다 앞이면 순서 바뀜, 아니면 원문을 건너뜀
    skips = swaps = 0
    for g, h in itertools.pairwise(gs):
        if h[0][1] < g[-1][1] + g[-1][2]:
            swaps += 1
        else:
            skips += 1
    if skips:
        level = max(level, 1)
        notes.insert(0, f"원문 {skips}곳 건너뜀")
    if swaps:
        level = max(level, 3)
        notes.insert(0, f"원문 순서 바뀜 {swaps}곳")
    if found < len(s) / 2:
        notes.append(f"원문에서 찾은 글자 {round(found / len(s) * 100)}%")
    return {"level": level, "notes": notes, "spans": spans, "found": found, "total": len(s)}


def check(quote: str, fields: dict[str, str]) -> dict:
    """인용 하나를 원문 {'title': 제목, 'body': 본문}과 맞춘다. 제목과 본문을 이어 붙여(사이 줄바꿈) 잘리지 않은 전체와 비교한다."""
    title, body = fields.get("title", ""), fields.get("body", "")
    text = title + "\n" + body
    k, pos = _index(text)
    parts = [p for p in SPLIT.split(quote.replace("\\n", " ")) if KEEP(p)]
    if not parts:
        return {"exact": False, "status": STATUS[3], "match": 0.0, "spans": [], "notes": ["인용이 비었음"]}
    # 문장마다 맞춘 뒤 가장 무거운 상태를 인용 상태로, 원문 위치는 제목·본문 위치로 나눠 적음
    rs = [_part(p, text, k, pos) for p in parts]
    exact = all(KEEP(p) in k for p in parts)
    level = max(r["level"] for r in rs)
    spans = []
    for lo, hi in (sp for r in rs for sp in r["spans"]):  # 원문 위치를 제목/본문 위치로
        T = len(title)
        if hi <= T:
            spans.append({"f": "title", "a": lo, "b": hi})
        elif lo > T:
            spans.append({"f": "body", "a": lo - T - 1, "b": hi - T - 1})
        else:
            spans += [{"f": "title", "a": lo, "b": T}, {"f": "body", "a": 0, "b": hi - T - 1}]
    total = sum(r["total"] for r in rs)
    return {"exact": exact, "status": STATUS[level], "match": round(sum(r["found"] for r in rs) / total, 3),
            "spans": spans, "notes": [n for r in rs for n in r["notes"]]}


def mark(items: list[dict], fields: dict[str, str]) -> None:
    """인용마다 check 결과(exact, status, match, spans, notes)를 붙인다."""
    for it in items:
        for q in it["quotes"]:
            for old in ("skips", "swaps", "missing"):
                q.pop(old, None)
            q.update(check(q["text"], fields))
        # 12-16 사용자 1: 인용은 원문에 나온 순서대로(제목 → 본문, 첫 위치 순). 원문에서 못 찾은 인용은 맨 뒤.
        pos = lambda q: (0, q["spans"][0]["f"] != "title", q["spans"][0]["a"]) if q.get("spans") else (1, 0, 0)
        it["quotes"].sort(key=pos)


def source(q: dict, fields: dict[str, str], skipped: bool = True) -> str:
    """인용의 원문 자리를 원문 글 그대로 이어 보여 준다. 건너뛴 원문은 〔건너뜀: …〕로 넣고(skipped=True), 멀거나 순서가 바뀌면 ' … '로 잇는다."""
    out, prev = [], None
    for sp in q.get("spans", []):
        t = fields[sp["f"]]
        if prev is not None:
            gap = t[prev["b"]:sp["a"]] if prev["f"] == sp["f"] and sp["a"] >= prev["b"] else None
            if skipped and gap is not None and len(gap) <= 300 and gap.strip():
                out.append(f" 〔건너뜀: {gap.strip()}〕 ")
            elif gap is None or gap.strip():
                out.append(" … ")
        out.append(t[sp["a"]:sp["b"]])
        prev = sp
    return re.sub(r"\s+", " ", "".join(out)).strip()


def report(items: list[dict], fields: dict[str, str]) -> str:
    """그대로가 아닌 인용마다 `- 상태: 무엇이 다른지` 아래에 원문 자리와 AI 인용을 적은 글(마크다운). 없으면 빈 문자열."""
    esc = lambda s: s.replace("*", "\\*")
    out = []
    for it in items:
        for q in it["quotes"]:
            if q.get("status", "그대로") == "그대로":
                continue
            out.append(f"- {q['status']}: {esc(', '.join(q['notes']))}\n\t- 원문: {esc(source(q, fields)) or '(못 찾음)'}"
                       f"\n\t- AI 인용: {esc(q['text'])}")
    return "\n".join(out)
