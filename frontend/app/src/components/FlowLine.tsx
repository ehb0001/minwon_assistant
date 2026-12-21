// 검토 화면 머리의 흐름 줄(12-05 plan_1205 조각 6, 반대검토 위험 5c·1-5 #60·#61).
//  - 보완 요청 메모: 고객소통처가 보완 요청한 민원을 열면 맨 위에(옛 demo_flow.js:98)
//  - 기한 연장: 배정 부서이고 검토 중·보완 요청일 때만(FLOW.extend 조건 그대로). 사유는 시행령 제21조① 넷 중 고름(HITL.EXT_REASONS),
//    금지 사유(②)·7일 넘음·동의 없음은 저장 층 extendCheck(사본에 같은 규칙)로 미리 막고 까닭 한 줄. 받으면 민원인 통지 문구(③, HITL.extNotice)
//  - 빈칸 '정할 수 없음 → 기한 연장'(HITL.DEFER) 길이 이 단추를 연다(ExtContext)
/* eslint-disable @typescript-eslint/no-explicit-any */
import * as React from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { H } from "@/lib/hitl";
import { F, dueText, isDesk, store } from "@/lib/staff";
import { ReclassButton, canReclass, lastReclass, reclassHead } from "@/components/Reclass";
import { Dev } from "@/dev/Dev";

// 연장 창을 여는 길(빈칸 미룸 등). 열 수 없으면(연장할 자리가 아님) false
export const ExtContext = React.createContext<{ open: () => boolean }>({ open: () => false });

export function canExtend(flow: any, role: string, cid: string): boolean {
  const it = flow.items[cid];
  return !!it && role !== F.DESK && it.dept === role && (F.WORKING.includes(it.status)) && (it.ext || []).length < 2;
}

// 12-09 사용자 1: 기한 관련(처리기한·내부 회신기한·연장 이력·기한 연장 단추)은 제목 줄 오른쪽(DueBox)으로 옮김. 여기엔 보완 요청 메모·연장 통지 문구만(12-13 사용자 1: 판 비교 '바뀐 곳 보기' 뺌 — 비교는 DB init 대 drafts letter로)
export type ExtNotice = { text: string; head: string } | null;
export function FlowLine({ cid, flow, role, notice, setNotice }: { cid: string; flow: any; role: string; notice: ExtNotice; setNotice: (n: ExtNotice) => void }) {
  const it = flow.items[cid] || {};
  const memo = it.status === F.ST.RECHECK && it.memo ? it.memo : null;
  const canRe = false && canReclass(flow, role, cid);  // 12-09 사용자 1: 부서 화면에서 재분류 신청 단추 뺌(되살리려면 false && 지움)
  // 12-11 사용자 1: 부서가 반려(재분류 신청)해 돌아온 민원을 고객소통처가 열면, 보완 요청 줄처럼 제목 아래 줄에 반려 메시지
  const re = isDesk(role) ? lastReclass(flow, cid) : null;
  if (!memo && !re && !canRe && !notice) return null;
  return (
    // 12-11 사용자 1: 알림(배정·연장·반려·보완 요청)이 뜬 줄은 옅은 파랑으로 살짝
    <div className={`flex flex-wrap items-center gap-x-6 gap-y-1 border-b border-line px-6 py-2 text-sm ${notice || re || memo ? "bg-[#f5f8ff]" : "bg-white"}`} data-flow-line="">
      {re ? (
        <div className="basis-full space-y-1 pt-1 pb-1" data-reclass-line="">
          <p className="font-semibold text-g900">부서에서 반려한 민원입니다 <span className="text-xs font-normal text-g700">· {reclassHead(re)}</span></p>
          <blockquote className="max-w-[53.75rem] border-l-2 border-g300 pl-3 leading-[1.75] text-g800">{re.why}{re.suggest ? <span className="text-g700"> (제안 부서: {re.suggest})</span> : null}</blockquote>
        </div>
      ) : null}
      {memo ? <p className="font-semibold text-g900" data-back-memo-head="">보완 요청: <span className="font-normal text-g800">{memo}</span></p> : null}
      {canRe ? <ReclassButton cid={cid} role={role} className="ml-auto" onDone={() => { location.hash = "#/inbox"; }} /> : null}
      {notice ? (
        <div className="basis-full space-y-1.5 pt-1 pb-1" data-ext-done="" role="status">
          <div className="flex items-baseline gap-3">
            <p className="font-semibold text-g900">{notice.head}</p>
            <Button variant="link" className="text-xs" onClick={() => setNotice(null)}>닫기</Button>
          </div>
          {/* 12-11 사용자 1: 통지 문구 안내는 기한 연장 알림(문구가 있을 때)에만 — 부서 배정 알림에는 안 붙임 */}
          {notice.text ? <p className="text-xs font-semibold text-g700">민원인 통지 문구(시행령 제21조③: 연장 사유와 처리완료 예정일을 문서로 알림). 처리완료 예정일은 근무일 기준 계산값이므로 공휴일 여부를 달력으로 확인하십시오.</p> : null}
          {notice.text ? <blockquote className="max-w-[53.75rem] border-l-2 border-g300 pl-3 leading-[1.75] text-g800" data-ext-notice="">{notice.text}</blockquote> : null}
        </div>
      ) : null}
    </div>
  );
}

// 제목 줄 오른쪽: 처리기한 · 내부 회신기한(가상, 내 민원·검토 중/보완 요청일 때) · 연장 이력 · 기한 연장 단추
// locked: 권한 없는 민원(12-11 사용자 1) — 기한 글만 보이고 단추는 뺌
// act: 상태에 따라 오른쪽 위 단추(12-11 사용자 1) — 예: 새로 들어옴 → 부서 배정, 작성 중 → 초안 제출.
//  12-13: 기한 연장은 act가 있어도 연장할 수 있으면(canExtend) 그 앞에 둠 — 초안 제출과 같이 보임

export function DueBox({ cid, flow, role, due, open, setOpen, onNotice, locked, act, tool }: { cid: string; flow: any; role: string; due: string; open: boolean; setOpen: (v: boolean) => void; onNotice: (n: ExtNotice) => void; locked?: boolean; act?: React.ReactNode; tool?: React.ReactNode }) {
  const it = flow.items[cid] || {}, ext: any[] = it.ext || [];
  const can = canExtend(flow, role, cid);
  return (
    <div className="flex shrink-0 flex-wrap items-center justify-end gap-x-5 gap-y-1 text-xs text-g700" data-due-box="">
      <span>처리기한 <span className="font-semibold text-g900 tabular-nums">{due}</span></span>
      {/* 12-11 사용자 1: 내부 회신기한은 부서에 배정되면(부서 배정됨~답변 작성 중·재확인 필요) 누가 보든 뜸 — 배정한 고객소통처도 봄. 배정 전·제출 뒤엔 안 뜸 */}
      {it.due_in != null && F.WORKING.includes(it.status)
        ? <span>내부 회신기한<Dev /> <span className="font-semibold text-g900 tabular-nums">{dueText(it.due_in)}</span></span> : null}
      {ext.length ? <span className="text-g800" data-ext-hist="" title={ext.map((e) => `${e.n}차 +${e.days}일(${e.reason}${e.consent ? ", 민원인 동의" : ""})`).join(", ")}>연장 {ext.map((e) => `${e.n}차 +${e.days}일`).join(", ")}</span> : null}
      {/* 12-11 사용자 1: 두 단추 사이는 칸 간격의 절반(10px) */}
      {/* 12-11 사용자 1: 상태 단추 앞에 '모델 돌리기'(tool) */}
      {locked || !tool ? null : tool}
      {locked ? null : <span className="flex items-center gap-2.5 empty:hidden">
      {can ? (
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <Button variant="outline" size="sm" data-ext-open="">기한 연장{ext.length ? " 2차" : ""}</Button>
          </PopoverTrigger>
          <PopoverContent align="end" className="w-[28.75rem] space-y-3 p-5" data-ext-pop="">
            <ExtForm key={ext.length} cid={cid} n={ext.length} onDone={(text, head) => { onNotice({ text, head }); setOpen(false); }} />
          </PopoverContent>
        </Popover>
      ) : null}
      {act}
      </span>}
    </div>
  );
}

function ExtForm({ cid, n, onDone }: { cid: string; n: number; onDone: (notice: string, head: string) => void }) {
  const [days, setDays] = React.useState("3");
  const [code, setCode] = React.useState<string>("");
  const [why, setWhy] = React.useState("");
  const [consent, setConsent] = React.useState(false);
  const [err, setErr] = React.useState<string | null>(null);
  const c = code === "" ? null : +code;
  const block: string | null = store.extendCheck(cid, +days, c, why, consent);
  const go = async () => {
    const res = await store.extend(cid, +days, c, why, consent);
    if (!res.ok) { setErr(res.error); return; }
    onDone(res.notice, `처리기한을 ${days}일 연장하였습니다(${n ? "2차, 민원인 동의" : "1차, 고객소통처에 공유"}) (dev).`);
  };
  return (
    <div className="space-y-3">
      <p className="text-base font-semibold text-g900">기한 연장 {n ? "2차" : "1차"}</p>
      <p className="text-sm leading-[1.6] text-g800">{n ? "2차 연장은 민원인 동의를 받은 후 진행합니다." : "1차 연장은 7일 이내이며, 고객소통처에 사전 공유됩니다."}</p>
      <div className="flex items-center gap-2">
        <label htmlFor="ext-days" className="text-sm text-g800">연장 일수</label>
        <Input id="ext-days" type="number" min={1} max={n ? 30 : 7} value={days} onChange={(e) => { setDays(e.target.value); setErr(null); }} className="h-9 w-20 tabular-nums" />
        <span className="text-sm text-g800">일</span>
      </div>
      <div className="grid gap-1.5">
        <span id="ext-code" className="text-xs font-semibold text-g700">연장 사유(시행령 제21조① 네 가지)</span>
        <Select value={code} onValueChange={(v) => { setCode(v); setErr(null); }}>
          <SelectTrigger aria-labelledby="ext-code" className="w-full"><SelectValue placeholder="사유 선택" /></SelectTrigger>
          <SelectContent>{H.EXT_REASONS.map((t: string, i: number) => <SelectItem key={i} value={String(i)}>{t}</SelectItem>)}</SelectContent>
        </Select>
      </div>
      <Input aria-label="구체적 연장 사유" placeholder="구체적 사유(예: 농장 현장 확인)" value={why} onChange={(e) => { setWhy(e.target.value); setErr(null); }} />
      {n ? (
        <label className="flex items-center gap-2 text-sm text-g800">
          <Checkbox checked={consent} onCheckedChange={(v) => { setConsent(v === true); setErr(null); }} aria-label="민원인 동의 받음" />민원인 동의 받음
        </label>
      ) : null}
      {/* 12-11 사용자 1: 제21조② 안내 줄과 '사유 골라 주세요' 막힘 문구는 뺌(사유를 안 골랐으면 단추만 꺼짐). 다른 막힘(일수·구체 사유 등)은 그대로 보임 */}
      {(c !== null && block) || err ? <p className="text-sm text-g800" data-why="">연장 불가: {(c !== null && block) || err}</p> : null}
      <Button onClick={go} disabled={!!block} className="h-10 px-5" data-ext-go="">{n ? "기한 연장 2차" : "기한 연장 1차(고객소통처 공유)"}</Button>
    </div>
  );
}
