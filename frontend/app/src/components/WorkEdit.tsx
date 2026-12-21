// 업무 판정 고치기(12-11 사용자 1): 요지처럼 그 창 자리에서 — 관련도·처리는 펼침 목록, 관련 업무는 −/+ 로 빼고 더하고 짚은 원문 고침.
// 업무 이름은 펼침 목록에서 고름(12-17 사용자 1): 대시보드 ④ 소관 업무와 같은 목록(민원·질의 응대 + 여섯 업무·기관 관련). AI가 쓴 목록 밖 이름은 그 칸에만 남겨 둠.
// AI 근거(까닭)는 손대지 않은 업무만 남김: 이름·짚은 원문을 고치거나 새로 넣은 업무는 근거를 지움(AI가 쓴 까닭이 더는 그 내용을 설명하지 않아서).
// 배정 부서는 고객소통처가 정하는 것이라 여기서 안 고침. 가상: 이 브라우저에만(stageEdit).
import { MinusIcon, PlusIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { AutoText } from "@/components/YojiEdit";
import { setStageData } from "@/lib/stageEdit";
import { QA, WORKS } from "@/screens/Home";

const LEVELS = ["관련", "일부 관련", "무관"];        // lawflow scope.parse
const GROUPS = ["답변", "업무 외"];                  // 화면 갈래(lawflow route: 축평원 답변 / 업무 외)
const NAMES = [QA, ...WORKS.map(([k]) => k)];
type W = { name: string; quote: string; why?: string; by?: string };
export type WorkDraft = { relevance: string; group: string; items: W[] };

export const toWorkDraft = (r: any): WorkDraft => ({ relevance: r.relevance || "", group: r.group === "업무 외" ? "업무 외" : "답변",
  items: (r.work_items || []).map((w: any) => ({ name: w.name || "", quote: w.quote || "", why: w.why, by: w.by })) });
export const workWhy = (d: WorkDraft): string | null => (!d.relevance ? "관련도를 고르세요" : d.items.some((w) => !w.name.trim()) ? "업무를 고르지 않은 줄이 있습니다" : null);
export function saveWork(cid: string, r: any, d: WorkDraft) {
  const old: any[] = r.work_items || [];
  const items = d.items.map((w) => {
    const name = w.name.trim(), quote = w.quote.trim();
    const same = old.find((o) => (o.name || "") === name && (o.quote || "") === quote);
    return same ? same : { name, quote, why: "", by: "담당자" };  // 바뀐 업무는 AI 근거 지움
  });
  setStageData(cid, "업무 판정", { relevance: d.relevance, group: d.group, work_items: items,
    by: { relevance: d.relevance === r.relevance ? undefined : "담당자", group: d.group === (r.group === "업무 외" ? "업무 외" : "답변") ? undefined : "담당자" } });
}

const FLAT = "border-0 bg-transparent shadow-none hover:bg-g50 focus-visible:bg-white focus-visible:ring-2 dark:bg-transparent";
// 높이는 읽기 화면 글줄(text-base × 1.6 = 1.7rem)과 같게 — 기본 data-[size=default]:h-10이 h-7보다 앞서서 같은 꼴로 덮어씀
const PICK = "data-[size=default]:h-[1.7rem] w-auto gap-1 border-0 bg-transparent px-1 py-0 text-base font-semibold text-g900 shadow-none hover:bg-g50 focus-visible:ring-2 dark:bg-transparent";

export function WorkEdit({ d, setD, dept }: { d: WorkDraft; setD: (f: (d: WorkDraft) => WorkDraft) => void; dept?: string }) {
  const setW = (i: number, f: (w: W) => W) => setD((o) => ({ ...o, items: o.items.map((w, k) => (k === i ? f(w) : w)) }));
  return (
    <div className="space-y-6 pt-4" data-work-edit="">
      {/* 판정 줄: 읽기 화면과 같은 자리, 값만 펼침 목록 */}
      <dl className="flex flex-wrap items-center gap-x-6 gap-y-1.5 border-b border-line pb-4 text-base">
        <div className="flex items-center gap-2"><dt className="text-sm text-g700">관련도</dt><dd>
          <Select value={d.relevance || undefined} onValueChange={(v) => setD((o) => ({ ...o, relevance: v }))}>
            <SelectTrigger aria-label="관련도" className={PICK}><SelectValue placeholder="고르기" /></SelectTrigger>
            <SelectContent position="popper">{LEVELS.map((v) => <SelectItem key={v} value={v}>{v}</SelectItem>)}</SelectContent>
          </Select></dd></div>
        <div className="flex items-center gap-2"><dt className="text-sm text-g700">처리</dt><dd>
          <Select value={d.group} onValueChange={(v) => setD((o) => ({ ...o, group: v }))}>
            <SelectTrigger aria-label="처리" className={PICK}><SelectValue /></SelectTrigger>
            <SelectContent position="popper">{GROUPS.map((v) => <SelectItem key={v} value={v}>{v === "업무 외" ? "업무 외 안내" : v}</SelectItem>)}</SelectContent>
          </Select></dd></div>
        <div className="flex items-baseline gap-2"><dt className="text-sm text-g700">배정 부서</dt><dd className="font-semibold text-g900">{dept || "아직 없음"}</dd></div>
      </dl>
      {/* 관련 업무: 이름 줄 앞 −, 맨 아래 + */}
      <ol className="space-y-6">
        {d.items.map((w, i) => (
          <li key={i} className="flex items-start">
            <Button size="icon-xs" variant="ghost" aria-label={`관련 업무 ${i + 1} 빼기`} title="이 업무 빼기" className="-ml-[1.875rem] mr-1.5 mt-[0.1rem] shrink-0 text-g700 hover:text-g900"
              onClick={() => setD((o) => ({ ...o, items: o.items.filter((_, k) => k !== i) }))}><MinusIcon /></Button>
            <div className="min-w-0 flex-1">
              <Select value={w.name || undefined} onValueChange={(v) => setW(i, (o) => ({ ...o, name: v }))}>
                <SelectTrigger aria-label={`관련 업무 ${i + 1} 이름`} className={`-mx-1 max-w-full ${PICK}`}><SelectValue placeholder="업무 고르기" /></SelectTrigger>
                <SelectContent position="popper">
                  {(NAMES.includes(w.name) || !w.name ? NAMES : [w.name, ...NAMES]).map((v) => (
                    <SelectItem key={v} value={v} disabled={v !== w.name && d.items.some((o) => o.name === v)}>{v}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <div className="mt-2 space-y-2 border-l-2 border-g200 pl-4 text-sm leading-[1.7]">
                <AutoText aria-label={`관련 업무 ${i + 1} 짚은 원문`} placeholder="민원 원문에서 이 업무를 짚은 문장" value={w.quote} onChange={(e) => setW(i, (o) => ({ ...o, quote: e.target.value }))}
                  className={`-mx-1.5 -my-1 min-h-0 px-1.5 py-1 text-sm leading-[1.7] text-g800 ${FLAT}`} />
              </div>
            </div>
          </li>
        ))}
        <li><Button size="icon-xs" variant="ghost" aria-label="관련 업무 더하기" title="관련 업무 더하기" className="-ml-[1.875rem] text-blue hover:text-blue"
          onClick={() => setD((o) => ({ ...o, items: [...o.items, { name: "", quote: "" }] }))}><PlusIcon /></Button></li>
      </ol>
    </div>
  );
}
