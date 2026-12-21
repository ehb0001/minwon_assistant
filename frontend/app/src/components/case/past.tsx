// 과거 민원 창.
/* eslint-disable @typescript-eslint/no-explicit-any */
import * as React from "react";
import { ChevronRightIcon } from "lucide-react";
import { By, ByYoji } from "./common";

// 과거 민원: 요지마다 찾은 과거 민원(최근 날짜 먼저). 줄 = 그 민원 제목 + 아래에 검색에 걸린 그 민원의 요지 + 고른 까닭(AI)(12-11 사용자 1)
//  줄을 누르면 같은 창 안에서 그 과거 민원(제목·접수/답변 날짜·원문·그때 답변)으로 바뀌고, '← 목록'으로 보던 자리에 돌아옴
export function PastView({ r }: { r: any }) {
  const [sel, setSel] = React.useState<any>(null);
  const box = React.useRef<HTMLDivElement>(null), at = React.useRef(0);
  const pane = () => box.current?.closest("[data-pane]") as HTMLElement | null;
  const open = (p: any) => { at.current = pane()?.scrollTop || 0; setSel(p); };
  const first = React.useRef(true);
  React.useLayoutEffect(() => { if (first.current) { first.current = false; return; } const el = pane(); if (el) el.scrollTop = sel ? 0 : at.current; }, [sel]);
  if (sel) return (
    <div ref={box}><PastDoc p={sel} onBack={() => setSel(null)} /></div>
  );
  return (
    <div ref={box}>
    <ByYoji r={r} empty="찾은 과거 민원 없음">
      {(y) => {
        const past: any[] = ((r.refs || {})[y] || []).slice().sort((a: any, b: any) => (b.date || "").localeCompare(a.date || ""));
        return past.length ? (
          <ul className="overflow-hidden rounded-md border border-line bg-white">
            {past.map((p, i) => (
              <li key={p.uid || i} className="border-b border-line last:border-b-0">
                <button type="button" onClick={() => open(p)} className="group/row flex w-full cursor-pointer items-baseline gap-2 px-3 py-2.5 text-left text-sm leading-[1.6] text-g900 hover:bg-g50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring">
                  <span className="min-w-0 flex-1">
                    <span className="block"><span className="font-semibold group-hover/row:underline">{p.title || p.q}</span>{p.date ? <span className="ml-2 text-xs text-g700 tabular-nums">{p.date}</span> : null}{p.tag ? <span className="ml-2 text-xs text-g700">{p.tag}</span> : null}</span>
                    {p.title && p.q ? <span className="mt-0.5 block text-xs leading-[1.6] text-g700">{p.q}<By v={p.by} /></span> : null}
                    {p.why ? (
                      <span data-ai="" className="mt-1.5 block rounded-md border border-[#c4d3f0] bg-[#f5f8ff] px-2 py-1 text-[0.75rem] leading-[1.6] text-g800">
                        <span className="mr-1.5 font-semibold text-g900">고른 까닭</span>{p.why}<By v={p.by} />
                      </span>
                    ) : null}
                  </span>
                  <ChevronRightIcon aria-hidden className="size-4 shrink-0 translate-y-0.5 self-center text-g700" />
                </button>
              </li>
            ))}
          </ul>
        ) : null;
      }}
    </ByYoji>
    </div>
  );
}

// 과거 민원 한 건(창 안 보기): 제목 · 접수일·답변일 · 원문 · 그때 답변
function PastDoc({ p, onBack }: { p: any; onBack: () => void }) {
  const meta: [string, string][] = [["민원 번호", p.cid || ""], ["접수", p.received || ""], ["답변", p.date || ""]];
  return (
    <article aria-label="과거 민원" className="space-y-3 pt-2">
      <button type="button" onClick={onBack} className="inline-flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-1 -ml-1.5 text-sm text-g700 hover:bg-g50 hover:text-g900">
        <ChevronRightIcon aria-hidden className="size-4 rotate-180" />목록
      </button>
      <h2 className="text-[1.35rem] font-semibold leading-[1.4] text-g900">{p.title || p.q}</h2>
      <dl className="flex flex-wrap gap-x-5 gap-y-1 border-b border-line pb-3 text-sm">
        {meta.filter(([, v]) => v).map(([k, v]) => (
          <div key={k} className="flex gap-1.5"><dt className="text-g700">{k}</dt><dd className="text-g900 tabular-nums">{v}</dd></div>
        ))}
      </dl>
      <section className="space-y-1.5 pt-1">
        <h3 className="text-sm font-semibold text-g700">민원 원문</h3>
        <div className="text-pbody leading-[1.8] break-keep whitespace-pre-wrap text-g800">{p.body || "원문 없음"}</div>
      </section>
      <section className="space-y-1.5 border-t border-line pt-4">
        <h3 className="text-sm font-semibold text-g700">답변</h3>
        <div className="text-pbody leading-[1.8] break-keep whitespace-pre-wrap text-g800">{p.a || "답변 없음"}</div>
      </section>
    </article>
  );
}
