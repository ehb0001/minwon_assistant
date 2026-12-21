// 검토 화면 창들이 같이 쓰는 것: 목차 이름(TOC), 누가 만든 표시(By), 요지마다 묶는 틀(ByYoji), 접는 칸(Fold).
/* eslint-disable @typescript-eslint/no-explicit-any */
import * as React from "react";
import { ChevronRightIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export const TOC = ["원문", "요지", "업무 판정", "법령", "참고 자료", "과거 민원", "초안", "검토", "담당자 답변"] as const;  // 담당자 답변 = 시연용(dev/StaffAnswer, 12-16 사용자 1), 배포 때 뺌
export type Toc = (typeof TOC)[number];

// 누가 만든 것인지(12-09 사용자 1: 지금은 화면에만, 기록은 나중에 데이터에서). 값이 없으면 AI
//  모양: 글자 오른쪽 위에 붙은 작은 표시(줄 간격은 그대로). AI는 회색 섞인 푸른빛, 담당자 등은 회색
export const By = ({ v }: { v?: string }) => (
  <span data-by={v || "AI"} className={cn("relative -top-[0.55em] ml-0.5 inline-block text-[0.6875rem] font-normal leading-none tracking-normal", v && v !== "AI" ? "text-g600" : "text-[#5d6f8e]")}>{v || "AI"}</span>
);

// 요지마다 묶어 나열하는 틀(법령·참고 자료·과거 민원 공통 모양): 요지 n + 요지 글, 그 아래 들여 쓴 목록
export function ByYoji({ r, empty, children }: { r: any; empty: string; children: (y: number) => React.ReactNode | null }) {
  const items: any[] = r.items || [];
  if (!items.length) return <p className="pt-4 text-base text-g700">요지 없음</p>;
  return (
    <ol className="space-y-9 pt-4">
      {items.map((it, i) => {
        const y = it.y ?? i + 1, body = children(y);  // y = 요지 번호(키), 보이는 번호는 차례(i + 1)
        return (
          <li key={i} data-y={y} className="scroll-mt-4">
            {/* 12-16 사용자 1: 요지마다 열고 닫기(처음엔 열림), 요지 창과 같은 화살표 */}
            <details open className="group/yoji">
            <summary className="flex cursor-default list-none items-baseline gap-3 [&::-webkit-details-marker]:hidden">
              <span title="펼치기·접기" className="relative shrink-0 cursor-pointer text-sm font-semibold text-g700 tabular-nums hover:text-g900">
                <ChevronRightIcon aria-hidden className="absolute top-[0.4rem] right-full mr-0.5 size-3.5 transition-transform group-open/yoji:rotate-90" />요지 {i + 1}
              </span>
              <span onClick={(e) => e.preventDefault()} className="min-w-0 cursor-text text-pbody font-semibold leading-[1.6] text-g900">{it.summary}</span>
            </summary>
            <div className="mt-2 ml-[3.25rem]">{body || <p className="text-sm text-g700">{empty}</p>}</div>
            </details>
          </li>
        );
      })}
    </ol>
  );
}

// 펼침 줄: 머리(한 줄) · 오른쪽 작은 값 → 펼치면 본문
export function Fold({ head, sub, children }: { head: React.ReactNode; sub?: React.ReactNode; children: React.ReactNode }) {
  return (
    <details className="group border-b border-line last:border-b-0">
      <summary className="flex cursor-pointer list-none items-baseline gap-2 py-2.5 text-sm leading-[1.6] text-g900 hover:bg-g50 [&::-webkit-details-marker]:hidden">
        <ChevronRightIcon aria-hidden className="size-3.5 shrink-0 translate-y-0.5 text-g700 transition-transform group-open:rotate-90" />
        <span className="min-w-0 flex-1">{head}</span>
        {sub ? <span className="shrink-0 text-xs text-g700 tabular-nums">{sub}</span> : null}
      </summary>
      <div className="pb-4 pl-[1.375rem] text-sm leading-[1.75] break-keep whitespace-pre-wrap text-g800">{children}</div>
    </details>
  );
}
