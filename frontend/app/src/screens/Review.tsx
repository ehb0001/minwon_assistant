// 검토 화면(#/review/:cid). 본문을 같은 창 둘로(Panes) — 창마다 목차(원문·요지·업무 판정·법령·참고 자료·과거 민원·초안·검토)를 골라 봄.
/* eslint-disable @typescript-eslint/no-explicit-any */
import * as React from "react";
import { TriangleAlertIcon } from "lucide-react";
import { TopBar } from "@/components/TopBar";
import { Panes } from "@/components/Panes";
import { StaffAnswerView } from "@/dev/StaffAnswer";
import { CheckView, KbView, LawToc, LawView, OriginView, PastView, WorkView, YojiView, paneSummary } from "@/components/CaseViews";
import { StageFoot } from "@/components/StageFoot";
import { setStageData, useStageData, useStageEdits } from "@/lib/stageEdit";
import { LawEdit } from "@/components/LawEdit";
import { WorkEdit, saveWork, toWorkDraft, workWhy, type WorkDraft } from "@/components/WorkEdit";
import { YojiEdit, draftWhy, saveDraft, toDraft, type YojiDraft } from "@/components/YojiEdit";
import { DraftSheet } from "@/components/DraftSheet";
import { DueBox, ExtContext, FlowLine, canExtend, type ExtNotice } from "@/components/FlowLine";
import { H } from "@/lib/hitl";
import { F, isDesk, personMode, store, unowned, useSnap } from "@/lib/staff";
import { ReclassButton } from "@/components/Reclass";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DeskAction, deskWhat } from "@/components/DeskAction";
import { FlowActs } from "@/components/FlowActs";
import { AbuseLine, covers, FailNote, RepeatLine, RerunButton, RunCover, StaleNote, useRerun } from "@/components/Rerun";

// 12-11 사용자 1: '민원 담당하기'는 한 번 되묻고 지정(처리 완료 확인 창과 같은 모양)
function TakeButton({ onGo }: { onGo: () => void }) {
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <Button size="sm" data-take="" onClick={() => setOpen(true)}>민원 담당하기</Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent showCloseButton={false} className="max-w-[30rem]" data-take-ask="">
          <DialogHeader>
            <DialogTitle className="text-base leading-snug text-g900">이 민원을 담당하시겠습니까?</DialogTitle>
            <DialogDescription className="text-sm leading-[1.7] text-g800">
              확인을 누르면 본인이 이 민원의 담당자로 지정되며, 답변 작성 중 상태가 됩니다.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>취소</Button>
            <Button onClick={() => { setOpen(false); onGo(); }} data-take-go="">확인</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

// 12-11 사용자 1: 아래 패널(왼쪽 한 줄 서술·오른쪽 수정)을 붙일 목차. 원문은 고치지 않고, 초안·검토는 제 패널이 있음
const FOOT_TABS: string[] = ["요지", "업무 판정", "법령", "참고 자료", "과거 민원"];

// locked(12-11 사용자 1): 부서 사람이 자기 담당이 아닌 진행 중 민원을 주소로 열었을 때 — 맨 위 제목줄(번호·제목·처리기한)만 보이고
//  단추(기한 연장·상태 단추)·흐름 줄·본문 두 창 대신 '권한이 없습니다'. 연 기록(openCase)도 남기지 않음
export function ReviewScreen({ cid, locked }: { cid: string; locked?: boolean }) {
  const snap = useSnap();
  const tabEd = useStageEdits(cid);  // 목차별 수정됨(가상) — 모델 돌리기 패널이 읽음
  const r = store.row(cid);
  // 12-12 사용자 1: 민원 자세히를 열면 상태를 바꿈(상태 API로만, store.setStatus) — 민원·계정이 바뀔 때 한 번.
  //  고객소통처가 '새로 들어옴'을 열면 '부서 배정 중' / 배정된 부서의 누구라도 '부서 배정됨'을 열면 '담당자 배정 중'.
  //  해당 없거나 그새 바뀌었으면(거절) 조용히 넘어감. 권한 없는 민원(locked)은 안 부름
  React.useEffect(() => {
    if (locked) return;
    const it = ((snap.flow || {}).items || {})[cid], role = snap.role;
    if (!it) return;
    const to = isDesk(role) && it.status === F.ST.NEW ? F.ST.DEPT_PENDING
      : !isDesk(role) && role === it.dept && it.status === F.ST.DEPT_SET ? F.ST.OWNER_PENDING : null;
    if (to) store.setStatus(cid, to);
  }, [cid, snap.role, snap.user, locked]);  // eslint-disable-line react-hooks/exhaustive-deps
  const yojiEd = useStageData<any[]>(cid, "요지");  // 고친 요지(가상). 요지 목차·서술만 이걸 씀 — 법령·과거 민원 등은 옛 요지로 만든 그대로(다시 돌려야 바뀜)
  const rY = React.useMemo(() => (yojiEd ? { ...r, items: yojiEd } : r), [r, yojiEd]);
  // 12-12 초안 질문·답 묶음 ↔ 요지 잇기: 지금 요지(번호·한 줄) + 담당자가 고친 연결 → 없으면 서버에 저장된 연결 → 없으면 AI 그대로
  const yojiList = React.useMemo(() => (rY.items || []).map((it: any, i: number) => ({ y: it.y ?? i + 1, summary: it.summary || "" })), [rY]);
  const linkEd = useStageData<(number | null)[]>(cid, "초안 연결");
  // 12-11 사용자 1: 요지는 그 창 자리에서 고침 — 고치는 중인 요지(없으면 읽기). 민원을 바꾸면 버림
  const [yDraft, setYDraft] = React.useState<YojiDraft | null>(null);
  // 업무 판정도 같은 방식(12-11 사용자 1) — 고친 판정(가상)이 있으면 그걸로 보임
  const workEd = useStageData<any>(cid, "업무 판정");
  const rW = React.useMemo(() => (workEd ? { ...r, relevance: workEd.relevance, group: workEd.group, work_items: workEd.work_items, judge_by: workEd.by } : r), [r, workEd]);
  const [wDraft, setWDraft] = React.useState<WorkDraft | null>(null);
  // 법령 고치기(가상, 12-11 사용자 1): 요지마다 켜 둔 뿌리·조·줄 — 법령 창·서술이 이걸 씀
  const lawEd = useStageData<any>(cid, "법령");
  const rL = React.useMemo(() => (lawEd && lawEd.sel ? { ...r, lawSel: lawEd.sel } : r), [r, lawEd]);
  React.useEffect(() => { setYDraft(null); setWDraft(null); }, [cid]);
  React.useEffect(() => { if (!locked) store.openCase(cid); }, [cid, locked]);

  // 기한 연장 창: 머리 흐름 줄의 단추
  const [extOpen, setExtOpen] = React.useState(false);
  const [notice, setNotice] = React.useState<ExtNotice>(null);
  React.useEffect(() => { setExtOpen(false); setNotice(null); }, [cid]);
  const rerun = useRerun(cid, ((r || {}).lf || {}).steps, setNotice);  // 다시 돌리는 단계(DB steps status) → 창 덮개
  // 12-21 사용자 1: 반복·악성 의심은 제목 뒤 표지로도 — 아래 띠는 x로 닫을 수 있고(이 민원 보는 동안만), 표지를 누르면 다시 펼침
  const rp = ((r || {}).lf || {}).repeat || null;
  const isRepeat = !!(rerun.held || (rp && rp.held));
  const isAbuse = !!(rp && (rp.abuse || []).length);
  const [shut, setShut] = React.useState<{ repeat?: boolean; abuse?: boolean }>({});
  React.useEffect(() => { setShut({}); }, [cid]);
  const flag = (on: boolean, k: "repeat" | "abuse", name: string) => on ? (
    <button type="button" key={k} onClick={() => setShut((x) => ({ ...x, [k]: false }))} data-case-flag={k}
      title={shut[k] ? "눌러서 경고 띠 다시 보기" : name} aria-label={shut[k] ? `${name}, 경고 띠 다시 보기` : name}
      className="flex shrink-0 items-center gap-1 self-center rounded border border-[#f3d9b1] bg-[#fff6ea] px-1.5 py-0.5 text-xs font-semibold text-g900 hover:bg-[#fdebd3]">
      <TriangleAlertIcon aria-hidden className="size-3.5 text-[#d9822b]" />{name}
    </button>) : null;
  const flags = isRepeat || isAbuse ? <>{flag(isRepeat, "repeat", "반복 의심")}{flag(isAbuse, "abuse", "악성 의심")}</> : null;
  const ext = React.useMemo(() => ({ open: () => { if (!canExtend(snap.flow, snap.role, cid)) return false; setExtOpen(true); return true; } }), [snap.flow, snap.role, cid]);

  const kind = (snap.hitl.kind || {})[cid] ?? 0;
  const due = H.dueOf(r.received, H.KINDS[kind].days) || r.due;

  // 원문 정보 줄: 처리기한 · 배정 부서 · 담당자(접수 때 알 수 있는 것만)
  const it = (snap.flow.items || {})[cid] || {};
  const owner = it.owner ? ((store.accounts() || []).find((a: any) => a.id === it.owner) || {}).name : "";
  // 12-11 사용자 1: 오른쪽 위 단추는 상태에 따라 — 고객소통처가 새로 들어온(배정 전) 민원을 열면 '부서 배정'. 나머지 상태는 차차
  const what = isDesk(snap.role) && !locked ? deskWhat(snap.flow, r) : null;
  // 12-13 사용자 1: 그 밖 상태는 FlowActs — 부서 담당자 '초안 제출', 고객소통처 제출됨 '보완 요청'·'최종 확정', 승인됨 '답변됨으로', 나머지는 상태 이름 회색
  // 12-11 사용자 1: 부서 사람이 담당자 없는 민원(부서 배정됨·담당자 배정 중)을 열면 '반려하기'(재분류 흐름으로 고객소통처에 되돌림)·'민원 담당하기'(담당자 = 나)
  // 12-12 사용자 1: 단계 결과 고치기·다시 돌리기 = 부서 사람 + 내 담당 + 처리 안 끝남(서버 canEdit과 같은 조건). 고객소통처는 읽기만
  // 12-13 사용자 1: 제출됨이면 부서도 못 고침(고객소통처가 보완 요청해 재확인 필요가 되면 다시)
  const mayEdit = !isDesk(snap.role) && !locked && it.dept === snap.role && it.owner === snap.user && !F.G.CLOSED.includes(it.status) && it.status !== F.ST.SUBMITTED;
  const take = personMode(snap.flow, snap.role) && !locked && it.dept === snap.role && unowned(it);  // 12-13: 담당자 배정 중도(열면 부서 배정됨 → 담당자 배정 중)
  const act = take ? (<>
      <ReclassButton cid={cid} role={snap.role} label="반려하기" onDone={() => { location.hash = "#/inbox"; }} />
      <TakeButton onGo={async () => { const res = await store.take(cid); setNotice(res.ok ? { head: "이 민원의 담당자로 지정되었습니다(dev).", text: "" } : { head: res.error, text: "" }); }} />
    </>)
    : what ? <DeskAction r={r} what={what} primary onDone={(m) => setNotice({ head: m, text: "" })} />
    : !locked ? <FlowActs cid={cid} r={r} flow={snap.flow} role={snap.role} user={snap.user} say={(m) => setNotice({ head: m, text: "" })} /> : undefined;
  const meta: [string, string][] = [["처리기한", due], ["배정 부서", it.dept || "아직 없음"], ["담당자", owner ? String(owner).replace((it.dept || "") + " ", "") : "없음"]];

  return (
    <ExtContext.Provider value={ext}>
    <div className="flex h-full min-h-0 flex-col">
      <TopBar r={r} flags={locked ? null : flags} right={<DueBox cid={cid} flow={snap.flow} role={snap.role} due={due} open={extOpen} setOpen={setExtOpen} onNotice={setNotice} locked={locked} act={act} tool={mayEdit && <RerunButton cid={cid} run={rerun} onNotice={setNotice} edited={{ yoji: tabEd["요지"], scope: tabEd["업무 판정"], roots: tabEd["법령"], past: tabEd["과거 민원"], draft: (snap.edits[cid] || {}).at || undefined }} />} />} />
      {locked ? (
        <main className="flex min-h-0 flex-1 items-center justify-center bg-g50 p-10" data-no-access="">
          <div className="max-w-md text-center">
            <p className="text-lg font-semibold text-g900">이 민원을 볼 권한이 없습니다</p>
            <p className="mt-2 text-sm text-g700">본인이 담당하는 민원만 열 수 있습니다. 처리가 끝난 민원은 ‘처리 완료 민원’에서 볼 수 있습니다.</p>
          </div>
        </main>
      ) : (<>
      <FlowLine key={cid} cid={cid} flow={snap.flow} role={snap.role} notice={notice} setNotice={setNotice} />
      {shut.repeat ? null : <RepeatLine cid={cid} rp={rp} desk={isDesk(snap.role)} run={rerun} onNotice={setNotice} onClose={() => setShut((x) => ({ ...x, repeat: true }))} />}{/* 12-13 사용자 1: 반복 의심 민원 경고·AI 이어서 돌리기(고객소통처) */}
      {shut.abuse ? null : <AbuseLine rp={rp} onClose={() => setShut((x) => ({ ...x, abuse: true }))} />}{/* 12-17 사용자 1: 악성 의심(낱말 목록) */}
      {snap.error ? (
        <p role="alert" className="border-b border-g300 px-6 py-2 text-sm font-medium text-red-ink">
          저장하지 못했어요(브라우저 저장 공간).{" "}
          <button type="button" className="underline underline-offset-4" onClick={() => store.retrySave()}>다시 저장</button>
        </p>
      ) : null}
      <Panes cid={cid} cover={(k) => (covers(k, rerun.st) ? <RunCover k={k} st={rerun.st} /> : null)} top={(k) => <><StaleNote cid={cid} tab={k} edits={tabEd} steps={rerun.steps} /><FailNote k={k} failed={rerun.failed} /></>} foot={(k) => (FOOT_TABS.includes(k) ? <StageFoot cid={cid} tab={k} summary={paneSummary(k === "요지" ? rY : k === "업무 판정" ? rW : k === "법령" ? rL : r, k)} left={k === "법령" ? <LawToc r={rL} /> : undefined} readOnly={!mayEdit}
          edit={k === "요지" ? { editing: !!yDraft, why: yDraft ? draftWhy(yDraft) : null, onStart: () => setYDraft(toDraft(rY.items || [])),
            onCancel: () => setYDraft(null), onSave: () => { if (yDraft) saveDraft(cid, rY.items || [], yDraft, r.yoji_max || 0); setYDraft(null); } }
            : k === "업무 판정" ? { editing: !!wDraft, why: wDraft ? workWhy(wDraft) : null, onStart: () => setWDraft(toWorkDraft(rW)),
            onCancel: () => setWDraft(null), onSave: () => { if (wDraft) saveWork(cid, rW, wDraft); setWDraft(null); } }
            : undefined}
          inPane={k === "법령" ? (close, setGuard) => <LawEdit cid={cid} r={rL} onClose={close} setGuard={setGuard} /> : undefined} /> : null)} render={(k) => (
        k === "원문" ? <OriginView r={r} meta={meta} />
        : k === "요지" ? (yDraft ? <YojiEdit ys={yDraft} setYs={(f) => setYDraft((a) => (a ? f(a) : a))} /> : <YojiView r={rY} />)
        : k === "업무 판정" ? (wDraft ? <WorkEdit d={wDraft} setD={(f) => setWDraft((a) => (a ? f(a) : a))} dept={it.dept} /> : <WorkView r={rW} dept={it.dept} />)
        : k === "법령" ? <LawView r={rL} />
        : k === "참고 자료" ? <KbView r={r} />
        : k === "과거 민원" ? <PastView r={r} />
        : k === "초안" ? <DraftSheet bare cid={cid} r={r} text={store.text(cid)} focusY={null} selBlank={null} contact={store.contactOf(cid)}
            editedAt={(snap.edits[cid] || {}).at || null} onSave={(t) => store.setText(cid, t)} onGoY={() => {}}
            out={rW.group === "업무 외"} yojis={yojiList} links={linkEd ?? r.draft_links ?? null} onLinks={(l) => setStageData(cid, "초안 연결", l)} readOnly={!mayEdit} />
        : k === "검토" ? <CheckView cid={cid} />
        : k === "담당자 답변" ? <StaffAnswerView cid={cid} />
        : null)} />
      </>)}
    </div>
    </ExtContext.Provider>
  );
}
