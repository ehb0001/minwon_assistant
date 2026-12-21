// 12-13 사용자 1: 검토 화면 오른쪽 위 상태 단추(Review act) — 상태에 따라 하나씩.
//  부서 담당자: 답변 작성 중·재확인 필요 → '반려하기'(재분류 신청, 담당자 없을 때와 같은 창 — 12-13 사용자 1)·'초안 제출'(고객소통처에 알림). 제출됨에서는 없음
//  고객소통처: 제출됨 → '보완 요청'(담당자에게 알림)·'최종 확정'(부서에 알림) / 승인됨 → '답변됨으로'(부서에 알림)
//  알림은 FLOW 동작(submit·reject·confirm·answer)이 넣고, 서버는 동작 뒤 SSE로 받는 쪽에 보냄. 그 밖 상태는 상태 이름을 회색 단추로
/* eslint-disable @typescript-eslint/no-explicit-any */
import * as React from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Textarea } from "@/components/ui/textarea";
import { F, isDesk, store } from "@/lib/staff";
import { ReclassButton } from "@/components/Reclass";

type Say = (m: string) => void;

// 한 번 되묻는 창(TakeButton과 같은 모양)
function AskButton({ label, title, body, go, tag, onGo }: { label: string; title: string; body: React.ReactNode; go?: string; tag: string; onGo: () => void }) {
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <Button size="sm" data-flow-act={tag} onClick={() => setOpen(true)}>{label}</Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent showCloseButton={false} className="max-w-[30rem]" data-flow-ask={tag}>
          <DialogHeader>
            <DialogTitle className="text-base leading-snug text-g900">{title}</DialogTitle>
            <DialogDescription asChild><div className="text-sm leading-[1.7] text-g800">{body}</div></DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>취소</Button>
            <Button onClick={() => { setOpen(false); onGo(); }} data-flow-go={tag}>{go || "확인"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function SubmitButton({ cid, say }: { cid: string; say: Say }) {
  return <AskButton tag="submit" label="초안 제출" title="초안을 고객소통처에 제출하시겠습니까?"
    body="제출하면 고객소통처가 검토하며, 보완 요청이 오기 전까지는 고칠 수 없습니다."
    onGo={async () => { const res = await store.submit(cid); say(res.ok ? "초안을 제출했습니다. 고객소통처에 알림을 보냈습니다(dev)." : res.error); }} />;
}

function RejectButton({ cid, say }: { cid: string; say: Say }) {
  const [open, setOpen] = React.useState(false);
  const [memo, setMemo] = React.useState("");
  return (
    <Popover open={open} onOpenChange={(v) => { setOpen(v); if (!v) setMemo(""); }}>
      <PopoverTrigger asChild><Button variant="outline" size="sm" data-flow-act="reject">보완 요청</Button></PopoverTrigger>
      <PopoverContent align="end" className="w-[26.25rem] space-y-3 p-5" data-flow-ask="reject">
        <p className="text-sm font-semibold text-g900">담당자에게 보완을 요청합니다</p>
        <Textarea value={memo} onChange={(e) => setMemo(e.target.value)} placeholder="고칠 곳과 까닭" className="min-h-24 text-sm" />
        <div className="flex justify-end gap-2">
          <Button variant="outline" size="sm" onClick={() => setOpen(false)}>취소</Button>
          <Button size="sm" disabled={!memo.trim()} data-flow-go="reject"
            onClick={async () => { setOpen(false); const res = await store.reject(cid, memo.trim()); setMemo(""); say(res.ok ? "보완을 요청했습니다. 담당자에게 알림을 보냈습니다(dev)." : res.error); }}>요청</Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

function ConfirmButton({ cid, say }: { cid: string; say: Say }) {
  const [left, setLeft] = React.useState<string[] | null>(null);
  const after = (res: any) => say(res.ok ? "최종 확정했습니다. 부서에 알림을 보냈습니다(dev)." : res.error);
  return (
    <>
      <AskButton tag="confirm" label="최종 확정" title="이 초안을 최종 확정하시겠습니까?" body="확정하면 승인됨 상태가 되고 부서에 알림이 갑니다."
        onGo={async () => { const res = await store.confirm(cid); if (res.confirm) setLeft(res.confirm); else after(res); }} />
      <Dialog open={!!left} onOpenChange={(v) => { if (!v) setLeft(null); }}>
        <DialogContent showCloseButton={false} className="max-w-[30rem]" data-flow-ask="confirm-left">
          <DialogHeader>
            <DialogTitle className="text-base leading-snug text-g900">초안에 남은 표시가 있습니다</DialogTitle>
            <DialogDescription asChild>
              <ul className="list-disc space-y-1 pl-5 text-sm leading-[1.7] text-g800">{(left || []).map((x) => <li key={x}>{x}</li>)}</ul>
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setLeft(null)}>취소</Button>
            <Button onClick={async () => { setLeft(null); after(await store.confirm(cid, { force: true })); }} data-flow-go="confirm-left">남은 채 확정</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function AnswerButton({ cid, say }: { cid: string; say: Say }) {
  return <AskButton tag="answer" label="답변됨으로" title="민원인에게 답변을 보냈습니까?" body="확인하면 답변됨 상태가 되고 부서 담당자에게 알림이 갑니다."
    onGo={async () => { const res = await store.answer(cid); say(res.ok ? "답변됨으로 바꿨습니다. 부서에 알림을 보냈습니다(dev)." : res.error); }} />;
}

// 상태별 단추. 해당 없으면 지금 상태 이름을 회색(누를 수 없음)으로
export function FlowActs({ cid, r, flow, role, user, say }: { cid: string; r: any; flow: any; role: string; user: string; say: Say }) {
  const it = (flow.items || {})[cid] || {};
  if (!isDesk(role) && it.dept === role && it.owner === user && F.WORKING.includes(it.status)) return <>
    <ReclassButton cid={cid} role={role} label="반려하기" onDone={() => { location.hash = "#/inbox"; }} />
    <SubmitButton cid={cid} say={say} />
  </>;
  if (isDesk(role) && it.status === F.ST.SUBMITTED) return <><RejectButton cid={cid} say={say} /><ConfirmButton cid={cid} say={say} /></>;
  if (isDesk(role) && it.status === F.ST.APPROVED) return <AnswerButton cid={cid} say={say} />;
  const now = F.phase(flow, r) || it.status;
  return now ? <Button size="sm" disabled data-flow-act="none" title={it.dept ? `${it.dept}에 배정됨` : undefined}>{now}</Button> : null;
}
