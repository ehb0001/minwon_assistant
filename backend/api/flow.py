"""처리 흐름 규칙(파이썬판, 원본). 화면 frontend/staff/demo_flow_core.js는 상태 이름·읽기 함수·단추 힌트만 같은 규칙을 쓴다.

- 1단계(읽기): 상태 이름(ST)·묶음(G)·고객소통처 이름(DESK)·해시·추천 부서 → 담당 부서(dept_of)·보이는 민원(visible)·열 권한(can_read).
- 2단계: 처리 흐름 동작(배정·제출·확정 …)과 상태 바꾸기(set_status).
- 시연용(가상 계정·담당자 나누기·새 민원 처음 상태)은 dev.py에 있다(나중에 통째로 뺌).
- JS와 결과가 같아야 한다(같은 DB를 두 서버가 번갈아 써도 담당자·상태가 어긋나지 않게). 그래서 해시도 JS와 같은 32비트 계산이다.
"""
from __future__ import annotations

# ── 상태 이름(화면에 보이는 글 그대로, DB cases.jsonl status 칸 값) ──
ST = {
    "NEW": "새로 들어옴", "DEPT_PENDING": "부서 배정 중", "DEPT_SET": "부서 배정됨", "OWNER_PENDING": "담당자 배정 중",
    "OWNER_SET": "담당자 배정됨",  # 옛 저장분 옮기기용으로만 남김(맡으면 바로 답변 작성 중)
    "WRITING": "답변 작성 중", "SUBMITTED": "제출됨", "RECHECK": "재확인 필요", "RECLASS": "재분류 요청",
    "APPROVED": "승인됨", "ANSWERED": "답변됨",
}
# 규칙이 보는 묶음: AT_DESK = 고객소통처 손(부서 없음), IN_DEPT = 부서 손(제출 전), CLOSED = 확정 뒤
G = {
    "AT_DESK": [ST["NEW"], ST["DEPT_PENDING"], ST["RECLASS"]],
    "IN_DEPT": [ST["DEPT_SET"], ST["OWNER_PENDING"], ST["WRITING"]],
    "CLOSED": [ST["APPROVED"], ST["ANSWERED"]],
}
DESK = "고객소통처"

def js_hash(s: str) -> int:
    """JS demo_flow_core.js hash와 같은 값: h = h*31 + 글자 코드(32비트로 자름), 끝에 부호 없는 정수로.
    인자 s = 아무 글(민원 번호 + ':owner' 등) / 반환 = 0 ~ 2^32-1 정수"""
    h = 0
    for ch in str(s):
        c = ord(ch)
        if c > 0xFFFF:                       # JS는 이런 글자를 두 칸(서로게이트)으로 보고 앞 칸 코드만 씀
            c = 0xD800 + ((c - 0x10000) >> 10)
        h = (h * 31 + c) & 0xFFFFFFFF        # Math.imul(h, 31) + c 를 32비트로
    return h


def dept_of(row: dict) -> str:
    """민원 행의 추천 부서 → 담당 부서. 추천이 없거나 '업무 외'면 고객소통처가 직접 안내.
    인자 row = 민원 행(store.rows()의 한 줄, dept = {'부서', '사업'} 또는 None) / 반환 = 부서 이름"""
    d = (row.get("dept") or {}).get("부서") if isinstance(row.get("dept"), dict) else None
    return DESK if not d or d == "업무 외" else d


def visible(S: dict, rows: list[dict], dept: str) -> list[dict]:
    """이 부서가 목록에서 볼 민원 행. 고객소통처는 전부, 부서는 자기 부서로 배정된 것만.
    인자 S = 흐름 상태, rows = 민원 행들, dept = 로그인한 사람 부서 / 반환 = 민원 행 목록"""
    return rows if dept == DESK else [r for r in rows if (S["items"].get(r["id"]) or {}).get("dept") == dept]


def can_read(S: dict, me: dict, cid: str) -> bool:
    """이 사람이 이 민원을 열어도 되나(화면 App.tsx locked와 같은 규칙).
    고객소통처는 전부 / 부서는 자기 부서 민원 중 내 담당이거나, 담당자를 정하는 단계(부서 배정됨·담당자 배정 중)거나, 끝난 민원.
    인자 S = 흐름 상태, me = 로그인 계정, cid = 민원 번호 / 반환 = 열 수 있으면 True"""
    it = S["items"].get(cid)
    if not it:
        return False
    if me["dept"] == DESK:
        return True
    if it.get("dept") != me["dept"]:
        return False
    return it.get("owner") == me["id"] or it.get("status") in (ST["DEPT_SET"], ST["OWNER_PENDING"]) or it.get("status") in G["CLOSED"]


# ════════════════════════════════════════════════════════════════════
# 2단계: 처리 흐름 동작(demo_flow_core.js 그대로 옮김). 동작 함수는 성공하면 None, 실패하면 까닭 글(화면에 그대로 보임)을 돌려준다.
#  상태(status)는 set_status로만 바꾼다 — assign·take·submit 등은 자기 일(부서·담당자·제출 기록·알림)만 하고, 화면이 이어서 status를 부른다.
#  인자 공통: S = 흐름 상태 {'items', 'notes', 'owners'}, cid = 민원 번호, role = 로그인한 사람 부서, now = 시각(ms)
# ════════════════════════════════════════════════════════════════════
import math
import re

ORDER = [ST["NEW"], ST["DEPT_PENDING"], ST["DEPT_SET"], ST["OWNER_PENDING"], ST["WRITING"], ST["SUBMITTED"],
         ST["RECHECK"], ST["RECLASS"], ST["APPROVED"], ST["ANSWERED"]]          # 담당자 배정됨은 뺌(맡으면 바로 답변 작성 중)
WORKING = [*G["IN_DEPT"], ST["RECHECK"]]   # 부서가 손대는 동안(제출·연장·재분류)
OPEN = [*G["AT_DESK"], *WORKING]            # 처리가 아직 열린 상태

# 12-20 사용자 1: 목록은 이름으로 부름(GET /api/rows?list=…) — 어느 민원이 드는지는 여기서 정함(화면 목록 셈과 같은 규칙, 흐름 상태만 씀)
LEGAL_GAP = 2   # 법정 처리기한 = 내부 회신기한 + 2일(화면 dev/Dev.tsx LEGAL_GAP과 같음, 시연 자료 처리기한이 다 지나서)
LISTS = ("inbox", "status", "due", "past", "mine", "team")


def _hot(n) -> bool:
    return n is not None and n <= 2                       # 지남 또는 D-2 이내


def urgent(it: dict) -> bool:
    """회신기한(작성 중일 때) 또는 처리기한(답변됨 전)이 지났거나 D-2 이내(화면 Home.tsx urgent와 같음)."""
    d, s = it.get("due_in"), it.get("status")
    return (s in WORKING and _hot(d)) or (s != ST["ANSWERED"] and d is not None and _hot(d + LEGAL_GAP))


def list_ids(S: dict, rows: list, who: dict, name: str) -> list[str] | None:
    """목록 이름 → 그 목록에 드는 민원 번호(민원 표 차례, 내가 볼 수 있는 것 중). 없는 이름이면 None.
    inbox = 받은 민원(고객소통처는 전부, 부서는 작성 중·재확인·제출됨) / status = 답변됨 뺀 전부 / due = 그중 기한 급한 것(urgent)
    past = 처리 끝난 것(승인됨·답변됨) / team = 부서 작성 중·제출됨 / mine = 그중 내가 맡은 것"""
    if name not in LISTS:
        return None
    desk = who["dept"] == DESK
    out = []
    for r in visible(S, rows, who["dept"]):
        it = S["items"].get(r["id"]) or {}
        s = it.get("status")
        work = s in WORKING or s == ST["SUBMITTED"]
        hit = {"inbox": desk or work, "status": s in ORDER and s != ST["ANSWERED"], "due": s in ORDER and s != ST["ANSWERED"] and urgent(it),
               "past": s in G["CLOSED"], "team": work, "mine": work and it.get("owner") == who["id"]}[name]
        if hit:
            out.append(r["id"])
    return out
MISSING = object()                           # 몸통에 칸이 아예 없음(JS undefined)


def js_num(v=MISSING) -> float:
    """JS의 +v와 같은 숫자 바꾸기: 칸 없음 → NaN, null·'' → 0, 숫자 글 → 숫자, 그 밖 → NaN."""
    if v is MISSING:
        return math.nan
    if v is None or v == "" or v is False:
        return 0.0
    if v is True:
        return 1.0
    try:
        return float(v)
    except (TypeError, ValueError):
        return math.nan


def _due(v, cur):
    """내부 회신기한 값: 숫자로 읽히면 그 값(정수면 int), 아니면 지금 값 그대로(JS Number.isFinite(+dueIn) ? +dueIn : it.due_in)."""
    n = js_num(v)
    return (int(n) if n == int(n) else n) if math.isfinite(n) else cur


def note(S: dict, to: str, cid: str, kind: str, now: int, to_user: str | None = None) -> None:
    """알림 한 줄을 S['notes']에 더함. to = 받는 부서(또는 고객소통처), to_user = 받는 사람 계정(있으면 그 사람만), by는 API가 채움."""
    S["notes"].append({"to": to, "toUser": to_user or None, "by": None, "cid": cid, "kind": kind, "at": now, "read": False})


def owner_of(S: dict, dept: str | None):
    """그 부서 사람이 한 명이면 그 계정, 아니면 None."""
    ids = (S.get("owners") or {}).get(dept or "", []) if dept else []
    return ids[0] if len(ids) == 1 else None


def desk_kind(row: dict | None):
    """고객소통처가 손대는 민원 갈래: 'out' = 업무 외 안내, 'pick' = 부서를 정해야 함, None = 보통(추천 부서가 있음)."""
    d = ((row or {}).get("dept") or {}).get("부서") if isinstance((row or {}).get("dept"), dict) else None
    if d and d != "업무 외":
        return None
    return "out" if (row or {}).get("group") == "업무 외" else "pick"


def _desk_held(it: dict | None) -> bool:
    """아직 고객소통처 손인가(부서가 없거나 고객소통처)."""
    return bool(it) and (it.get("dept") is None or it.get("dept") == DESK)


def _hist(it: dict, now: int, what: str) -> None:
    """처리 기록 한 줄 더하기."""
    it.setdefault("hist", []).append({"at": now, "what": what})


def assign(S, cid, role, dept, due_in, now):
    """배정(고객소통처): 고객소통처 손에 있는 민원을 부서에 넘김(담당자는 비움, 부서가 정함). 부서에 '새 민원 배정' 알림."""
    it = S["items"].get(cid)
    if not it: return "민원 없음"
    if role != DESK: return "배정은 고객소통처만"
    if it.get("status") not in G["AT_DESK"]: return "이미 배정됨"
    if not dept: return "부서를 고르세요"
    it.update({"dept": dept, "owner": None, "due_in": _due(due_in, it.get("due_in"))}); _hist(it, now, f"배정 → {dept}")
    note(S, dept, cid, "새 민원 배정", now); return None


def route(S, row, role, dept, due_in, now):
    """'부서를 정해야 함' 민원(추천 부서가 없거나 업무 외인데 답변 갈래)을 부서에 배정(고객소통처)."""
    it = row and S["items"].get(row["id"])
    if not it: return "민원 없음"
    if role != DESK: return "배정은 고객소통처만"
    if desk_kind(row) != "pick" or not _desk_held(it): return "부서를 정해야 하는 민원이 아님"
    if it.get("status") not in OPEN: return "배정할 단계가 아님"
    if not dept: return "부서를 고르세요"
    if dept == DESK: return "고객소통처가 아닌 처리 부서를 고르세요"
    it.update({"dept": dept, "owner": None, "due_in": _due(due_in, it.get("due_in"))}); _hist(it, now, f"배정 → {dept}")
    note(S, dept, row["id"], "새 민원 배정", now); return None


def guide(S, row, role, text, now):
    """업무 외 안내 확정(고객소통처, 제출 없는 갈래): final = {text, at, guide: True}."""
    it = row and S["items"].get(row["id"])
    if not it: return "민원 없음"
    if role != DESK: return "업무 외 안내 확정은 고객소통처만"
    if desk_kind(row) != "out" or not _desk_held(it): return "업무 외 안내 민원이 아님"
    if it.get("status") not in OPEN: return "안내를 확정할 단계가 아님"
    if not text or not str(text).strip(): return "안내 글이 비어 있어요"
    it.update({"dept": DESK, "owner": owner_of(S, DESK), "final": {"text": text, "at": now, "guide": True}}); _hist(it, now, "업무 외 안내 확정")
    return None


def take(S, cid, role, user, now):
    """민원 담당하기(배정된 부서 사람): 담당자 = 나."""
    it = S["items"].get(cid)
    if not it: return "민원 없음"
    if role == DESK or role != it.get("dept"): return "배정된 부서 사람만 맡을 수 있음"
    if it.get("status") not in (ST["DEPT_SET"], ST["OWNER_PENDING"]): return "담당자를 정할 단계가 아님"
    if not user: return "로그인한 사람만 맡을 수 있음"
    it["owner"] = user; _hist(it, now, "담당 → " + user)
    return None


def submit(S, cid, role, text, duty_left, now):
    """초안 제출(배정된 부서): sub = {text, at}. 고객소통처에 '초안 제출' 알림. duty_left = 남은 책임 문장 확인 수(서버는 0)."""
    it = S["items"].get(cid)
    if not it: return "민원 없음"
    if role != it.get("dept"): return "배정된 부서만 제출"
    if it.get("status") not in WORKING: return "제출할 단계가 아님"
    if duty_left > 0: return f"책임 문장 확인 {duty_left}개가 남아 제출할 수 없어요"
    it["sub"] = {"text": text, "at": now}; _hist(it, now, "부서 초안 제출")
    note(S, DESK, cid, "초안 제출", now); return None


def reject(S, cid, role, memo, now):
    """보완 요청(고객소통처): 제출된 답변을 부서로 되돌림. memo = 보완할 점. 그 민원 담당자 개인에게 알림."""
    it = S["items"].get(cid)
    if not it: return "민원 없음"
    if role != DESK: return "보완 요청은 고객소통처만"
    if it.get("status") != ST["SUBMITTED"]: return "제출된 답변이 없음"
    if not memo or not str(memo).strip(): return "보완할 점을 적어 주세요"
    it["memo"] = str(memo).strip(); _hist(it, now, "보완 요청: " + str(memo).strip())
    note(S, it.get("dept"), cid, "보완 요청", now, it.get("owner")); return None


def confirm(S, cid, role, text, now):
    """최종 확정(고객소통처): final = {text, at}. 담당자 개인에게 '최종 확정' 알림."""
    it = S["items"].get(cid)
    if not it: return "민원 없음"
    if role != DESK: return "최종 확정은 고객소통처만"
    if it.get("status") != ST["SUBMITTED"]: return "제출된 답변이 없음"
    it["final"] = {"text": text, "at": now}; _hist(it, now, "최종 확정")
    note(S, it.get("dept"), cid, "최종 확정", now, it.get("owner")); return None


def answer(S, cid, role, now):
    """답변됨 처리(고객소통처): 승인됨 민원을 민원인에게 보냄(sent = {at}). 부서 담당자에게 '답변 완료' 알림(업무 외 안내는 없음)."""
    it = S["items"].get(cid)
    if not it: return "민원 없음"
    if role != DESK: return "답변됨 처리는 고객소통처만"
    if it.get("status") != ST["APPROVED"]: return "승인된 민원이 아님"
    it["sent"] = {"at": now}; _hist(it, now, "답변됨(민원인에게 보냄)")
    if it.get("dept") and it["dept"] != DESK:
        note(S, it["dept"], cid, "답변 완료", now, it.get("owner"))
    return None


# 기한 연장 금지 사유(시행령 제21조②): 단순 업무과중·담당자 지정 지연·부재
EXT_BANNED = re.compile(r"업무\s*(?:과중|량|가\s*많|폭주)|바빠|일이\s*많|인력\s*부족|담당자\s*(?:지정|부재|공석|휴가|출장|교체|없)|지정\s*지연|부재")


def extend(S, cid, role, days, reason, consent, now, code):
    """기한 연장(배정된 부서): 1차 7일 이내, 2차는 민원인 동의, 두 번까지. code = 법정 사유 번호 0~3(시행령 제21조①). 고객소통처에 알림."""
    it = S["items"].get(cid)
    if not it: return "민원 없음"
    if role != it.get("dept") or role == DESK: return "기한 연장은 배정된 부서만"
    if it.get("status") not in WORKING: return "연장할 단계가 아님"
    n = len(it.get("ext") or [])
    dn = js_num(days)
    d = math.floor(dn + 0.5) if math.isfinite(dn) else math.nan      # JS Math.round
    if n >= 2: return "연장은 두 번까지"
    if not (d >= 1): return "연장 일수를 입력하십시오"
    if n == 0 and d > 7: return "1차 연장은 7일 이내"
    if n == 1 and d > 30: return "연장 일수를 확인하십시오(30일 초과)"
    if code not in (0, 1, 2, 3) or isinstance(code, bool): return "연장 사유를 법령이 정한 네 가지 중에서 선택하십시오(시행령 제21조①)"
    if not reason or not str(reason).strip(): return "구체적 연장 사유를 입력하십시오"
    if EXT_BANNED.search(str(reason)): return "단순 업무과중, 담당자 지정 지연·부재는 연장 사유가 될 수 없습니다(시행령 제21조②)"
    if n == 1 and not consent: return "2차 연장은 민원인 동의가 필요합니다"
    r = str(reason).strip()
    it["ext"] = [*(it.get("ext") or []), {"n": n + 1, "days": d, "reason": r, "code": code, "consent": bool(consent), "at": now}]
    it["due_in"] = (it.get("due_in") or 0) + d; _hist(it, now, f"기한 연장 {n + 1}차 +{d}일: {r}")
    note(S, DESK, cid, "기한 연장 1차 사전 공유" if n == 0 else "기한 연장 2차(민원인 동의)", now); return None


def reclass(S, cid, role, why, suggest, now):
    """재분류 신청(배정된 부서, 「민원사무 처리지침」 제8조②): 부서·담당자를 비우고 고객소통처로 되돌림. 제출 글·보완 메모는 기록으로 옮김."""
    it = S["items"].get(cid)
    if not it: return "민원 없음"
    if role == DESK or role != it.get("dept"): return "재분류 신청은 배정된 부서만"
    if it.get("status") not in WORKING: return "재분류를 신청할 단계가 아님"
    if not why or not str(why).strip(): return "재분류 까닭을 적어 주세요"
    if suggest and (suggest == role or suggest == DESK): return "옮길 부서는 우리 부서·고객소통처가 아닌 다른 처리 부서로 골라 주세요"
    w = str(why).strip()
    rec = {"from": role, "why": w, "suggest": suggest or None, "at": now}
    if it.get("sub"): rec["sub"] = it["sub"]
    if it.get("memo"): rec["memo"] = it["memo"]
    it.pop("sub", None); it.pop("memo", None)
    it["reclass"] = [*(it.get("reclass") or []), rec]
    it.update({"dept": None, "owner": None}); _hist(it, now, "재분류 신청(" + role + "): " + w)
    note(S, DESK, cid, "재분류 신청", now); return None


def intake(S, cid, role, due_in, now):
    """새 민원 접수(고객소통처): 새로 들어옴(부서 없음)으로 넣고 고객소통처에 '새 민원 접수' 알림. due_in 없으면 7일."""
    if role != DESK: return "민원 접수는 고객소통처만"
    if cid in S["items"]: return "이미 있는 민원 번호"
    S["items"][cid] = {"status": ST["NEW"], "dept": None, "owner": None, "due_in": _due(due_in, 7), "hist": [{"at": now, "what": "새 민원 접수"}]}
    note(S, DESK, cid, "새 민원 접수", now); return None


# ── 상태 바꾸기 짝(STATUS_MOVES): 지금 상태(from) → 바꿀 상태(to), 바꿀 수 있는 사람(who), 그 전에 있어야 할 값(ready) ──
def _last_re(it):
    return (it.get("reclass") or [None])[-1]


_DESK_ONLY = lambda it, role: role == DESK                                   # noqa: E731
_THE_DEPT = lambda it, role: role != DESK and role == it.get("dept")        # noqa: E731
STATUS_MOVES = [
    {"from": [ST["NEW"]], "to": ST["DEPT_PENDING"], "who": _DESK_ONLY, "need": "고객소통처만"},     # 새 민원을 열어 봄
    {"from": G["AT_DESK"], "to": ST["DEPT_SET"], "who": _DESK_ONLY, "need": "고객소통처만",
     "ready": lambda it: bool(it.get("dept")) and it.get("dept") != DESK, "miss": "부서를 먼저 배정"},
    {"from": [ST["DEPT_SET"]], "to": ST["OWNER_PENDING"], "who": _THE_DEPT, "need": "배정된 부서 사람만"},   # 부서 사람이 열어 봄
    {"from": [ST["DEPT_SET"], ST["OWNER_PENDING"]], "to": ST["WRITING"], "who": _THE_DEPT, "need": "배정된 부서 사람만",
     "ready": lambda it: bool(it.get("owner")), "miss": "담당자를 먼저 정함"},
    {"from": WORKING, "to": ST["SUBMITTED"], "who": _THE_DEPT, "need": "배정된 부서만", "ready": lambda it: bool(it.get("sub")), "miss": "답변을 먼저 제출"},
    {"from": [ST["SUBMITTED"]], "to": ST["RECHECK"], "who": _DESK_ONLY, "need": "고객소통처만", "ready": lambda it: bool(it.get("memo")), "miss": "보완할 점을 먼저 적음"},
    {"from": [ST["SUBMITTED"]], "to": ST["APPROVED"], "who": _DESK_ONLY, "need": "고객소통처만", "ready": lambda it: bool(it.get("final")), "miss": "먼저 확정"},
    {"from": OPEN, "to": ST["APPROVED"], "who": _DESK_ONLY, "need": "고객소통처만",
     "ready": lambda it: bool((it.get("final") or {}).get("guide")), "miss": "업무 외 안내를 먼저 확정"},               # 업무 외 안내 확정
    {"from": [ST["APPROVED"]], "to": ST["ANSWERED"], "who": _DESK_ONLY, "need": "고객소통처만", "ready": lambda it: bool(it.get("sent")), "miss": "답변을 먼저 보냄"},
    {"from": WORKING, "to": ST["RECLASS"], "who": lambda it, role: bool(_last_re(it)) and _last_re(it)["from"] == role, "need": "재분류를 신청한 부서만",
     "ready": lambda it: bool(_last_re(it)) and it.get("dept") is None, "miss": "재분류를 먼저 신청"},
]


def set_status(S, cid, role, user, frm, to, now):
    """상태 바꾸기. frm = 화면이 보고 있던 지금 상태(주면 실제와 같아야 함), to = 바꿀 상태.
    반환: 실패 까닭(성공이면 None). '그새 …'로 시작하면 다른 사람이 먼저 바꾼 것(API는 409)."""
    it = S["items"].get(cid)
    if not it: return "민원 없음"
    if to not in ORDER: return "없는 상태"
    if frm and frm != it.get("status"): return f"그새 상태가 바뀌었어요(지금 '{it.get('status')}')"
    if it.get("status") == to: return "이미 그 상태"
    # 1) 이 짝(지금 → to)이 규칙에 있나
    mvs = [x for x in STATUS_MOVES if it.get("status") in x["from"] and x["to"] == to]
    if not mvs: return f"'{it.get('status')}'에서 '{to}'(으)로는 바꿀 수 없음"
    # 2) 이 사람이 바꿀 수 있나
    ok = [x for x in mvs if x["who"](it, role)]
    if not ok: return f"'{to}'(으)로 바꾸기는 {mvs[0]['need']}"
    # 3) 그 전에 있어야 할 값이 있나
    mv = next((x for x in ok if "ready" not in x or x["ready"](it)), None)
    if not mv: return f"'{to}'(으)로 바꾸려면 {ok[0]['miss']}"
    # 4) 바꾸고 기록
    it["status"] = to; _hist(it, now, "상태 → " + to + (f" ({user})" if user else ""))
    return None
