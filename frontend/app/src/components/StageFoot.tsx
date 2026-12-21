// 목차 아래 패널(12-11 사용자 1): 초안 창의 빈칸·확인 패널과 같은 자리·모양 — 왼쪽 목차별 한 줄 서술, 오른쪽 수정 단추.
// 수정은 화면 가운데 패널에서(초안만 그 자리 고치기). editor가 있으면 그 목차 고치기 패널, 없으면 틀만(저장하면 '수정됨'만 남김).
import * as React from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { markEdited, useStageEdits } from "@/lib/stageEdit";
import { Dev } from "@/dev/Dev";

// 받침 따라 을/를
const eul = (w: string) => { const c = w.charCodeAt(w.length - 1) - 0xac00; return c >= 0 && c <= 11171 && c % 28 ? "을" : "를"; };
const kst = (ms: number) => { const d = new Date(ms + 9 * 3600e3), p = (n: number) => String(n).padStart(2, "0"); return `${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`; };

// edit: 그 창 자리에서 고치는 목차(지금 요지) — 수정 누르면 창 본문이 고치기 화면이 되고, 여기 단추가 취소·저장으로
type InPlace = { editing: boolean; why: string | null; onStart: () => void; onCancel: () => void; onSave: () => void };
// inPane: 그 창만 어둡게 덮고 가운데 띄우는 패널(지금 법령, 12-11 사용자 1). 덮개는 창 틀(relative) 기준 absolute — 본문·아래 패널을 함께 덮음
//  guard: 패널이 '닫아도 되나'를 대신 판단(고친 게 있으면 확인 창) — 어두운 곳 누르기·Esc도 이걸 거침
// readOnly(12-12 사용자 1): 고칠 권한 없음(고객소통처·남의 담당·처리 완료) — '수정' 단추를 안 보임
export function StageFoot({ cid, tab, summary, editor, edit, inPane, left, readOnly }: { cid: string; tab: string; summary: string; left?: React.ReactNode; readOnly?: boolean; editor?: (close: () => void) => React.ReactNode; edit?: InPlace; inPane?: (close: () => void, setGuard: (g: (() => void) | null) => void) => React.ReactNode }) {
  const guard = React.useRef<(() => void) | null>(null);
  const [open, setOpen] = React.useState(false);
  React.useEffect(() => { setOpen(false); }, [cid]);
  const at = useStageEdits(cid)[tab];
  const close = () => setOpen(false);
  return (
    <div className="shrink-0 border-t border-line bg-[#f7f9fd] px-[2.1875rem] py-2.5" data-stage-foot={tab}>
      <div className="flex items-center gap-3">
        {left}{/* 줄 왼쪽 끝 단추(법령 창 = 목차) */}
        <p className="min-w-0 flex-1 truncate text-sm text-g900">
          {edit?.editing ? <span className="text-g800">{edit.why ? `저장할 수 없어요: ${edit.why}` : `${tab}${eul(tab)} 고치는 중입니다.`}</span>
            : <>{summary}{at ? <span className="ml-2 text-xs text-g700">· 수정됨 {kst(at)}</span> : null}</>}
        </p>
        <div className="flex shrink-0 items-center gap-1.5">
          {edit?.editing ? (
            <>
              <Button key="cancel" size="sm" variant="ghost" onClick={edit.onCancel}>취소</Button>
              <Button key="save" size="sm" disabled={!!edit.why} onClick={edit.onSave} data-stage-save={tab}>저장</Button>
            </>
          ) : readOnly ? null : <Button key="edit" size="sm" onClick={() => (edit ? edit.onStart() : setOpen(true))} data-stage-edit={tab}>수정</Button>}
        </div>
      </div>
      {open && inPane ? (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/45 p-5" onClick={() => (guard.current ? guard.current() : close())}
          onKeyDown={(e) => { if (e.key === "Escape") (guard.current ? guard.current() : close()); }} data-pane-cover={tab}>
          {inPane(close, (g) => { guard.current = g; })}
        </div>
      ) : null}
      <Dialog open={open && !inPane} onOpenChange={setOpen}>
        <DialogContent className="max-w-[min(70rem,92vw)] p-8 sm:max-w-[min(70rem,92vw)]" data-stage-panel={tab}>
          {open ? (editor ? editor(close) : (
            <>
              <DialogHeader>
                <DialogTitle className="text-lg text-g900">{tab} 고치기</DialogTitle>
                <DialogDescription className="text-sm leading-[1.7] text-g800">{tab} 고치기는 준비 중입니다. 저장하면 ‘수정됨’만 남습니다.<Dev /></DialogDescription>
              </DialogHeader>
              <DialogFooter>
                <Button variant="outline" onClick={close}>취소</Button>
                <Button onClick={() => { markEdited(cid, tab); close(); }} data-stage-save={tab}>저장</Button>
              </DialogFooter>
            </>
          )) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
