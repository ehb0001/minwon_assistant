// 받은 민원(12-05 plan_1205b 조각 A: 화면 구성 다시). 기관 의견 1(12-02): 첫 화면에 진행 단계별·소관 사업별 현황, 목록 칸 7, 고르면 그 민원.
//  - 주인공 하나 = '할 일' 상자(연한 바탕): 지금 내 차례인 민원 가운데 급한 셋과 그 동작. 맨 위 동작만 파란 주 단추(누를 하나)
//  - 진행 단계·소관 사업 집계는 왼쪽 메뉴로 옮김(받은편지함 보기 목록 문법, components/AppBar.tsx). 거르기 상태는 lib/inboxFilter.ts
//  - 칸 7: 번호, 제목, 접수일, 처리기한, 내부 회신기한, 소관부서(미배정이면 '미배정'), 진행상태(작은 표 + 다섯 칸 단계표)
//  - 찾기(번호·제목), 역할별 거르기(FLOW.visible), 내부 회신기한 급한 순. 고객소통처 줄 끝 동작(부서 배정·결정 6 route·guide)
//  - 12-09 사용자 1: 부서 사람으로 로그인하면 '할 일' 상자 대신 두 목록. ① 내 담당 민원(할 일 먼저) ② 부서 민원(나 아닌 담당·담당자 없음, 없음 먼저, 담당자 칸)
/* eslint-disable @typescript-eslint/no-explicit-any */
import * as React from "react";
import { ListTodoIcon, SearchIcon } from "lucide-react";
import { CaseTitle, titleAttr } from "@/components/CaseTitle";
import { DeskAction, deskWhat } from "@/components/DeskAction";
import { RegisterButton, RegisteredList } from "@/dev/Register";
import { bizName } from "@/components/AppBar";
import { lastReclass } from "@/components/Reclass";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MiniTrack, Say, Tag, stageIndex } from "@/components/kit";
import { cn } from "@/lib/utils";
import { F, deptText, dueOf, dueText, isDesk, personMode, store, unowned, useList, useSnap } from "@/lib/staff";
import { inboxFilter, useInboxFilter } from "@/lib/inboxFilter";
import { DevText } from "@/dev/Dev";

function myTurn(flow: any, r: any, role: string): boolean {
  const it = flow.items[r.id]; if (!it) return false;
  // 12-09 사람 단위: 로그인했으면 담당자(owner)가 나인 것, 안 했으면 옛 규칙(우리 부서 배정분)
  if (!isDesk(role)) return (flow.user ? it.owner === flow.user : it.dept === role) && (F.WORKING.includes(it.status));
  const k = F.deskKind(r);
  return F.G.AT_DESK.includes(it.status) || it.status === F.ST.SUBMITTED || (k != null && !F.G.CLOSED.includes(it.status));
}

// 사람 확인 사유가 붙었거나 초안에 [확인 필요]·[담당자 기입] 빈칸이 남은 민원(옛 staff.js hasNeed)
// 12-20: 목록 요약 행에는 초안이 없음 → 이 브라우저에서 고친 글이 있으면 그 글을, 없으면 서버가 본 need_mark를 씀
const hasNeed = (r: any) => { const t = store.text(r.id); return (r.reasons || []).length > 0 || (t ? /\[(?:확인\s*필요|담당자\s*기입)/.test(t) : !!r.need_mark); };
const yojiN = (r: any) => r.yoji_n ?? (r.items || []).length;  // 요약 행은 요지 수만(yoji_n)
const attN = (r: any) => r.att_n ?? (r.attachments || []).length;
const norm = (s: string) => String(s || "").replace(/\s+/g, "").toLowerCase();

// 목록 도구(옛 반대검토 #8·#10, 조각 8): 요지 많은 순 · 확인 필요 · 첨부 있음
// 12-09 사용자 1: 부서 사람 첫 화면에서는 두 목록 상자 안에 각각 따로(도구 상태도 목록마다)
type Tools = { many: boolean; need: boolean; att: boolean };
const TOOL0: Tools = { many: false, need: false, att: false };
const TOOLS: [keyof Tools, string, string][] = [["many", "요지 많은 순", "요지가 많은 민원부터"], ["need", "확인 필요", "사람 확인 사유가 붙었거나 초안에 [확인 필요] 빈칸이 남은 민원만"], ["att", "첨부 있음", "첨부가 있는 민원만(모델은 첨부를 읽지 않음)"]];
function applyTools(list: any[], t: Tools): any[] {
  const out = list.filter((r) => (!t.need || hasNeed(r)) && (!t.att || attN(r)));
  return t.many ? out.map((r, i) => [r, i] as const).sort((a, b) => yojiN(b[0]) - yojiN(a[0]) || a[1] - b[1]).map(([r]) => r) : out;
}
function ToolButtons({ tool, flip, small }: { tool: Tools; flip: (k: keyof Tools) => void; small?: boolean }) {
  return (
    <div className="ml-auto flex items-center gap-1" role="group" aria-label="목록 도구" data-tools="">
      {TOOLS.map(([k, t, tip]) => (
        <button key={k} type="button" onClick={() => flip(k)} aria-pressed={tool[k]} title={tip} data-tool={k}
          className={cn("rounded-md border", small ? "h-7 px-2 text-xs" : "h-8 px-2.5 text-sm", tool[k] ? "border-blue bg-[#eef4ff] font-medium text-blue" : "border-[#dfe3e8] bg-white text-g800 hover:bg-g50")}>{t}</button>
      ))}
    </div>
  );
}

// 12-09 사용자 1: 부서 사람 두 목록은 머리글(요지·제목·처리기한)을 눌러 정렬, 상자 머리에서 상태로 거름.
//  정렬 안 했을 때는 묶음 순서(할 일 먼저 / 담당자 없음 먼저), 정렬하면 묶음을 풀고 그 기준만. 같은 머리글을 누를 때마다 오름 → 내림 → 원래 순서
//  진행상태 머리글: 할 일(검토 중·보완 요청) 먼저(▲), 다시 누르면 제출 먼저(▼)
//  옛 도구(확인 필요·첨부 있음·완료 표시 뺌)는 목록에서 뺌: 목록에 있는 건 어차피 다 볼 민원이라 민원 안에서 볼 것
type SortKey = "요지" | "제목" | "접수일" | "처리기한" | "내부 회신기한" | "진행상태";
type Sort = { key: SortKey; dir: 1 | -1 } | null;
const SORTABLE: SortKey[] = ["요지", "제목", "접수일", "처리기한", "내부 회신기한", "진행상태"];
// 진행상태: 할 일(답변 검토 중·보완 요청) 먼저, 그다음 초안 제출(고객소통처 확정 기다림)
const STATUS_RANK: Record<string, number> = { "부서 배정됨": 0, "담당자 배정 중": 0, "담당자 배정됨": 0, "답변 작성 중": 0, "재확인 필요": 0, "제출됨": 1 };  // 12-11: 상태 11개
const sortVal: Record<SortKey, (r: any, flow: any) => number | string> = {
  요지: (r) => yojiN(r), 제목: (r) => String(r.title || ""), 접수일: (r) => String(r.received || ""), 처리기한: (r) => String(r.due || ""),
  "내부 회신기한": (r, flow) => { const n = dueOf(flow, r); return n == null ? "" : n; },
  진행상태: (r, flow) => STATUS_RANK[(flow.items[r.id] || {}).status] ?? 2,
};
function applySort(list: any[], sort: Sort, flow: any): any[] {
  if (!sort) return list;
  const g = sortVal[sort.key], f = (r: any) => g(r, flow);
  return list.map((r, i) => [r, i] as const).sort((a, b) => {
    const x = f(a[0]), y = f(b[0]);
    if (x === "" && y !== "") return 1; if (y === "" && x !== "") return -1;  // 빈 값은 늘 뒤로
    const c = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), "ko");
    return c * sort.dir || a[1] - b[1];
  }).map(([r]) => r);
}
const nextSort = (cur: Sort, key: SortKey): Sort => !cur || cur.key !== key ? { key, dir: 1 } : cur.dir === 1 ? { key, dir: -1 } : null;
type SortCtl = { sort: Sort; onSort: (k: SortKey) => void };

// 12-09 사용자 1: 내부 회신기한이 2일 이하 남으면(D-2부터, 지난 것 포함) 굵게. 내 차례인 민원만
const HOT_DAYS = 2;

// 진행상태 표의 색: 그 역할의 차례면 파랑 기운, 끝남 초록, 보완 요청 호박, 나머지 회색
function toneOf(flow: any, r: any, role: string): "gray" | "now" | "done" | "back" {
  const ph = F.phase(flow, r);
  if (F.G.CLOSED.includes(ph)) return "done";
  if (ph === F.ST.RECHECK) return "back";  // 12-09 사용자 1: 보완 요청은 내 차례여도 늘 호박색
  if (myTurn(flow, r, role)) return "now";
  return "gray";
}

// only: 왼쪽 '목록'에서 고른 목록 하나만(12-11 사용자 1). 부서 사람 화면일 때만 뜻이 있음
export function InboxScreen({ flow, role, only }: { flow: any; role: string; only?: "mine" | "team" }) {
  const desk = isDesk(role);
  const filter = useInboxFilter();
  const [q, setQ] = React.useState("");
  const snap = useSnap();
  const [tool, setTool] = React.useState<Tools>(TOOL0);  // 고객소통처·로그인 전 화면의 목록 하나용
  const flip = (k: keyof Tools) => setTool((t) => ({ ...t, [k]: !t[k] }));
  const [msg, setMsg] = React.useState<{ t: string; bad?: boolean } | null>(null);
  React.useEffect(() => { setMsg(null); }, [role]);
  React.useEffect(() => { if (personMode(flow, role)) setQ(""); }, [flow, role]);  // 찾기 칸이 없는 화면에 찾는 말이 남지 않게

  const person = personMode(flow, role);
  // 12-20 사용자 1: 목록은 이름으로 부름 — 고객소통처는 볼 수 있는 전부, 부서는 작성 중·재확인·제출됨(서버 flow.list_ids "inbox")
  const { rows: got } = useList("inbox");
  const vis: any[] = React.useMemo(() => {
    const v: any[] = got;
    const key = (r: any) => { const n = dueOf(flow, r); return n == null ? Infinity : n; };
    return [...v].sort((a, b) => key(a) - key(b) || String(a.due || "").localeCompare(String(b.due || "")) || a.id.localeCompare(b.id));
  }, [got, flow]);
  const mine = React.useMemo(() => vis.filter((r) => myTurn(flow, r, role)), [vis, flow, role]);

  const base = React.useMemo(() => {  // 왼쪽(옛) 거르기·찾기까지만. 목록 도구는 목록마다 따로 걸음
    const nq = norm(q);
    return vis.filter((r) => {
      if (filter && filter.k === "st" && F.phase(flow, r) !== filter.v) return false;
      if (filter && filter.k === "biz" && F.bizOf(r) !== filter.v) return false;
      if (filter && filter.k === "dept" && (flow.items[r.id] || {}).dept !== filter.v) return false;
      if (filter && filter.k === "mine" && !myTurn(flow, r, role)) return false;
      return !nq || norm(r.id).includes(nq) || norm(r.title).includes(nq);
    });
  }, [vis, filter, q, flow, role]);
  const rows = React.useMemo(() => applyTools(base, tool), [base, tool, snap.edits]);  // eslint-disable-line react-hooks/exhaustive-deps

  // 12-09 사람 단위 두 목록(부서 계정으로 로그인했을 때만). 찾기는 두 목록에 같이, 목록 도구는 상자마다 따로
  const people: Record<string, any> = React.useMemo(() => Object.fromEntries((store.accounts() as any[]).map((a) => [a.id, a])), [store.accounts()]);  // 계정 목록은 서버에서 늦게 옴(받으면 다시)
  const ownerOf = (r: any) => (flow.items[r.id] || {}).owner || null;
  const mineRows = React.useMemo(() => !person ? [] : base.filter((r) => ownerOf(r) === flow.user)
    .map((r, i) => [r, i] as const).sort((a, b) => Number(myTurn(flow, b[0], role)) - Number(myTurn(flow, a[0], role)) || a[1] - b[1]).map(([r]) => r),
  [base, person, flow, role]);  // eslint-disable-line react-hooks/exhaustive-deps
  const teamRows = React.useMemo(() => !person ? [] : base.filter((r) => ownerOf(r) !== flow.user)
    .map((r, i) => [r, i] as const).sort((a, b) => Number(!ownerOf(a[0])) * -1 + Number(!ownerOf(b[0])) || a[1] - b[1]).map(([r]) => r),
  [base, person, flow]);  // eslint-disable-line react-hooks/exhaustive-deps
  const mineTurn = mineRows.filter((r) => myTurn(flow, r, role)).length, teamFree = teamRows.filter((r) => !ownerOf(r)).length;
  const shortName = (a: any) => a ? String(a.name).replace(a.dept + " ", "") : "";

  const hrefOf = (cid: string) => `#/review/${cid}`;  // 12-11 사용자 1: 고객소통처도 검토 화면으로
  const filterName = !filter ? null : filter.k === "mine" ? "내 할 일" : filter.k === "st" || filter.k === "dept" ? filter.v : bizName(filter.v);

  // ro = 보기만(줄 누르기·커서·마우스 올림 표시 없음). 12-11 사용자 1: 홈 '부서 민원' 상자는 보기만, 내 민원은 '내 담당 민원'에서 엶
  const table = (list: any[], ownerCol: boolean, sc?: SortCtl, ro?: boolean) => (
    <table className="w-full table-fixed border-collapse text-sm tabular-nums">
      <colgroup>
        <col className="w-[4.25rem]" /><col />{person ? <col className="w-[3.25rem]" /> : null}<col className="w-[6.25rem]" /><col className="w-[6.25rem]" /><col className="w-[8.75rem]" />{desk ? <col className="w-[7.75rem]" /> : null}{ownerCol ? <col className="w-[7rem]" /> : null}<col className={desk ? "w-[12.25rem]" : "w-[8.75rem]"} />
        {desk ? <col className="w-[6rem]" /> : null}
      </colgroup>
      <thead>
        <tr className="text-left text-xs text-g700">
          {["번호", "제목", ...(person ? ["요지"] : []), "접수일", "처리기한", "내부 회신기한", ...(desk ? ["소관부서"] : []), ...(ownerCol ? ["담당자"] : []), "진행상태", ...(desk ? ["할 일"] : [])].map((h) => (
            <th key={h} scope="col" title={h === "요지" ? "요지(민원인이 받고 싶은 답) 개수" : undefined}
              aria-sort={sc && sc.sort && sc.sort.key === h ? (sc.sort.dir === 1 ? "ascending" : "descending") : undefined}
              className={cn("sticky top-0 z-10 border-b border-line bg-white px-3 py-2.5 font-medium whitespace-nowrap", h === "요지" && "text-center", sc && SORTABLE.includes(h as SortKey) && "p-0")}>
              {sc && SORTABLE.includes(h as SortKey) ? (
                <button type="button" onClick={() => sc.onSort(h as SortKey)} data-sort={h}
                  className={cn("inline-flex w-full items-center gap-1 px-3 py-2.5 hover:text-g900", h === "요지" && "justify-center", sc.sort && sc.sort.key === h && "font-semibold text-g900")}>
                  <span className="relative"><DevText t={h} /><span aria-hidden className="absolute top-1/2 left-full ml-0.5 -translate-y-1/2 text-[0.625rem]">{sc.sort && sc.sort.key === h ? (sc.sort.dir === 1 ? "▲" : "▼") : ""}</span></span>
                </button>
              ) : <DevText t={h} />}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {list.map((r) => {
          const it = flow.items[r.id] || {}, so = deptText(flow, r), n = dueOf(flow, r), turn = myTurn(flow, r, role), hot = n != null && n <= HOT_DAYS && turn;
          const who = it.owner ? people[it.owner] : null;
          const ext = (it.ext || []).length, what = desk ? deskWhat(flow, r) : null, ph = F.phase(flow, r), rc = desk ? lastReclass(flow, r.id) : null;
          const rro = ro && !unowned(it);  // 12-11 사용자 1: 보기만 목록이라도 담당자 없는 민원(부서 배정됨·담당자 배정 중)은 부서 누구나 엶
          return (
            <tr key={r.id} data-cid={r.id} onClick={rro ? undefined : () => { location.hash = hrefOf(r.id); }}
              className={person && unowned(it) ? "group cursor-pointer border-b border-line bg-[#eef4ff] hover:bg-[#e3ecfd]" : rro ? "border-b border-line" : "group cursor-pointer border-b border-line hover:bg-[#f5f8ff]"}>
              <td className="px-3 py-3 whitespace-nowrap text-g700">{r.id}</td>
              <td className="px-3 py-3">
                {rro ? <span title={titleAttr(r)} className={cn("block truncate text-g900", turn ? "font-semibold" : "font-medium")}><CaseTitle title={r.title} body={r.body} /></span>
                : <a href={hrefOf(r.id)} title={titleAttr(r)} onClick={(e) => e.stopPropagation()}
                  className={cn("block truncate text-g900 underline-offset-4 group-hover:underline", turn ? "font-semibold" : "font-medium")}>
                  <CaseTitle title={r.title} body={r.body} />
                </a>}
                {rc ? <p className="mt-0.5 truncate text-xs text-g800" data-reclass-row="" title={`재분류 신청: ${rc.from} — ${rc.why}`}>재분류 신청: {rc.from} — {rc.why}</p> : null}
              </td>
              {person ? <td className="px-3 py-3 text-center text-g700" data-col="yoji">{yojiN(r)}</td> : null}
              <td className="px-3 py-3 whitespace-nowrap text-g700" data-col="received">{r.received || ""}</td>
              <td className="px-3 py-3 whitespace-nowrap text-g700" data-col="due">{r.due || ""}</td>
              <td className={cn("px-3 py-3 whitespace-nowrap", hot ? "font-semibold text-g900" : "text-g700")} data-col="due-in" data-hot={hot ? "" : undefined}>{dueText(n)}</td>
              {desk ? <td className={cn("truncate px-3 py-3", so.rec ? "text-g700" : "text-g800")} title={so.text} data-col="dept">{so.text}</td> : null}
              {ownerCol ? (
                <td className="truncate px-3 py-3" data-col="owner" data-owner={it.owner || "none"}>
                  {who ? <span className="text-g800" title={who.name}>{shortName(who)}</span>
                    : <span className="inline-flex items-center gap-1.5 font-semibold text-g900"><span aria-hidden className="size-1.5 rounded-full bg-blue" />담당자 없음</span>}
                </td>
              ) : null}
              <td className="px-3 py-2.5" data-col="phase" data-phase={ph}>
                <span className="flex items-center gap-2">
                  {desk ? <MiniTrack at={stageIndex(F, ph)} /> : null}
                  <Tag tone={toneOf(flow, r, role)}>{ph}{ext ? `, 연장 ${ext}차` : ""}</Tag>
                </span>
              </td>
              {desk ? (
                <td className="px-3 py-2" data-col="act">
                  {what ? <DeskAction r={r} what={what} onDone={(t) => setMsg({ t })} /> : null}
                </td>
              ) : null}
            </tr>
          );
        })}
      </tbody>
    </table>
  );

  return (
    <main aria-labelledby="inbox-h" className="min-h-0 flex-1 overflow-auto bg-white">
      <div className="w-full px-10 pt-8 pb-14 min-[87.5rem]:px-12">
        <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
          <div>
            <h1 id="inbox-h" className="text-2xl font-semibold tracking-[-0.025em] text-g900">{desk ? "민원 접수·처리 현황" : person ? "나의 업무" : "받은 민원"}</h1>
            <p className="mt-1 text-sm text-g700" data-count={vis.length}>
              {/* 12-11 사용자 1: 부서 사람 홈은 이름·정렬 기준 빼고 내 담당·부서 건수만(부서 = 내 것 포함, 왼쪽 메뉴와 같은 셈) */}
              {person ? `내 담당 민원 ${vis.filter((r) => ownerOf(r) === flow.user).length}건 · 부서 민원 ${vis.length}건.` : `${desk ? "모든 민원" : "민원"} ${vis.length}건, 내부 회신기한 임박 순.`} 소관 사업은 AI 분류입니다.
            </p>
          </div>
          <div className="flex items-center gap-2">
          {desk ? <RegisterButton onDone={(t) => setMsg({ t })} /> : null}
          {person ? null : (  // 12-09 사용자 1: 부서 사람 첫 화면에서는 찾기 칸을 지금은 뺌
          <div className="relative w-72">
            <SearchIcon aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-g600" />
            <Input type="search" aria-label="민원 찾기(번호·제목)" placeholder="번호나 제목으로 찾기" value={q} onChange={(e) => setQ(e.target.value)} className="h-10 bg-white pl-9" />
          </div>
          )}
          </div>
        </header>

        {person ? null : <TodoBox flow={flow} role={role} mine={mine} onMsg={setMsg} />}
        {desk ? <RegisteredList onMsg={(t) => setMsg({ t })} /> : null}

        {person ? (filter || q.trim() ? (
          <p className="mt-6 text-sm text-g800" data-find-line="">
            {filterName ? <><b className="font-semibold text-g900">{filterName}</b>만</> : null}{filterName && q.trim() ? ", " : null}{q.trim() ? <>'{q.trim()}' 찾음</> : null}
            <Button variant="link" className="ml-3 text-sm" onClick={() => { inboxFilter.set(null); setQ(""); }}>모두 보기</Button>
          </p>
        ) : null) : (
        <div className="mt-8 flex flex-wrap items-center gap-x-5 gap-y-2 border-b border-line pb-3">
          <p className="text-base text-g800" data-rows={rows.length}>
            <b className="font-semibold text-g900 tabular-nums">{rows.length}</b>건
            {filterName ? <>, <b className="font-semibold text-g900">{filterName}</b>만</> : null}{q.trim() ? <>, '{q.trim()}' 찾음</> : null}
            {filter || q.trim() ? <Button variant="link" className="ml-3 text-sm" onClick={() => { inboxFilter.set(null); setQ(""); }}>모두 보기</Button> : null}
          </p>
          <ToolButtons tool={tool} flip={flip} />
        </div>
        )}
        <div className="mt-2 min-h-6"><Say msg={msg} /></div>

        {vis.length === 0 && !person ? (
          <p className="mt-8 text-base text-g800">{desk ? "민원이 없습니다." : "접수된 민원이 없습니다."}</p>
        ) : person ? (<>{/* 12-11 사용자 1: 배정된 민원이 없어도 두 상자는 그대로, 안에 '없음' */}
          {only !== "team" ? <PersonList id="mine-h" title="내 담당 민원" data="mine" rows={mineRows} flow={flow} render={(l, sc) => table(l, false, sc)}
            sub={mineRows.length ? (mineTurn ? `처리 대상 ${mineTurn}건 우선 표시` : "처리 대상 없음") : null}
            empty={base.length === vis.length ? "없음" : "조건에 맞는 민원이 없습니다."} /> : null}
          {only !== "mine" ? <PersonList id="team-h" title="부서 민원" data="team" rows={teamRows} flow={flow} render={(l, sc) => table(l, true, sc, true)} noPick
            sub={teamRows.length ? `${teamFree ? `담당자 미지정 ${teamFree}건 우선 표시` : "담당자 미지정 민원 없음"} · 조회 전용` : null}
            empty={base.length === vis.length ? "없음" : "조건에 맞는 민원이 없습니다."} /> : null}
        </>) : rows.length === 0 ? (
          <p className="mt-8 text-base text-g800">조건에 맞는 민원이 없습니다. 필터 또는 검색어를 변경하십시오.</p>
        ) : table(rows, false)}
      </div>
    </main>
  );
}

const SHOW_ROWS = 10;
// 12-09 사람 단위 목록 한 덩이: 제목·건수·한 줄 설명, 아래 표(없으면 빈 문구)
// 목록 하나 + 그 목록만의 정렬·상태 거르기
const STATUS_PICK = ["전체", "답변 작성 중", "제출됨", "재확인 필요"] as const;
// noPick: 상태 거르기 단추를 안 둠(부서 민원 상자, 사용자 1)
function PersonList({ id, title, data, rows, sub, empty, flow, render, noPick }: { id: string; title: string; data: string; rows: any[]; sub: string | null; empty: string; flow: any; render: (l: any[], sc: SortCtl) => React.ReactNode; noPick?: boolean }) {
  const [sort, setSort] = React.useState<Sort>(null);
  const [st, setSt] = React.useState<(typeof STATUS_PICK)[number]>("전체");
  const list = React.useMemo(() => applySort(st === "전체" ? rows : rows.filter((r) => (flow.items[r.id] || {}).status === st), sort, flow), [rows, st, sort, flow]);
  const sc: SortCtl = { sort, onSort: (k) => setSort((c) => nextSort(c, k)) };
  return (
    <ListSection id={id} title={title} n={list.length} total={rows.length} data={data}
      sub={!sort ? sub : sort.key === "진행상태" ? (sort.dir === 1 ? "할 일(작성 중·재확인 필요) 먼저" : "제출됨 먼저") : `${sort.key} ${sort.dir === 1 ? "오름차순" : "내림차순"}`}
      empty={rows.length && !list.length ? `${st} 상태의 민원이 없습니다.` : empty}
      tools={noPick ? undefined :
        <div className="ml-auto flex items-center gap-1" role="group" aria-label={`${title} 상태로 거르기`} data-status-pick="">
          {STATUS_PICK.map((k) => (
            <button key={k} type="button" onClick={() => setSt(k)} aria-pressed={st === k} data-status={k}
              className={cn("h-7 rounded-md border px-2 text-xs", st === k ? "border-blue bg-[#eef4ff] font-medium text-blue" : "border-[#dfe3e8] bg-white text-g800 hover:bg-g50")}>
              {k}{k === "전체" ? "" : ` ${rows.filter((r) => (flow.items[r.id] || {}).status === k).length}`}
            </button>
          ))}
        </div>
      }>
      {list.length ? render(list, sc) : null}
    </ListSection>
  );
}

function ListSection({ id, title, n, total, sub, empty, data, tools, children }: { id: string; title: string; n: number; total?: number; sub: string | null; empty: string; data: string; tools?: React.ReactNode; children: React.ReactNode }) {
  // 12-09 사용자 1: 두 목록에 같은 상자(연한 파랑 머리·테두리). 처음엔 내 담당만 파랑이었다가 같은 모양으로 맞춤
  // 12-09 사용자 1: 상자마다 10줄까지만 보이고 나머지는 상자 안에서 스크롤. 줄 높이가 달라 10번째 줄 끝을 재서 높이를 정함(머리줄은 상자 안에서 붙어 있음)
  const box = React.useRef<HTMLDivElement | null>(null);
  const [maxH, setMaxH] = React.useState<number | null>(null);
  const [short, setShort] = React.useState(false);  // 12-11 사용자 1: 표가 최소 높이에 못 미치면 마지막 줄 아래 선을 남김
  React.useLayoutEffect(() => {
    const el = box.current; if (!el) { setMaxH(null); setShort(false); return; }
    const fit = () => {
      const t = el.querySelector("table");
      setShort(!!t && t.getBoundingClientRect().height + 8 < el.clientHeight);
      const rows = el.querySelectorAll("tbody tr");
      if (rows.length <= SHOW_ROWS) { setMaxH(null); return; }
      const r = rows[SHOW_ROWS - 1].getBoundingClientRect(), b = el.getBoundingClientRect();
      setMaxH(Math.ceil(r.bottom - b.top + el.scrollTop));
    };
    fit();
    const ro = new ResizeObserver(fit); ro.observe(el);
    return () => ro.disconnect();
  }, [children, n]);
  // 12-11 사용자 1: 몸통(표·없음) 최소 높이 200px — 건수가 적거나 없어도 두 상자 크기가 들쭉날쭉하지 않게
  return (
    <section aria-labelledby={id} data-list={data}
      className="mt-6 rounded-[0.625rem] border border-[#d6e2fb] bg-white first-of-type:mt-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-t-[0.625rem] border-b border-[#e3eafa] bg-[#f5f8ff] px-5 py-3">
        <h2 id={id} className="text-lg font-semibold tracking-[-0.01em] text-g900">{title} <span className="tabular-nums">{n}</span>건{total != null && total !== n ? <span className="text-sm font-normal text-g700"> (전체 {total}건 중)</span> : null}</h2>
        {sub || n > SHOW_ROWS ? <p className="text-sm text-g700">{[sub, n > SHOW_ROWS ? `${SHOW_ROWS}건씩 표시, 나머지는 목록 안에서 스크롤` : null].filter(Boolean).join(" · ")}</p> : null}
        {tools}
      </div>
      {children ? (
        <div ref={box} tabIndex={n > SHOW_ROWS ? 0 : undefined} aria-label={n > SHOW_ROWS ? `${title} 목록(스크롤)` : undefined}
          className={cn("min-h-50 overflow-y-auto px-2 pb-1", !short && "[&_tbody_tr:last-child]:border-b-0")} style={maxH ? { maxHeight: maxH } : undefined}>{children}</div>
      )
        : <p className="min-h-50 px-5 py-4 text-sm text-g800">{empty}</p>}
    </section>
  );
}

// 주인공: 지금 내 차례인 민원 가운데 급한 셋. 맨 위 동작 하나만 파란 주 단추
function TodoBox({ flow, role, mine, onMsg }: { flow: any; role: string; mine: any[]; onMsg: (m: { t: string }) => void }) {
  const desk = isDesk(role);
  const top = mine.slice(0, 3);
  const by: Record<string, number> = {};
  mine.forEach((r) => { const p = F.phase(flow, r); by[p] = (by[p] || 0) + 1; });
  const parts = Object.entries(by).map(([p, n]) => `${p} ${n}`).join(", ");
  const showAll = inboxFilter.is("mine");
  const me = flow.user ? (store.accounts() as any[]).find((a) => a.id === flow.user) : null;
  return (
    <section aria-labelledby="todo-h" data-todo-box="" className="mt-6 rounded-[0.625rem] border border-[#d6e2fb] bg-[#f5f8ff] px-6 py-5">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <ListTodoIcon aria-hidden className="size-5 translate-y-[0.1875rem] text-g900" />
        <h2 id="todo-h" className="text-lg font-semibold tracking-[-0.01em] text-g900">
          {me ? (mine.length ? `${me.name}님 처리 대상 ${mine.length}건` : `${me.name}님 처리 대상 없음`)
            : mine.length ? `처리 대상 ${mine.length}건` : "처리 대상 없음"}
        </h2>
        {mine.length ? <p className="text-sm text-g700">{parts}</p> : null}
        {mine.length > top.length ? (
          <Button variant="link" className="ml-auto h-auto p-0 text-sm" aria-pressed={showAll} data-mine-all=""
            onClick={() => inboxFilter.toggle({ k: "mine" })}>{showAll ? "모든 민원 보기" : `할 일 ${mine.length}건만 목록에 보기`}</Button>
        ) : null}
      </div>
      {top.length ? (
        <ul className="mt-3 divide-y divide-[#e3eafa] rounded-lg border border-[#e3eafa] bg-white">
          {top.map((r, i) => {
            const ph = F.phase(flow, r), what = desk ? deskWhat(flow, r) : null;
            const go = `#/review/${r.id}`;
            const label = desk ? "확정하기" : ph === F.ST.RECHECK ? "보완하기" : "검토 시작";
            return (
              <li key={r.id} data-todo-row={r.id} className="flex items-center gap-4 px-4 py-3">
                <span className="w-12 shrink-0 text-sm text-g700 tabular-nums">{r.id}</span>
                <a href={go} title={titleAttr(r)} className="min-w-0 flex-1 truncate text-base font-medium text-g900 underline-offset-4 hover:underline">
                  <CaseTitle title={r.title} body={r.body} />
                </a>
                <span className="text-sm text-g700 whitespace-nowrap">{dueText(dueOf(flow, r))}</span>
                <Tag tone="now">{ph}</Tag>
                <span className="w-[6.5rem] shrink-0 text-right">
                  {what ? <DeskAction r={r} what={what} primary={i === 0} onDone={(t) => onMsg({ t })} />
                    : <Button asChild size={i === 0 ? "sm" : "xs"} variant={i === 0 ? "default" : "outline"}><a href={go} data-todo-go="">{label}</a></Button>}
                </span>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="mt-2 text-sm text-g800">{desk ? "배정·확정 대상 민원이 없습니다. 부서가 답변을 제출하면 이곳에 표시됩니다." : "검토 대상 민원이 없습니다."}</p>
      )}
    </section>
  );
}

