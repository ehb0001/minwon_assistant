// 12-09 사용자 1: 검토 화면 두 창의 목차별 내용. 자료(data.js)만 단순하게 보인다(안내 문구 없음).
// 요지가 여럿이면 요지마다 아래로 나열하고, 각 요지 칸에 data-y를 달아 다른 창에서 그 자리로 갈 수 있게 한다.
// 12-21: 창마다 파일을 나눔(components/case/). 화면들은 그대로 이 파일에서 가져온다.
/* eslint-disable @typescript-eslint/no-explicit-any */
export * from "./case/common";
export * from "./case/basic";
export * from "./case/law";
export * from "./case/past";
export * from "./case/kb";
export * from "./case/check";
import { lawRoots } from "./case/law";

// 12-11 사용자 1: 목차 아래 패널 왼쪽 한 줄(목차마다 개수 서술)
export function paneSummary(r: any, k: string): string {
  const items: any[] = r.items || [], n = items.length;
  const sumOf = (m: any) => Object.values(m || {}).reduce((a: number, v: any) => a + (Array.isArray(v) ? v.length : 0), 0);
  if (k === "요지") return `요지 ${n}개 · 인용 ${items.reduce((a, it) => a + (it.quotes || []).filter((q: any) => q.text).length, 0)}개`;
  if (k === "업무 판정") return `관련도 ${r.relevance || "판정 없음"} · ${r.group === "업무 외" ? "업무 외 안내" : "답변"} · 관련 업무 ${(r.work_items || []).length}개`;
  if (k === "법령") {
    const roots = new Set<string>(), arts = new Set<string>();
    items.forEach((it: any, i: number) => lawRoots(r, it.y ?? i + 1).filter((rt) => rt.arts.some((a) => !r.lf || a.lines.length)).forEach((rt) => { roots.add(rt.root); rt.arts.forEach((a) => arts.add(a.law + " " + a.no)); }));
    return `요지 ${n}개 · 법령 ${roots.size}개 · 조 ${arts.size}개`;
  }
  if (k === "참고 자료") return `요지 ${n}개 · 참고 자료 ${sumOf(r.kb)}건`;
  if (k === "과거 민원") return `요지 ${n}개 · 찾은 과거 민원 ${sumOf(r.refs)}건`;
  return "";
}
