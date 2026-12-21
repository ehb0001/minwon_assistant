// 주소 경로(12-05 plan_1205 조각 3). 해시 주소라 file:// 묶음에서도 돈다.
//   #/inbox          받은 민원
//   #/review/C003    검토
//   #/review         검토(고른 민원 없음, 12-11 사용자 1: 빈 두 창 자리에 안내)
//   #/confirm/C003   확정(고객소통처)
//   #/feedback       환류(고객소통처: 승인 대기·무작위 다시 보기·환류 창고·판단 기록 내려받기, 조각 7)
//   #/list/mine|team|past  왼쪽 '목록' 셋(12-11 사용자 1): 내 담당·부서 민원 목록 하나, 지난 민원(과거 민원 자료)
//   #/list/status|due  고객소통처 '목록'(12-11 사용자 1): 표 하나 — 처리 현황(답변됨 뺀 전부)·기한 임박. 내가 할 일 = 처리 현황 + 상태 필터 5개. 옛 판마다 다섯(dept·work)은 합침
//   #/list/status?st=제출됨,재확인 필요&dept=이력관리처  위 목록 + 미리 고른 필터(대시보드 칸·줄을 눌러 들어올 때). 판 제목으로 들어오면 필터 없음
//   #/past/C012      지난 민원 한 건(원문·답변·처리결과)
//   #/intake         민원 넣기(고객소통처, 12-13 사용자 1: 제목·본문을 넣으면 새로 들어옴 + AI 전 단계)
//   #C003            예전 주소 → #/review/C003로 바꿔 씀
import * as React from "react";

export type ListKey = "mine" | "team" | "past" | DeskListKey;
export type DeskListKey = "status" | "due";
export const DESK_LIST_KEYS: DeskListKey[] = ["status", "due"];
export type ListQuery = Record<string, string[]>;
export type Route = { name: "inbox" } | { name: "feedback" } | { name: "intake" } | { name: "review" | "confirm" | "past"; cid: string } | { name: "list"; key: ListKey; q?: ListQuery };

// 필터 값은 쉼표로 이음(값에 쉼표가 없다고 봄: 상태·부서·업무·기한 구간 이름)
function parseQuery(s: string): ListQuery {
  const q: ListQuery = {};
  s.split("&").forEach((kv) => { const i = kv.indexOf("="); if (i < 1) return; const v = kv.slice(i + 1).split(",").map((x) => x.trim()).filter(Boolean); if (v.length) q[kv.slice(0, i)] = v; });
  return q;
}
const queryText = (q?: ListQuery) => { const p = Object.entries(q || {}).filter(([, v]) => v.length).map(([k, v]) => `${k}=${v.map(encodeURIComponent).join(",")}`); return p.length ? `?${p.join("&")}` : ""; };

export function parseHash(h: string): Route {
  const s = decodeURIComponent(h.replace(/^#/, "")).trim();
  const m = s.match(/^\/(review|confirm|past)\/(\S+)$/);
  if (m) return { name: m[1] as "review" | "confirm" | "past", cid: m[2] };
  const l = s.match(/^\/list\/(mine|team|past|status|due)(?:\?(.*))?$/);
  if (l) return { name: "list", key: l[1] as ListKey, q: parseQuery(l[2] || "") };
  if (s === "/feedback") return { name: "feedback" };
  if (s === "/intake") return { name: "intake" };
  if (s === "/review") return { name: "review", cid: "" };
  return { name: "inbox" };
}

export const hrefOf = (r: Route) => r.name === "inbox" || r.name === "feedback" || r.name === "intake" ? `#/${r.name}` : r.name === "list" ? `#/list/${r.key}${queryText(r.q)}` : (r.cid ? `#/${r.name}/${r.cid}` : `#/${r.name}`);

// 예전 주소·빈 주소를 새 꼴로(기록에 남지 않게 replace)
function normalize() {
  const s = decodeURIComponent(location.hash.replace(/^#/, "")).trim();
  const old = s.match(/^(C\d+)$/);
  const want = old ? `#/review/${old[1]}` : /^\/(inbox|feedback|intake|review|review\/\S+|confirm\/\S+|past\/\S+|list\/(mine|team|past|status|due)(\?.*)?)$/.test(s) ? null : "#/inbox";
  if (want && want !== location.hash) history.replaceState(null, "", want);
}

export function useRoute(): Route {
  const [h, setH] = React.useState(() => { normalize(); return location.hash; });
  React.useEffect(() => {
    const on = () => { normalize(); setH(location.hash); };
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  return React.useMemo(() => parseHash(h), [h]);
}
