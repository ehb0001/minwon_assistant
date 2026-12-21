// 다른 민원으로 바로 가기(12-05 plan_1205 조각 8, 반대검토 1-1 #7). 검토 화면에는 목록을 두지 않는다(결정 5: 받은 민원은 따로 한 화면).
// 대신 위 줄의 작은 찾기 상자: 번호나 제목 낱말을 적어야 목록이 뜬다(처음엔 비어 있음). 이 역할이 볼 수 있는 민원만.
// 12-20 사용자 1: 찾기는 서버가 함(GET /api/search, 목록 행을 다 갖고 있지 않음). 적는 동안 0.2초 쉬면 물음
/* eslint-disable @typescript-eslint/no-explicit-any */
import * as React from "react";
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { CaseTitle } from "@/components/CaseTitle";

export function CasePicker({ flow, role, cid, to }: { flow: any; role: string; cid: string; to: "review" | "confirm" }) {
  const [open, setOpen] = React.useState(false);
  const [q, setQ] = React.useState("");
  const nVis = Object.keys((flow && flow.items) || {}).length;  // 볼 수 있는 민원 수(흐름 상태 = 서버가 볼 수 있다고 준 민원)
  const [hits, setHits] = React.useState<{ id: string; title: string }[]>([]);
  React.useEffect(() => {
    const nq = q.trim(); if (!nq) { setHits([]); return; }
    let live = true;
    const t = setTimeout(() => {
      fetch(`/api/search?limit=13&q=${encodeURIComponent(nq)}`, { credentials: "same-origin" }).then((x) => (x.ok ? x.json() : []))
        .then((d) => { if (live) setHits((Array.isArray(d) ? d : []).filter((r: any) => r.id !== cid).slice(0, 12)); }).catch(() => { if (live) setHits([]); });
    }, 200);
    return () => { live = false; clearTimeout(t); };
  }, [q, cid, role]);
  return (
    <Popover open={open} onOpenChange={(o) => { setOpen(o); if (!o) setQ(""); }}>
      <PopoverTrigger asChild>
        <button type="button" data-case-picker="" className="shrink-0 text-xs text-g700 hover:text-g900 hover:underline hover:underline-offset-4">다른 민원 열기</button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-96 p-0">
        <Command shouldFilter={false} label="다른 민원 찾기" className="border-0">
          <CommandInput value={q} onValueChange={setQ} placeholder="번호나 제목으로 찾기" aria-label="다른 민원 찾기(번호·제목)" />
          <CommandList className="max-h-72">
            <CommandEmpty>{q.trim() ? "맞는 민원이 없어요." : `번호나 제목 낱말을 적어요(볼 수 있는 민원 ${nVis}건).`}</CommandEmpty>
            {hits.map((r) => (
              <CommandItem key={r.id} value={r.id} data-pick-case={r.id} onSelect={() => { setOpen(false); setQ(""); location.hash = `#/${to}/${r.id}`; }} className="gap-3">
                <span className="w-12 shrink-0 text-xs font-semibold text-g700">{r.id}</span>
                <span className="truncate text-sm text-g900"><CaseTitle title={r.title} /></span>
              </CommandItem>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
