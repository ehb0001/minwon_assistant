"""업무 판정 work 칸 꼴 시험(api/store.py). 모델·DB·서버 없이 돈다.
12-21: 담당자가 업무 판정을 고치면 work 칸이 목록으로 저장되어, 그 부서 목록(GET /api/rows?list=…)과 화면이 글로 읽다가 깨졌다.
이제 저장할 때 AI와 같은 글 꼴로 바꾸고(work_text), 읽는 쪽은 옛 목록 꼴도 받는다."""
from api import store

AI = "축산물 이력관리(이력번호 조회가 안 됨) → 이력번호 조회는 이력관리 업무 / 민원·질의 응대(조회 방법) → 안내 요청"


def test_ai_text_names():
    assert store._work_names(AI) == [{"name": "축산물 이력관리"}, {"name": "민원·질의 응대"}]
    assert store._work_names(None) == [] and store._work_names("") == []


def test_staff_edit_becomes_ai_form():
    items = [{"name": "축산물 이력관리", "quote": "이력번호 조회가 안 됨", "why": "이력번호 조회는 이력관리 업무"},
             {"name": "민원·질의 응대", "quote": "조회 방법", "why": "안내 요청"}]
    assert store.work_text(items) == AI


def test_staff_edit_without_why_or_quote():
    t = store.work_text([{"name": "스마트축산", "quote": "센서", "why": ""}, {"name": "기관 관련", "quote": ""}, {"name": " "}])
    assert t == "스마트축산(센서) → / 기관 관련"
    assert store._work_names(t) == [{"name": "스마트축산"}, {"name": "기관 관련"}]


def test_old_list_form_still_reads():
    assert store._work_names([{"name": "축산물 품질평가", "quote": "등급"}]) == [{"name": "축산물 품질평가"}]
