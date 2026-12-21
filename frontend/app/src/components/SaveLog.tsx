// '기록 내려받기'(세 판·판단): 로그인한 사람이 볼 수 있는 민원만 골라 JSON으로 내려받는다. 이 컴퓨터에 파일로 받을 뿐 바깥으로 보내지 않는다
//  - 목록: 개발 서버는 GET /api/cases(서버가 권한으로 거른 목록), 묶음판은 같은 규칙 FLOW.visible
//  - 내용: 이 브라우저 기록(store.payload: 판단·물음·소관·환류·세 판)을 고른 번호로 거름.
//    개발 서버면 서버 표(GET /api/export: 흐름 상태·lawflow 표, 다른 사람이 고친 값·원본 init 줄 포함)도 함께 — 볼 권한 없는 번호는 서버가 뺌(skipped)
import * as React from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { D, F, store } from "@/lib/staff";

const API = !!(window as any).DEPT_API;
type Row = { cid: string; title: string; status?: string; dept?: string | null };

// 브라우저 기록에서 고른 민원 것만(칸마다 민원 번호가 열쇠이거나 cid·from 칸에 있음)
function pickPayload(p: any, set: Set<string>) {
  const byKey = (o: any) => Object.fromEntries(Object.entries(o || {}).filter(([k]) => set.has(k)));
  return { ...p, records: (p.records || []).filter((r: any) => set.has(r.cid)), cases: byKey(p.cases), decisions: byKey(p.decisions),
    questions: byKey(p.questions), jurisdiction: byKey(p.jurisdiction),
    feedback: Object.fromEntries(Object.entries(p.feedback || {}).filter(([, v]: [string, any]) => v && set.has(v.from))) };
}

function saveFile(obj: unknown, name: string) {
  const blob = new Blob([JSON.stringify(obj, null, 1)], { type: "application/json" });
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

// trigger: 왼쪽 메뉴 단추(AppBar RailButton). 로그인 전에는 막힘
export function SaveLog({ flow, role, trigger }: { flow: any; role: string; trigger: (p: { onClick: () => void; disabled: boolean; title?: string }) => React.ReactNode }) {
  const [open, setOpen] = React.useState(false);
  const [rows, setRows] = React.useState<Row[] | null | false>(null);  // null = 불러오는 중, false = 못 불러옴
  const [sel, setSel] = React.useState<Set<string>>(new Set());
  const [busy, setBusy] = React.useState(false), [err, setErr] = React.useState("");

  React.useEffect(() => {
    if (!open) return;
    setRows(null); setSel(new Set()); setErr("");
    if (API) { fetch("/api/cases").then((x) => (x.ok ? x.json() : false)).then((d) => setRows(d ? d.map((r: any) => ({ cid: r.cid, title: r.title, status: r.status, dept: r.dept })) : false)).catch(() => setRows(false)); return; }
    setRows(F.visible(flow, D, role).map((r: any) => { const it = (flow.items || {})[r.id] || {}; return { cid: r.id, title: r.title, status: it.status, dept: it.dept ?? null }; }));
  }, [open]);  // eslint-disable-line react-hooks/exhaustive-deps

  const list = rows || [], all = list.length > 0 && list.every((r) => sel.has(r.cid));
  const flip = (cid: string) => setSel((s) => { const n = new Set(s); if (n.has(cid)) n.delete(cid); else n.add(cid); return n; });

  const go = async () => {
    const ids = list.map((r) => r.cid).filter((c) => sel.has(c)); if (!ids.length) return;
    setBusy(true); setErr("");
    // 12-20: 고른 민원만 전체 행을 받아(목록 요약 행엔 초안이 없음) 브라우저 기록을 만듦
    const browser = pickPayload(await store.exportPayload(ids), new Set(ids)), day = new Date().toISOString().slice(0, 10);
    try {
      if (API) {
        const x = await fetch(`/api/export?cid=${encodeURIComponent(ids.join(","))}`);
        if (!x.ok) throw new Error(((await x.json().catch(() => ({}))) as any).error || "서버에서 기록을 받지 못했어요");
        const server = await x.json();
        saveFile({ made: server.made, who: server.who, picked: ids, skipped: server.skipped, server: server.cases, browser }, `기록_${ids.length}건_${day}.json`);
        if (server.skipped && server.skipped.length) { setErr(`볼 권한이 없어 뺀 민원: ${server.skipped.join(", ")}`); setBusy(false); return; }
      } else saveFile({ ...browser, picked: ids }, `기록_${ids.length}건_${day}.json`);
      setOpen(false);
    } catch (e: any) { setErr(e.message || "내려받지 못했어요"); }
    setBusy(false);
  };

  return (
    <>
      {trigger({ onClick: () => setOpen(true), disabled: !flow.user, title: flow.user ? undefined : "로그인하면 열려요" })}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-[40rem] grid-cols-[minmax(0,1fr)] p-7 sm:max-w-[40rem]" data-save-log-panel="">{/* 12-21: 그리드 칸이 긴 제목(한 줄 고정) 폭만큼 늘어 창 밖으로 넘치던 것 — 칸을 창 폭에 묶음 */}
          <DialogHeader>
            <DialogTitle className="text-lg text-g900">기록 내려받기</DialogTitle>
            <DialogDescription className="text-sm leading-[1.7] text-g800">내려받을 민원을 고르세요. 볼 수 있는 민원만 나옵니다. 세 판(AI 초안·부서 제출안·최종안)과 판단 기록이 JSON 파일 하나로 이 컴퓨터에 저장됩니다.</DialogDescription>
          </DialogHeader>
          {rows === null ? <p className="py-6 text-sm text-g700">목록을 불러오는 중…</p>
            : rows === false ? <p className="py-6 text-sm text-[#c4332b]">목록을 불러오지 못했어요. 다시 열어 주세요.</p>
            : !list.length ? <p className="py-6 text-sm text-g700">볼 수 있는 민원이 없어요.</p>
            : (
              <div className="mt-1 min-w-0 rounded-md border border-line">
                <label className="flex items-center gap-2.5 border-b border-line bg-[#f6f7f9] px-3 py-2 text-sm font-medium text-g900">
                  <Checkbox checked={all} onCheckedChange={() => setSel(all ? new Set() : new Set(list.map((r) => r.cid)))} aria-label="모두 고르기" />
                  모두 고르기 <span className="text-xs font-normal text-g700 tabular-nums">{sel.size}/{list.length}건</span>
                </label>
                <ul className="max-h-[50vh] overflow-y-auto">
                  {list.map((r) => (
                    <li key={r.cid}>
                      <label className="flex cursor-pointer items-center gap-2.5 px-3 py-2 text-sm hover:bg-[#f6f7f9]">
                        <Checkbox checked={sel.has(r.cid)} onCheckedChange={() => flip(r.cid)} aria-label={`${r.cid} 고르기`} />
                        <span className="w-12 shrink-0 text-g700 tabular-nums">{r.cid}</span>
                        <span className="min-w-0 flex-1 truncate text-g900">{r.title}</span>
                        <span className="shrink-0 text-xs text-g700">{[r.status, r.dept].filter(Boolean).join(" · ")}</span>
                      </label>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          {err ? <p role="alert" className="text-sm text-[#c4332b]">{err}</p> : null}
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>닫기</Button>
            <Button onClick={go} disabled={!sel.size || busy} data-save-log-go="">{busy ? "내려받는 중…" : `${sel.size}건 내려받기`}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
