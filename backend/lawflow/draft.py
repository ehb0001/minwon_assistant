"""법 기반 초안(results/yoji_v4/law/draft_s7/run_draft.py에서 옮김, 2026-12-07). 요지 갈래(답변/담당자)·양식은 이 단계 안.
입력: 요지마다 원문 인용 + 고른 줄([요지-순번]). 모델은 민원내용·요지마다 갈래·쓴 줄·결론·질의·답변(또는 까닭)만 쓰고, 양식 글자는 templates.json에서 코드가 붙인다.
답변서에서는 줄 번호를 지우고 참고 법령 목록을 붙이지 않는다(사용자 12-07). 줄 번호와 검사 결과는 결과 파일에 남긴다."""
from __future__ import annotations

import re

from .common import cfg, prompt, read_json
from .llm import ask

KEYS = ("확인1", "확인2", "확인3", "갈래", "쓴 줄", "결론", "질의", "답변", "담당자", "까닭")  # 담당자: draft_s10
NO = r"\d+-\d+"


def art_name(x: dict) -> str:
    """줄 재료 x의 조 이름: art '축산법:26의2' → '제26조의2', 별표 줄은 '별표 13' 그대로. 번호 꼴이 아니면 번호 글 그대로."""
    if x["art"].startswith("별표"): return x["art"]
    no = x["art"].rsplit(":", 1)[-1]
    m = re.match(r"(\d+)(?:의(\d+))?$", no)
    return f"제{m.group(1)}조" + (f"의{m.group(2)}" if m.group(2) else "") if m else no


def build(doc: dict, ys: list[dict], mats: list[list[dict]], notes: list[list[str]] | None = None) -> tuple[str, dict, dict]:
    """ys = 요지 줄(summary·quotes), mats[n-1] = 요지 n의 줄 재료, notes[n-1] = 요지 n의 '별표 확인함: 해당 없음' 줄(run.load_annex_notes, 없으면 안 씀).
    (입력 글, {줄 번호: 줄}, {요지 번호: 쓸 수 있는 줄 번호})."""
    tab, allowed = {}, {}
    u = [f"접수일: {doc['received_at'][:10]}", ""]
    for n, y in enumerate(ys, 1):
        # 요지 한 덩이: 요지 글 → 원문 인용 → 고른 줄
        u.append(f"<요지{n}> {y['summary']}" + (" (조치 요청)" if ACT(y) else ""))
        u.append("  원문 인용")
        u += [f"  - ({q.get('role') or '관련'}) \"{q['text']}\"" for q in y.get("quotes") or []] or ["  - (없음)"]
        u.append("  고른 줄")
        raw = mats[n - 1]; lab = {}
        for x in raw:  # 같은 줄이 둘로 오면 직접을 앞세움
            k = (x["law"], x["art"], x["line"]); lab[k] = "직접" if "직접" in (lab.get(k), x["label"]) else (x["label"] or "근거")
        # 같은 줄은 한 번만, 요지 안 차례로 [요지-순번]을 매겨 입력에 적고 tab에 남김
        seen, k_no = set(), 0
        for x in raw:
            k = (x["law"], x["art"], x["line"])
            if k in seen: continue
            seen.add(k); k_no += 1; t = f"{n}-{k_no}"
            tab[t] = {"law": x["law"], "art": x["art"], "line": x["line"], "label": lab[k], "id": x.get("id")}  # id = lines 표 줄 아이디(법 자리) → drafts '줄' 칸
            u.append(f"  [{t}] ({lab[k]}) 「{x['law']}」 {art_name(x)} {x['line']}")
        if not k_no: u.append("  (고른 줄 없음)")
        # 12-13 사용자 1: 줄이 가리킨 별표를 보고도 고른 항목이 없으면 그 사실을 적음('별표 내용이 없다'로 읽지 않게). 번호를 매기지 않아 '쓴 줄'로 못 씀
        nt = (notes or [])[n - 1] if notes and n - 1 < len(notes) else []
        if nt: u.append("  별표 확인"); u += [f"  - {t}" for t in nt]
        allowed[n] = {t for t in tab if t.startswith(f"{n}-")}
        u.append(f"</요지{n}>"); u.append("")
    return "\n".join(u), tab, allowed


def parse(raw: str, n: int) -> dict:
    """초안 모델 출력 raw를 읽는다. n = 요지 개수(빠진 요지를 셀 때 씀).
    반환: {"민원내용": 글, "요지": {"1": {갈래·쓴 줄(번호 목록)·결론·질의·답변·까닭}}, "빠진 요지": [출력에 없는 요지 번호]}."""
    m = re.search(r"\(민원내용\)\s*(.+)", raw)
    res = {"민원내용": m.group(1).strip() if m else "", "요지": {}}
    # '[요지N]' 줄로 나눈 덩이마다 '칸 이름:' 뒤 글을 다음 칸 이름 전까지 읽음
    parts = re.split(r"(?m)^\[요지(\d+)\]\s*$", raw)
    for i in range(1, len(parts), 2):
        k, body = int(parts[i]), parts[i + 1]
        f = {}
        for key in KEYS:
            mm = re.search(rf"(?ms)^{key}:\s*(.*?)(?=^(?:{'|'.join(KEYS)}):|\Z)", body)
            if mm: f[key] = mm.group(1).strip()
        f["쓴 줄"] = re.findall(NO, f.get("쓴 줄", ""))
        res["요지"][str(k)] = f
    res["빠진 요지"] = [k for k in range(1, n + 1) if str(k) not in res["요지"]]
    return res


PROMPT_V = lambda p=None: {"draft_s8": "s8", "draft_s8c": "s8c"}.get(cfg()["draft"]["prompt"], "s8b")
# 조치 요청 요지(12-15 사용자 1: 조치 경계): 요지 종류에 '문의'가 없고 요구·청구·신고·제안·불만·항의만 있는 요지. draft_s8c에서만
# 입력에 '(조치 요청)'을 붙이고, 갈래를 확인1(요청한 일의 기준·권한·절차 줄)만으로 정하며, 답변 갈래면 기관이 한 일·할 일 담당자 칸을 코드가 붙인다.
ACT = lambda y: PROMPT_V() == "s8c" and bool(y.get("kinds")) and "문의" not in (y.get("kinds") or [])  # s8: 빈 것이 있으면 요지 전체 담당자(12-14 시험에서 너무 많이 넘김), s8b: 빈 부분만


def settle(p: dict, ys: list[dict], allowed: dict) -> list[str]:
    """12-14 사용자 1(결 고정): 갈래는 모델이 적은 세 확인으로 코드가 정하고, □ 질의는 요지 단계 문장 그대로 쓴다. p를 고치고 고친 사정을 점검 글로 돌려준다.
    규칙(지시문 draft_s8b [갈래 정하기]): 확인1·확인2가 그 요지의 줄 번호이면 답변, 아니면 담당자. 확인3(빈 것)은 그 부분만 결론의 '담당자 확인'으로
    (사용자 12-14: 법이 정하지 않았고 내부 지침도 데이터에 없으면 담당자). 확인 칸이 없는 옛 출력(draft_s7b)은 건드리지 않음."""
    v = []
    for k, f in p["요지"].items():
        j = int(k)
        if j - 1 < len(ys): f["질의"] = ys[j - 1]["summary"]
        if "담당자" in f:  # draft_s10: 갈래 칸 없음 → 답변이 없음이면 담당자(12-16 사용자 1)
            f["갈래"] = "담당자" if re.match(r"\s*(없음)?\s*$", f.get("답변", "")) else "답변"
            continue
        if "확인1" not in f: continue
        ok = lambda c: bool(set(re.findall(NO, f.get(c, ""))) & allowed.get(j, set()))
        gone = [c for c in (("확인1",) if j - 1 < len(ys) and ACT(ys[j - 1]) else ("확인1", "확인2")) if not ok(c)]
        if "확인3" in f and (PROMPT_V(p) == "s8"): gone += [] if re.match(r"\s*없음", f.get("확인3", "없음")) else ["확인3"]
        rule = "담당자" if gone else "답변"
        # s8b: 답변인데 빈 것이 있으면 결론 끝 '담당자 확인'(staff_part가 답변서에 [담당자 작성]으로 붙임)
        gap = f.get("확인3", "없음").strip()
        if rule == "답변" == f.get("갈래") and not re.match(r"없음", gap) and "담당자 확인" not in (f.get("결론") or ""):
            f["결론"] = (f.get("결론") or "").rstrip(". ") + f". 고른 법령에 없는 부분({gap.rstrip('. ')})은 담당자 확인 필요"; v.append(f"요지{k}: 빈 것을 결론에 담당자 확인으로 붙임")
        if rule == f.get("갈래"): continue
        if rule == "담당자":  # 모델은 답했지만 확인이 모자람 → 답을 버리고 담당자
            v.append(f"요지{k}: 갈래 답변→담당자(규칙: {'·'.join(gone)} 모자람)")
            why = {"확인1": "요지가 묻는 기준을 정한 줄이 없음", "확인2": "그 기준이 요지의 대상에 적용된다는 줄이 없음", "확인3": f"고른 줄에 없는 것이 필요함({f.get('확인3', '').strip()})"}
            f.update({"갈래": "담당자", "답변": "", "쓴 줄": [], "까닭": "; ".join(why[c] for c in gone)})
        else:  # 확인은 다 찼는데 모델이 담당자로 둠 → 답이 없으니 담당자로 두고 표시만
            v.append(f"요지{k}: 확인은 다 찼는데 모델이 담당자로 둠(답 없음, 담당자 그대로)")
    return v


def sentences(a: str) -> list[str]:
    """답변 글 a를 문장으로 나눈다. 문장 끝 줄 번호 '[1-2][1-3]'은 그 문장에 붙여 둔다(줄 번호 뒤에서 끊음)."""
    # 12-16: 마침표(+ 끝 줄 번호) 뒤에서만 끊음. 전에는 ']' 뒤에서도 끊어 문장 앞 '[1-16]에 따라 …'(draft_s11)가 두 토막이 되어
    #  '줄 번호 없는 문장'으로 잘못 걸렸음
    out, pos = [], 0
    for m in re.finditer(rf"\.(?:\[{NO}\])*(?=\s|$)", a):
        out.append(a[pos:m.end()].strip()); pos = m.end()
    out.append(a[pos:].strip())
    return [s for s in out if s]


MENT = re.compile(r"「\s*([^」]+?)\s*」\s*(시행령|시행규칙)?\s*(제\d+조(?:의\d+)?)|(?:같은 ?법|동법)\s*(시행령|시행규칙)?\s*(제\d+조(?:의\d+)?)")


def law_check(p: dict, tab: dict) -> list[str]:
    """문장에 적은 「법」 제N조·같은 법 제N조가 그 문장 끝 줄 번호의 줄(법령+조) 또는 그 줄 글자에 있는지. 같은 법은 바로 앞에 이름을 적은 법."""
    v, base = [], None
    fam = lambda t: re.sub(r"\s*시행(령|규칙)$", "", t)
    # 답변 갈래 요지의 문장마다: 그 문장이 단 줄 번호의 줄들(cited)에 문장 속 법·조가 있나
    for k in sorted(p["요지"], key=int):
        f = p["요지"][k]
        if f.get("갈래") != "답변": continue
        # 12-16: 문장('다.')마다 나누면 줄 번호를 몇 문장 끝에 한 번 단 경우 앞 문장이 번호 없이 잡혀 헛경보(DB 76개 중 72개).
        #  그래서 줄 번호 표시가 붙은 곳까지를 한 덩이로 묶어 대조한다(그 덩이의 문장들이 그 줄 번호를 함께 근거로 씀).
        for s in re.findall(rf".*?(?:\[{NO}\])+|.+$", f.get("답변", ""), re.S):
            cited = [tab[l] for l in re.findall(NO, s) if l in tab]
            for m in MENT.finditer(s):
                # 「법」 제N조면 그 법을 '같은 법'의 기준으로 삼고, '같은 법 제N조'면 기준 법으로 풂
                if m.group(1):
                    law = m.group(1) + (" " + m.group(2) if m.group(2) else ""); jo = m.group(3)
                    base = re.sub(r"\s*시행(령|규칙)$", "", m.group(1))
                else:
                    if not base: v.append(f"요지{k}: 앞에 이름 없는 같은 법 {m.group(0)}"); continue
                    law = base + (" " + m.group(4) if m.group(4) else ""); jo = m.group(5)
                # 맞음 = 인용한 줄의 법령·조가 같거나, 줄 글자 안에 그 조와 법 이름(같은 계열)이 있음
                ok = (any(x["law"] == law and art_name(x) == jo for x in cited)
                      or any(jo in x["line"] and (law in x["line"] or fam(x["law"]) == fam(law)) for x in cited))
                if not ok: v.append(f"요지{k}: 문장의 「{law}」 {jo}가 줄 번호 줄에 없음")
    return v


def check(p: dict, allowed: dict, tab: dict) -> list[str]:
    """코드 검사(표시만, 막지 않음): 다른 요지 줄·없는 줄, 줄 번호 없는 문장, '쓴 줄'과 인용 어긋남, 문장의 법·조 대조."""
    v = []
    for k, f in p["요지"].items():
        if f.get("갈래") != "답변": continue
        a = f.get("답변", ""); cited = set(re.findall(NO, a))
        other = {c for c in cited if not c.startswith(f"{k}-")}
        if other: v.append(f"요지{k}: 다른 요지 줄 {sorted(other)}")
        if bad := cited - allowed.get(int(k), set()) - other: v.append(f"요지{k}: 없는 줄 {sorted(bad)}")
        # 12-16: 문장마다가 아니라 줄 번호까지 한 덩이로 봄 — 몇 문장 끝에 번호 한 번 단 꼴이 DB 81개 경보 전부였음. 남는 건 마지막 번호 뒤 맨 문장만
        if nos := [s for s in re.findall(rf".*?(?:\[{NO}\])+|.+$", a, re.S) if s.strip() and not re.search(rf"\[{NO}\]", s)]: v.append(f"요지{k}: 줄 번호 없는 문장 {len(nos)}")
        if set(f["쓴 줄"]) != cited: v.append(f"요지{k}: 쓴 줄 {sorted(f['쓴 줄'])} ≠ 인용 {sorted(cited)}")
    return v + law_check(p, tab)


def strip_marks(a: str) -> str:
    """'…합니다.[1-1][1-4] 다음' → '…합니다. 다음'."""
    return re.sub(rf"\s*(?:\[{NO}\])+", "", a).strip()


# 12-16 사용자 1(draft_s9): 답변 글에는 법령 이름·조를 쓰지 않고 줄 번호만 달게 한 판. 답변서에서는 줄 번호를 지우는 대신
#  답마다 [1] [2] 번호로 바꾸고 그 답 바로 아래에 '※ 근거' 한 줄(법령 이름·조·항·호)을 코드가 붙인다. 이름은 lines 표 줄 아이디(법 자리)에서 읽어
#  모델이 조문 이름을 쓰지 않으므로 없는 조문·법령 이름 오기가 생길 수 없다.
#  12-16 사용자 1(draft_s9b): 번호는 답변서 전체에서 이어 매기고, 목록은 3번 끝(4번 앞)에 한 번. 모델은 '결론'·'질의'를 쓰지 않고(질의는 settle이 요지 글로 채움),
#  줄로 정해지지 않는 부분은 '확인 필요' 칸에 적어 코드가 답 끝에 [담당자 작성: …]로 붙인다(단정 줄이기).
CITE = lambda: cfg()["draft"]["prompt"] in ("draft_s9", "draft_s10", "draft_s11", "draft_s11b", "draft_s12", "draft_s12b", "draft_s12c", "draft_s12d")
# 12-16 사용자 1(draft_s10): 칸 순서 질의→쓴 줄→답변→담당자. 갈래·결론 칸 없음(갈래는 settle이 답변 유무로 정함).
#  담당자 칸은 모델 글을 그대로 [담당자 작성: …]로 — 답변이 있으면 답 뒤, 없으면 답 자리.


def cite_name(x: dict) -> tuple[str, str]:
    """줄 재료 x → ('「법령 이름」 제18조제3항제1호', ''). 줄 아이디 'y|법이름붙임|제18조제3항제1호'의 셋째 칸, 없으면 조 이름.
    호도 따로 근거 번호를 받는다(둘째 값은 늘 빈 글 — 묶음 자리만 남김)."""
    # 아이디 셋째 칸 = 법 자리(조 줄 '제18조제3항제1호', 별표 줄 '별표 2' — 별표 줄은 넷째 칸이 'b28' 같은 줄 차례라 쓰지 않음)
    pos = x["id"].split("|")[2] if x.get("id") and x["id"].count("|") >= 2 else art_name(x)
    return f"「{x['law']}」 {pos}", ""  # 12-16 사용자 1: 호도 따로 인용했으면 근거도 따로(묶지 않음)


def footnote(a: str, tab: dict, keys: list[str] | None = None, subs: dict | None = None) -> tuple[str, list[str]]:
    """답변 글 a의 줄 번호 '[1-2][1-5]'를 근거 차례 번호 '[1][2]'(작은 수부터)로 바꾼다. 같은 줄 자리는 한 번호.
    keys·subs를 넘기면 여러 답에 걸쳐 번호를 이어 매김(답변서 전체 번호). (바꾼 글, 번호 차례의 근거 이름들: '「법」 제20조제1항제1호·제2호')."""
    keys = [] if keys is None else keys; subs = {} if subs is None else subs
    def rep(m):
        nums = []
        for t in re.findall(NO, m.group(0)):
            if t not in tab: continue
            k, sub = cite_name(tab[t])
            if k not in keys: keys.append(k); subs[k] = []
            if sub and sub not in subs[k]: subs[k].append(sub)
            if (i := keys.index(k) + 1) not in nums: nums.append(i)
        return "".join(f"[{i}]" for i in sorted(nums))
    body = re.sub(rf"\s*(?:\[{NO}\])+", rep, a).strip()
    return body, [k + "·".join(subs[k]) for k in keys]


FRONT = lambda: cfg()["draft"]["prompt"] in ("draft_s11", "draft_s11b", "draft_s12", "draft_s12b", "draft_s12c", "draft_s12d")  # 12-16 사용자 1: s7b + 문장 앞 '「법」 제N조에 따라' 자리에 줄 번호 '[1-1]에 따라'


def front_cite(a: str, tab: dict, keys: list[str], subs: dict) -> str:
    """draft_s11: 문장 안에서 조사가 바로 붙은 줄 번호('[1-1]에 따라', '[1-4]에서도', '[2-1]의')만 근거 번호 '[1]'로 바꾸고,
    문장 끝 줄 번호('…합니다.[1-1]')는 지운다(s7b처럼 대조용). 12-16 시험: '[1-4]에서도'를 지워 '…,에서도'가 남았던 것을 고침."""
    marks: list[str] = []
    def keep(m):
        marks.append(m.group(1)); return f"\x00{len(marks) - 1}\x00"
    a = strip_marks(re.sub(rf"((?:\[{NO}\])+)(?=에|의|을|를|과|와|은|는|이|가|로)", keep, a))
    return re.sub(r"\x00(\d+)\x00", lambda m: footnote(marks[int(m.group(1))], tab, keys, subs)[0], a)


def strip_why(s: str) -> str:
    """담당자 칸에 넣을 까닭 글에서 줄 번호를 지움: '줄([1-6], [1-7])이' → '줄이', 남은 '[1-5]'도 지움.
    12-14: 담당자 갈래 까닭은 strip_marks를 안 거쳐 답변서에 [1-9]가 남았음(C025·C079·C173) — 받는 민원인은 줄 번호를 못 봄."""
    s = re.sub(rf"\s*\((?:\s*\[{NO}\]\s*,?)+\)", "", s or "")
    return strip_marks(s)


def staff_part(f: dict, T: dict) -> str:
    """답변 갈래 요지 f에서 결론에만 적힌 '담당자 확인' 문장을 답변서에 '담당자 작성' 표시로 붙일 글. 없으면 ''.
    12-14 사용자 1: C127 요지3처럼 모델이 요지 일부를 '담당자 확인 필요'로 결론에만 적고 답변에서 빼면, 답변서에서 그 물음이 말없이 사라졌음."""
    a = f.get("답변") or ""
    if "담당자" in a: return ""
    s = [x.strip() for x in re.split(r"(?<=[다음함])\.\s*", (f.get("결론") or "")) if "담당자 확인" in x]
    return "".join(" " + T["staff_part"].format(why=strip_why(x).rstrip(".") + ".") for x in s if x)


# 앞선 답변을 든 말(12-15 사용자 1: 재민원 '이전 답변과 왜 다른가' 항목을 초안이 1/6만 다룸 → 코드가 담당자 칸을 늘 붙임).
# 모델 판단이 아니라 글 신호라 돌릴 때마다 같다. '답변을 받았'은 앞 40자에 기관·민원 쪽 말이 있을 때만(판매업자의 답변 등은 뺌).
# 12-15 241건: 처음 꼴은 9건(잘못 걸림 2: 판매업자의 답변 C063, 의료기기 재신청 C228) → 좁힌 지금 꼴 7건, 모두 앞선 답변을 듦(재민원 정답의 이전 답변 6건 전부 + C022).
_PRIOR = re.compile(r"재민원|재질의|재문의|다시\s*(?:문의|질의|민원|여쭙|묻)|이전\s*(?:민원|답변|질의|문의)|앞선\s*(?:민원|답변)|지난\s*(?:번|민원|답변)"
                    r"|기존\s*답변|이미\s*(?:문의|민원|답변)|답을\s*(?:받지|못)|답변을\s*못|원하는\s*답|매뉴얼과\s*다르|다르게\s*답")
_GOT = re.compile(r"답변\s*(?:을|은)?\s*받(?:았|은|고)")
_GOT_CTX = re.compile(r"민원|신문고|질의|문의|이력지원실|귀원|기관|평가원|담당")


def prior_signal(doc: dict) -> list[str]:
    """민원(title·body)에서 앞선 답변을 든 말 목록(앞뒤 글 조금 붙임, 겹치면 하나). 없으면 []."""
    t = re.sub(r"\s+", " ", f"{doc.get('title', '')} {doc.get('body', '')}")
    hits = [m for m in _PRIOR.finditer(t)] + [m for m in _GOT.finditer(t) if _GOT_CTX.search(t[max(0, m.start() - 40):m.start()])]
    out = []
    for m in sorted(hits, key=lambda m: m.start()):
        x = m.group(0)
        if x not in out: out.append(x)
    return out


def letter(p: dict, acts: set[str] | None = None, tab: dict | None = None) -> str:
    """읽은 초안 p(parse 반환)로 답변서 글을 만든다. 양식 글자는 templates.json, 답변의 줄 번호는 지움,
    담당자 갈래 요지는 '담당자 확인' 문구에 까닭을 넣음. 요지가 하나면 질의·답변 표지에 번호를 달지 않음.
    acts = 조치 요청 요지 번호들: 답변 갈래면 답 뒤에 기관이 한 일·할 일 담당자 칸(templates action)을 붙임.
    tab = 줄 번호 → 줄(build): draft_s9면 줄 번호를 [1] 번호로 바꾸고 답 아래에 '※ 근거' 줄을 붙임(footnote)."""
    T = read_json(cfg()["draft"]["templates"])
    # 머리 양식 + 민원내용 → 요지마다 질의·답변 → 맺음 양식
    out = [T["form_1"], T["form_2"] + re.sub(r"^\s*귀하의 민원은\s*", "", p["민원내용"]), T["form_3"]]
    ks = sorted(p["요지"], key=int)
    cite = CITE() and tab is not None; keys: list[str] = []; subs: dict = {}
    for k in ks:
        f = p["요지"][k]; n = k if len(ks) > 1 else ""
        out.append(f"{T['q_mark'].format(n=n)} {f.get('질의', '')}")
        staff = strip_why(f.get("담당자") or "").strip()
        staff = "" if re.match(r"없음\.?$", staff) else staff
        sk = "staff_check" if cfg()["draft"]["prompt"] in ("draft_s13", "draft_s13b") else "staff_part"  # 12-16 사용자 1: s13 담당자 칸 → '[담당자 확인: 그대로]'
        if f.get("갈래") != "답변": b = T[sk].format(why=staff) if "담당자" in f else T["staff"].format(why=strip_why(f.get("까닭", "")))
        elif cite and FRONT(): b = front_cite(f.get("답변", ""), tab, keys, subs)
        elif cite: b, _ = footnote(f.get("답변", ""), tab, keys, subs)
        else: b = strip_marks(f.get("답변", ""))
        if f.get("갈래") == "답변" and "담당자" not in f: b += staff_part(f, T)  # s10 계열은 담당자 칸이 따로 있음(결론은 붙이지 않음)
        if f.get("갈래") == "답변" and staff: b += " " + T[sk].format(why=staff)  # s10 담당자 칸(그대로)
        if f.get("갈래") == "답변" and k in (acts or set()): b += " " + T["action"]
        out.append(f"{T['a_mark'].format(n=n)} {b}")
    names = [k + "·".join(subs[k]) for k in keys]  # 답마다 이어 매긴 근거(뒤 답에서 같은 항의 호가 늘면 함께)
    if names: out += [T["cite"]] + [f"[{i}] {nm}" for i, nm in enumerate(names, 1)]
    out.append(T["form_4"])
    return "\n".join(out)


def write(doc: dict, ys: list[dict], mats: list[list[dict]], notes: list[list[str]] | None = None) -> dict:
    """초안 단계 한 번: 입력 만들기 → 모델 부르기 → 읽기 → 코드 검사 → 답변서 글.
    doc = 민원 원본(received_at 씀), ys = 요지들(summary·quotes), mats[n-1] = 요지 n의 줄 재료(run.load_materials), notes = 요지별 별표 확인 줄(build 참고).
    반환: {input, lines(줄 번호 → 줄), raw, parsed, check(검사 글 목록), letter, log}."""
    c = cfg()["draft"]; sysp, h = prompt(c["prompt"])
    user, tab, allowed = build(doc, ys, mats, notes)
    raw, secs, cost = ask(sysp, user, c["model"])
    p = parse(raw, len(ys)); fixed = settle(p, ys, allowed); prior = prior_signal(doc)
    acts = {str(j) for j, y in enumerate(ys, 1) if ACT(y)}
    note = [f"앞선 답변 언급({', '.join(prior[:3])}): 재질의로 보임, 앞선 답변 확인 필요"] if prior else []
    note += [f"요지{k}: 조치 요청 — 기준·권한만 답하고 기관이 한 일·할 일은 담당자 칸" for k in sorted(acts, key=int) if p["요지"].get(k, {}).get("갈래") == "답변"]
    return {"input": user, "lines": tab, "raw": raw, "parsed": p, "check": fixed + note + check(p, allowed, tab), "letter": letter(p, acts, tab),
            "log": {"model": c["model"], "prompt": f"{c['prompt']}:{h}", "cost": cost, "secs": secs}}
