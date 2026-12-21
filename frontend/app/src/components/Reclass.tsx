// 재분류 신청(12-06 plan_1206 T7). 근거: 축평원 「민원사무 처리지침」 제8조② 이송받은 부서의 장은 소관분류가 잘못돼 처리할 수 없으면 민원주관부서장에게 재분류를 신청할 수 있다,
// ③ 재분류 기준 = 직제규정 시행규칙의 업무분장 내용 · 민원검토 항목수 및 난이도 · 종전의 처리부서.
//  - 부서 역할 검토 화면 머리(FlowLine)에 '재분류 신청' 보조 단추. 조건(FLOW.reclass)은 저장 층 reclassCheck가 사본에 돌려 미리 막고 까닭 한 줄
//  - 신청하면 민원이 '부서 미배정'으로 고객소통처에 돌아가고(알림), 고객소통처 줄·배정 창에 이전 부서·까닭·제안 부서가 보인다(lastReclass)
/* eslint-disable @typescript-eslint/no-explicit-any */
import * as React from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { F, store } from "@/lib/staff";
import { ORG_DEPTS } from "@/screens/Home";

export const RECLASS_BASIS = "재분류 기준(처리지침 제8조③): 직제규정 시행규칙의 업무분장, 민원검토 항목수 및 난이도, 종전의 처리부서";

// 배정을 기다리는 민원에 남은 가장 최근 재분류 신청(없으면 null)
export function lastReclass(flow: any, cid: string): { from: string; why: string; suggest: string | null; by?: string | null; at?: string } | null {
  const it = flow.items[cid];
  if (!it || !F.G.AT_DESK.includes(it.status) || it.dept != null) return null;
  const a: any[] = it.reclass || [];
  return a.length ? a[a.length - 1] : null;
}

// 반려 메시지 머리: '이력관리처 담당자 A · 12-11 14:03'(보낸 시각은 KST). 12-11 사용자 1
export function reclassHead(re: { from: string; by?: string | null; at?: any }): string {
  const acc = re.by ? (store.accounts() || []).find((a: any) => a.id === re.by) : null;
  const name = acc ? String(acc.name).replace(re.from + " ", "") : "";
  const d = re.at != null ? new Date(new Date(re.at).getTime() + 9 * 3600e3) : null;  // KST
  const p2 = (n: number) => String(n).padStart(2, "0");
  const t = d && !isNaN(d.getTime()) ? `${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())} ${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}` : "";
  return [re.from + (name ? " " + name : ""), t].filter(Boolean).join(" · ");
}

export function canReclass(flow: any, role: string, cid: string): boolean {
  const it = flow.items[cid];
  return !!it && role !== F.DESK && it.dept === role && (F.WORKING.includes(it.status));
}

// label: 단추·창 이름(12-11 사용자 1: 부서 배정됨 민원에서는 '반려하기' — 같은 재분류 흐름으로 고객소통처에 되돌림)
// 12-11 사용자 1: 보내기 전에 한 번 되묻기. 적은 글은 단추가 들고 있다가(창을 닫아도 남음) 확인 창에서 보냄 — 펼침 창 안에서 확인 창을 띄우면 펼침이 닫히며 같이 사라져서
export function ReclassButton({ cid, role, className, onDone, label = "재분류 신청" }: { cid: string; role: string; className?: string; onDone: () => void; label?: string }) {
  const [open, setOpen] = React.useState(false);
  const [ask, setAsk] = React.useState(false);
  const [why, setWhy] = React.useState("");
  const [sug, setSug] = React.useState<string>("");
  const [err, setErr] = React.useState<string | null>(null);
  const go = async () => {
    setAsk(false);
    const res = await store.reclass(cid, why, sug || null);
    if (!res.ok) { setErr(res.error); setOpen(true); return; }
    setWhy(""); setSug(""); setErr(null);
    onDone();
  };
  return (
    <div className={className}>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button variant="outline" size="sm" data-reclass-open="">{label}</Button>
        </PopoverTrigger>
        <PopoverContent align="end" className="w-[28.75rem] space-y-3 p-5" data-reclass-pop="">
          <ReclassForm cid={cid} role={role} label={label} why={why} setWhy={(v) => { setWhy(v); setErr(null); }} sug={sug} setSug={(v) => { setSug(v); setErr(null); }} err={err}
            onAsk={() => { setOpen(false); setAsk(true); }} />
        </PopoverContent>
      </Popover>
      <Dialog open={ask} onOpenChange={setAsk}>
        <DialogContent showCloseButton={false} className="max-w-[30rem]" data-reclass-ask="">
          <DialogHeader>
            <DialogTitle className="text-base leading-snug text-g900">고객소통처에 재분류를 요청하시겠습니까?</DialogTitle>
            <DialogDescription className="text-sm leading-[1.7] text-g800">
              확인을 누르면 이 민원이 고객소통처로 돌아가며, 우리 부서 목록에서 빠집니다. {sug ? `적은 까닭과 제안 부서(${sug})가` : "적은 까닭이"} 고객소통처 배정 창에 보입니다.
            </DialogDescription>
          </DialogHeader>
          <p className="whitespace-pre-wrap rounded-md border border-g300 bg-g50 p-3 text-sm leading-[1.6] text-g900">{why.trim()}</p>
          <DialogFooter>
            <Button variant="outline" onClick={() => { setAsk(false); setOpen(true); }}>취소</Button>
            <Button onClick={go} data-reclass-confirm="">확인</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function ReclassForm({ cid, role, label = "재분류 신청", why, setWhy, sug, setSug, err, onAsk }: {
  cid: string; role: string; label?: string; why: string; setWhy: (v: string) => void; sug: string; setSug: (v: string) => void; err: string | null; onAsk: () => void;
}) {
  // 12-11 사용자 1: 옮길 부서 제안 = 직제 부서 전부 + 계정은 있는데 직제에 없는 부서(우리 부서·고객소통처 뺌). 제안일 뿐이라 계정 없는 부서도 고름
  const acc: string[] = store.roles().filter((d: string) => d !== F.DESK);
  const depts: string[] = [...ORG_DEPTS, ...acc.filter((d) => !ORG_DEPTS.includes(d))].filter((d) => d !== role && d !== F.DESK);
  const block: string | null = store.reclassCheck(cid, why, sug || null);
  return (
    <div className="space-y-3">
      <p className="text-base font-semibold text-g900">{label}</p>
      <p className="text-sm leading-[1.6] text-g800">{RECLASS_BASIS}.</p>
      <Input aria-label="재분류 까닭" placeholder="까닭 한 줄(예: 유통정보 사업 소관이라 우리 부서 업무가 아님)" value={why} onChange={(e) => setWhy(e.target.value)} />
      <div className="grid gap-1.5">
        <span id="reclass-sug" className="text-xs font-semibold text-g700">옮길 부서 제안(선택)</span>
        <Select value={sug} onValueChange={(v) => setSug(v === "-" ? "" : v)}>
          <SelectTrigger aria-labelledby="reclass-sug" className="w-full"><SelectValue placeholder="제안 없음" /></SelectTrigger>
          <SelectContent position="popper" className="max-h-72">
            <SelectItem value="-">제안 없음</SelectItem>
            {depts.map((d) => <SelectItem key={d} value={d}>{d}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      {block || err ? <p className="text-sm text-g800" data-why="">신청할 수 없어요: {block || err}</p> : null}
      <Button onClick={onAsk} disabled={!!block} className="h-10 px-5" data-reclass-go="">고객소통처에 재분류 신청</Button>
    </div>
  );
}
