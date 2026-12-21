// 받은 민원 줄의 고객소통처 동작(12-05 plan_1205 조각 6, 반대검토 위험 5a·결정 6).
//  - 부서 미배정: 부서 배정(FLOW.assign, 내부 회신기한). 12-07 사용자 2: 기관이 부서는 고객소통처가 직접 정한다고 해 AI 추천·근거·정확도를 걷고 고르기만 남김(미리 고른 값 없음, 재분류 제안 부서만 미리 고름)
//  - 부서를 정해야 함(deskKind pick): 처리 부서에 배정(FLOW.route, 고객소통처는 고를 수 없음)
//  - 업무 외 안내 전(deskKind out): 안내 확정(FLOW.guide, 제출 없음). 책임 할 일이 남으면 미리 막고 검토 화면으로 보냄
// 확정 화면 머리의 같은 동작은 조각 7. 모든 동작은 저장 층(store_core.js)을 거친다.
/* eslint-disable @typescript-eslint/no-explicit-any */
import * as React from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { F, store, useSnap } from "@/lib/staff";
import { RECLASS_BASIS, lastReclass, reclassHead } from "@/components/Reclass";
import { ORG_DEPTS } from "@/screens/Home";
import { Dev } from "@/dev/Dev";

export type DeskWhat = "assign" | "route" | "guide";

// 이 줄에서 고객소통처가 할 동작(없으면 null)
export function deskWhat(flow: any, r: any): DeskWhat | null {
  const ph = F.phase(flow, r), k = F.deskKind(r);
  if (k === "pick" && ph === F.NEED) return "route";
  if (k === "out" && ph === F.GUIDE_WAIT) return "guide";
  if (!k && F.G.AT_DESK.includes(ph)) return "assign";
  return null;
}

const LABEL: Record<DeskWhat, string> = { assign: "부서 배정", route: "부서 배정", guide: "안내 확정" };

export function DeskAction({ r, what, onDone, primary }: { r: any; what: DeskWhat; onDone: (msg: string) => void; primary?: boolean }) {
  const [open, setOpen] = React.useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant={primary ? "default" : "outline"} size={primary ? "sm" : "xs"} data-desk-action={what} onClick={(e) => e.stopPropagation()}
          aria-label={`${r.id} ${LABEL[what]}`}>{LABEL[what]}</Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[26.25rem] space-y-3 p-5" onClick={(e) => e.stopPropagation()} data-desk-pop={what}>
        {what === "guide"
          ? <GuideForm r={r} onDone={(m) => { setOpen(false); onDone(m); }} />
          : <AssignForm r={r} route={what === "route"} onDone={(m) => { setOpen(false); onDone(m); }} />}
      </PopoverContent>
    </Popover>
  );
}

function AssignForm({ r, route, onDone }: { r: any; route: boolean; onDone: (m: string) => void }) {
  const roles: string[] = store.roles();
  // 12-11 사용자 1: 고를 부서 = 직제 부서 전부(대시보드 부서별과 같은 24개, 직제 순) + 계정은 있는데 직제 목록에 없는 부서.
  //  가상 계정이 없는 부서는 보이되 고를 수 없음(열어 볼 사람이 없어서) — 계정 연동 뒤엔 모두 고를 수 있게
  const withAcc = roles.filter((d) => d !== F.DESK);
  const depts = [...ORG_DEPTS, ...withAcc.filter((d) => !ORG_DEPTS.includes(d))];
  const hasAcc = (d: string) => withAcc.includes(d);
  const re = lastReclass(useSnap().flow, r.id);  // 재분류 신청이 들어와 돌아온 민원: 이전 부서·까닭·제안 부서를 보이고, 제안 부서를 미리 고름
  const pre = re && re.suggest && hasAcc(re.suggest) ? re.suggest : "";
  const [dept, setDept] = React.useState<string>(pre);
  const [days, setDays] = React.useState("3");
  const [err, setErr] = React.useState<string | null>(null);
  const why = !dept ? "부서를 고르세요" : !(+days >= 0 && +days <= 14) || days.trim() === "" ? "내부 회신기한은 0~14일로 적어 주세요" : null;
  const go = async () => {
    const res = await (route ? store.route(r.id, dept, +days) : store.assign(r.id, dept, +days));
    if (!res.ok) { setErr(res.error); return; }
    onDone(`${r.id} 민원을 ${dept}에 배정하였습니다(dev). ${dept}에 알림을 보냈습니다.`);  // 12-11 사용자 1: 말투 통일(합니다체)
  };
  return (
    <>
      <p className="text-base font-semibold text-g900">{r.id} 부서 배정</p>
      {/* 12-11 사용자 1: 부서에서 반려(재분류 신청)해 돌아온 민원이면, 보낸 사람이 적은 글을 배정 창에 그대로 보임 */}
      {re ? (
        <div className="space-y-1.5 rounded-md border border-g300 bg-g50 p-3" data-reclass-info="">
          <p className="text-xs font-semibold text-g700">반려 메시지 · {reclassHead(re)}</p>
          <p className="whitespace-pre-wrap text-sm leading-[1.6] text-g900">{re.why}</p>
          <p className="text-sm text-g800">제안 부서: {re.suggest || "없음"}</p>
          <p className="text-xs text-g700">{RECLASS_BASIS}</p>
        </div>
      ) : null}
      {route ? (
        <p className="text-sm leading-[1.6] text-g800">처리 부서를 정해야 하는 민원이에요.</p>
      ) : null}
      <div className="grid gap-1.5">
        <label className="text-xs font-semibold text-g700" id={`dept-${r.id}`}>소관부서</label>
        <Select value={dept} onValueChange={(v) => { setDept(v); setErr(null); }}>
          <SelectTrigger aria-labelledby={`dept-${r.id}`} className="w-full"><SelectValue placeholder="부서 고르기" /></SelectTrigger>
          {/* 12-11 사용자 1: 부서가 많아 펼침 높이를 줄이고 나머지는 스크롤(아래로 펼침) */}
          <SelectContent position="popper" className="max-h-72">
            {depts.map((d) => <SelectItem key={d} value={d} disabled={!hasAcc(d)}>{d === (re && re.suggest) ? `${d} (제안)` : d}{hasAcc(d) ? "" : " · 계정 없음"}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      <div className="flex items-center gap-2">
        <label htmlFor={`due-${r.id}`} className="text-sm text-g800">내부 회신기한</label>
        <Input id={`due-${r.id}`} type="number" min={0} max={14} value={days} onChange={(e) => { setDays(e.target.value); setErr(null); }} className="h-9 w-20 tabular-nums" />
        <span className="text-sm text-g800">일 뒤<Dev /></span>
      </div>
      {why || err ? <p className="text-sm text-g800" data-why="">배정할 수 없어요: {why || err}</p> : null}
      <Button onClick={go} disabled={!!why} className="h-10 px-5">배정</Button>
    </>
  );
}

function GuideForm({ r, onDone }: { r: any; onDone: (m: string) => void }) {
  const why: string | null = store.guideCheck(r.id);
  const [err, setErr] = React.useState<string | null>(null);
  const go = async () => {
    const res = await store.guide(r.id);
    if (!res.ok) { setErr(res.error); return; }
    onDone(`${r.id} 민원의 업무 외 안내를 확정하였습니다. 처리 완료로 표시하였습니다(dev).`);
  };
  return (
    <>
      <p className="text-base font-semibold text-g900">{r.id} 업무 외 안내 확정</p>
      <p className="text-sm leading-[1.6] text-g800">업무 외 민원은 접수 단계에서 고객소통처가 안내해요(내규 11-09). 부서 제출 없이 지금 보낼 글을 최종으로 확정해요.</p>
      {why || err ? <p className="text-sm text-g800" data-why="">확정할 수 없어요: {why || err}</p> : null}
      <div className="flex items-center gap-3">
        <Button onClick={go} disabled={!!why} className="h-10 px-5">안내 확정</Button>
        <a href={`#/review/${r.id}`} className="text-sm font-medium text-blue underline-offset-4 hover:underline">검토 화면에서 판단하기</a>
      </div>
    </>
  );
}
