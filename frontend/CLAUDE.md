# frontend: Claude 작업 지침

맨 위 [CLAUDE.md](../CLAUDE.md)의 규칙을 함께 따른다. 화면 쓰는 법(사람용)은 [담당자 사용법](../docs/담당자_사용법.md), API는 [관리자 안내](../docs/관리자_안내.md) 4장.

## 구조
- `app/`: React 19 + Vite + Tailwind 4 + TypeScript. `npm run dev`(개발 서버, `/api`를 `BACKEND_URL`, 기본 `http://127.0.0.1:8774`로 넘김) · `npm run build`(→ `app/dist`, 백엔드가 같은 주소 `/`에 붙여 냄).
  - `src/App.tsx`: 주소(`#/…`)와 역할(고객소통처·부서)에 따라 화면을 고른다. 주소 꼴은 `src/lib/route.ts`.
  - `src/screens/`: 화면 하나씩(`Home` 고객소통처 대시보드, `Inbox` 부서 목록, `DeskList` 고객소통처 목록, `Review` 검토, `Past` 지난 민원, `Intake` 민원 넣기, `Gate` 없는 민원·열람 권한 없음 안내).
  - `src/components/`: 검토 화면 조각(단계 창 `CaseViews` — 창마다 파일은 `components/case/`(common·basic·law·past·kb·check), 화면들은 `CaseViews`에서 가져옴, 초안 `DraftSheet`, 다시 돌리기 `Rerun`, 상태 단추 `FlowActs`, 알림 `Bell` 등). `components/ui`는 shadcn 기본 부품.
  - `src/lib/staff.ts`: 아래 `staff/` 전역(`STAFF_STORE`, `FLOW`)을 React에 잇는 곳(`useSyncExternalStore`). 규칙을 여기서 다시 쓰지 않는다.
  - `src/dev/`: 시연·개발 전용(`Dev` 꼬리표, 상태 처음으로, 민원 넣기 목록, 기관 실제 답 비교). 운영으로 옮길 때 통째로 뺀다. 화면에 붙은 시연 표시는 `<Dev`, `(dev)`, `data-dev`로 찾는다. 시연용 화면 코드는 이 폴더에만 더한다.
- `staff/`: 화면 없이 도는 규칙 파일(classic script, 전역 변수). 빌드 때 사본 없이 그대로 복사되고 node 시험도 같은 파일을 본다.
  - `demo_flow_core.js`(`FLOW`): 상태 이름·차례(`ORDER`)·읽기 함수·단추 힌트. 상태를 바꾸는 진짜 판단은 서버 `backend/api/flow.py`다. 상태 이름·차례·해시를 바꾸면 두 파일을 같이 고친다.
  - `store_core.js`(`STAFF_STORE`): 저장 층. 흐름(상태·담당자·기한·알림)은 브라우저에 저장하지 않고 서버에서 받는다. 흐름 동작은 서버에 요청하고, 성공하면 그 민원을 다시 받고, SSE `case` 알림으로 맞춘다.
  - `lawflow_rows.js`: 서버 `GET /api/rows/{cid}`의 DB 표 행 → 화면 민원 행.
  - `staff_core.js`·`hitl_core.js`·`send.js`: 할 일·기록 꼴, 사람 확인 판단, 보낼 글(번호표 지우기, 빈칸이 남으면 막기).
- `fonts/`: IBM Plex Sans KR(바깥 글꼴을 부르지 않는다).

## 함정
- **규칙 파일은 HMR이 안 된다.** `staff/*.js`를 고치면 개발 서버가 탭 전체를 새로고침한다. `staff.ts`의 타입은 `any`라, 전역 함수 이름을 바꾸면 tsc가 못 잡는다. 부르는 곳을 grep으로 찾는다.
- 빈칸 표시는 두 꼴이 있다. lawflow 초안(`backend/lawflow/draft.py`)은 `[담당자 작성: …]`을 쓰고, `hitl_core.js`가 빈칸을 나눌 때는 `[담당자 기입: …]`을 쓴다. 화면 검사(`staff_core.js` `NEED`)와 보내기 막기(`send.js`)는 둘 다 같은 빈칸으로 센다. 새 꼴을 더하면 세 곳을 같이 고친다.
- 브라우저 `localStorage`에는 화면 배치·최근 연 민원(`dept:recent:<아이디>`)·검토 표시 같은 사람별 기억만 둔다. 민원 상태·결과는 서버가 원본이다.
- 개발 서버는 파일 감시를 폴링으로 한다(`vite.config.ts`, 이 서버에서 감시 한도에 걸렸음).
- `tsconfig.app.json`이 안 쓰는 변수·인자를 오류로 본다. `npm run build`는 tsc부터 돌리므로 여기서 막힌다.
- node·npm이 `PATH`에 없으면 설치된 곳(예 conda의 `bin`)을 `PATH`에 넣고 돌린다.

## 점검
- `cd app && npx tsc --noEmit -p tsconfig.app.json` (화면 코드를 고쳤을 때). `-p .`는 `tsconfig.json`이 `files: []`라 아무것도 검사하지 않는다
- `node --check staff/<파일>.js`, 보낼 글 규칙을 고쳤으면 `node --test staff/send_tel.test.js`
