// 12-11 사용자 1: 고객소통처 홈 = 대시보드만(옛 받은 민원 구성은 버림).
//  위: ① 진행 현황 · ③ 부서별 현황 · ④ 소관 사업별 · ⑤ 기한, 아래: ② 내가 할 일. 처리 완료(답변됨)는 셈에서 뺌
//  ① 칸 = 상태 11개에서 답변됨을 빼고, 부서 배정됨+담당자 배정 중을 한 칸으로 합친 8칸(12-12: 담당자 배정됨은 뺌). 합친 칸은 둘을 나눠 셈
//  판 제목을 누르면 그 목록 화면(필터 없음), 칸·줄을 누르면 그 값을 필터에 미리 고른 목록 화면(screens/DeskList.tsx)
/* eslint-disable @typescript-eslint/no-explicit-any */
import * as React from "react";
import { F, REFRESH_MS, flowRows } from "@/lib/staff";
import { hrefOf, type DeskListKey, type ListQuery } from "@/lib/route";
import { LEGAL_GAP } from "@/dev/Dev";

// 칸마다 색(12-11 사용자 1): 제목 앞 네모에만 씀(글자는 먹색). 큰 상자는 검토 화면 창과 같은 푸른 기운, 작은 칸은 흰 바탕으로 통일.
//  dataviz 기본 범주 8색을 이웃 칸(가로·세로)끼리 색약에도 갈리게 배치 — validate_palette 통과(CVD ΔE ≥ 8.3).
//  재확인 필요 = 노랑(옛 보완 요청 호박 기운), 승인됨 = 초록, 재분류 요청 = 빨강(돌려보냄)
export const CELLS: [string[], string][] = [
  [[F.ST.NEW], "#257de0"], [[F.ST.DEPT_PENDING], "#f47230"], [[F.ST.DEPT_SET, F.ST.OWNER_PENDING], "#00b894"], [[F.ST.WRITING], "#6a4ce2"],
  [[F.ST.SUBMITTED], "#ee7fac"], [[F.ST.RECHECK], "#f2a600"], [[F.ST.RECLASS], "#ec4647"], [[F.ST.APPROVED], "#008a17"],
];
// ③ 부서별: 부서 손에 있는 칸만(①과 같은 합침, 같은 색)
const DEPT_COLS = CELLS.slice(2, 6);
export const stColor = (s: string) => (CELLS.find(([ks]) => ks.includes(s)) || [[], "#9aa3ae"])[1];  // 답변됨 = 회색
// ④ 소관 업무(12-11 사용자 1): lawflow 업무 판정(scope, prompts/relevance.md [기관 정보]) 여섯 가지 + 기관 관련. 한 민원에 여럿 붙으면 각각 셈.
//  민원·질의 응대는 거의 모든 민원에 붙는 본래 일이라 막대에서 빼고 숫자만. 이름이 '업무-세부'·인용 조각으로 섞여 있어 앞머리 → 낱말 순으로 맞추고, 안 맞는 조각은 버림
export const WORKS: [string, RegExp][] = [
  ["축산물 이력관리", /이력관리/], ["축산물 품질평가", /품질평가|등급판정|등급제|인증/], ["축산 유통 혁신", /유통 혁신|원패스|수출입|축산물 유통/],
  ["스마트축산", /스마트축산/], ["위생·안전 및 AI 전환", /위생·안전|AI 전환/], ["기관 관련", /기관 관련/],
];
export const QA = "민원·질의 응대", NONE = "관련 업무 없음";  // 12-11 사용자 1: 관련 없음(여섯 업무·기관 관련·질의 응대 어느 것도 안 잡힘)도 막대로, 회색
export function worksOf(r: any): Set<string> {
  const out = new Set<string>();
  (r.work_items || []).forEach((w: any) => String(w.name || "").split(/,|또는/).forEach((x) => {
    const t = x.trim(); if (!t) return;
    const head = [QA, ...WORKS.map(([k]) => k)].find((k) => t.startsWith(k));
    if (head) { out.add(head); return; }
    const hit = WORKS.find(([, re]) => re.test(t)); if (hit) out.add(hit[0]);
  }));
  return out;
}
// ③ 부서 줄 = 축평원 직제 본원 부서 전부(12-11 사용자 1 "따로 넣어"). 출처: ALIO 직제규정 시행규칙(2026-09-30 시행) 별표 5 업무분장,
//  저장소 data/jurisdiction/v2/부서분장.jsonl. 고객소통처(배정하는 쪽)·부서 공통·지원(지역 지원 공통 분장)은 뺌. 순서는 직제 순(본부별), 0건끼리는 이 순서
export const ORG_DEPTS = [
  "감사실", "전략기획처", "혁신성과처", "법무팀", "품질평가처", "축산인증반", "AI판정전환팀", "연구개발처", "이력관리처", "유통거래관리처", "축산합동점검반",
  "제도산업지원처", "유통정보처", "유통조사지원팀", "수급지원처", "스마트축산기획처", "스마트기반조성처", "스마트축산지원처", "지능정보기획처", "빅데이터분석처",
  "정보화사업처", "정보보안팀", "안전보건관리처", "운영지원처",
];
const orgIdx = (k: string) => { const i = ORG_DEPTS.indexOf(k); return i < 0 ? ORG_DEPTS.length : i; };
// ⑤ 법정 처리기한(12-11 사용자 1): 시연 자료의 처리기한은 2023~2026-01이라 실제 오늘로 재면 전부 지남 →
//  가정 '내부 회신기한 = 처리기한 LEGAL_GAP일 전'으로 가상 내부 회신기한(due_in)에서 셈. 답변됨 전까지(승인됨 포함) 셈 — 승인돼도 민원인에게 답이 나가기 전이라 법정 기한은 살아 있음(12-12 사용자 1). 개발용 가정 — site/dept/개발용_가정.md
// LEGAL_GAP은 dev/Dev.tsx(시연 자료 가정, 배포 때 실제 처리기한으로 바꿈)
// 기한 구간(⑤와 목록 필터가 같이 씀). 회신기한 = 부서 손(WORKING)에 있는 민원만, 처리기한 = 답변됨 전까지, 연장 = 끝나지 않은 민원에 연장 기록
export const BUCKETS = ["지남", "D-2 이내", "D-3 이상"];
const bucket = (n: number) => n < 0 ? BUCKETS[0] : n <= 2 ? BUCKETS[1] : BUCKETS[2];
export const replyBucket = (it: any) => F.WORKING.includes(it.status) && it.due_in != null ? bucket(it.due_in) : null;
export const legalBucket = (it: any) => it.status !== F.ST.ANSWERED && it.due_in != null ? bucket(it.due_in + LEGAL_GAP) : null;
export const extOf = (it: any) => (it.ext || []).length && !F.G.CLOSED.includes(it.status) ? "있음" : "없음";
// 소관부서(필터 값): 부서에 가 있으면 그 부서, 아니면 고객소통처(미배정)
export const deptOf = (it: any): string => it.dept && it.dept !== F.DESK ? it.dept : F.DESK;
const to = (key: DeskListKey, q?: ListQuery) => hrefOf({ name: "list", key, q });
// ③ 부서별 숫자 = 부서 손(부서 배정됨~답변 작성 중·재확인 필요)+제출됨 → 부서 줄·계를 누르면 이 상태들도 같이 골라 건수가 같게
const IN_DEPT = () => DEPT_COLS.flatMap(([ks]) => ks);
const sum = (n: Record<string, number>, ks: string[]) => ks.reduce((a, s) => a + (n[s] || 0), 0);

// 12-11 사용자 1 "디자인 네가 원하는대로, 기능만 그대로": 같은 크기 칸을 늘어놓는 틀(흔한 대시보드 틀)을 걷고
//  옅은 회색 바닥(g50) 위 흰 판, 판 머리는 제목 + 오른쪽 개수. 주인공은 ② 내가 할 일 하나만 푸른 바탕(DESIGN.md 12-05 "주인공 하나만 연한 바탕 상자").
//  ① 진행 현황은 흐름 순서 그대로 비율 띠 하나 + 상태 8열(세로 1px 선으로 가름). 빨강은 기한 지남 숫자에만(DESIGN 'D-n' 규칙)
// fill: 판이 받은 높이를 다 쓰고 몸통이 남는 높이를 가짐(③ 표 스크롤 칸이 화면 높이에 맞춰 늘고 줄게)
// href: 판 제목을 누르면 그 목록(필터 없음)
function Panel({ id, title, href, meta, className, fill, children }: { id: string; title: string; href: string; meta?: React.ReactNode; className?: string; fill?: boolean; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id} className={`rounded-lg border border-line bg-white ${fill ? "flex min-h-0 flex-col" : ""} ${className || ""}`}>
      <header className="flex items-baseline justify-between gap-3 px-6 pt-5">
        <h2 id={id} className="text-lg font-semibold tracking-[-0.01em] text-g900"><a href={href} className={TITLE_LINK} title={`${title} 목록 전체 보기`}>{title}<span aria-hidden className="ml-1 text-g600">›</span></a></h2>
        {meta != null ? <span className="text-sm tabular-nums text-g700">{meta}</span> : null}
      </header>
      <div className={`px-6 pt-4 pb-6 ${fill ? "flex min-h-0 flex-1 flex-col" : ""}`}>{children}</div>
    </section>
  );
}
export const Mark = ({ c }: { c: string }) => <span aria-hidden className="inline-block size-2.5 shrink-0 rounded-[0.1875rem]" style={{ background: c }} />;
// 누르는 곳: 판 제목은 밑줄(마우스 올림), 칸·줄은 옅은 푸른 바닥(목록 줄과 같은 #f5f8ff)
const TITLE_LINK = "underline-offset-4 hover:underline focus-visible:underline";
const HIT = "rounded-md transition-colors hover:bg-[#f5f8ff] focus-visible:bg-[#f5f8ff] focus-visible:outline-2 focus-visible:outline-blue";

export function DeskHome({ flow, role }: { flow: any; role: string }) {
  // 12-20 사용자 1: 대시보드는 목록 행 없이 흐름 상태로 셈(이벤트·REFRESH_MS마다 흐름이 맞춰짐). 소관 업무(④)만 행 칸(업무 판정)이 필요해 서버가 셈(GET /api/counts, 흐름이 바뀔 때와 REFRESH_MS마다)
  const [bizSrv, setBizSrv] = React.useState<Record<string, number>>({});
  const [tick, setTick] = React.useState(0);
  React.useEffect(() => { const t = setInterval(() => setTick((x) => x + 1), REFRESH_MS); return () => clearInterval(t); }, []);
  const fv = React.useMemo(() => Object.entries(flow.items || {}).map(([k, it]: [string, any]) => k + it.status).join(","), [flow]);
  React.useEffect(() => {
    let live = true;
    fetch("/api/counts", { credentials: "same-origin", cache: "no-store" }).then((x) => (x.ok ? x.json() : null)).then((d) => { if (live && d && d.biz) setBizSrv(d.biz); }).catch(() => {});
    return () => { live = false; };
  }, [fv, tick]);
  const d = React.useMemo(() => {
    const n: Record<string, number> = {}, dept: Record<string, Record<string, number>> = {}, biz: Record<string, number> = {};
    let late = 0, soon = 0, rest = 0, ext = 0, lLate = 0, lSoon = 0, lRest = 0;
    F.visible(flow, flowRows(flow), role).forEach((r: any) => {
      const it = flow.items[r.id] || {}, s = it.status;
      n[s] = (n[s] || 0) + 1;
      if (s === F.ST.ANSWERED) return;
      if (it.dept && it.dept !== F.DESK && F.WORKING.concat(F.ST.SUBMITTED).includes(s)) { const m = (dept[it.dept] ||= {}); m[s] = (m[s] || 0) + 1; }
      const rb = replyBucket(it), lb = legalBucket(it);  // 12-11 사용자 1: 그 외(D-3 이상)도 보임
      if (rb === BUCKETS[0]) late++; else if (rb === BUCKETS[1]) soon++; else if (rb) rest++;
      if (lb === BUCKETS[0]) lLate++; else if (lb === BUCKETS[1]) lSoon++; else if (lb) lRest++;
      if (extOf(it) === "있음") ext++;
    });
    // 12-11 사용자 1: 처리 부서는 0건이어도 다 보임(직제 부서 ORG_DEPTS, 배정돼 있는데 목록에 없는 부서도 그대로 셈)
    ORG_DEPTS.forEach((k) => { dept[k] ||= {}; });
    const depts = Object.keys(dept).map((k) => ({ k, m: dept[k], t: DEPT_COLS.reduce((a, [ks]) => a + sum(dept[k], ks), 0) }))
      .sort((a, b) => b.t - a.t || orgIdx(a.k) - orgIdx(b.k) || a.k.localeCompare(b.k));
    const bizKeys = [...WORKS.map(([k]) => k), NONE];  // 12-11 사용자 1: 0건이어도 늘 보임
    Object.assign(biz, bizSrv);
    return { n, depts, biz, bizKeys, late, soon, rest, ext, lLate, lSoon, lRest };
  }, [flow, role, bizSrv]);
  const { n } = d;
  const total = sum(n, CELLS.flatMap(([ks]) => ks));
  const bizMax = Math.max(1, ...d.bizKeys.map((k) => d.biz[k] || 0));

  return (
    <main aria-label="대시보드" className="flex min-h-0 flex-1 flex-col overflow-auto bg-g50">
      {/* 12-11 사용자 1 "아래 여백 애매하게 넘침": 화면 높이에 딱 맞춤(위아래 여백 같게). ③ 표 칸이 남는 높이를 가짐. 가운데 줄 하한은 고정 360px(④ 판 높이쯤). 하한을 auto로 두면 ③ 표 전체 높이까지 늘어남(12-11 "겁나 길어짐").
          진짜 원인: 이 묶음(flex 자식)의 기본 하한 min-height:auto가 1fr 줄을 ③ 표 전체 높이로 셈 → 묶음에 min-h-0. 화면이 더 낮으면 내용이 넘쳐 main이 스크롤 */}
      <div className="flex min-h-0 w-full flex-1 flex-col gap-4 px-10 py-8 min-[87.5rem]:px-12">
        {/* ① 진행 현황: 비율 띠(흐름 순서, 칸 사이 2px) + 상태 8열. 합친 열은 큰 숫자 아래 둘을 나눠 셈 */}
        <Panel id="home-st-h" title="처리 현황" href={to("status")}>
          <div aria-hidden className="flex h-2.5 gap-[0.125rem] overflow-hidden rounded-[0.25rem] bg-g100">
            {total ? CELLS.map(([ks, c]) => { const v = sum(n, ks); return v ? <span key={ks[0]} title={`${ks.join(" · ")} ${v}건`} style={{ flexGrow: v, background: c }} /> : null; }) : null}
          </div>
          <ul data-home-status="" className="mt-5 grid grid-cols-4 gap-y-5 min-[75rem]:grid-cols-8">
            {CELLS.map(([ks, c], i) => (
              <li key={ks[0]} data-cell={ks.join("+")} className={`flex px-2 ${i === 0 ? "pl-0" : i === 4 ? "pl-0 min-[75rem]:border-l min-[75rem]:border-line min-[75rem]:pl-2" : "border-l border-line"}`}>
                <a href={to("status", { st: ks })} className={`flex w-full flex-col px-2 py-1.5 ${HIT}`}>
                  <span className="flex min-h-[2.9em] items-start gap-2 text-sm leading-snug text-g800"><span className="mt-[0.4em]"><Mark c={c} /></span><span>{ks.join(" · ")}</span></span>
                  <span className="mt-1 text-[2.125rem] font-semibold leading-none tracking-[-0.02em] tabular-nums text-g900">{sum(n, ks)}</span>
                  {ks.length > 1 ? <span className="mt-1.5 text-xs tabular-nums text-g700">{ks.map((s) => n[s] || 0).join(" · ")}</span> : null}
                </a>
              </li>
            ))}
          </ul>
        </Panel>

        {/* 12-12 사용자 1 "기한이 아래 내 할 일 침범": 줄 하한을 고정 360px·minmax(0,…)에서 auto로 — ④·⑤ 판이 다 들어가는 높이까지는 줄이 늘어남.
            ③ 부서 표는 contain:size로 줄 높이 셈에서 빠지고(늘어난 줄 높이만큼 늘어나 그 안에서 스크롤) → 12-11 "겁나 길어짐"은 다시 안 생김 */}
        <div className="grid grid-cols-1 items-start gap-4 min-[75rem]:flex-1 min-[75rem]:grid-cols-12 min-[75rem]:grid-rows-[minmax(auto,1fr)]">
          {/* ③ 부서별 현황: 부서 손에 있는 민원(제출됨 포함), 많은 순 */}
          <Panel id="home-dept-h" title="부서별 현황" href={to("status")} meta={`${d.depts.length}개 부서 · 계 많은 순`} fill className="min-[75rem]:col-span-6 min-[75rem]:self-stretch min-[75rem]:[contain:size]">
            {d.depts.length ? (
              // 12-11 사용자 1: 24줄이라 스크롤 칸. 넓은 화면은 남는 높이만큼, 좁아서 판이 쌓이면 318px, 머리줄은 위에 붙음. 많은 순이라 바쁜 부서는 늘 보임
              <div className="-mr-4 max-h-[19.875rem] min-h-0 flex-1 overflow-y-auto overscroll-contain pr-4 [scrollbar-width:thin] min-[75rem]:max-h-none">
              <table data-home-dept="" className="w-full border-collapse text-base tabular-nums">
                <thead>
                  <tr className="text-xs text-g700">
                    <th scope="col" className="sticky top-0 z-10 border-b border-line bg-white pb-2 text-left align-bottom font-medium">부서</th>
                    {DEPT_COLS.map(([ks, c]) => (
                      <th key={ks[0]} scope="col" className="sticky top-0 z-10 border-b border-line bg-white pb-2 pl-3 text-right align-bottom font-medium">
                        <span className="inline-flex items-baseline justify-end gap-1.5"><Mark c={c} /><span>{ks.join(" · ")}</span></span>
                      </th>
                    ))}
                    <th scope="col" className="sticky top-0 z-10 border-b border-line bg-white pb-2 pl-3 text-right align-bottom font-medium">계</th>
                  </tr>
                </thead>
                <tbody>
                  {d.depts.map(({ k, m, t }) => (
                    <tr key={k} data-dept={k} className="border-b border-line last:border-0">
                      {/* 12-11 사용자 1: 부서 이름·계 = 그 부서로, 숫자 칸 = 그 부서 + 그 상태로 거른 목록 */}
                      <th scope="row" className="p-0 text-left font-medium text-g900"><a href={to("status", { dept: [k], st: IN_DEPT() })} className={`-ml-2 block px-2 py-2.5 ${HIT}`}>{k}</a></th>
                      {DEPT_COLS.map(([ks]) => { const v = sum(m, ks); return <td key={ks[0]} className="p-0 text-right"><a href={to("status", { dept: [k], st: ks })} className={`block py-2.5 pr-1 pl-3 ${HIT} ${v ? "text-g800" : "text-g400"}`}>{v}</a></td>; })}
                      <td className="p-0 text-right font-semibold text-g900"><a href={to("status", { dept: [k], st: IN_DEPT() })} className={`block py-2.5 pr-1 pl-3 ${HIT}`}>{t}</a></td>
                    </tr>
                  ))}
                </tbody>
                {/* 12-11 사용자 1: 24개 부서 뒤에 계 줄. 스크롤해도 보이게 아래에 붙임 */}
                <tfoot>
                  <tr data-dept-total="">
                    <th scope="row" className="sticky bottom-0 border-t border-g400 bg-white py-2.5 text-left font-semibold text-g900">계</th>
                    {DEPT_COLS.map(([ks]) => { const v = d.depts.reduce((a, x) => a + sum(x.m, ks), 0); return <td key={ks[0]} className="sticky bottom-0 border-t border-g400 bg-white p-0 text-right font-semibold"><a href={to("status", { st: ks })} className={`block py-2.5 pr-1 pl-3 ${HIT} ${v ? "text-g900" : "text-g400"}`}>{v}</a></td>; })}
                    <td className="sticky bottom-0 border-t border-g400 bg-white p-0 text-right font-semibold text-g900"><a href={to("status", { st: IN_DEPT() })} className={`block py-2.5 pr-1 pl-3 ${HIT}`}>{d.depts.reduce((a, x) => a + x.t, 0)}</a></td>
                  </tr>
                </tfoot>
              </table>
              </div>
            ) : <p className="text-base text-g800">없음</p>}
          </Panel>

          {/* ④ 소관 업무별: 답변됨을 뺀 민원, lawflow 업무 판정 기준(한 민원 여러 업무). 한 계열이라 한 색 막대, 관련 업무 없음은 회색 */}
          <Panel id="home-biz-h" title="소관 업무별" href={to("status")} className="min-[75rem]:col-span-4">
            <ul data-home-biz="" className="flex flex-col">
              {[...d.bizKeys, QA].map((k) => {
                const v = d.biz[k] || 0;
                return (
                  <li key={k} data-biz={k} className={k === QA ? "mt-2.5" : ""}>
                    <a href={to("status", { work: [k] })} className={`-mx-2 grid grid-cols-[minmax(0,10.5rem)_1fr_2.5rem] items-stretch gap-x-3 px-2 text-sm ${HIT}`}>
                      <span className="truncate self-center py-[0.3125rem] text-g800" title={k}>{k}</span>
                      {k === QA ? <span /> : <span className="flex items-center border-l border-g400"><span className="h-2.5 rounded-r-[0.25rem]" style={{ width: `${(v / bizMax) * 100}%`, background: k === NONE ? "#9aa3ae" : "#257de0" }} /></span>}
                      <span className={`self-center text-right text-base font-semibold tabular-nums ${v ? "text-g900" : "text-g400"}`}>{v}</span>
                    </a>
                  </li>
                );
              })}
            </ul>
          </Panel>

          {/* ⑤ 기한: 내부 회신기한(가상)·연장. 법정 처리기한 임박은 시연용 '오늘' 날짜를 정한 뒤 */}
          <Panel id="home-due-h" title="기한" href={to("status")} className="min-[75rem]:col-span-2 min-[75rem]:self-stretch">  {/* 12-12 사용자 1: 옆 ③ 부서별 현황과 높이를 맞춤(줄 높이만큼 늘림) */}
            {/* 위 박스: 내부 회신기한(부서 손) · 연장 / 아래 박스: 법정 처리기한(답변됨 전까지) */}
            {/* 12-12 사용자 1: 가로선 대신 회신기한 묶음·처리기한 묶음을 따로 박스로 */}
            <div data-home-due="" className="flex flex-col gap-3">
              {([
                ["회신기한", [["회신기한 지남", d.late, true, { reply: [BUCKETS[0]] }], ["D-2 이내", d.soon, false, { reply: [BUCKETS[1]] }], ["D-3 이상", d.rest, false, { reply: [BUCKETS[2]] }], ["연장", d.ext, false, { ext: ["있음"] }]]],
                ["처리기한", [["처리기한 지남", d.lLate, true, { legal: [BUCKETS[0]] }], ["처리기한 D-2 이내", d.lSoon, false, { legal: [BUCKETS[1]] }], ["처리기한 D-3 이상", d.lRest, false, { legal: [BUCKETS[2]] }]]],
              ] as [string, [string, number, boolean, ListQuery][]][]).map(([g, rows]) => (
                <dl key={g} aria-label={g} data-due-group={g} className="flex flex-col gap-4 rounded-md border border-line px-4 py-3.5">
                  {rows.map((row) => (
                    <div key={row[0]} data-cell={row[0]}>
                      <a href={to("status", row[3])} className={`-mx-2 -my-1 flex items-center justify-between gap-3 px-2 py-1 ${HIT}`}>
                        {/* 12-21 사용자 1: 이름과 숫자를 세로 가운데로 맞춤(이름이 두 줄이 돼도 숫자가 위로 붙지 않게) */}
                        <dt className="min-w-0 text-sm leading-snug text-g800">{row[0]}</dt>
                        {/* 12-21 사용자 1: 칸이 좁으면 숫자(169)가 16/9로 갈라지던 것 → 숫자는 줄바꿈·줄어듦 없이, 이름만 줄바꿈 */}
                        <dd className={`shrink-0 whitespace-nowrap text-[1.75rem] font-semibold leading-none tabular-nums ${row[2] && row[1] ? "text-red-ink" : row[1] ? "text-g900" : "text-g400"}`}>{row[1]}</dd>
                      </a>
                    </div>
                  ))}
                </dl>
              ))}
            </div>
          </Panel>
        </div>

        {/* ② 내가 할 일(고객소통처): 이 화면의 주인공 — 하나만 푸른 바탕 */}
        <section aria-labelledby="home-todo-h" data-home-todo="" className="rounded-lg border border-[#c4d3f0] bg-[#f5f8ff] px-6 pt-5 pb-6">
          <h2 id="home-todo-h" className="text-lg font-semibold tracking-[-0.01em] text-g900"><a href={to("status", TODO_Q())} className={TITLE_LINK} title="내가 할 일 목록 보기">내가 할 일<span aria-hidden className="ml-1 text-g600">›</span></a></h2>
          <ul className="mt-4 grid grid-cols-3 gap-4">
            {([["배정 대기", sum(n, F.G.AT_DESK), F.G.AT_DESK], ["확정 대기", n[F.ST.SUBMITTED] || 0, [F.ST.SUBMITTED]], ["발송 대기", n[F.ST.APPROVED] || 0, [F.ST.APPROVED]]] as [string, number, string[]][]).map(([k, v, st]) => (
              <li key={k} data-cell={k}>
                <a href={to("status", { st })} className="flex items-center justify-between gap-3 rounded-md border border-[#dbe5f8] bg-white px-5 py-4 transition-colors hover:border-[#a9bfe8] focus-visible:outline-2 focus-visible:outline-blue">
                  <span className="text-base font-medium text-g900">{k}</span>
                  <span className={`text-[2.125rem] font-semibold leading-none tracking-[-0.02em] tabular-nums ${v ? "text-blue" : "text-g400"}`}>{v}</span>
                </a>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </main>
  );
}

// 12-11 사용자 1: 고객소통처 왼쪽 '목록' = 대시보드 판마다 한 화면. 순서는 할 일 먼저, 그다음 대시보드 위에서 아래 순.
//  목록 화면은 screens/DeskList.tsx. 메뉴 숫자는 손이 가야 하는 두 곳(내가 할 일 합, 기한 지남+D-2)에만
// 12-11 사용자 1: 목록 다섯이 표·필터가 같아 셋으로 합침 — 현황(답변됨 뺀 전부, 대시보드 칸·판 제목은 다 여기로 + 필터), 내가 할 일, 기한 임박(내부 회신기한·처리기한 둘 다)
export const DESK_LISTS: [DeskListKey, string][] = [["status", "처리 현황"], ["due", "기한 임박"]];
// 12-11 사용자 1: 내가 할 일 = 따로 목록이 아니라 처리 현황 + 상태 필터(배정 대기 셋·확정 대기·발송 대기)를 미리 고른 것
export const TODO_ST = () => [...F.G.AT_DESK, F.ST.SUBMITTED, F.ST.APPROVED];
export const TODO_Q = (): ListQuery => ({ st: TODO_ST() });
// 12-11 사용자 1: '기한 임박' 아래 하위 목차 — 따로 목록이 아니라 기한 임박 목록에 그 기한 필터(지남·D-2 이내)를 미리 고른 것
export const DUE_SUBS: [string, "reply" | "legal", ListQuery][] = [["회신기한", "reply", { reply: [BUCKETS[0], BUCKETS[1]] }], ["처리기한", "legal", { legal: [BUCKETS[0], BUCKETS[1]] }]];
// 기한 임박: 내부 회신기한(부서 손) 또는 처리기한이 지났거나 D-2 이내
const hot = (b: string | null) => b === BUCKETS[0] || b === BUCKETS[1];
export const replyHot = (it: any) => hot(replyBucket(it)), legalHot = (it: any) => hot(legalBucket(it));
export const urgent = (it: any) => replyHot(it) || legalHot(it);
export function deskMenuCounts(flow: any): Record<string, number> {
  let todo = 0, due = 0, reply = 0, legal = 0;
  Object.values(flow.items || {}).forEach((it: any) => {
    if (F.G.AT_DESK.includes(it.status) || it.status === F.ST.SUBMITTED || it.status === F.ST.APPROVED) todo++;
    if (urgent(it)) due++;
    if (replyHot(it)) reply++;
    if (legalHot(it)) legal++;
  });
  return { todo, due, reply, legal };
}
