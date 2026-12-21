// 요지 수정 패널(12-11 사용자 1): 요지 문장 고치기·빼기·더하기, 요지마다 인용 고치기·빼기·더하기, 인용 갈래(근거·사정·처지·전제·관련)는 펼침 목록.
// 가상: 이 브라우저에만 저장(stageEdit). 고친 요지·인용엔 '담당자' 표시. 법령·과거 민원 등 뒤 단계는 옛 요지로 만든 그대로 — 모델 돌리기로 다시 만듦.
// 인용의 원문 자리(spans)는 고치면 버림(원문에서 다시 찾는 건 연동 때).
import * as React from "react";
import { MinusIcon, PlusIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { setStageData } from "@/lib/stageEdit";
import { orderQuotes } from "@/components/CaseViews";

const ROLES = ["근거", "상태", "이해"];  // lawflow 요지 지시문(extract_v6d)의 갈래. 옛 결과의 다른 갈래는 아래 opts가 그대로 붙여 보여 줌
type Q = { role: string; text: string; by?: string; spans?: any };
type Y = { y?: number; summary: string; quotes: Q[]; by?: string };  // y = 요지 번호(민원 번호와 합친 키). 한 번 정하면 안 바꿈, 지운 번호는 다시 안 씀, 새 요지는 저장 때 받음

export type YojiDraft = Y[];
// 고치기 시작: 지금 요지를 고칠 꼴로
export const toDraft = (items: any[]): Y[] => items.map((it, i) => ({ y: it.y ?? i + 1, summary: it.summary || "", by: it.by, quotes: orderQuotes(it.quotes || []).map((q: any) => ({ role: q.role, text: q.text, by: q.by, spans: q.spans })) }));  // 읽기 화면과 같은 순서
// 저장할 수 없는 까닭(없으면 null)
export const draftWhy = (ys: Y[]): string | null => (!ys.length ? "요지가 하나는 있어야 합니다" : ys.some((y) => !y.summary.trim()) ? "빈 요지가 있습니다" : ys.some((y) => y.quotes.some((q) => !q.text.trim())) ? "빈 인용이 있습니다" : null);
// 저장: 바뀐 것만 '담당자'로(그대로 둔 요지·인용은 원래 표시 유지)
//  요지 번호(y)는 덮어쓰지 않음(12-12 사용자 1): 있던 요지는 제 번호 그대로. 새 요지는 개발 서버면 y 없이 보내 서버가 DB를 보고 매김(stageEdit가 받아 채움),
//  묶음판(서버 없음)은 DB 표의 가장 큰 번호(지운 것 포함, yMax) 다음
export function saveDraft(cid: string, items: any[], ys: Y[], yMax = 0) {
  const API = !!(window as any).DEPT_API;
  let top = Math.max(yMax, ...items.map((x: any, i: number) => x.y ?? i + 1), ...ys.map((y) => y.y || 0));
  const out = ys.map((y) => {
    const o = y.y != null ? items.find((x: any, i: number) => (x.y ?? i + 1) === y.y) : undefined;
    const summary = y.summary.trim();
    return { y: y.y ?? (API ? undefined : ++top), summary, by: o && o.summary === summary ? o.by : "담당자", quotes: y.quotes.map((q, ord) => {  // ord: 고치기 화면에서 정한 순서를 그대로 남김
      const same = (o?.quotes || []).find((x: any) => x.text === q.text.trim() && x.role === q.role);
      return same ? { ...same, ord } : { role: q.role, text: q.text.trim(), by: "담당자", ord };
    }) };
  });
  setStageData(cid, "요지", out);
}

// 12-11 사용자 1: 요지 창 자리에서 고침(가운데 패널은 옆 창 원문을 못 긁어 와서) — 취소·저장은 아래 패널(StageFoot)
export function YojiEdit({ ys, setYs }: { ys: Y[]; setYs: (f: (a: Y[]) => Y[]) => void }) {
  const setY = (i: number, f: (y: Y) => Y) => setYs((a) => a.map((y, k) => (k === i ? f(y) : y)));
  const setQ = (i: number, j: number, f: (q: Q) => Q) => setY(i, (y) => ({ ...y, quotes: y.quotes.map((q, k) => (k === j ? f(q) : q)) }));
  return (
    <div className="pt-4">
      <ol className="space-y-7" data-yoji-edit="">
        {ys.map((y, i) => (
          // 12-11 사용자 1: 읽기 화면(YojiView)과 같은 배치 — 인용 왼쪽 세로선 자리가 줄마다 '−', 맨 아래 '+'. 입력칸은 선 없이 글처럼, 누르면 흰 바탕
          <li key={i}>
            <div className="flex items-start gap-3">
              <span className="shrink-0 pt-0.5 text-sm font-semibold text-g700 tabular-nums">요지 {i + 1}</span>
              <AutoText aria-label={`요지 ${i + 1} 문장`} value={y.summary} placeholder="요지 문장" onChange={(e) => setY(i, (o) => ({ ...o, summary: e.target.value }))}
                className="-mx-1.5 -my-1 min-h-0 flex-1 px-1.5 py-1 text-pbody font-semibold leading-[1.6] text-g900 border-0 bg-transparent shadow-none hover:bg-g50 focus-visible:bg-white focus-visible:ring-2 dark:bg-transparent" />
              <Button size="xs" variant="ghost" className="-my-1 ml-1.5 shrink-0 text-g700" onClick={() => setYs((a) => a.filter((_, k) => k !== i))}>요지 빼기</Button>
            </div>
            <ul className="mt-2.5 ml-[calc(3.25rem-0.6875rem)] space-y-1.5">
              {y.quotes.map((q, j) => {
                const opts = ROLES.includes(q.role) || !q.role ? ROLES : [...ROLES, q.role];
                return (
                  <li key={j} className="flex items-start">
                    <Button size="icon-xs" variant="ghost" aria-label={`요지 ${i + 1} 인용 ${j + 1} 빼기`} title="이 인용 빼기" className="mr-[0.3125rem] shrink-0 text-g700 hover:text-g900"
                      onClick={() => setY(i, (o) => ({ ...o, quotes: o.quotes.filter((_, k) => k !== j) }))}><MinusIcon /></Button>
                    {/* 갈래는 펼침 목록에서 고름(12-11 사용자 1) */}
                    <Select value={q.role || undefined} onValueChange={(v) => setQ(i, j, (o) => ({ ...o, role: v }))}>
                      <SelectTrigger size="sm" aria-label={`요지 ${i + 1} 인용 ${j + 1} 갈래`} className="h-6 w-[4.5rem] shrink-0 justify-start gap-1 border-0 bg-transparent px-0 py-0 text-sm text-g700 shadow-none hover:text-g900 focus-visible:ring-2 dark:bg-transparent"><SelectValue placeholder="갈래" /></SelectTrigger>
                      <SelectContent position="popper">
                        {opts.map((o) => <SelectItem key={o} value={o}>{o}</SelectItem>)}
                      </SelectContent>
                    </Select>
                    <AutoText aria-label={`요지 ${i + 1} 인용 ${j + 1}`} placeholder="민원 원문에서 이 요지의 근거가 되는 문장을 옮겨 적으세요" value={q.text} onChange={(e) => setQ(i, j, (o) => ({ ...o, text: e.target.value }))} className="-my-1 ml-1 min-h-0 flex-1 px-1.5 py-1 text-sm leading-[1.7] text-g800 border-0 bg-transparent shadow-none hover:bg-g50 focus-visible:bg-white focus-visible:ring-2 dark:bg-transparent" />
                  </li>
                );
              })}
              <li><Button size="icon-xs" variant="ghost" aria-label={`요지 ${i + 1}에 인용 더하기`} title="인용 더하기" className="text-blue hover:text-blue"
                onClick={() => setY(i, (o) => ({ ...o, quotes: [...o.quotes, { role: "근거", text: "" }] }))}><PlusIcon /></Button></li>
            </ul>
          </li>
        ))}
        <li><Button size="sm" variant="outline" onClick={() => setYs((a) => [...a, { summary: "", quotes: [] }])}>요지 더하기</Button></li>
      </ol>
    </div>
  );
}

// 글에 맞춰 높이가 저절로 바뀌는 입력칸(12-11 사용자 1: 사용자가 크기 조절 못 하게). 창 너비가 바뀌어도 다시 잼 — 초안 창 AllLine과 같은 방식
export function AutoText({ className, value, ...props }: React.ComponentProps<typeof Textarea>) {
  const ref = React.useRef<HTMLTextAreaElement | null>(null);
  const fit = () => { const t = ref.current; if (t) { t.style.height = "auto"; t.style.height = t.scrollHeight + 2 + "px"; } };
  React.useLayoutEffect(fit, [value]);
  React.useEffect(() => { const t = ref.current; if (!t) return; const ro = new ResizeObserver(fit); ro.observe(t); return () => ro.disconnect(); }, []);
  return <Textarea ref={ref} rows={1} value={value} className={cn("resize-none overflow-hidden placeholder:font-normal placeholder:text-g400", className)} {...props} />;
}
