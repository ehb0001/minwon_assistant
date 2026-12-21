// 12-11 사용자 1: 왼쪽 '목록 > 지난 민원(처리 완료)'. 이 화면 흐름에서 처리 완료된 민원(lawflow로 돌린 민원, 지금 C027 하나).
//  목록(#/list/past) → 한 건(#/past/<번호>): 제목 · 번호·접수일·처리기한·완료일 · 민원 원문 · 답변(최종) · 처리결과(부서·담당자), 오른쪽에 검토 화면 목차 창(요지·업무 판정·법령·참고 자료·과거 민원)
/* eslint-disable @typescript-eslint/no-explicit-any */
import * as React from "react";
import { ChevronRightIcon, PanelRightCloseIcon, PanelRightOpenIcon } from "lucide-react";
import { F, BY_ID, dueOf, store, unowned, useList } from "@/lib/staff";
import { FilterPick, type Dim } from "@/screens/DeskList";
import { NONE, ORG_DEPTS, QA, WORKS, deptOf, worksOf } from "@/screens/Home";
import { KbView, LawView, PastView, WorkView, YojiView, type Toc } from "@/components/CaseViews";
import { Panes } from "@/components/Panes";
import { ListSearch, SortTh, hit, useSort, type SortVal } from "@/lib/sortHead";

// 날짜: 화면 기록 시각은 밀리초 숫자 → 한국 날짜(KST), 글자면 앞 10자(예: '2026-12-11 12:59:46 KST')
const ymd = (s: any) => typeof s === "number" ? new Date(s + 9 * 3600e3).toISOString().slice(0, 10) : String(s || "").slice(0, 10);
const people = (): Record<string, any> => Object.fromEntries((store.accounts() as any[]).map((a) => [a.id, a]));
// 완료일: 확정한 날. 가상으로 심은 완료(final.seeded)는 심은 시각이 화면을 연 때라 뜻이 없어서, lawflow가 답변 초안을 만든 날(steps 표 draft.done)을 씀(12-11)
const doneAt = (it: any, r?: any) => {
  const f = it.final || {};
  if (f.seeded && r) { const st = (((r.lf || {}).steps || []) as any[]).find((x) => x.stage === "draft"), d = r.draft_done ?? (st && st.done); if (d) return ymd(d); }  // 요약 행은 draft_done
  return ymd(f.at || ((it.hist || []).slice(-1)[0] || {}).at);
};

// 답변: 확정한 글(it.final). 가상으로 심은 완료(final.seeded)는 심을 때 초안을 복사해 둔 것이라, 심은 뒤 초안이 들어오면 비어 있음(12-11 C027: 실행 중에 화면이 먼저 읽음)
//  → 심은 완료는 지금 글(담당자가 고친 글, 없으면 초안)을 보임
const answerOf = (it: any, r: any): string => {
  const f = it.final || {};
  return (!f.seeded && f.text) || store.text(r.id) || r.draft || f.text || "";
};

// 12-11 사용자 1: 과거 민원(처리 끝난 민원)은 모든 부서가 같이 봄 — 역할로 거르지 않음(role은 부르는 쪽 모양 그대로 둠)
//  12-20 사용자 1: 목록은 이름으로 부름 — 처리 끝난 민원(승인됨·답변됨)은 서버가 정함(flow.list_ids "past")
export function usePastRows(flow: any): any[] {
  const { rows } = useList("past");
  return React.useMemo(() => [...rows].sort((a, b) => doneAt(flow.items[b.id], b).localeCompare(doneAt(flow.items[a.id], a)) || a.id.localeCompare(b.id)), [rows, flow]);
}

// 12-11 사용자 1: 왼쪽 목록 셋(내 담당·부서·지난 민원)은 같은 틀 — 제목·안내 한 줄·상자 없는 표. 칸만 다름
type Col = [string, string, (r: any) => React.ReactNode, SortVal?];  // 머리글, 너비 클래스('' = 남는 폭), 칸 내용, 정렬 값(없으면 칸 내용이 글·숫자일 때 그것)
// href 없으면 보기만(줄 누르기·커서·마우스 올림 표시 없음) — 부서 민원 목록(12-11 사용자 1)
// href가 undefined를 돌려주는 줄은 그 줄만 보기만(12-11 사용자 1: 부서 민원 목록에서 담당자 없는 민원(부서 배정됨·담당자 배정 중)만 누름)
// tint: 연파랑 줄(12-11 사용자 1: 부서 목록의 담당자 없는 민원 = 고객소통처 목록의 새로 들어옴과 같은 색)
function CaseTable({ rows: rows0, cols, href: hrefAll, tint }: { rows: any[]; cols: Col[]; href?: (cid: string) => string | undefined; tint?: (cid: string) => boolean }) {
  // 12-16 사용자 1: 머리글마다 정렬 단추
  const vals = Object.fromEntries(cols.map(([h, , f, v]) => [h, v || (h === "제목" ? (r: any) => String(r.title || "") : (r: any) => { const x = f(r); return typeof x === "string" || typeof x === "number" ? x : ""; })]));
  const { sorted: rows, sort, onSort } = useSort(rows0, vals);
  return (
    <table className="mt-6 w-full table-fixed border-collapse text-sm tabular-nums">
      <colgroup>{cols.map(([h, w]) => <col key={h} className={w || undefined} />)}</colgroup>
      <thead>
        <tr className="text-left text-xs text-g700">
          {cols.map(([h]) => <SortTh key={h} h={h} sort={sort} onSort={onSort} />)}
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => { const href = hrefAll ? hrefAll(r.id) : undefined; return (
          <tr key={r.id} data-cid={r.id} onClick={href ? () => { location.hash = href; } : undefined}
            className={tint && tint(r.id) ? `border-b border-line bg-[#eef4ff] ${href ? "group cursor-pointer hover:bg-[#e3ecfd]" : ""}` : href ? "group cursor-pointer border-b border-line hover:bg-[#f5f8ff]" : "border-b border-line"}>
            {cols.map(([h, , f]) => h === "제목"
              ? <td key={h} className="px-3 py-3">{href
                  ? <a href={href} className="font-semibold text-g900 group-hover:underline" onClick={(e) => e.stopPropagation()}>{r.title}</a>
                  : <span className="font-semibold text-g900">{r.title}</span>}</td>
              : <td key={h} className={`truncate px-3 py-3 whitespace-nowrap ${h === "번호" ? "text-g700" : "text-g800"}`}>{f(r)}</td>)}
          </tr>
        ); })}
      </tbody>
    </table>
  );
}
function ListPage({ id, title, sub, children }: { id: string; title: string; sub: string; children: React.ReactNode }) {
  return (
    <main aria-labelledby={id} className="min-h-0 flex-1 overflow-auto bg-white">
      <div className="w-full px-10 pt-8 pb-14 min-[87.5rem]:px-12">
        <h1 id={id} className="text-2xl font-semibold tracking-[-0.025em] text-g900">{title}</h1>
        <p className="mt-1 text-sm text-g700">{sub}</p>
        {children}
      </div>
    </main>
  );
}
const C_ID: Col = ["번호", "w-[4.25rem]", (r) => r.id], C_TITLE: Col = ["제목", "", () => null];
const C_RECV: Col = ["접수일", "w-[6.875rem]", (r) => r.received], C_DUE: Col = ["처리기한", "w-[6.875rem]", (r) => r.due];

// 12-11 사용자 1: 위 칸 '과거 민원'(옛 '확정' 자리) — 모든 부서 공유. 필터는 고객소통처 목록과 같은 펼침 단추(처리 상태·처리 부서·소관 업무)
const PAST_DIMS: Dim[] = [
  { k: "st", name: "처리 상태", of: (_r, it) => [it.status], opts: () => [...F.G.CLOSED] },
  { k: "dept", name: "처리 부서", of: (_r, it) => [deptOf(it)], opts: (rows) => { const seen = new Set(rows.map(([, it]) => deptOf(it))); return [...(seen.has(F.DESK) ? [F.DESK] : []), ...ORG_DEPTS, ...[...seen].filter((k) => k !== F.DESK && !ORG_DEPTS.includes(k)).sort()]; } },
  { k: "work", name: "소관 업무", of: (r) => { const w = [...worksOf(r)]; return w.length ? w : [NONE]; }, opts: () => [...WORKS.map(([k]) => k), NONE, QA] },
];
const passPast = (d: Dim, r: any, it: any, pick: string[] | undefined) => !pick || !pick.length || d.of(r, it).some((v) => pick.includes(v));
export function PastListScreen({ flow, role }: { flow: any; role: string }) {
  const all = usePastRows(flow), P = people();
  const [pick, setPick] = React.useState<Record<string, string[]>>({});
  const [find, setFind] = React.useState("");  // 12-16 사용자 1: 찾기 칸
  const pairs: [any, any][] = all.filter((r) => hit(r, find)).map((r) => [r, flow.items[r.id] || {}]);
  const rows = pairs.filter(([r, it]) => PAST_DIMS.every((d) => passPast(d, r, it, pick[d.k]))).map(([r]) => r);
  const facet = (d: Dim) => { const c: Record<string, number> = {}; pairs.forEach(([r, it]) => { if (PAST_DIMS.every((o) => o === d || passPast(o, r, it, pick[o.k]))) d.of(r, it).forEach((v) => { c[v] = (c[v] || 0) + 1; }); }); return c; };
  const any = Object.values(pick).some((v) => v && v.length) || !!find.trim();
  const cols: Col[] = [C_ID, C_TITLE, C_RECV, C_DUE,
    ["처리 부서", "w-[8.125rem]", (r) => { const k = deptOf(flow.items[r.id] || {}); return k === F.DESK ? "고객소통처" : k; }],
    ["담당자", "w-[7.5rem]", (r) => { const it = flow.items[r.id] || {}; return it.owner && P[it.owner] ? String(P[it.owner].name).replace(P[it.owner].dept + " ", "") : "없음"; }],
    ["완료일", "w-[6.875rem]", (r) => doneAt(flow.items[r.id] || {}, r)]];
  return (
    <ListPage id="past-h" title="과거 민원" sub="처리가 끝난 민원(승인됨·답변됨), 모든 부서 · 완료일 최근 순">
      <div className="mt-6 flex flex-wrap items-center gap-2 border-b border-line pb-3" role="group" aria-label="필터" data-filters="">
        {PAST_DIMS.map((d) => <FilterPick key={d.k} dim={d} opts={d.opts(pairs)} count={facet(d)} value={pick[d.k] || []} onChange={(v) => setPick((p) => ({ ...p, [d.k]: v }))} />)}
        {any ? <button type="button" className="ml-1 text-sm text-blue underline-offset-4 hover:underline" onClick={() => { setPick({}); setFind(""); }} data-clear="">필터 모두 풀기</button> : null}
        <div className="ml-auto flex items-center gap-4">
          <ListSearch q={find} setQ={setFind} />
          <p className="text-base text-g800" data-rows={rows.length}>
            <b className="font-semibold tabular-nums text-g900">{rows.length}</b>건{any ? <> / 전체 {all.length}건</> : null}
          </p>
        </div>
      </div>
      {rows.length ? <CaseTable rows={rows} cols={cols} href={(cid) => `#/past/${cid}`} /> : <p className="mt-8 text-base text-g800">{all.length ? "조건에 맞는 민원이 없습니다. 필터나 찾는 말을 바꿔 보세요." : "없음"}</p>}
    </ListPage>
  );
}

// 내 담당·부서 목록(로그인한 부서 사람): 지금 맡은 일(끝나지 않은 민원)만, 처리기한이 가까운 순. 줄을 누르면 검토 화면(부서 안쪽 화면은 나중, 12-11 사용자 1)
export function OpenListScreen({ flow, role, which }: { flow: any; role: string; which: "mine" | "team" }) {
  const P = people(), owner = (r: any) => (flow.items[r.id] || {}).owner || null;
  const key = (r: any) => { const n = dueOf(flow, r); return n == null ? Infinity : n; };
  const [find, setFind] = React.useState("");  // 12-16 사용자 1: 찾기 칸
  // 12-20 사용자 1: 목록은 이름으로 부름 — 부서 작성 중·제출됨 / 그중 내가 맡은 것(서버 flow.list_ids "team"·"mine")
  const all = useList(which).rows;
  const rows = all.filter((r: any) => hit(r, find))  // 부서 = 내 것 포함 부서 전체(12-11 사용자 1)
    .sort((a: any, b: any) => key(a) - key(b) || String(a.due || "").localeCompare(String(b.due || "")) || a.id.localeCompare(b.id));
  // 진행상태 칸은 부서 민원 목록에만(사용자 1). 남이 맡은 민원은 F.phase대로 '초안 작성 중', 내가 맡은 민원도 같은 규칙으로 '초안 작성 중 (나)'
  const stOf = (r: any) => { const it = flow.items[r.id] || {};
    return it.owner && it.owner === flow.user && !F.G.CLOSED.includes(it.status) ? "초안 작성 중 (나)" : F.phase(flow, r) || it.status || ""; };
  const cols: Col[] = which === "mine" ? [C_ID, C_TITLE, C_RECV, C_DUE]
    : [C_ID, C_TITLE, C_RECV, C_DUE, ["담당자", "w-[8.75rem]", (r) => owner(r) && P[owner(r)] ? P[owner(r)].name : "없음"],
      ["진행상태", "w-[9.375rem]", stOf]];
  const title = which === "mine" ? "내 담당 민원" : "부서 민원";
  return (
    <ListPage id={`${which}-list-h`} title={title} sub={`${which === "mine" ? "담당" : "부서 배정"} 민원 ${all.length}건 · 처리기한 임박 순${which === "team" ? " · 담당자 없는 민원(부서 배정됨·담당자 배정 중)은 부서 누구나 열 수 있음, 나머지는 조회 전용" : ""}`}>
      <div className="mt-6 flex items-center gap-4 border-b border-line pb-3">
        <ListSearch q={find} setQ={setFind} />
        {find.trim() ? <p className="text-sm text-g800"><b className="font-semibold tabular-nums text-g900">{rows.length}</b>건 / 전체 {all.length}건</p> : null}
      </div>
      {rows.length ? <CaseTable rows={rows} cols={cols} href={which === "mine" ? (cid) => `#/review/${cid}` : (cid) => unowned(flow.items[cid]) ? `#/review/${cid}` : undefined}
        tint={(cid) => unowned(flow.items[cid])} /> : <p className="mt-8 text-base text-g800">{all.length ? "찾는 말에 맞는 민원이 없습니다." : "없음"}</p>}
    </ListPage>
  );
}

// 오른쪽 사이드바 너비(12-11 사용자 1): 왼쪽 가장자리를 끌어 조절, 이 브라우저에 기억. 본문은 최소 BODY_MIN 남김
const SIDE_KEY = "dept:pastSideW", SIDE_MIN = 320, BODY_MIN = 360;
function useSideWidth(box: React.RefObject<HTMLElement | null>) {
  const [w, setW] = React.useState<number>(() => { const v = Number(localStorage.getItem(SIDE_KEY)); return v >= SIDE_MIN ? v : 560; });
  const clamp = React.useCallback((x: number) => Math.round(Math.max(SIDE_MIN, Math.min(x, (box.current?.clientWidth || 1600) - BODY_MIN))), [box]);
  const set = React.useCallback((x: number) => { const c = clamp(x); setW(c); try { localStorage.setItem(SIDE_KEY, String(c)); } catch { /* 저장 못 해도 화면은 움직임 */ } }, [clamp]);
  return { w: clamp(w), set };
}
function SideGrip({ box, w, set }: { box: React.RefObject<HTMLElement | null>; w: number; set: (x: number) => void }) {
  const [drag, setDrag] = React.useState(false);
  React.useEffect(() => {
    if (!drag) return;
    const b = document.body.style, c = b.cursor, u = b.userSelect;
    b.cursor = "col-resize"; b.userSelect = "none";
    return () => { b.cursor = c; b.userSelect = u; };
  }, [drag]);
  const at = (x: number) => { const el = box.current; if (el) set(el.getBoundingClientRect().right - x); };
  return (
    <div role="separator" aria-orientation="vertical" aria-label="사이드바 너비 조절" aria-valuemin={SIDE_MIN} aria-valuenow={w} tabIndex={0}
      title="끌어서 너비 조절 · 두 번 누르면 처음 너비"
      onPointerDown={(e) => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); setDrag(true); }}
      onPointerMove={(e) => { if (drag) at(e.clientX); }}
      onPointerUp={(e) => { e.currentTarget.releasePointerCapture(e.pointerId); setDrag(false); }}
      onDoubleClick={() => set(560)}
      onKeyDown={(e) => { if (e.key === "ArrowLeft" || e.key === "ArrowRight") { e.preventDefault(); set(w + (e.key === "ArrowLeft" ? 24 : -24)); } }}
      className={`group relative flex w-2.5 shrink-0 cursor-col-resize touch-none items-center justify-center border-x border-[#e3e6ea] outline-none transition-colors ${drag ? "bg-[#e3ebf8]" : "bg-g50 hover:bg-[#eef3fd] focus-visible:bg-[#eef3fd]"}`}>
      {/* 12-11 사용자 1: 경계 띠 10px(안쪽 8px) — 본문 스크롤바와 떨어져 잡기 쉽게. 가운데 손잡이 2px → 양쪽 3px로 딱 가운데 */}
      <span aria-hidden className={`h-10 w-0.5 rounded-full transition-colors ${drag ? "bg-blue" : "bg-g400 group-hover:bg-[#6f8fcf] group-focus-visible:bg-blue"}`} />
    </div>
  );
}

// 사이드바 접기(12-11 사용자 1): 접은 상태도 이 브라우저에 기억
const OPEN_KEY = "dept:pastSideOpen";
function useSideOpen() {
  const [open, setOpen] = React.useState<boolean>(() => localStorage.getItem(OPEN_KEY) !== "0");
  const toggle = React.useCallback(() => setOpen((o) => { try { localStorage.setItem(OPEN_KEY, o ? "0" : "1"); } catch { /* 저장 못 해도 화면은 움직임 */ } return !o; }), []);
  return { open, toggle };
}

const SIDE_TOC: Toc[] = ["요지", "업무 판정", "법령", "참고 자료", "과거 민원"];  // 12-11 사용자 1: 검토는 뺌

export function PastScreen({ flow, cid }: { flow: any; role: string; cid: string }) {  // role: 모든 부서가 보게 돼 안 씀(12-11)
  const box = React.useRef<HTMLElement | null>(null), side = useSideWidth(box), fold = useSideOpen();  // 훅은 아래 이른 return보다 먼저
  const r = BY_ID[cid], it = (flow.items || {})[cid] || {};
  if (!r || !F.G.CLOSED.includes(it.status)) return  // 12-11 사용자 1: 모든 부서 것이 열림 <main className="p-10 text-base text-g800">{cid}: 처리 완료 민원에 해당하지 않습니다.</main>;
  const P = people(), who = it.owner ? P[it.owner] : null;
  const meta: [string, string][] = [["민원 번호", r.id], ["접수", r.received], ["처리기한", r.due], ["완료", doneAt(it, r)]];
  const result: [string, string][] = [["처리 상태", it.status], ["처리 부서", it.dept || ""], ["담당자", who ? who.name : "없음"], ["완료일", doneAt(it, r)]];
  return (
    <main ref={box} aria-labelledby="pastdoc-h" className="flex min-h-0 flex-1 bg-white">
      <div className="relative min-w-0 flex-1">
      <button type="button" onClick={fold.toggle} aria-expanded={fold.open} aria-controls="past-side"
        title={fold.open ? "처리 자료 접기" : "처리 자료 펴기"}
        className="absolute top-4 right-5 z-10 inline-flex items-center gap-1.5 rounded-md border border-line bg-white px-2 py-1 text-sm text-g700 hover:bg-g50 hover:text-g900 focus-visible:outline-2 focus-visible:outline-blue">
        {fold.open ? <PanelRightCloseIcon aria-hidden className="size-4" /> : <PanelRightOpenIcon aria-hidden className="size-4" />}
        {fold.open ? "자료 접기" : "자료 펴기"}
      </button>
      <div className="h-full overflow-y-auto">
      <article className="mx-auto w-full max-w-[55rem] space-y-4 px-10 pt-6 pb-14">
        <a href="#/list/past" className="-ml-1.5 inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-sm text-g700 hover:bg-g50 hover:text-g900">
          <ChevronRightIcon aria-hidden className="size-4 rotate-180" />처리 완료 민원
        </a>
        <h1 id="pastdoc-h" className="text-2xl font-semibold leading-[1.4] text-g900">{r.title}</h1>
        <dl className="flex flex-wrap gap-x-5 gap-y-1 border-b border-line pb-3 text-sm">
          {meta.filter(([, v]) => v).map(([k, v]) => (
            <div key={k} className="flex gap-1.5"><dt className="text-g700">{k}</dt><dd className="text-g900 tabular-nums">{v}</dd></div>
          ))}
        </dl>
        <section className="space-y-1.5 pt-1">
          <h2 className="text-sm font-semibold text-g700">민원 원문</h2>
          <div className="text-base leading-[1.8] break-keep whitespace-pre-wrap text-g800">{r.body || "원문 없음"}</div>
        </section>
        <section className="space-y-1.5 border-t border-line pt-4">
          <h2 className="text-sm font-semibold text-g700">답변</h2>
          <div className="text-base leading-[1.8] break-keep whitespace-pre-wrap text-g800">{answerOf(it, r) || "답변 없음"}</div>
        </section>
        <section className="space-y-2 border-t border-line pt-4">
          <h2 className="text-sm font-semibold text-g700">처리결과</h2>
          <dl className="grid grid-cols-[6rem_1fr] gap-x-4 gap-y-1.5 text-sm">
            {result.map(([k, v]) => <React.Fragment key={k}><dt className="text-g700">{k}</dt><dd className="text-g900 tabular-nums">{v || "없음"}</dd></React.Fragment>)}
          </dl>

        </section>
      </article>
      </div>
      </div>
      {/* 12-11 사용자 1: 오른쪽 = 검토 화면 목차 창(하나). 원문·답변은 왼쪽 본문에 늘 있어서 목차에서 뺌. 이 화면엔 AI 표시·설명 상자 숨김 */}
      {fold.open && <SideGrip box={box} w={side.w} set={side.set} />}
      <aside id="past-side" hidden={!fold.open} aria-label="처리 자료" style={{ width: side.w }} className="flex shrink-0 flex-col [&_[data-ai]]:hidden [&_[data-by]]:hidden">
        <Panes cid={`past:${r.id}`} toc={SIDE_TOC} init={["요지"]} noSplit bare render={(k) => (
          k === "요지" ? <YojiView r={r} />
          : k === "업무 판정" ? <WorkView r={r} dept={it.dept} />
          : k === "법령" ? <LawView r={r} />
          : k === "참고 자료" ? <KbView r={r} />
          : k === "과거 민원" ? <PastView r={r} />
          : null
        )} />
      </aside>
    </main>
  );
}
