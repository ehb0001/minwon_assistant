// 12-16 사용자 1: 목록 표 머리글 정렬(처리 현황·기한·과거 민원·내 담당·부서 민원). 받은 민원 목록(Inbox)의 정렬과 같은 규칙:
//  같은 머리글을 누를 때마다 오름(▲) → 내림(▼) → 원래 순서. 빈 값은 늘 뒤로. 같은 값이면 원래 순서 유지
/* eslint-disable @typescript-eslint/no-explicit-any */
import * as React from "react";
import { SearchIcon } from "lucide-react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { DevText } from "@/dev/Dev";

export type SortVal = (row: any) => string | number | null | undefined;
export type SortState = { key: string; dir: 1 | -1 } | null;

/** rows = 원래 순서의 줄들, vals = 머리글 이름 → 정렬 값. 반환: 정렬된 줄, 지금 정렬, 머리글 누를 때 부를 함수 */
export function useSort<T>(rows: T[], vals: Record<string, SortVal>) {
  const [sort, setSort] = React.useState<SortState>(null);
  const sorted = React.useMemo(() => {
    const g = sort && vals[sort.key];
    if (!sort || !g) return rows;
    return rows.map((r, i) => [r, i] as const).sort((a, b) => {
      const x = g(a[0]), y = g(b[0]);
      const ex = x == null || x === "", ey = y == null || y === "";
      if (ex && !ey) return 1; if (ey && !ex) return -1; if (ex && ey) return a[1] - b[1];
      const c = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), "ko", { numeric: true });
      return c * sort.dir || a[1] - b[1];
    }).map(([r]) => r);
  }, [rows, sort, vals]);
  const onSort = (key: string) => setSort((c) => !c || c.key !== key ? { key, dir: 1 } : c.dir === 1 ? { key, dir: -1 } : null);
  return { sorted, sort, onSort };
}

/** 정렬 단추가 든 머리글 칸. can=false면 글만 */
export function SortTh({ h, sort, onSort, can = true, className }: { h: string; sort: SortState; onSort: (k: string) => void; can?: boolean; className?: string }) {
  const on = !!sort && sort.key === h;
  return (
    <th scope="col" aria-sort={on ? (sort!.dir === 1 ? "ascending" : "descending") : undefined}
      className={cn("border-b border-line bg-white font-medium whitespace-nowrap", can ? "p-0" : "px-3 py-2.5", className)}>
      {can ? (
        <button type="button" onClick={() => onSort(h)} data-sort={h} title={`${h} 기준 정렬`}
          className={cn("inline-flex w-full items-center gap-1 px-3 py-2.5 text-left hover:text-g900", on && "font-semibold text-g900")}>
          <DevText t={h} />
          <span aria-hidden className={cn("text-[0.625rem]", on ? "text-g900" : "text-g400")}>{on ? (sort!.dir === 1 ? "▲" : "▼") : "↕"}</span>
        </button>
      ) : <DevText t={h} />}
    </th>
  );
}

// 12-16 사용자 1: 목록 찾기 칸(처리 현황·기한·과거 민원·내 담당·부서 민원). 번호·제목·본문에서 찾음(띄어쓰기·대소문자 무시)
const norm = (s: any) => String(s || "").replace(/\s+/g, "").toLowerCase();
/** r = 민원 줄(id·title·body), q = 찾는 말. 빈 말이면 늘 참 */
// 12-20 사용자 1: 목록 찾기는 번호·제목만(목록 요약 행에는 본문이 없음)
export const hit = (r: any, q: string) => { const n = norm(q); return !n || norm(r.id).includes(n) || norm(r.title).includes(n); };
export function ListSearch({ q, setQ }: { q: string; setQ: (v: string) => void }) {
  return (
    <div className="relative w-72">
      <SearchIcon aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-g600" />
      <Input type="search" aria-label="민원 찾기(번호·제목·본문)" placeholder="번호·제목·본문으로 찾기" value={q} onChange={(e) => setQ(e.target.value)} className="h-9 bg-white pl-9" data-list-search="" />
    </div>
  );
}
