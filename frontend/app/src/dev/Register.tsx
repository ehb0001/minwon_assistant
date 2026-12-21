// 시연판 민원 등록(이 브라우저에만, 배포 때 이 파일을 뺌)
// 12-07 plan_1207b T4: 고객소통처 '민원 등록'(기관 의견 12-02: 고객소통처가 민원을 받아 부서로 넘김). 제목·본문·접수일 → 부서 미배정.
//  시연판은 이 브라우저에만 남긴다(staff:registered). 저장 층(store_core)·흐름 규칙(demo_flow_core)은 그대로: 등록한 민원은 미리 만든 AI 결과가 없어
//  요지·초안을 만들지 않고, 배정만 이 목록 안에서 한다(서버판은 옛 화면의 '새 민원 넣기'처럼 /api/run으로 실제 처리, 1~3분).
/* eslint-disable @typescript-eslint/no-explicit-any */
import * as React from "react";
import { PlusIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { F, store } from "@/lib/staff";
import { Dev } from "@/dev/Dev";

export type Reg = { id: string; title: string; body: string; received: string; at: string; dept: string | null; hist: { at: string; what: string }[] };
const KEY = "staff:registered";
const read = (): Reg[] => { try { return JSON.parse(localStorage.getItem(KEY) || "[]") || []; } catch { return []; } };
let cur: Reg[] = read();
const subs = new Set<() => void>();
const save = (v: Reg[]) => { cur = v; try { localStorage.setItem(KEY, JSON.stringify(v)); } catch { /* 저장 공간 없음: 화면에만 */ } subs.forEach((f) => f()); };
export const registered = {
  get: () => cur,
  add(r: Omit<Reg, "id" | "at" | "dept" | "hist">) {
    const at = new Date().toISOString(), id = `N${String(cur.length + 1).padStart(3, "0")}`;
    save([...cur, { ...r, id, at, dept: null, hist: [{ at, what: "고객소통처 등록" }] }]); return id;
  },
  assign(id: string, dept: string) {
    save(cur.map((r) => (r.id === id ? { ...r, dept, hist: [...r.hist, { at: new Date().toISOString(), what: `배정 → ${dept}` }] } : r)));
  },
  remove(id: string) { save(cur.filter((r) => r.id !== id)); },
  subscribe(f: () => void) { subs.add(f); return () => { subs.delete(f); }; },
};
export const useRegistered = () => React.useSyncExternalStore(registered.subscribe, registered.get);
const today = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);  // 한국 시각 날짜

export function RegisterButton({ onDone }: { onDone: (m: string) => void }) {
  const [open, setOpen] = React.useState(false);
  const [title, setTitle] = React.useState(""), [body, setBody] = React.useState(""), [received, setReceived] = React.useState(today());
  const why = !title.trim() ? "제목을 적어 주세요" : body.trim().length < 10 ? "본문을 붙여 넣어 주세요" : !/^\d{4}-\d{2}-\d{2}$/.test(received) ? "접수일은 2026-12-07 꼴로" : null;
  const go = () => {
    if (why) return;
    const id = registered.add({ title: title.trim(), body: body.trim(), received });
    setOpen(false); setTitle(""); setBody(""); setReceived(today());
    onDone(`${id}를 등록했어요(dev, 이 브라우저에만). 아래 '새로 등록한 민원'에서 부서를 정해 주세요.`);
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild><Button variant="outline" className="h-10" data-register=""><PlusIcon aria-hidden className="size-4" />민원 등록</Button></PopoverTrigger>
      <PopoverContent align="end" className="w-[27.5rem] space-y-3">
        <p className="text-sm font-semibold text-g900">새 민원 등록</p>
        <label className="block space-y-1"><span className="text-xs font-semibold text-g700">제목</span>
          <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={300} data-reg-title="" /></label>
        <label className="block space-y-1"><span className="text-xs font-semibold text-g700">본문</span>
          <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={6} data-reg-body=""
            className="w-full rounded-md border border-[#dfe3e8] px-3 py-2 text-sm text-g900 outline-none focus-visible:border-g800" placeholder="민원 본문을 붙여 넣으세요" /></label>
        <label className="block space-y-1"><span className="text-xs font-semibold text-g700">접수일</span>
          <Input value={received} onChange={(e) => setReceived(e.target.value)} className="w-40" data-reg-date="" /></label>
        <p className="text-xs text-g700">시연판은 등록과 부서 배정만 해요. 요지·근거·초안은 서버판에서 실제 모델로 만들어요(1~3분).<Dev /></p>
        <div className="flex items-center gap-3">
          <Button size="sm" onClick={go} disabled={!!why} data-reg-go="">등록</Button>
          {why ? <span className="text-xs text-g700">{why}</span> : null}
        </div>
      </PopoverContent>
    </Popover>
  );
}

export function RegisteredList({ onMsg }: { onMsg: (m: string) => void }) {
  const rows = useRegistered();
  const depts: string[] = store.roles().filter((d: string) => d !== F.DESK);
  const [pick, setPick] = React.useState<Record<string, string>>({});
  if (!rows.length) return null;
  return (
    <section aria-labelledby="reg-h" className="mt-6" data-registered={rows.length}>
      <h2 id="reg-h" className="text-base font-semibold text-g900">새로 등록한 민원 {rows.length}건</h2>
      <p className="text-xs text-g700">이 브라우저에만 남아요. 처리 부서는 아래 목록에서 배정해요.</p>
      <ul className="mt-2 divide-y divide-line rounded-lg border border-line">
        {rows.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3" data-reg-row={r.id}>
            <span className="w-12 text-sm text-g700 tabular-nums">{r.id}</span>
            <span className="min-w-0 flex-1 truncate text-sm font-medium text-g900" title={r.body}>{r.title}</span>
            <span className="text-sm text-g700">접수 {r.received}</span>
            {r.dept ? <span className="text-sm text-g800" data-reg-dept="">{r.dept}, 답변 검토 중</span> : (
              <span className="flex items-center gap-2">
                <select aria-label={`${r.id} 소관부서`} value={pick[r.id] || ""} onChange={(e) => setPick({ ...pick, [r.id]: e.target.value })}
                  className="h-8 rounded-md border border-[#dfe3e8] bg-white px-2 text-sm text-g900">
                  <option value="">부서 고르기</option>
                  {depts.map((d) => <option key={d} value={d}>{d}</option>)}
                </select>
                <Button size="xs" variant="outline" disabled={!pick[r.id]} onClick={() => { registered.assign(r.id, pick[r.id]); onMsg(`${r.id}를 ${pick[r.id]}에 배정했어요(dev).`); }}>배정</Button>
              </span>
            )}
            <Button size="xs" variant="link" onClick={() => registered.remove(r.id)}>지우기</Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
