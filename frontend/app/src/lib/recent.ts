// 최근 열어본 민원(12-11 사용자 1): 왼쪽 메뉴에 '내 담당'(검토 화면)과 '지난 민원'(처리 완료 한 건 화면)을 따로.
// 사람(로그인 아이디)마다 이 브라우저(localStorage)에 칸마다 최근 MAX건, 새로 연 것이 맨 위.
import * as React from "react";

export type RecentKind = "mine" | "past";
type Recent = Record<RecentKind, string[]>;
const MAX = 5;
const keyOf = (user: string) => `dept:recent:${user}`;
const subs = new Set<() => void>();
const cache = new Map<string, Recent>();

function read(user: string): Recent {
  const hit = cache.get(user); if (hit) return hit;
  let v: Recent = { mine: [], past: [] };
  try { const o = JSON.parse(localStorage.getItem(keyOf(user)) || "null"); if (o && Array.isArray(o.mine) && Array.isArray(o.past)) v = { mine: o.mine, past: o.past }; } catch { /* 깨진 값은 비운 채로 */ }
  cache.set(user, v); return v;
}

export function pushRecent(user: string | null | undefined, kind: RecentKind, cid: string) {
  if (!user || !cid) return;
  const cur = read(user);
  if (cur[kind][0] === cid) return;
  const next: Recent = { ...cur, [kind]: [cid, ...cur[kind].filter((x) => x !== cid)].slice(0, MAX) };
  cache.set(user, next);
  try { localStorage.setItem(keyOf(user), JSON.stringify(next)); } catch { /* 저장 못 해도 이번 화면에선 보임 */ }
  subs.forEach((f) => f());
}

// 한 건 빼기(메뉴 줄의 ×)
export function removeRecent(user: string | null | undefined, kind: RecentKind, cid: string) {
  if (!user) return;
  const cur = read(user), next: Recent = { ...cur, [kind]: cur[kind].filter((x) => x !== cid) };
  cache.set(user, next);
  try { localStorage.setItem(keyOf(user), JSON.stringify(next)); } catch { /* 저장 못 해도 이번 화면에선 빠짐 */ }
  subs.forEach((f) => f());
}

// 모두 비우기(모든 사람) — '가상 상태 처음으로'(12-11 사용자 1)
export function clearRecent() {
  cache.clear();
  try { Object.keys(localStorage).filter((k) => k.startsWith("dept:recent:")).forEach((k) => localStorage.removeItem(k)); } catch { /* 저장소 못 열면 그대로 */ }
  subs.forEach((f) => f());
}

export function useRecent(user: string | null | undefined): Recent {
  const sub = React.useCallback((f: () => void) => { subs.add(f); return () => { subs.delete(f); }; }, []);
  const empty = React.useMemo<Recent>(() => ({ mine: [], past: [] }), []);
  return React.useSyncExternalStore(sub, () => (user ? read(user) : empty));
}
