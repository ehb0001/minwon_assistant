# backend: Claude 작업 지침

맨 위 [CLAUDE.md](../CLAUDE.md)의 규칙(민원 글 밖으로 안 냄, 모델 부르는 실행은 먼저 묻기, db)을 함께 따른다. 실행 명령·API 목록·표 칸 뜻은 [관리자 안내](../docs/관리자_안내.md) 3~5장이 원본이다.

## 구조
- `env.py`: `handoff/.env`를 읽어 환경 변수에 채운다. 경로 키(`PATH_KEYS`)는 handoff 기준 절대 경로로 바꾼다. 새 경로 키를 만들면 여기와 `frontend/app/vite.config.ts`의 `PATH_KEYS`에 같이 넣는다.
- `api/`: FastAPI 서버(`uvicorn api.main:app --port 8774`). 모든 자료는 로그인(쿠키 `sid`) 뒤 `/api`로만 준다. 세션은 메모리에만 있어서 서버를 다시 켜면 다시 로그인해야 한다.
  - `main.py`: 경로마다 docstring에 하는 일·받는 값·출력을 적는다. 새 경로도 같은 꼴로 쓴다. `frontend/app/dist`가 있으면 `/`에 정적 파일로 붙인다(`FRONTEND_DIST`).
  - `web.py`: 응답 꼴(`ok`·`err`·`ApiError`), 로그인 세션(`SESSIONS`, 메모리), `need_login`·`need_case`·`body_of`. main.py와 dev.py가 같이 쓴다.
  - `edits.py`: 결과 고치기(`PUT …/yoji`·`law`·`draft`)가 표 행을 어떻게 바꾸는지. 경로·권한 확인은 main.py `edit_stage`.
  - `flow.py`: 처리 흐름 규칙의 원본(상태 이름, 동작, 권한, 해시).
  - `store.py`: DB 폴더 읽기·쓰기와 메모리 상태(`state()`가 cases·notes를 캐시). 쓰기는 임시 파일에 쓰고 이름을 바꿔 갈아 끼운다.
  - `runner.py`: 파이프라인을 따로 띄우고(`PYTHON_BIN -m lawflow.run`) 표준 출력의 `@@단계끝` 줄을 읽어 SSE `run` 알림을 보낸다.
  - `events.py`: SSE `GET /api/events` 하나로 `case`·`note`·`stage`·`run`·`reset` 알림.
  - `dev.py`: 시연용 전부(가상 계정, 담당자 나누기, 새 민원 처음 상태, 상태 처음으로, 시험 민원 목록, 기관 실제 답). 운영으로 옮길 때 `include_router(dev.router)` 한 줄과 함께 통째로 뺀다. 시연용 코드는 이 파일에만 더한다.
- `lawflow/`: 파이프라인. `python -m lawflow.run --input <민원.jsonl> [--ids …] [--from 단계 | --stages a,b] [--backup] [--repeat-check]`. 옵션 뜻은 `run.py` 맨 위 설명.
- `rag/`: lawflow가 쓰는 검색 도구(법령 색인, 참고 자료, 재순위). 재순위 모델 이름은 `config/models.json`의 `rerank`만 읽는다. 그 파일의 나머지 칸은 옛 파이프라인에서 남은 것이라 lawflow 동작과 무관하다.
- `tests/`: 흐름 규칙(`test_flow.py`)과 업무 판정 work 칸 꼴(`test_store_work.py`) 시험(모델·DB·서버 없이).

## 흐름 규칙 (`api/flow.py`)
- 화면 `frontend/staff/demo_flow_core.js`가 상태 이름·읽기 함수·해시를 같은 규칙으로 쓴다. 상태 이름, 차례(`ORDER`), 해시, 담당 부서 정하기를 바꾸면 두 파일을 같이 고치고 결과가 같은지 확인한다.
- 값은 JS 뜻을 따른다. 몸통에 칸이 아예 없으면 `MISSING`(JS undefined), `None`은 JS null이라 숫자로 0이 된다. 그래서 API는 `b.get("dueIn", flow.MISSING)`처럼 넘긴다. 시험에서도 '값 없음'은 `MISSING`으로 쓴다.
- 흐름 동작을 바꾸면 `tests/test_flow.py`에 그 경우를 더하고 `python -m pytest tests -q`.

## 파이프라인 (`lawflow/`)
- **단계별 모델·지시문은 `lawflow/config.json` 한 곳.** 지시문은 `lawflow/prompts/<이름>.md`. 지시문을 고칠 때는 있던 파일을 덮지 않고 아직 없는 새 이름으로 만든 뒤 config에서 가리킨다. 옛 판과 결과를 맞대 볼 수 있어야 하기 때문이다.
- 단계 차례와 '이 단계부터 다시 돌리면 함께 도는 단계'는 `run.py`의 `AFTER`.
- 업무 판정이 '업무 외'면 과거 민원~초안에서 모델을 부르지 않고 정형 안내(`templates.json`)를 넣는다. 요지가 없으면 법령·초안을 돌리지 않고 담당자에게 넘긴다.
- 각 단계는 앞 단계의 **지금 값**(담당자가 고친 값 포함)을 DB 표에서 읽는다(`run.py` `load_*`). 다시 돈 단계는 결과 표를 덮어쓰고, 처음 AI 결과(`init.jsonl`)는 그 민원을 처음 돌릴 때와 `--backup`으로 돌릴 때만 쓴다.
- 과거 민원 후보: `config.json` `past.source`가 `db`면 DB 표에서 읽는다. 후보 규칙(접수 전에 답이 나간 것, 업무 외 안내 뺌)은 `past.py` `db_pool` 설명.
- 모델 호출은 `llm.py` 한 곳. `ANTHROPIC_API_KEY`가 있으면 API, 없으면 claude 실행 파일(`LLM_BACKEND`, `CLAUDE_BIN`). 단계마다 실제로 답한 모델은 steps 표 `extra.served`에, 비용은 steps 표에 남는다.
- `config.json` `llm.memo`를 켜면 같은 입력의 첫 출력을 다시 쓴다. 흔들림을 잴 때는 `LAWFLOW_FRESH=1`.
- 법령 기준일은 `config.json` `data.law_date`(기본 '접수일': 그날 시행 중이던 판). 법령 새로 받기는 `python -m lawflow.law_refresh`(셈만) → `--write`.

## 함정
- `at` 칸은 AI가 쓰면 KST 글자('YYYY-MM-DD HH:MM'), 담당자가 고치면 ms 정수다. 읽을 때 둘 다 받는다.
- 기관 원답변(`answers.jsonl`, `complaints.qa`)은 파이프라인 입력에 넣지 않는다. 넣으면 AI가 답을 미리 보는 셈이 된다. 화면 API로도 내보내지 않는다(`store.HIDE_KEYS`).
- scope 표 `work` 칸은 늘 글 꼴(`이름(짚은 원문) → 까닭`, ` / `로 이음)이다. 담당자가 고친 목록은 `store.work_text`로 바꿔 저장한다. 목록 그대로 두면 목록 셈과 화면이 깨진다.
- 시험 58건은 판을 고르는 동안 열지 않고 아껴 둔 민원이다. 지시문을 고르거나 맞추는 데 쓰지 않는다.
