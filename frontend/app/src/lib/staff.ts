// 저장 층(store_core.js, 전역 STAFF_STORE)과 흐름 규칙(demo_flow_core.js, 전역 FLOW)을 React에 잇는다(12-05 plan_1205 조각 3).
// 규칙은 여기서 다시 쓰지 않는다. 저장 층은 이 파일에서 한 번만 만들고, 화면은 useSyncExternalStore로 구독한다.
/* eslint-disable @typescript-eslint/no-explicit-any */
import * as React from "react";

declare const STAFF_STORE: any;
declare const FLOW: any;

export const F: any = typeof FLOW !== "undefined" ? FLOW : (window as any).FLOW;
export const D: any[] = (window as any).STAFF || [];
export const BY_ID: Record<string, any> = Object.fromEntries(D.map((r) => [r.id, r]));

// localStorage를 못 쓰는 브라우저(막힘·사생활 창)에서도 화면은 뜨게: 메모리 저장소로 대신(이 탭을 닫으면 사라짐)
function storageOrMemory(): Storage {
  try { const s = window.localStorage; const k = "staff:__probe"; s.setItem(k, "1"); s.removeItem(k); return s; }
  catch {
    const m = new Map<string, string>();
    return {
      get length() { return m.size; },
      key: (i: number) => [...m.keys()][i] ?? null,
      getItem: (k: string) => (m.has(k) ? m.get(k)! : null),
      setItem: (k: string, v: string) => { m.set(k, String(v)); },
      removeItem: (k: string) => { m.delete(k); },
      clear: () => m.clear(),
    } as Storage;
  }
}

// 서버판 기능(12-05 조각 8, 결정 5 '?dev'): 주소에 ?dev가 있고 시연판(STAFF_DEMO·file://)이 아닐 때만 복사·안 씀 기록을 옛 화면처럼 /api/feedback으로 보낸다.
// 그 밖에는 이 브라우저(staff:log)에만 남는다(묶음·정적 서버). /api가 없거나 실패하면 옛 화면과 같은 갈래: 기록을 못 남긴 것이라 복사하지 않는다(저장 층이 막음).
export const DEV: boolean = /[?&]dev(?:[=&]|$)/.test(location.search);
export const DEMO_MODE: boolean = !!(window as any).STAFF_DEMO || location.protocol === "file:";
export const SERVER_FEEDBACK: boolean = DEV && !DEMO_MODE;
async function postFeedback(rec: any): Promise<boolean> {
  const r = await fetch("/api/feedback", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(rec) });
  return !!(await r.json()).ok;
}

// 12-20 사용자 1: 대시보드·목록 숫자를 서버와 다시 맞추는 간격(이벤트를 놓쳤을 때 대비). 상태 바뀜·민원 들어옴은 이벤트로 바로 바뀜
export const REFRESH_MS = 5 * 60e3;
// 12-11 사용자 1: 두 판(가벼움·빡셈) 갈래와 기록의 판 이름은 지움 — 가벼운 판 규칙 하나(hitl_core needPick)
const S_: any = typeof STAFF_STORE !== "undefined" ? STAFF_STORE : (window as any).STAFF_STORE;
export const store: any = S_.create({
  storage: storageOrMemory(),
  D,
  byId: BY_ID,  // 12-13 사용자 1: 같은 객체를 나눠 씀 — 페이지를 연 뒤 들어온 민원 행(store_core putRow)이 화면 BY_ID에도 바로 보이게
  depts: (window as any).STAFF_DEPTS || null,
  flow: (window as any).STAFF_FLOW || null,  // 12-20: 서버 흐름 상태(GET /api/flow, main.tsx가 놓음)  // 12-20: 서버 부서 목록(GET /api/boot, main.tsx가 놓음)
  meta: (window as any).STAFF_META || {},
  demo: (window as any).STAFF_DEMO || null,
  post: SERVER_FEEDBACK ? postFeedback : null,
  refreshMs: REFRESH_MS,
});
// 점검 창구(반대검토 위험 8): 읽기만. 역할 바꾸기·글 고치기는 화면을 실제로 눌러서 한다
(window as any).__STAFF_TEST__ = store.testView();

export function useSnap(): any {
  return React.useSyncExternalStore(store.subscribe, store.getSnapshot);
}

export const isDesk = (role: string) => role === F.DESK;
// 12-20 사용자 1: 목록은 이름으로 부름(GET /api/rows?list=…). 어느 민원이 드는지는 서버가 정하고(backend flow.list_ids), 흐름 상태가 바뀌면
//  (상태·부서·담당자·기한) 번호만 다시 물어 새로 든 행만 더 받음. 반환 rows = 그 목록 요약 행(서버 차례), loading = 아직 처음 받는 중
export type ListName = "inbox" | "status" | "due" | "past" | "mine" | "team";
export function useList(name: ListName): { rows: any[]; loading: boolean } {
  const snap = useSnap(), ver = store.rowsVer();
  const sig = React.useMemo(() => Object.entries((snap.flow && snap.flow.items) || {}).map(([k, it]: [string, any]) => `${k}${it.status}${it.dept}${it.owner}${it.due_in}`).join(), [snap.flow]);
  React.useEffect(() => { store.loadList(name); }, [name, sig]);
  return React.useMemo(() => {
    const ids: string[] | null = store.listIds(name);
    return { rows: (ids || []).map((c) => BY_ID[c]).filter(Boolean), loading: !ids };
  }, [name, ver]);  // eslint-disable-line react-hooks/exhaustive-deps
}
// 12-20: 흐름 상태(서버 /api/flow, 민원 표 차례)의 민원 번호만 [{id}] — 목록 행이 없어도 FLOW.visible·inbox 같은 번호만 보는 규칙에 넘김
export const flowRows = (flow: any): { id: string }[] => Object.keys(flow.items || {}).map((id) => ({ id }));
// 12-09 사용자 1: 부서 사람으로 로그인한 첫 화면은 아직 안 끝난 민원(답변 검토 중·초안 제출·보완 요청). 처리 완료는 지난 자료라 따로 쪽에서 볼 예정
export const personMode = (flow: any, role: string) => !isDesk(role) && !!flow.user;
export const isOpenWork = (flow: any, r: any) => { const st = (flow.items[r.id] || {}).status; return F.WORKING.includes(st) || st === F.ST.SUBMITTED; };
// 이 역할이 이 민원을 볼 수 있나(FLOW.visible과 같은 규칙: 고객소통처는 전체, 부서는 배정분만)
// 12-13 사용자 1: 부서에 왔는데 아직 담당자가 없는 민원(부서 배정됨·담당자 배정 중) — 그 부서 누구나 목록에서 골라 열고 맡을 수 있음.
//  부서 사람이 부서 배정됨을 열면 담당자 배정 중으로 바뀌므로 둘 다 같아야 함(전에는 부서 배정됨만이라 한 번 열면 다시 못 열었음)
export const unowned = (it: any) => !!it && (it.status === F.ST.DEPT_SET || it.status === F.ST.OWNER_PENDING);
export const canSee = (flow: any, role: string, cid: string) => isDesk(role) || (flow.items[cid] || {}).dept === role;

// 소관 칸: 배정된 부서는 그대로, 아직 아니면 '미배정'(12-07 사용자 2: 부서는 고객소통처가 직접 정함, AI 추천을 보이지 않음)
export function deptText(flow: any, r: any): { text: string; rec: boolean } {
  const it = flow.items[r.id] || {}, k = F.deskKind(r);
  if (k === "out") return { text: "고객소통처, 업무 외 안내", rec: false };
  if (it.dept && !(k === "pick" && it.dept === F.DESK)) return { text: it.dept, rec: false };
  return { text: "미배정", rec: true };
}

// 내부 회신기한(서버 흐름 상태의 due_in): 끝난 민원은 없음
export function dueOf(flow: any, r: any): number | null {
  const it = flow.items[r.id];
  if (!it || F.G.CLOSED.includes(it.status) || it.due_in == null) return null;
  return it.due_in;
}
export const dueText = (n: number | null) => n == null ? "" : n < 0 ? `${-n}일 지남` : n === 0 ? "오늘" : `D-${n}`;
