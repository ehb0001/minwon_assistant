// 원문·요지·업무 판정 창.
/* eslint-disable @typescript-eslint/no-explicit-any */
import * as React from "react";
import { ChevronRightIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { By } from "./common";

// 원문: 제목(h2) · 정보 줄(접수 때 알 수 있는 것만: 접수일·처리기한·배정 부서·담당자·첨부) · 본문
export function OriginView({ r, meta }: { r: any; meta?: [string, string][] }) {
  const rows: [string, string][] = [["접수", r.received], ...(meta || []), ...((r.attachments || []).length ? [["첨부", r.attachments.join(", ")] as [string, string]] : [])];
  return (
    <article aria-label="민원 원문" className="space-y-3">
      <h2 className="pt-4 text-ptitle font-semibold leading-[1.4] text-g900">{r.title}</h2>
      <dl className="flex flex-wrap gap-x-5 gap-y-1 border-b border-line pb-4 text-sm">
        {rows.filter(([, v]) => v).map(([k, v]) => (
          <div key={k} className="flex gap-1.5"><dt className="text-g700">{k}</dt><dd className="text-g900 tabular-nums">{v}</dd></div>
        ))}
      </dl>
      <div className="pt-2 text-pbody leading-[1.8] break-keep whitespace-pre-wrap text-g800">{r.body}</div>
    </article>
  );
}


const posOf = (q: any): number => {
  const sp: any[] = q.spans || [];
  const t = sp.find((z) => z.f === "title"), bo = sp.find((z) => z.f === "body");
  return t ? -1e6 + (t.a || 0) : bo ? bo.a : 1e9;
};

// 요지: 번호 붙은 요지 목록, 요지마다 원문 인용을 하위 목록으로(역할 이름 + 인용 글). 각 요지에 data-y(다른 창에서 그 자리로)
// 인용 순서: 원문에 나오는 순서(제목 → 본문, 자리 못 찾은 것은 뒤). 담당자가 요지를 고쳐 저장했으면 그때 정한 순서(ord)
// 12-11 사용자 1: 읽기 화면과 고치기 화면이 같은 순서를 쓰게 한 곳에서
export function orderQuotes(quotes: any[]): any[] {
  const qs = quotes.filter((q: any) => q.text);
  if (qs.length && qs.every((q: any) => q.ord != null)) return qs.slice().sort((a: any, b: any) => a.ord - b.ord);
  return qs.map((q: any, j: number) => ({ q, j, at: posOf(q) })).sort((x: any, y: any) => x.at - y.at || x.j - y.j).map((x: any) => x.q);
}

export function YojiView({ r }: { r: any }) {
  const items: any[] = r.items || [];
  // 12-16 사용자 1: 요지 아래 인용을 요지마다 접기(처음엔 펼침)
  const [shut, setShut] = React.useState<Set<number>>(new Set());
  const flip = (i: number) => setShut((o) => { const n = new Set(o); if (n.has(i)) n.delete(i); else n.add(i); return n; });
  if (!items.length) return <p className="pt-4 text-base text-g700">요지 없음</p>;
  return (
    <ol className="space-y-7 pt-4">
      {items.map((it, i) => {
        const qs = orderQuotes(it.quotes || []);
        const open = !shut.has(i);
        return (
          <li key={i} data-y={i + 1} className="scroll-mt-4">
            <div className="flex items-baseline gap-3">
              {qs.length ? (
                <button type="button" aria-expanded={open} aria-label={`요지 ${i + 1} 인용 ${open ? "접기" : "펼치기"}`} title={open ? "인용 접기" : "인용 펼치기"} onClick={() => flip(i)}
                  className="relative h-fit shrink-0 rounded text-sm font-semibold text-g700 tabular-nums hover:text-g900 focus-visible:ring-2 focus-visible:outline-none">
                  <ChevronRightIcon aria-hidden className={cn("absolute top-[0.4rem] right-full mr-0.5 size-3.5 transition-transform", open && "rotate-90")} />요지 {i + 1}
                </button>
              ) : (
                <span className="shrink-0 text-sm font-semibold text-g700 tabular-nums">요지 {i + 1}</span>
              )}
              <p className="min-w-0 text-pbody font-semibold leading-[1.6] text-g900">{it.summary}<By v={it.by} /></p>
            </div>
            {qs.length && open ? (
              <ul className="mt-2.5 ml-[3.25rem] space-y-1.5 border-l-2 border-g200 pl-4">
                {qs.map((q: any, j: number) => (
                  <li key={j} className="flex gap-2.5 text-sm leading-[1.7]">
                    <span className="w-[4.5rem] shrink-0 text-g700">{q.role}</span>
                    <span className="min-w-0 text-g800">{q.text}</span>
                  </li>
                ))}
              </ul>
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}

// 업무 판정: 판정 줄(관련도·처리 — AI, 배정 부서 — 고객소통처) + 관련 업무 목록(업무 이름, 짚은 원문, 까닭)
export function WorkView({ r, dept }: { r: any; dept?: string }) {
  const W: any[] = r.work_items || [];
  const rows: [string, React.ReactNode][] = [
    ["관련도", <>{r.relevance || "판정 없음"}{r.relevance ? <By v={(r.judge_by || {}).relevance} /> : null}</>],
    ["처리", <>{r.group === "업무 외" ? "업무 외 안내" : "답변"}<By v={(r.judge_by || {}).group} /></>],
    ["배정 부서", dept || "아직 없음"],
  ];
  return (
    <div className="space-y-6 pt-4">
      <dl className="flex flex-wrap gap-x-6 gap-y-1.5 border-b border-line pb-4 text-base">
        {rows.map(([k, v]) => (
          <div key={k} className="flex items-baseline gap-2"><dt className="text-sm text-g700">{k}</dt><dd className="font-semibold text-g900">{v}</dd></div>
        ))}
      </dl>
      {W.length ? (
        <ol className="space-y-6">
          {W.map((w, i) => (
            <li key={i}>
              <p className="text-base font-semibold leading-[1.6] text-g900">{w.name}<By v={w.by} /></p>
              {w.quote || w.why ? (
                <div className="mt-2 space-y-2 border-l-2 border-g200 pl-4 text-sm leading-[1.7]">
                  {w.quote ? <p className="text-g800">{w.quote}</p> : null}
                  {/* 12-11 사용자 1: 까닭은 AI 근거 상자로 */}
                  {w.why ? (
                    <div className="rounded-md border border-[#d6e2fb] bg-[#f5f8ff] px-3 py-2" data-work-why="">
                      <p className="text-g800"><span className="mr-2 font-semibold text-g700">근거</span>{w.why}<By /></p>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </li>
          ))}
        </ol>
      ) : <p className="text-base text-g700">관련 업무 없음</p>}
    </div>
  );
}
