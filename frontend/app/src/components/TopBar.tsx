import type * as React from "react";
import { ChevronLeftIcon, ChevronRightIcon, InfoIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { CaseTitle, titleAttr } from "@/components/CaseTitle";
import { CasePicker } from "@/components/CasePicker";
import type { Step } from "@/lib/review";
import { cn } from "@/lib/utils";

type Props = {
  r: { id: string; title: string; body?: string }; due?: string;
  right?: React.ReactNode;  // 12-09 제목 줄 오른쪽(기한 칸)
  flags?: React.ReactNode;  // 12-21 제목 바로 뒤 표지(반복·악성 의심) — 아래 띠를 닫아도 남음
  steps?: Step[]; cur?: string; left?: Record<string, unknown[]>;  // 12-09 두 창 틀: 단계 칸·이전·다음은 안 씀(없으면 안 그림)
  go?: (k: string) => void; prev?: (() => void) | null; next?: () => void; nextName?: string;
  block?: { name: string; items: string[] } | null;  // '다음'을 눌렀는데 지금 단계가 안 끝남: 넘어가지 않고 남은 일을 보임
  pick?: { flow: unknown; role: string; cid: string };  // 다른 민원 열기(조각 8)
  practice?: { on: boolean; start: () => void; end: () => void };  // 연습(심은 오류 찾기, 조각 8)
};

// 위 줄: 민원 번호·제목·처리기한 | "요지 3 / 9", 단계 칸(번호 순, 누르면 그 단계), 이전·다음
// 다음 = 지금 단계를 마쳤으면 번호 순 다음 안 끝난 단계, 안 마쳤으면 넘어가지 않고 '아직 끝나지 않았어요'와 남은 일(12-05 사용자)
export function TopBar({ r, due, right, flags, steps, cur, left, go, prev, next, nextName, block, practice, pick }: Props) {
  const ys = (steps || []).filter((s) => s.kind === "y"), st = (steps || []).find((s) => s.key === cur);
  const label = !st ? "" : st.kind === "y" ? `요지 ${st.y} / ${ys.length}` : st.name;
  const done = (s: Step) => s.kind !== "send" && !((left || {})[s.key] || []).length;
  return (
    <header className="flex min-h-14 flex-wrap items-center gap-x-6 gap-y-2 border-b border-g300 px-6 py-2.5">
      <div className="flex min-w-0 flex-1 items-baseline gap-3">
        <span className="shrink-0 text-xs font-semibold text-g700">{r.id}</span>
        <h1 className="truncate text-lg font-semibold text-g900" title={titleAttr(r)}><CaseTitle title={r.title} body={r.body} /></h1>
        {flags}
        {due && !right ? <span className="shrink-0 text-xs text-g700">처리기한 <span className="font-semibold text-g900">{due}</span></span> : null}
        {pick ? <CasePicker flow={pick.flow} role={pick.role} cid={pick.cid} to="review" /> : null}
        {practice ? (practice.on
          ? <button type="button" onClick={practice.end} data-practice-end="" className="shrink-0 text-xs font-semibold text-g900 underline underline-offset-4">연습 끝</button>
          : <button type="button" onClick={practice.start} data-practice-start="" className="shrink-0 text-xs text-g700 hover:text-g900 hover:underline hover:underline-offset-4">연습(심은 오류 찾기)</button>) : null}
      </div>
      {right}
      {steps && cur && go && next && left ? <nav aria-label="검토 단계" className="flex items-center gap-4">
        <p className="min-w-20 text-right text-sm font-semibold text-g900" aria-live="polite" data-step-label="">{label}</p>
        <ol className="flex items-center gap-[0.1875rem]">
          {steps.map((s) => (
            <li key={s.key}>
              <Tooltip>
                <TooltipTrigger asChild>
                  <button type="button" onClick={() => go(s.key)} aria-label={`${s.name}${done(s) ? ", 끝남" : ""}`} aria-current={s.key === cur ? "step" : undefined}
                    data-step={s.key} data-done={done(s) ? "" : undefined} className="group flex h-7 items-center px-px">
                    <span className={cn("block h-1.5 w-4 rounded-[0.0625rem] transition-colors",
                      s.key === cur ? "bg-blue" : done(s) ? "bg-g700" : "bg-g300 group-hover:bg-g400",
                      s.kind !== "y" && "w-3")} />
                  </button>
                </TooltipTrigger>
                <TooltipContent side="bottom">{s.name}{done(s) ? ", 끝남" : ""}</TooltipContent>
              </Tooltip>
            </li>
          ))}
        </ol>
        <div className="flex gap-1.5">
          <Button variant="outline" onClick={() => prev && prev()} disabled={!prev}><ChevronLeftIcon aria-hidden />이전</Button>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="outline" onClick={next} disabled={cur === "send" && nextName === "보내기 전"} aria-label={`다음: ${nextName}`}>다음<ChevronRightIcon aria-hidden /></Button>
            </TooltipTrigger>
            <TooltipContent side="bottom">{(left[cur] || []).length && cur !== "send" ? "이 단계를 마쳐야 넘어가요" : `다음: ${nextName}(번호 순으로 아직 안 끝난 단계)`}</TooltipContent>
          </Tooltip>
        </div>
      </nav> : null}
      {block ? (
        <div role="status" data-next-blocked="" className="flex w-full items-start gap-2 rounded-md border border-[#f0d9a8] bg-[#fdf6e7] px-3 py-2 text-sm text-g900">
          <InfoIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-[#7a4a00]" />
          <p><span className="font-semibold">{block.name} 검토가 아직 끝나지 않았어요.</span> 남은 일: {block.items.join(" · ")}. 이 단계를 마치면 다음으로 넘어가요.</p>
        </div>
      ) : null}
    </header>
  );
}
