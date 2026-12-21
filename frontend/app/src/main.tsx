import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";

// 12-20 사용자 1: 자료는 로그인 뒤에만, 민원별로 받는다(통째로 받던 /data.js·/lawflow.js는 없앰).
//  1) GET /api/me — 로그인 안 했으면 자료 없이 메인 화면만 그림(본문 = 로그인 안내 LoginFirst, 로그인은 왼쪽 아래 계정 칸 → 다시 열기)
//  2) GET /api/boot(조문 원문·보내기 규칙·답변 양식·판 정보·부서 목록)를 받아
//     옛 전역(window.STAFF·STAFF_ARTS …)에 놓은 뒤 화면 코드(App → lib/staff.ts가 이 전역으로 저장 층을 만듦)를 부름
//     + GET /api/flow(내가 볼 수 있는 민원의 흐름 상태, 글 없음). 목록 행은 여기서 받지 않음 — 화면마다 보는 민원 번호의 요약 행만
//     GET /api/rows?list=…로 받음(lib/staff.ts useList)
//  3) 민원을 열 때 그 민원 전체는 store.ensure(cid)가 GET /api/rows/{cid}로 받고 최근 20건만 들고 있음
const root = createRoot(document.getElementById("root")!);
const getJson = async (u: string) => { const r = await fetch(u, { credentials: "same-origin", cache: "no-store" }); if (!r.ok) throw Object.assign(new Error(u), { status: r.status }); return r.json(); };

/** 로그인 전: 민원 자료 없이 메인 화면을 그림(저장 층은 /api/me가 안 되면 사람 없음 → App 본문이 로그인 안내) */
async function bootEmpty() {
  const w = window as any;
  w.STAFF_ARTS = {}; w.STAFF_DEPTS = []; w.STAFF_META = {}; w.STAFF = []; w.STAFF_FLOW = {};
  const { default: App } = await import("./App");
  root.render(<StrictMode><App /></StrictMode>);
}

async function boot() {
  const me = await fetch("/api/me", { credentials: "same-origin", cache: "no-store" }).catch(() => null);
  if (!me || !me.ok) return bootEmpty();
  const [b, fl] = await Promise.all([getJson("/api/boot"), getJson("/api/flow")]);
  const w = window as any;
  w.STAFF_ARTS = b.arts || {}; w.STAFF_FORM = b.form; w.STAFF_META = b.meta || {}; w.STAFF_DEPTS = b.depts || [];
  if (b.demo) w.STAFF_DEMO = b.demo;
  if (b.rules) { w.STAFF_RULES = b.rules; if (typeof w.setSendRules === "function") w.setSendRules(b.rules); }
  w.STAFF = [];  // 행은 보는 목록이 받아 채움
  w.STAFF_FLOW = fl || {};  // 흐름 상태(진행상태·부서·담당자·기한, 글 없음) — 저장 층이 이걸로 시작
  const { default: App } = await import("./App");
  root.render(<StrictMode><App /></StrictMode>);
}
boot().catch((e) => {
  if (e && e.status === 401) { bootEmpty(); return; }  // 그새 세션이 풀림
  root.render(<p style={{ padding: 24 }}>자료를 받지 못했어요. 서버를 확인한 뒤 새로고침해 주세요.</p>);
});
