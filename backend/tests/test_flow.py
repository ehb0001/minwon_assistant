"""처리 흐름 규칙(api/flow.py) 시험. 모델·DB·서버 없이 메모리 상태 S만으로 돈다(돈 안 듦).
실행: cd backend && python -m pytest tests -q
한 민원이 새로 들어옴 → 부서 배정 → 담당 → 제출 → 확정 → 답변됨까지 가는 길과, 막혀야 하는 이동을 본다."""
from api import flow
from api.flow import DESK, ST

DEPT, OTHER, NOW = "이력관리처", "품질평가처", 1_700_000_000_000


def new_state():
    """민원 C1 하나가 새로 들어온 상태."""
    S = {"items": {}, "notes": [], "owners": {DEPT: ["u02"]}}
    assert flow.intake(S, "C1", DESK, flow.MISSING, NOW) is None  # 기한 칸 없음 → 7일(None이면 JS +null처럼 0)
    return S


def move(S, role, to, user=None):
    return flow.set_status(S, "C1", role, user, None, to, NOW)


def to_writing(S):
    """새로 들어옴 → 부서 배정 중 → (배정) → 부서 배정됨 → (담당) → 답변 작성 중."""
    assert move(S, DESK, ST["DEPT_PENDING"]) is None
    assert flow.assign(S, "C1", DESK, DEPT, flow.MISSING, NOW) is None
    assert move(S, DESK, ST["DEPT_SET"]) is None
    assert flow.take(S, "C1", DEPT, "u02", NOW) is None
    assert move(S, DEPT, ST["WRITING"], "u02") is None


def test_intake():
    S = new_state()
    it = S["items"]["C1"]
    assert it["status"] == ST["NEW"] and it["dept"] is None and it["due_in"] == 7
    assert S["notes"][-1]["kind"] == "새 민원 접수"
    assert flow.intake(S, "C1", DESK, None, NOW) == "이미 있는 민원 번호"
    assert flow.intake(S, "C2", DEPT, None, NOW) == "민원 접수는 고객소통처만"


def test_full_path_to_answered():
    S = new_state()
    to_writing(S)
    assert flow.submit(S, "C1", DEPT, "초안", 0, NOW) is None
    assert move(S, DEPT, ST["SUBMITTED"]) is None
    assert flow.confirm(S, "C1", DESK, "최종", NOW) is None
    assert move(S, DESK, ST["APPROVED"]) is None
    assert flow.answer(S, "C1", DESK, NOW) is None
    assert move(S, DESK, ST["ANSWERED"]) is None
    it = S["items"]["C1"]
    assert it["status"] == ST["ANSWERED"] and it["final"]["text"] == "최종" and "sent" in it
    assert [n["kind"] for n in S["notes"]] == ["새 민원 접수", "새 민원 배정", "초안 제출", "최종 확정", "답변 완료"]


def test_no_skipping_states():
    S = new_state()
    assert "바꿀 수 없음" in move(S, DESK, ST["ANSWERED"])
    assert "바꿀 수 없음" in move(S, DESK, ST["WRITING"])


def test_ready_values_needed():
    S = new_state()
    assert move(S, DESK, ST["DEPT_PENDING"]) is None
    assert move(S, DESK, ST["DEPT_SET"]) == f"'{ST['DEPT_SET']}'(으)로 바꾸려면 부서를 먼저 배정"
    assert flow.assign(S, "C1", DESK, DEPT, flow.MISSING, NOW) is None
    assert move(S, DESK, ST["DEPT_SET"]) is None
    assert move(S, DEPT, ST["WRITING"]) == f"'{ST['WRITING']}'(으)로 바꾸려면 담당자를 먼저 정함"


def test_roles():
    S = new_state()
    assert "고객소통처만" in move(S, DEPT, ST["DEPT_PENDING"])
    assert move(S, DESK, ST["DEPT_PENDING"]) is None
    assert flow.assign(S, "C1", DEPT, DEPT, flow.MISSING, NOW) == "배정은 고객소통처만"
    assert flow.assign(S, "C1", DESK, DEPT, flow.MISSING, NOW) is None
    assert move(S, DESK, ST["DEPT_SET"]) is None
    assert flow.take(S, "C1", OTHER, "u05", NOW) == "배정된 부서 사람만 맡을 수 있음"
    assert flow.take(S, "C1", DESK, "u01", NOW) == "배정된 부서 사람만 맡을 수 있음"


def test_stale_view_conflict():
    S = new_state()
    assert move(S, DESK, ST["DEPT_PENDING"]) is None
    err = flow.set_status(S, "C1", DESK, None, ST["NEW"], ST["DEPT_SET"], NOW)
    assert err.startswith("그새 ")  # API는 409


def test_reject_and_recheck():
    S = new_state()
    to_writing(S)
    assert flow.submit(S, "C1", DEPT, "초안", 0, NOW) is None
    assert move(S, DEPT, ST["SUBMITTED"]) is None
    assert flow.reject(S, "C1", DESK, " ", NOW) == "보완할 점을 적어 주세요"
    assert flow.reject(S, "C1", DESK, "근거 조문 보강", NOW) is None
    assert move(S, DESK, ST["RECHECK"]) is None
    assert S["notes"][-1]["toUser"] == "u02"
    assert flow.submit(S, "C1", DEPT, "고친 초안", 0, NOW) is None  # 재확인 필요에서 다시 제출
    assert move(S, DEPT, ST["SUBMITTED"]) is None


def test_submit_blocked_by_duty_left():
    S = new_state()
    to_writing(S)
    assert flow.submit(S, "C1", DEPT, "초안", 2, NOW) == "책임 문장 확인 2개가 남아 제출할 수 없어요"


def test_reclass_back_to_desk():
    S = new_state()
    to_writing(S)
    assert flow.reclass(S, "C1", DEPT, "", None, NOW) == "재분류 까닭을 적어 주세요"
    assert flow.reclass(S, "C1", DEPT, "다른 부서 소관", DEPT, NOW).startswith("옮길 부서는")
    assert flow.reclass(S, "C1", DEPT, "다른 부서 소관", OTHER, NOW) is None
    it = S["items"]["C1"]
    assert it["dept"] is None and it["owner"] is None and it["reclass"][-1]["suggest"] == OTHER
    assert move(S, DEPT, ST["RECLASS"]) is None
    assert flow.assign(S, "C1", DESK, OTHER, flow.MISSING, NOW) is None  # 고객소통처가 다시 배정


def test_extend_rules():
    S = new_state()
    to_writing(S)
    assert flow.extend(S, "C1", DESK, 7, "자료 확인", False, NOW, 0) == "기한 연장은 배정된 부서만"
    assert flow.extend(S, "C1", DEPT, 7, "업무 과중", False, NOW, 0).startswith("단순 업무과중")  # 시행령 제21조②
    assert flow.extend(S, "C1", DEPT, 8, "현장 확인 필요", False, NOW, 0) == "1차 연장은 7일 이내"
    assert flow.extend(S, "C1", DEPT, 7, "현장 확인 필요", False, NOW, 0) is None
    assert S["items"]["C1"]["due_in"] == 14
    assert flow.extend(S, "C1", DEPT, 10, "현장 확인 필요", False, NOW, 0) == "2차 연장은 민원인 동의가 필요합니다"
    assert flow.extend(S, "C1", DEPT, 10, "현장 확인 필요", True, NOW, 0) is None
    assert flow.extend(S, "C1", DEPT, 1, "현장 확인 필요", True, NOW, 0) == "연장은 두 번까지"


def test_js_hash_matches_js():
    # JS demo_flow_core.js hash와 같은 계산(h*31 + 글자 코드, 32비트)
    assert flow.js_hash("") == 0
    assert flow.js_hash("a") == 97
    assert flow.js_hash("ab") == 97 * 31 + 98
