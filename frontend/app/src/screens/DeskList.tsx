// 12-11 사용자 1: 고객소통처 목록(내가 할 일·진행 현황·부서별 현황·소관 업무별·기한)은 표 모양이 하나.
//  - 어느 목록을 눌렀느냐 = 범위(SCOPE). 대시보드 판과 같은 셈 — 판 제목(또는 왼쪽 메뉴)으로 들어오면 범위 전체, 필터 없음
//  - 위쪽 필터 = 목록을 바꾸는 게 아니라 민원 속 값(상태·소관부서·소관 업무·회신기한·처리기한·연장)으로 거름.
//    값이 많아(부서 24, 상태 11) 단추를 누르면 값 목록이 펼쳐지고 여럿 고름. 값 옆 숫자 = 다른 필터를 건 채 그 값을 고르면 나올 건수
//  - 대시보드 칸·줄을 눌러 들어오면 그 값이 필터에 미리 골라져 있음(주소 #/list/<목록>?st=…&dept=…, lib/route.ts). 풀면 범위 전체
/* eslint-disable @typescript-eslint/no-explicit-any */
import * as React from "react";
import { ChevronDownIcon } from "lucide-react";
import { CaseTitle, titleAttr } from "@/components/CaseTitle";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Checkbox } from "@/components/ui/checkbox";
import { cn } from "@/lib/utils";
import { F, dueOf, dueText, store, useList } from "@/lib/staff";
import type { DeskListKey, ListQuery } from "@/lib/route";
import { DESK_LISTS, Mark, urgent, NONE, ORG_DEPTS, QA, WORKS, deptOf, extOf, legalBucket, replyBucket, stColor, worksOf, BUCKETS } from "@/screens/Home";
import { ListSearch, SortTh, hit, useSort } from "@/lib/sortHead";

// 목록별 범위: 대시보드 판이 세는 민원과 같게
const NOT_ANSWERED = () => (F.ORDER as string[]).filter((s) => s !== F.ST.ANSWERED);
const SCOPE: Record<DeskListKey, { states: () => string[]; more?: (it: any) => boolean; sub: string }> = {
  status: { states: NOT_ANSWERED, sub: "답변됨을 뺀 모든 민원" },
  due: { states: NOT_ANSWERED, more: urgent, sub: "내부 회신기한 또는 처리기한이 지났거나 D-2 이내인 민원" },
};

// 필터 차원: 주소 열쇠, 이름, 민원 하나의 값(여럿일 수 있음), 고를 값 목록
export type Dim = { k: string; name: string; of: (r: any, it: any) => string[]; opts: (rows: [any, any][]) => string[] };
const DIMS: Dim[] = [
  { k: "st", name: "상태", of: (_r, it) => [it.status], opts: () => [] },  // 값 목록은 범위의 상태(아래에서 채움)
  { k: "dept", name: "소관부서", of: (_r, it) => [deptOf(it)], opts: (rows) => { const seen = new Set(rows.map(([, it]) => deptOf(it))); return [...(seen.has(F.DESK) ? [F.DESK] : []), ...ORG_DEPTS, ...[...seen].filter((k) => k !== F.DESK && !ORG_DEPTS.includes(k)).sort()]; } },
  { k: "work", name: "소관 업무", of: (r) => { const w = [...worksOf(r)]; return w.length ? w : [NONE]; }, opts: () => [...WORKS.map(([k]) => k), NONE, QA] },
  { k: "reply", name: "회신기한", of: (_r, it) => { const b = replyBucket(it); return b ? [b] : []; }, opts: () => BUCKETS },
  { k: "legal", name: "처리기한", of: (_r, it) => { const b = legalBucket(it); return b ? [b] : []; }, opts: () => BUCKETS },
  { k: "ext", name: "연장", of: (_r, it) => [extOf(it)], opts: () => ["있음", "없음"] },
];
const pass = (d: Dim, r: any, it: any, pick: string[] | undefined) => !pick || !pick.length || d.of(r, it).some((v) => pick.includes(v));

export function DeskListScreen({ flow, role, which, q }: { flow: any; role: string; which: DeskListKey; q?: ListQuery }) {
  const title = (DESK_LISTS.find(([k]) => k === which) || [which, which])[1];
  const sc = SCOPE[which];
  const [pick, setPick] = React.useState<ListQuery>(() => q || {});
  const [find, setFind] = React.useState("");  // 12-16 사용자 1: 찾기 칸  // 주소가 바뀌면 App이 key로 새로 그림(미리 고른 값 다시)
  const people: Record<string, any> = React.useMemo(() => Object.fromEntries((store.accounts() as any[]).map((a) => [a.id, a])), [store.accounts()]);  // 계정 목록은 서버에서 늦게 옴(받으면 다시)

  // 12-20 사용자 1: 목록은 이름으로 부름 — 범위(답변됨 뺀 전부 / 그중 기한 급한 것)는 서버가 정함(flow.list_ids "status"·"due")
  const { rows: got } = useList(which);
  const scope: [any, any][] = React.useMemo(() => got.map((r: any) => [r, flow.items[r.id] || {}] as [any, any]), [got, flow]);
  const rows = React.useMemo(() => {
    const key = ([r]: [any, any]) => { const n = dueOf(flow, r); return n == null ? Infinity : n; };
    return scope.filter(([r, it]) => hit(r, find) && DIMS.every((d) => pass(d, r, it, pick[d.k])))
      .sort((a, b) => key(a) - key(b) || String(a[0].due || "").localeCompare(String(b[0].due || "")) || a[0].id.localeCompare(b[0].id));
  }, [scope, pick, flow, find]);
  // 12-16 사용자 1: 머리글마다 정렬 단추(누를 때마다 오름 → 내림 → 원래 순서)
  const vals = React.useMemo(() => ({
    번호: ([r]: [any, any]) => r.id, 제목: ([r]: [any, any]) => String(r.title || ""), 접수일: ([r]: [any, any]) => r.received || "", 처리기한: ([r]: [any, any]) => r.due || "",
    "내부 회신기한": ([r]: [any, any]) => dueOf(flow, r), 소관부서: ([, it]: [any, any]) => deptOf(it) === F.DESK ? "미배정" : deptOf(it),
    담당자: ([, it]: [any, any]) => (it.owner && people[it.owner] ? String(people[it.owner].name).replace(people[it.owner].dept + " ", "") : ""),
    "소관 업무": ([r]: [any, any]) => [...worksOf(r)].filter((w) => w !== QA).join(", "), 진행상태: ([, it]: [any, any]) => F.ORDER.indexOf(it.status),
  }), [flow, people]);
  const { sorted, sort, onSort } = useSort(rows, vals);
  // 값 옆 숫자: 그 차원을 뺀 나머지 필터를 건 채 셈
  const facet = (d: Dim) => {
    const c: Record<string, number> = {};
    scope.forEach(([r, it]) => { if (hit(r, find) && DIMS.every((o) => o === d || pass(o, r, it, pick[o.k]))) d.of(r, it).forEach((v) => { c[v] = (c[v] || 0) + 1; }); });
    return c;
  };
  const any = Object.values(pick).some((v) => v && v.length) || !!find.trim();
  const set = (k: string, v: string[]) => setPick((p) => ({ ...p, [k]: v }));

  return (
    <main aria-labelledby="desk-list-h" className="min-h-0 flex-1 overflow-auto bg-white" data-desk-list={which}>
      <div className="w-full px-10 pt-8 pb-14 min-[87.5rem]:px-12">
        <h1 id="desk-list-h" className="text-2xl font-semibold tracking-[-0.025em] text-g900">{title}</h1>
        <p className="mt-1 text-sm text-g700">{sc.sub}. 소관 업무는 AI 분류입니다.</p>

        <div className="mt-6 flex flex-wrap items-center gap-2 border-b border-line pb-3" role="group" aria-label="필터" data-filters="">
          {DIMS.map((d) => (
            <FilterPick key={d.k} dim={d} opts={d.k === "st" ? sc.states().filter((s) => (F.ORDER as string[]).includes(s)).sort((a, b) => F.ORDER.indexOf(a) - F.ORDER.indexOf(b)) : d.opts(scope)}
              count={facet(d)} value={pick[d.k] || []} onChange={(v) => set(d.k, v)} />
          ))}
          {/* 12-11 사용자 1: '필터 모두 풀기'는 필터 단추 바로 옆 */}
          {any ? <button type="button" className="ml-1 text-sm text-blue underline-offset-4 hover:underline" onClick={() => { setPick({}); setFind(""); }} data-clear="">필터 모두 풀기</button> : null}
          <div className="ml-auto flex items-center gap-4">
          <ListSearch q={find} setQ={setFind} />
          <p className="text-base text-g800" data-rows={rows.length}>
            <b className="font-semibold tabular-nums text-g900">{rows.length}</b>건{any ? <> / 전체 {scope.length}건</> : null}
          </p>
          </div>
        </div>

        {rows.length === 0 ? (
          <p className="mt-8 text-base text-g800">{scope.length ? "조건에 맞는 민원이 없습니다. 필터나 찾는 말을 바꿔 보세요." : "민원이 없습니다."}</p>
        ) : (
          <table className="mt-1 w-full table-fixed border-collapse text-sm tabular-nums" data-desk-rows="">
            <colgroup>
              <col className="w-[4.25rem]" /><col /><col className="w-[6.25rem]" /><col className="w-[6.25rem]" /><col className="w-[7.5rem]" /><col className="w-[8rem]" /><col className="w-[6rem]" /><col className="w-[11.25rem]" /><col className="w-[9.375rem]" />
            </colgroup>
            <thead>
              <tr className="text-left text-xs text-g700">
                {["번호", "제목", "접수일", "처리기한", "내부 회신기한", "소관부서", "담당자", "소관 업무", "진행상태"].map((h) => (
                  <SortTh key={h} h={h} sort={sort} onSort={onSort} className="sticky top-0 z-10" />
                ))}
              </tr>
            </thead>
            <tbody>
              {sorted.map(([r, it]) => {
                const n = dueOf(flow, r), who = it.owner ? people[it.owner] : null, ws = [...worksOf(r)].filter((w) => w !== QA), ext = (it.ext || []).length;
                const href = `#/review/${r.id}`;  // 12-11 사용자 1: 고객소통처도 담당자 화면(검토)으로, 옛 확정 화면은 안 씀
                return (
                  <tr key={r.id} data-cid={r.id} data-new={it.status === F.ST.NEW ? "" : undefined} onClick={() => { location.hash = href; }}
                    className={cn("group cursor-pointer border-b border-line", it.status === F.ST.NEW ? "bg-[#eef4ff] hover:bg-[#e3ecfd]" : "hover:bg-[#f5f8ff]")}>{/* 12-11 사용자 1: 새로 들어온 민원 줄은 연파랑 */}
                    <td className="px-3 py-3 whitespace-nowrap text-g700">{r.id}</td>
                    <td className="px-3 py-3">
                      <a href={href} title={titleAttr(r)} onClick={(e) => e.stopPropagation()} className="block truncate font-medium text-g900 underline-offset-4 group-hover:underline">
                        <CaseTitle title={r.title} body={r.body} />
                      </a>
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap text-g700">{r.received || ""}</td>
                    <td className="px-3 py-3 whitespace-nowrap text-g700">{r.due || ""}</td>
                    <td className={cn("px-3 py-3 whitespace-nowrap", n != null && n < 0 ? "font-semibold text-red-ink" : "text-g700")}>{dueText(n)}</td>
                    <td className="truncate px-3 py-3 text-g800" title={deptOf(it)}>{deptOf(it) === F.DESK ? "미배정" : deptOf(it)}</td>
                    <td className="truncate px-3 py-3 text-g800">{who ? String(who.name).replace(who.dept + " ", "") : <span className="text-g600">없음</span>}</td>
                    <td className="truncate px-3 py-3 text-g800" title={ws.join(", ")}>{ws.length ? ws.join(", ") : <span className="text-g600">{NONE}</span>}</td>
                    <td className="px-3 py-3">
                      <span className="inline-flex items-center gap-2 whitespace-nowrap text-g900"><Mark c={stColor(it.status)} />{it.status}{ext ? <span className="text-g700">, 연장 {ext}차</span> : null}</span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </main>
  );
}

// 필터 단추 하나: 누르면 값 목록(여럿 고름). 고른 게 있으면 단추에 '이름: 값' 또는 '이름 n개', 진하게
export function FilterPick({ dim, opts, count, value, onChange }: { dim: Dim; opts: string[]; count: Record<string, number>; value: string[]; onChange: (v: string[]) => void }) {
  const on = value.length > 0;
  const flip = (v: string) => onChange(value.includes(v) ? value.filter((x) => x !== v) : [...value, v]);
  const all = opts.length > 0 && opts.every((v) => value.includes(v));
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" data-filter={dim.k} aria-pressed={on}
          className={cn("inline-flex h-9 max-w-[18rem] items-center gap-1.5 rounded-md border px-3 text-sm", on ? "border-blue bg-[#eef4ff] font-medium text-blue" : "border-[#dfe3e8] bg-white text-g800 hover:bg-g50")}>
          <span className="truncate">{!on ? dim.name : value.length === 1 ? `${dim.name}: ${value[0] === F.DESK ? "미배정" : value[0]}` : `${dim.name} ${value.length}개`}</span>
          <ChevronDownIcon aria-hidden className="size-4 shrink-0 opacity-70" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64 p-0">
        <div className="flex items-center justify-between border-b border-line px-3 py-2">
          <span className="text-sm font-medium text-g900">{dim.name}</span>
          {/* 12-11 사용자 1: 누르면 전체 선택, 다 골라져 있으면 전체 취소 */}
          <button type="button" data-all="" className="text-xs text-g700 underline-offset-4 hover:text-g900 hover:underline" onClick={() => onChange(all ? [] : [...opts])}>{all ? "전체 취소" : "전체 선택"}</button>
        </div>
        <ul className="max-h-80 overflow-y-auto py-1 [scrollbar-width:thin]" aria-label={`${dim.name} 값`}>
          {opts.map((v) => {
            const c = count[v] || 0, id = `f-${dim.k}-${v}`;
            return (
              <li key={v}>
                <label htmlFor={id} className="flex cursor-pointer items-center gap-2.5 px-3 py-1.5 hover:bg-g50">
                  <Checkbox id={id} checked={value.includes(v)} onCheckedChange={() => flip(v)} className="mt-0 data-[state=checked]:border-blue data-[state=checked]:bg-blue" />
                  {dim.k === "st" ? <Mark c={stColor(v)} /> : null}
                  <span className={cn("min-w-0 flex-1 truncate text-sm", c ? "text-g900" : "text-g600")}>{v === F.DESK ? "미배정(고객소통처)" : v}</span>
                  <span className={cn("text-xs tabular-nums", c ? "text-g700" : "text-g400")}>{c}</span>
                </label>
              </li>
            );
          })}
        </ul>
      </PopoverContent>
    </Popover>
  );
}
