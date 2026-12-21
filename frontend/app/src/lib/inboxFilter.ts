// 받은 민원 거르기 상태(12-05 plan_1205b 조각 A): 왼쪽 메뉴의 진행 단계·소관 사업 숫자와 목록·할 일 상자가 같이 쓴다.
// 화면 상태일 뿐 저장 층(store_core)에는 넣지 않는다(새로 열면 처음처럼).
import * as React from "react";

export type InboxFilter = { k: "st" | "biz" | "dept"; v: string } | { k: "mine" } | null;  // dept: 배정된 처리 부서(12-07 T4)

let cur: InboxFilter = null;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

export const inboxFilter = {
  get: () => cur,
  set(f: InboxFilter) { cur = f; emit(); },
  // 같은 것을 다시 누르면 풂
  toggle(f: InboxFilter) {
    const same = !!cur && !!f && cur.k === f.k && ("v" in cur ? cur.v : "") === ("v" in f ? f.v : "");
    cur = same ? null : f; emit();
  },
  is(k: "st" | "biz" | "dept" | "mine", v?: string) { return !!cur && cur.k === k && (k === "mine" || ("v" in cur && cur.v === v)); },
  subscribe(f: () => void) { subs.add(f); return () => { subs.delete(f); }; },
};

export function useInboxFilter(): InboxFilter {
  return React.useSyncExternalStore(inboxFilter.subscribe, inboxFilter.get);
}
