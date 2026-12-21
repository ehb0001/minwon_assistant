// 목차별 '수정됨' 표시(12-11 사용자 1, 가상): 지금은 내용 고치기 없이 '수정 → 저장'한 시각만 남김. 이 브라우저(localStorage)에만.
// 모델 돌리기 패널이 이걸 읽어 '수정됨'·윗단계 막기를 함. 실제 고치기·저장은 API(lawflow 표) 연동 때.
import * as React from "react";

const KEY = "dept:stageEdit";  // { cid: { 목차: 시각(ms) } }
type All = Record<string, Record<string, number>>;
const subs = new Set<() => void>();
let cache: All | null = null;
const read = (): All => { if (cache) return cache; try { cache = JSON.parse(localStorage.getItem(KEY) || "{}") || {}; } catch { cache = {}; } return cache!; };

export function markEdited(cid: string, tab: string) {
  const all = read(), next: All = { ...all, [cid]: { ...(all[cid] || {}), [tab]: Date.now() } };
  cache = next;
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* 저장 못 해도 화면엔 표시 */ }
  subs.forEach((f) => f());
}

const EMPTY: Record<string, number> = {};
export function useStageEdits(cid: string): Record<string, number> {
  return React.useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => read()[cid] || EMPTY);
}

// 목차별 고친 내용(12-11 사용자 1, 가상): { cid: { 목차: 값 } } — 지금은 요지만(요지·인용 목록). 저장하면 '수정됨'도 같이 찍음
const DKEY = "dept:stageData";
let dcache: Record<string, Record<string, any>> | null = null;
const dread = () => { if (dcache) return dcache; try { dcache = JSON.parse(localStorage.getItem(DKEY) || "{}") || {}; } catch { dcache = {}; } return dcache!; };
export function setStageData(cid: string, tab: string, v: any) {
  const all = dread(); dcache = { ...all, [cid]: { ...(all[cid] || {}), [tab]: v } };
  try { localStorage.setItem(DKEY, JSON.stringify(dcache)); } catch { /* 저장 못 해도 화면엔 반영 */ }
  markEdited(cid, tab);  // 구독자 알림도 여기서
  if ((window as any).DEPT_API) toServer(cid, tab, v);
}

// 12-12 개발 서버 API 4단계: 고친 값을 서버(lawflow 결과 표 행의 값 칸, state 수정됨·by 담당자)에도 씀. 묶음(file://)에서는 안 부름. 실패는 콘솔에만
/** 목차 이름 → PUT 주소 끝과 몸통 만들기. 몸통 칸 뜻은 backend/api/main.py의 PUT 설명 */
const TO_SERVER: Record<string, (v: any) => [string, any]> = {
  // 요지: 화면 값 = [{y, summary, quotes:[{role, text, ord}]}] — y는 요지 번호(키) 그대로(다시 매기지 않음). 새 요지는 y 없이(서버가 매김). 번호가 하나도 없는 옛 저장분만 차례로
  "요지": (v) => ["yoji", { items: (v || []).map((x: any, i: number, a: any[]) => ({ y: x.y ?? (a.some((z: any) => z.y != null) ? null : i + 1), summary: x.summary, quotes: (x.quotes || []).map((q: any) => ({ role: q.role, text: q.text, ord: q.ord })) })) }],
  "업무 판정": (v) => ["scope", { relevance: v.relevance, group: v.group, work_items: (v.work_items || []).map((w: any) => ({ name: w.name, quote: w.quote, why: w.why || "" })) }],  // 서버가 '이름(원문) → 까닭' 글로 저장(손대지 않은 업무의 AI 까닭은 남김)
  "법령": (v) => ["law", { sel: v.sel || {} }],
  // 초안 묶음 연결: 화면 값 = 묶음 차례대로 이은 요지 번호(없으면 null)
  "초안 연결": (v) => ["draft/links", { links: v || [] }],
};
/** PUT /api/cases/{cid}/{yoji|scope|law} 를 부름. 인자: cid = 민원 번호, tab = 목차 이름(요지·업무 판정·법령), v = 화면이 저장한 값. 반환: 없음 */
function toServer(cid: string, tab: string, v: any) {
  const f = TO_SERVER[tab]; if (!f) return;  // 참고 자료·과거 민원은 아직 고치기 화면이 없음
  const [stage, body] = f(v);
  fetch(`/api/cases/${encodeURIComponent(cid)}/${stage}`, { method: "PUT", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
    .then((r) => { if (!r.ok) { r.text().then((t) => console.warn("[dept API] 저장 실패", tab, r.status, t)); return; }
      // 요지: 서버가 매긴 번호(ys)를 화면 값에 채움(다시 보내지 않게 저장 칸만 바꿈)
      if (tab === "요지") r.json().then((d) => { if (!Array.isArray(d.ys) || !(v || []).some((x: any) => x.y == null)) return;
        const all = dread(); dcache = { ...all, [cid]: { ...(all[cid] || {}), [tab]: v.map((x: any, i: number) => ({ ...x, y: d.ys[i] })) } };
        try { localStorage.setItem(DKEY, JSON.stringify(dcache)); } catch { /* 화면엔 반영 */ } subs.forEach((f) => f()); }).catch(() => {}); })
    .catch((e) => console.warn("[dept API] 저장 실패", tab, e));
}
export function useStageData<T = any>(cid: string, tab: string): T | undefined {
  return React.useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => (dread()[cid] || {})[tab]);
}
