// 담당자 화면 앱 뼈대(12-05 plan_1205 조각 3): 주소 경로 + 공통 위 줄(시연용 띠·화면 이동·역할 고르기) + 세 화면
//   #/inbox 받은 민원 | #/review/:cid 검토 | #/confirm/:cid 확정(고객소통처, 조각 7) | #/feedback 환류(고객소통처, 조각 7). 예전 주소 #C003은 검토로.
// 역할은 저장 층(store_core.js, 옛 화면과 같은 'demo:flow' 키)에 있고, 화면은 useSyncExternalStore로 구독한다.
import * as React from "react";
import { TooltipProvider } from "@/components/ui/tooltip";
import { DemoBand, SideNav } from "@/components/AppBar";
import { InboxScreen } from "@/screens/Inbox";
import { ReviewScreen } from "@/screens/Review";
import { FeedbackScreen } from "@/screens/Feedback";
import { DeskOnly, LoginFirst, NoAccess, NoPick, NotFound } from "@/screens/Gate";
import { DESK_LIST_KEYS, hrefOf, useRoute, type DeskListKey } from "@/lib/route";
import { OpenListScreen, PastListScreen, PastScreen } from "@/screens/Past";
import { DeskHome } from "@/screens/Home";
import { DeskListScreen } from "@/screens/DeskList";
import { IntakeScreen } from "@/screens/Intake";
import { BY_ID, DEV, F, canSee, isDesk, personMode, store, unowned, useSnap } from "@/lib/staff";
import { clearRecent } from "@/lib/recent";
import { inboxFilter } from "@/lib/inboxFilter";
import { resetIfAsked } from "@/dev/ResetFlow";

resetIfAsked();  // 주소 끝 #reset(시연판만): dev/ResetFlow.tsx

export default function App() {
  React.useEffect(() => { const on = () => resetIfAsked(); window.addEventListener("hashchange", on); return () => window.removeEventListener("hashchange", on); }, []);
  const route = useRoute();
  const snap = useSnap();
  const role: string = snap.role, flow = snap.flow;
  // 12-11 사용자 1: 마지막에 연 민원은 역할·계정이 바뀌면 비움 — 로그인을 바꾸거나 '가상 상태 처음으로'(역할이 고객소통처로 돌아감)를 누르면 지난 사람의 민원으로 가지 않게
  const who = `${role}|${flow.user || ""}`;
  const [lastCid, setLastCid] = React.useState<string | null>(null);
  const cid = route.name === "review" || route.name === "confirm" ? route.cid : null;
  // 12-20: 목록 행이 없어도(알림·주소로 바로 연 민원) 흐름 상태(서버 /api/flow)로 볼 수 있나 정하고, 행은 NeedFull이 받음
  const r = cid && flow.items[cid] ? { id: cid } : null;
  const ok = !!(r && canSee(flow, role, r.id));
  // 12-11 사용자 1: 부서 사람이 남의 담당(처리 안 끝난) 민원을 주소로 열면 제목줄만, 본문 대신 '권한 없음'
  //  12-11 사용자 1: 단 담당자 없는 민원(부서 배정됨·담당자 배정 중, unowned)은 그 부서 누구나 열 수 있음
  const locked = !!(ok && r && personMode(flow, role) && (flow.items[r.id] || {}).owner !== flow.user && !F.G.CLOSED.includes((flow.items[r.id] || {}).status) && !unowned(flow.items[r.id]));
  React.useEffect(() => { setLastCid(ok && !locked && cid ? cid : null); }, [who]);  // eslint-disable-line react-hooks/exhaustive-deps
  React.useEffect(() => { if (ok && !locked && cid) setLastCid(cid); }, [ok, locked, cid]);
  // 12-11 사용자 1: 계정을 바꾸면(로그인·로그아웃) 브라우저의 사람별 화면 기억만 비움 — 최근 연 민원, 옛 목록 거르기, 두 창 비율, 접힘·보기 기억.
  //  주소는 홈으로. 진행상태·배정·고친 초안·검토 표·등록 민원은 모든 가상 계정이 같이 쓰는 자료라 그대로(지우면 계정끼리 이어 보는 시연이 끊김). 처음 열 때는 안 지움
  const prevUser = React.useRef(flow.user);
  React.useEffect(() => {
    if (prevUser.current === flow.user) return;
    prevUser.current = flow.user;
    // 12-11 사용자 1 "계정 바꾸고 검토 중인 민원 누르니 073 열림": 주소가 지난 계정의 민원(#/review/C073)에 남아 있으면
    //  위 [who] 효과가 그 민원을 마지막에 연 민원으로 다시 잡음 → 계정이 바뀌면 홈으로 보내고 마지막 민원도 비움(이 효과가 뒤에 돌아 null이 이김)
    setLastCid(null);
    if (location.hash !== "#/inbox") location.hash = "#/inbox";
    clearRecent(); inboxFilter.set(null); store.clearUi();
    try { localStorage.removeItem("dept:paneRatio"); } catch { /* 저장소 못 열면 그대로 */ }
  }, [flow.user]);
  const shown = lastCid && canSee(flow, role, lastCid) ? lastCid : null;

  let body: React.ReactNode;
  if (!flow.user) body = <LoginFirst />;  // 12-11 사용자 1: 로그아웃이면 본문은 로그인 안내만
  else if (route.name === "inbox" && isDesk(role)) body = <DeskHome flow={flow} role={role} />;  // 12-11 사용자 1: 고객소통처 홈 = 대시보드만
  else if (route.name === "inbox" || (route.name === "feedback" && !DEV)) body = <InboxScreen flow={flow} role={role} />;  // 12-07: 환류는 이번 범위 밖, ?dev에서만
  else if (route.name === "list" && (DESK_LIST_KEYS as string[]).includes(route.key)) body = isDesk(role)  // 12-11 사용자 1: 고객소통처 목록(대시보드 판마다), 부서 사람은 홈으로
    ? <DeskListScreen key={hrefOf(route)} flow={flow} role={role} which={route.key as DeskListKey} q={route.q} /> : <InboxScreen flow={flow} role={role} />;
  else if (route.name === "list" && route.key !== "past") body = personMode(flow, role)  // 12-11 왼쪽 '목록': 지난 민원과 같은 틀(부서 사람). 그 밖엔 옛 상자 하나
    ? <OpenListScreen flow={flow} role={role} which={route.key as "mine" | "team"} /> : <InboxScreen flow={flow} role={role} only={route.key as "mine" | "team"} />;
  else if (route.name === "list") body = <PastListScreen flow={flow} role={role} />;
  else if (route.name === "past") body = <NeedFull cid={route.cid}><PastScreen flow={flow} role={role} cid={route.cid} /></NeedFull>;
  else if (route.name === "feedback") body = isDesk(role) ? <FeedbackScreen /> : <DeskOnly what="feedback" />;
  else if (route.name === "intake") body = isDesk(role) ? <IntakeScreen /> : <DeskOnly />;  // 12-13 사용자 1: 민원 넣기는 고객소통처만
  else if (route.name === "review" && !cid) body = <NoPick home={isDesk(role) ? "대시보드" : personMode(flow, role) ? "나의 업무" : "받은 민원"} />;
  else if (!r) body = <NeedFull cid={cid || ""}>{null}</NeedFull>;  // 흐름에 없음(남의 부서·없는 민원) → 서버 답(403·404)으로 가름
  else if (!ok) body = <NoAccess cid={r.id} role={role} />;
  // 12-11 사용자 1: 옛 확정 화면은 안 씀 — 옛 주소(#/confirm/C…)로 와도 검토 화면을 보임(확정 작업은 나중에 검토 화면으로 합침)
  else body = <div className="min-h-0 flex-1">{locked ? <NeedFull cid={r.id} light><ReviewScreen cid={r.id} locked /></NeedFull> : <NeedFull cid={r.id}><ReviewScreen cid={r.id} /></NeedFull>}</div>;  // 12-20: 권한 없는 민원은 요약 행만(서버도 전체는 403)

  return (
    <TooltipProvider delayDuration={250}>
      <div className="flex h-full flex-col">
        <DemoBand />
        <div className="flex min-h-0 flex-1">
          <SideNav route={route} role={role} lastCid={shown} flow={flow} />
          <div className="flex min-w-0 flex-1 flex-col">{body}</div>
        </div>
      </div>
    </TooltipProvider>
  );
}

// 12-20 사용자 1: 민원 행을 받은 뒤 화면을 그림. 보통은 전체 행(store.ensure → GET /api/rows/{cid}), light면 요약 행만(권한 없는 민원 제목줄).
//  서버가 403이면 '권한 없음', 404면 '없는 민원'
function NeedFull({ cid, light, children }: { cid: string; light?: boolean; children: React.ReactNode }) {
  const row = BY_ID[cid], ready = !!row && (light || !row.partial);
  const [fail, setFail] = React.useState<number | null>(null);
  React.useEffect(() => {
    setFail(null);
    const p: Promise<any> = light ? (BY_ID[cid] ? Promise.resolve({ ok: true }) : store.loadSummary([cid]).then((n: number) => (n ? { ok: true } : { ok: false, status: 403 }))) : store.ensure(cid);
    p.then((x: any) => { if (!x.ok) setFail(x.status ?? 0); });
  }, [cid, light, ready]);  // 늘 부름: 이미 받은 민원이면 최근 캐시 차례만 앞으로(store.ensure)
  if (fail === 404) return <NotFound cid={cid} />;
  if (fail === 403) return <NoAccess cid={cid} />;
  if (ready) return <>{children}</>;
  return <main className="p-10 text-base text-g800" aria-busy={fail == null}>{fail != null ? `${cid}: 민원 자료를 받지 못했어요. 새로고침해 보세요.` : "민원 자료를 받는 중…"}</main>;
}
