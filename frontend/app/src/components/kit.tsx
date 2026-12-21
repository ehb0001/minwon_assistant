import * as React from "react";
import { CheckIcon, CircleHelpIcon } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { cn } from "@/lib/utils";

// 설명 글은 "?" 단추 안에(명세: 블록마다 제목 하나와 경고 한 줄까지만)
export function Help({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <Popover>
      <PopoverTrigger
        aria-label={`${label} 설명`}
        className="inline-flex size-7 items-center justify-center rounded-md text-g700 hover:bg-g100 hover:text-g900 data-[state=open]:bg-g100 data-[state=open]:text-g900"
      >
        <CircleHelpIcon className="size-[1.125rem]" aria-hidden />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-96 space-y-2 leading-relaxed text-g800">
        {children}
      </PopoverContent>
    </Popover>
  );
}

export function Block({ id, title, help, warn, warnTone = "plain", children, className, refEl }: {
  id?: string; title: string; help?: React.ReactNode; warn?: React.ReactNode; warnTone?: "plain" | "red";
  children: React.ReactNode; className?: string; refEl?: React.Ref<HTMLElement>;
}) {
  const hid = React.useId();
  return (
    <section ref={refEl} id={id} aria-labelledby={hid} className={cn("space-y-3 scroll-mt-4", className)}>
      <div className="flex items-center gap-1">
        <h3 id={hid} className="text-base font-semibold leading-snug text-g900">{title}</h3>
        {help ? <Help label={title}>{help}</Help> : null}
      </div>
      {warn ? <p className={cn("text-sm font-medium", warnTone === "red" ? "text-red-ink" : "text-g900")}>{warn}</p> : null}
      {children}
    </section>
  );
}

// 하나 고르기(ToggleGroup). 켜진 것은 면·테두리·굵기에 체크 표시까지(색만으로 가르지 않음)
export function Choice<T extends string>({ value, onChange, items, label, disabled, className }: {
  value: T | undefined | null; onChange: (v: T) => void; label: string; disabled?: boolean; className?: string;
  items: { value: T; label: string; tone?: "red"; disabled?: boolean }[];
}) {
  return (
    <ToggleGroup type="single" variant="outline" spacing={2} aria-label={label} disabled={disabled}
      value={value || ""} onValueChange={(v) => { if (v) onChange(v as T); }} className={className}>
      {items.map((it) => (
        <ToggleGroupItem key={it.value} value={it.value} disabled={it.disabled}
          className={cn(it.tone === "red" && "data-[state=on]:border-red-ink data-[state=on]:text-red-ink")}>
          {value === it.value ? <CheckIcon aria-hidden className="-ml-0.5 size-4" /> : null}
          {it.label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

export const Meta = ({ children, className }: { children: React.ReactNode; className?: string }) =>
  <p className={cn("text-xs text-g700", className)}>{children}</p>;

export const Say = ({ msg }: { msg: { t: string; bad?: boolean } | null }) =>
  msg ? <p role="status" className={cn("text-sm font-medium", msg.bad ? "text-red-ink" : "text-green")}>{msg.t}</p> : null;

// 작은 상태 표(12-05 plan_1205b, "적게, 뜻 있게"): 진행상태에만 쓴다. 모서리 4px(알약 아님)
//  내 차례 = 파랑 기운(지금 단계), 끝남 = 초록 기운, 보완 요청 = 호박 기운, 나머지 = 회색. 빨강은 쓰지 않는다(거절·오류만)
export function Tag({ tone = "gray", children, className, ...rest }: { tone?: "gray" | "now" | "done" | "back"; children: React.ReactNode; className?: string } & Record<`data-${string}`, string | undefined>) {
  const c = { gray: "bg-[#eef0f3] text-g800", now: "bg-[#e6efff] text-[#174ea6]", done: "bg-[#e3f3ea] text-[#0b6b40]", back: "bg-[#fbf0dc] text-[#7a4a00]" }[tone];
  return <span {...rest} className={cn("inline-flex items-center rounded-[0.25rem] px-1.5 text-xs font-medium leading-[1.375rem] whitespace-nowrap", c, className)}>{children}</span>;
}

// 다섯 칸 단계표(등기 조회처럼): 접수 → 부서 배정 → 검토 → 제출 → 확정. 끝난 칸은 먹, 지금 칸은 파랑, 남은 칸은 옅은 회색
export const STAGES = ["접수", "부서 배정", "검토", "제출", "확정"] as const;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function stageIndex(F: any, phase: string | null): number {
  if (!phase) return 0;
  if (F.G.CLOSED.includes(phase)) return 5;
  if (phase === F.ST.SUBMITTED || phase === F.GUIDE_WAIT) return 4;
  if (F.WORKING.includes(phase)) return 2;
  return 1;  // 고객소통처 손(새로 들어옴·부서 배정 중·재분류 요청)·부서를 정해야 함
}
export function MiniTrack({ at, className }: { at: number; className?: string }) {
  return (
    <span aria-hidden className={cn("inline-flex items-center gap-[0.1875rem]", className)}>
      {STAGES.map((s, i) => (
        <span key={s} className={cn("h-[0.3125rem] w-2.5 rounded-[0.125rem]", i < at ? "bg-g800" : i === at ? "bg-blue" : "bg-[#dde1e6]")} />
      ))}
    </span>
  );
}
