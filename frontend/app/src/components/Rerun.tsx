// 모델 돌리기(12-11 사용자 1): 제목 줄 단추 하나 → 화면 가운데 패널에서 다시 돌릴 범위를 고름 → 알림 줄에 시작·끝 알림.
// 단계 관계(lawflow README): 요지에서 세 갈래 — 본줄 법령 뿌리 → 조 → 줄 → 초안, 따로 업무 판정(다음 단계에 영향 없음, 사용자 1), 따로 과거 민원(초안 재료 아님).
//  참고 자료는 lawflow 단계가 아니라 뺌.
// 범위: 본줄은 이어진 구간(시작~끝)만, 갈래(업무 판정·과거 민원)는 따로 켬. 손으로 고친 단계가 있으면 그 윗단계는 고를 수 없음(사용자 1) — 고친 단계 자체는 고를 수 있되 덮어써짐을 알림.
// 개발 서버(DEPT_API)면 진짜로 돌림(POST …/rerun, 도는 상태는 DB steps status). 묶음(file://)은 가상: 몇 초 뒤 끝난 것으로 치고 내용은 옛 결과 그대로. 단계 설명은 나중에 채움(틀만).
import * as React from "react";
import { TriangleAlertIcon, XIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { ExtNotice } from "@/components/FlowLine";
import { cn } from "@/lib/utils";
import { store } from "@/lib/staff";
import { Dev } from "@/dev/Dev";

type Key = "yoji" | "roots" | "arts" | "lines" | "draft" | "scope" | "past" | "kb";
const NAME: Record<Key, string> = { yoji: "요지", roots: "법령 뿌리", arts: "조", lines: "줄", draft: "초안", scope: "업무 판정", past: "과거 민원", kb: "참고 자료" };
const MAIN: Key[] = ["yoji", "roots", "arts", "lines", "draft"];   // 본줄(차례대로 기댐)
const SIDE: Key[] = ["scope", "past", "kb"];                              // 요지에서 따로 갈라짐
// 단계 설명(나중에 채움). 비어 있으면 '설명 준비 중'
export const STAGE_DOC: Partial<Record<Key, string>> = {};

const KEY = "dept:rerun";  // { cid: { 단계: 다시 돌린 시각(ms) } } 묶음판 가상 돌리기만 씀(개발 서버는 DB steps의 done)
const FAKE_MS = 4000;      // 가상으로 도는 시간
type Runs = Partial<Record<Key, number>>;
const readAll = (): Record<string, Runs> => { try { return JSON.parse(localStorage.getItem(KEY) || "{}") || {}; } catch { return {}; } };
// 단계별 마지막으로 돈 시각(ms): DB steps 행의 done("YYYY-MM-DD HH:MM:SS KST", 마친 행만) + 가상 돌리기 기록 중 늦은 것(12-13 사용자 1: 새로고침·다른 브라우저에도 맞게)
const kstMs = (t: unknown) => { const v = Date.parse(String(t || "").replace(" KST", "").replace(" ", "T") + "+09:00"); return Number.isNaN(v) ? 0 : v; };
export const runsOf = (cid: string, steps: any[] | undefined): Runs => {
  const o: Runs = { ...(readAll()[cid] || {}) };
  (steps || []).forEach((x) => { const k = x.stage as Key, t = kstMs(x.done); if (k in NAME && t && (x.status || "done") === "done" && t > (o[k] || 0)) o[k] = t; });
  return o;
};
const kst = (ms: number) => { const d = new Date(ms + 9 * 3600e3), p = (n: number) => String(n).padStart(2, "0"); return `${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`; };

// 받침 따라 이/가
const iga = (w: string) => { const c = w.charCodeAt(w.length - 1) - 0xac00; return w + (c >= 0 && c <= 11171 && c % 28 ? "이" : "가"); };
const inputOf = (k: Key): Key | null => (k === "yoji" ? null : SIDE.includes(k) ? "yoji" : MAIN[MAIN.indexOf(k) - 1]);
const afterOf = (k: Key): Key[] => (k === "yoji" ? [...MAIN.slice(1), ...SIDE] : SIDE.includes(k) ? [] : MAIN.slice(MAIN.indexOf(k) + 1));

// 앞 단계를 고친 뒤 다시 안 돌린 창 위 알림(12-12 사용자 1): 목차 → 기대는 앞 목차, 그 목차 결과를 만든 첫 단계(돈 시각은 runsOf = steps done)
//  앞 목차의 '수정됨' 시각(stageEdit)이 이 목차를 마지막으로 돌린 시각보다 늦으면 띄움. 돌린 적 없으면 고친 것만으로 띄움
const DEP: Record<string, string[]> = { "업무 판정": ["요지"], "법령": ["요지"], "과거 민원": ["요지"], "참고 자료": ["요지"], "초안": ["요지", "업무 판정", "법령"] };
const BUILT: Record<string, Key> = { "업무 판정": "scope", "법령": "roots", "과거 민원": "past", "참고 자료": "kb", "초안": "draft" };
const ro = (w: string) => { const c = w.charCodeAt(w.length - 1) - 0xac00; return w + (c >= 0 && c <= 11171 && c % 28 && c % 28 !== 8 ? "으로" : "로"); };
export function StaleNote({ cid, tab, edits, steps }: { cid: string; tab: string; edits: Record<string, number>; steps?: any[] }) {
  const built = (BUILT[tab] && runsOf(cid, steps)[BUILT[tab]]) || 0;
  const old = (DEP[tab] || []).filter((d) => edits[d] && edits[d] > built);
  if (!old.length) return null;
  return (
    <div role="status" data-stale={old.join(",")} className="flex shrink-0 items-center gap-2 border-b border-[#f3d9b1] bg-[#fff6ea] px-[2.1875rem] py-2 text-sm font-medium text-g900">
      <TriangleAlertIcon aria-hidden className="size-4 shrink-0 text-[#d9822b]" />고치기 전 {ro(old.join("·"))} 만든 것입니다.
    </div>
  );
}

// ── 다시 돌리는 중 표시(12-13 사용자 1): 고른 단계의 창을 뿌옇게 덮고 "모델을 다시 돌리고 있는 중입니다" ──
//  기준은 lawflow DB steps 표 행의 status(wait 기다림·run 도는 중·done 마침·fail 실패, run.py가 씀) → 새로고침해도 r.lf.steps로 다시 덮음.
//  열어 둔 화면은 서버 run 알림(start·stage·done·error)으로 따라감. 단계를 마칠 때마다 알림에 실린 그 단계 표를 저장 층이 받아 둔 민원 자료에 끼우고(store.applyPart),
//  덮개는 새로 받은 steps(wait·run인 단계만)를 따라 걷힘 — 다 끝나면 새로고침 없이 새 결과가 보임
type St = "wait" | "run" | "done";
export type RunState = Partial<Record<Key, St>> | null;
// 단계 → 그 결과가 보이는 창(목차). 줄 단계는 법령 창과 참고 자료(인용 조), 초안 단계는 초안·검토
const TABS: Record<Key, string[]> = { yoji: ["요지"], scope: ["업무 판정"], past: ["과거 민원"], kb: ["참고 자료"], roots: ["법령"], arts: ["법령"], lines: ["법령"], draft: ["초안", "검토"] };
const ordered = (s: RunState) => MAIN.concat(SIDE).filter((k) => s && s[k]).sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b));
const ORDER: Key[] = ["yoji", "scope", "past", "kb", "roots", "arts", "lines", "draft"];  // run.py ORDER(도는 차례)
const fromSteps = (steps: any[] | undefined): RunState => {
  const o: Partial<Record<Key, St>> = {};
  (steps || []).forEach((x) => { if ((x.status === "wait" || x.status === "run") && x.stage in NAME) o[x.stage as Key] = x.status; });
  // 12-21: 서버 알림은 단계를 '마칠' 때만 와서, 실린 표에선 다음 단계가 아직 wait(run.py가 run으로 바꾸는 건 그 뒤). 단계는 차례로 도니 도는 것이 없으면 맨 앞 wait를 도는 중으로 봄
  const ks = ORDER.filter((k) => o[k]);
  if (ks.length && !ks.some((k) => o[k] === "run")) o[ks[0]] = "run";
  return ks.length ? o : null;
};

// 지난 다시 돌리기에서 실패한 단계(steps status fail, 도는 차례대로)
const failedOf = (steps: any[] | undefined): Key[] => ORDER.filter((k) => (steps || []).some((x) => x.stage === k && x.status === "fail"));

/** 이 민원의 다시 돌리기 상태. steps = 지금 행의 r.lf.steps(단계를 마칠 때마다 알림의 steps 표로 바뀜).
 *  반환 {st: 단계별 상태(안 돌면 null), failed: 지난번 실패한 단계, held: 이 페이지를 연 뒤 반복 의심으로 멈춘 것, begin(고른 단계): 바로 덮음, end(): 걷음(dev 가상용)} */
export function useRerun(cid: string, steps: any[] | undefined, onNotice: (n: ExtNotice) => void) {
  const [st, setSt] = React.useState<RunState>(() => fromSteps(steps));
  const [held, setHeld] = React.useState<Hit[] | null>(null);  // 이 페이지를 연 뒤 반복 의심으로 멈춘 것(run 알림 "held", 12-13 사용자 1)
  const cur = React.useRef<RunState>(st); cur.current = st;
  const begin = React.useCallback((ks: Key[]) => {
    const o: Partial<Record<Key, St>> = {}; ks.slice().sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b)).forEach((k, i) => { o[k] = i ? "wait" : "run"; });
    setSt(o);
  }, []);
  const end = React.useCallback(() => { setSt(null); }, []);
  // 행이 바뀌면(store.applyPart) 덮개를 DB steps에 맞춤: 마친 단계는 걷고, 다 끝났으면 덮개 없음
  React.useEffect(() => { if (cur.current || fromSteps(steps)) setSt(fromSteps(steps)); }, [steps]);
  React.useEffect(() => {
    setHeld(null);
    if (!(window as any).DEPT_API || typeof EventSource === "undefined") return;
    const es = new EventSource("/api/events");
    // 붙을 때(처음·끊겼다 다시): 그 사이 단계 결과를 놓쳤을 수 있으므로 도는 중이면 서버 자료로 한 번 맞춤
    es.onopen = () => { if (cur.current) store.reload(cid); };
    es.addEventListener("run", (e) => {
      let x: any; try { x = JSON.parse((e as MessageEvent).data); } catch { return; }
      if (x.cid !== cid) return;
      if (x.status === "start") { begin(x.stages || []); return; }
      if (x.status === "held") {  // 새 민원 접수: 반복 의심이라 run.py가 요지 전에 멈춤 → 덮개를 걷고 제목 아래 반복 의심 줄
        setSt(null); setHeld(x.hits || []);
        onNotice({ head: "반복 의심 민원이라 AI를 돌리지 않았습니다. 고객소통처가 ‘AI 이어서 돌리기’로 돌릴 수 있습니다.", text: "" });
        return;
      }
      const label = ordered(cur.current).map((k) => NAME[k]).join("·");
      // 12-21 사용자 1: 찾는 단계(과거 민원·참고 자료·법령 뿌리·조·줄)는 '○○ 검색을 마쳤습니다'
      const SEARCH: string[] = ["past", "kb", "roots", "arts", "lines"];
      if (x.status === "stage") onNotice({ head: `${NAME[x.stage as Key] || x.stage} ${SEARCH.includes(x.stage) ? "검색을" : "단계를"} 마쳤습니다.`, text: "" });
      if (x.status === "done") onNotice({ head: `${label ? label + " 단계를 " : ""}모두 마쳤습니다.`, text: "" });
      if (x.status === "error") onNotice({ head: "모델 돌리기가 실패했습니다. 마치지 못한 단계는 전의 결과 그대로입니다(처음 돌린 민원이면 비어 있음).", text: x.error || "" });
      // 결과는 저장 층이 같은 알림의 part로 끼움(store.applyPart) → steps가 바뀌면 위 효과가 덮개를 맞춤
    });
    return () => es.close();
  }, [cid]);  // eslint-disable-line react-hooks/exhaustive-deps
  const failed = React.useMemo(() => failedOf(steps), [steps]);
  return { st, failed, steps, held, begin, end };
}

/** 이 창(목차 k)을 덮어야 하나. Panes는 cover가 돌려준 것이 있으면 안쪽을 inert로 막으므로, 덮을 때만 RunCover를 넘겨야 함(요소는 늘 참) */
export const covers = (k: string, st: RunState) => ordered(st).some((s) => TABS[s].includes(k));

/** 점 셋이 . → .. → ... 차례로 늘어남(움직임 줄이기를 켠 사람에게는 ...로 멈춤). 자리 폭은 늘 같아 글이 흔들리지 않음 */
function Dots() {  // 12-21 사용자 1: 움직임 줄이기 설정과 상관없이 . → .. → ... 되풀이(1초마다)
  const [n, setN] = React.useState(1);
  React.useEffect(() => {
    const t = window.setInterval(() => setN((x) => (x % 3) + 1), 1000);  // 12-21 사용자 1: 1초마다
    return () => window.clearInterval(t);
  }, []);
  return <span aria-hidden className="inline-block w-[1.2em] text-left">{".".repeat(n)}</span>;
}

/** 창 가림: 이 창(목차 k)에 보이는 단계 중 다시 도는 것(wait·run)이 있으면 본문 대신 가운데에 한 줄로 알림(로그인 안내 LoginFirst와 같은 글꼴).
 *  도는 단계가 있으면 "○○ 단계를 돌리는 중입니다..."(점이 늘어남), 기다리기만 하면 "○○ 단계 차례를 기다리는 중입니다". 단계를 마치면 새 결과가 바로 그려짐. 없으면 null */
export function RunCover({ k, st }: { k: string; st: RunState }) {
  const ks = ordered(st).filter((s) => TABS[s].includes(k));
  if (!ks.length) return null;
  const now = ks.find((s) => st![s] === "run"), head = now || ks[0];
  return (
    <div role="status" aria-live="polite" data-run-cover={k} className="absolute inset-0 z-20 flex items-center justify-center bg-white px-6">
      <div className="text-center">{/* 12-21 사용자 1: 반투명 덮개·도는 원 대신 본문 자리에 안내 한 줄 */}
        <p className="text-lg font-semibold tracking-[-0.02em] text-g900">
          {now ? <>{NAME[head]} 단계를 돌리는 중입니다<Dots /></> : <>{NAME[head]} 단계 차례를 기다리는 중입니다<Dots /></>}
        </p>
        <p className="mt-2 text-sm text-g700">단계를 마치면 여기에 새 결과가 바로 보입니다.</p>
      </div>
    </div>
  );
}

/** 창 위 알림: 이 창(목차 k)에 보이는 단계 중 지난 다시 돌리기에서 실패한 것(steps status fail)이 있으면 띄움(12-13 사용자 1).
 *  실패한 단계는 전 결과 그대로라, 그 앞 단계가 새로 됐으면 서로 안 맞을 수 있음. 없으면 null */
export function FailNote({ k, failed }: { k: string; failed: Key[] }) {
  const ks = failed.filter((s) => TABS[s].includes(k));
  if (!ks.length) return null;
  return (
    <div role="status" data-run-failed={ks.join(",")} className="flex shrink-0 items-center gap-2 border-b border-[#f3c4c4] bg-[#fdf0f0] px-[2.1875rem] py-2 text-sm font-medium text-g900">
      <TriangleAlertIcon aria-hidden className="size-4 shrink-0 text-red-ink" />
      모델 돌리기가 실패해 {ks.map((s) => NAME[s]).join("·")} 단계는 새 결과가 없습니다. 앞 단계와 안 맞을 수 있으니 모델 돌리기에서 그 단계부터 돌리세요.
    </div>
  );
}

// edited: 손으로 고친 단계와 시각(지금은 초안만 — 초안 고친 글). run = useRerun 결과(덮개와 같은 상태)
export function RerunButton({ cid, onNotice, edited, run }: { cid: string; onNotice: (n: ExtNotice) => void; edited: Runs; run: ReturnType<typeof useRerun> }) {
  const [open, setOpen] = React.useState(false);
  const [runs, setRuns] = React.useState<Runs>(() => runsOf(cid, run.steps));
  const timer = React.useRef<number | null>(null);
  const running = !!run.st;
  React.useEffect(() => { setRuns(runsOf(cid, run.steps)); setOpen(false); return () => { if (timer.current) clearTimeout(timer.current); }; }, [cid]);

  // 12-12 개발 서버 API 5단계: 서버가 있으면 진짜로 돌림(POST /api/cases/{cid}/rerun). 진행·끝은 useRerun이 run 알림으로 받음. 묶음은 아래 가상 그대로
  const goServer = (picked: Key[], label: string) => {
    setOpen(false); run.begin(picked);
    /** POST /api/cases/{cid}/rerun 을 부름. 몸통 {stages}: 체크한 단계 이름(차례는 서버가 맞춤). 반환 202 {run_id} / 실패 {error} */
    fetch(`/api/cases/${encodeURIComponent(cid)}/rerun`, { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ stages: picked }) })
      .then((r) => r.json().then((d) => ({ ok: r.ok, d })))
      .then(({ ok, d }) => {
        if (!ok || !d.run_id) { run.end(); onNotice({ head: `다시 돌리기를 시작하지 못했습니다: ${d.error || "서버 오류"}`, text: "" }); return; }
        onNotice({ head: `${label} 단계를 돌리는 중입니다. 단계를 마칠 때마다 결과가 바로 보입니다.`, text: "" });
      })
      .catch(() => { run.end(); onNotice({ head: "다시 돌리기를 시작하지 못했습니다: 서버에 연결하지 못했습니다.", text: "" }); });
  };
  const go = (picked: Key[]) => {
    const label = picked.map((k) => NAME[k]).join("·");
    if ((window as any).DEPT_API) return goServer(picked, label);
    setOpen(false); run.begin(picked);
    onNotice({ head: `${label} 단계를 돌리는 중입니다(dev). 끝나면 알려 드립니다.`, text: "" });
    timer.current = window.setTimeout(() => {
      const at = Date.now(), next = { ...(readAll()[cid] || {}) };
      picked.forEach((k) => { next[k] = at; });
      try { localStorage.setItem(KEY, JSON.stringify({ ...readAll(), [cid]: next })); } catch { /* 저장 못 해도 알림은 띄움 */ }
      setRuns(next); run.end(); timer.current = null;
      onNotice({ head: `${label} 단계를 모두 마쳤습니다(dev).`, text: "" });
    }, FAKE_MS);
  };

  return (
    <>
      <Button variant="outline" size="sm" disabled={running} onClick={() => setOpen(true)} data-rerun-open="">{running ? <>돌리는 중<Dots /></> : "모델 돌리기"}</Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-[53.75rem] p-7 sm:max-w-[53.75rem]" data-rerun-panel="">
          {open ? <Panel runs={runs} edited={edited} failed={run.failed} onCancel={() => setOpen(false)} onGo={go} /> : null}
        </DialogContent>
      </Dialog>
    </>
  );
}

function Panel({ runs, edited, failed, onCancel, onGo }: { runs: Runs; edited: Runs; failed: Key[]; onCancel: () => void; onGo: (k: Key[]) => void }) {
  // 12-12 사용자 1: 고친 단계의 윗단계 막기는 뺌(목차마다 따로 돌릴 때 대비였는데 창 전체 단추 하나로 감)

  // 12-13 사용자 1: 지난번 실패한 단계가 있으면 열 때 미리 고름 — 본줄은 실패한 가장 앞 단계부터 끝까지, 갈래는 실패한 것만
  const f0 = MAIN.findIndex((k) => failed.includes(k));
  const [range, setRange] = React.useState<[number, number] | null>(() => (f0 >= 0 ? [f0, MAIN.length - 1] : null));  // 본줄 구간(번호)
  const [side, setSide] = React.useState<Partial<Record<Key, boolean>>>(() => Object.fromEntries(SIDE.filter((k) => failed.includes(k)).map((k) => [k, true])));
  const [focus, setFocus] = React.useState<Key>(failed[0] || MAIN[0]);

  const inRange = (k: Key) => !!range && MAIN.includes(k) && MAIN.indexOf(k) >= range[0] && MAIN.indexOf(k) <= range[1];
  const on = (k: Key) => (MAIN.includes(k) ? inRange(k) : !!side[k]);
  // 본줄 누름: 밖이면 구간을 늘리고, 끝이면 줄이고, 가운데면 그 앞에서 끊음
  const toggleMain = (i: number) => {
    if (!range) return setRange([i, i]);
    const [a, b] = range;
    if (i < a) return setRange([i, b]);
    if (i > b) return setRange([a, i]);
    if (a === b) return setRange(null);
    if (i === a) return setRange([a + 1, b]);
    return setRange([a, i - 1]);
  };
  const toggle = (k: Key) => { if (MAIN.includes(k)) toggleMain(MAIN.indexOf(k)); else setSide((s) => ({ ...s, [k]: !s[k] })); };

  const picked = [...MAIN, ...SIDE].filter(on);
  const stale = picked.length ? [...new Set(picked.flatMap(afterOf))].filter((k) => !on(k)) : [];
  const over = picked.filter((k) => edited[k]);

  const row = (k: Key, sub?: boolean) => {
    const sel = on(k), foc = focus === k;
    return (
      <div key={k} className={cn("flex items-center gap-3 border-b border-g300 px-4 py-2.5 last:border-b-0", sub && "pl-10",
        sel ? "bg-[#eef4ff]" : "bg-white", foc && "shadow-[inset_3px_0_0_var(--color-blue)]")} data-rerun-stage={k}>
        <Checkbox checked={sel} onCheckedChange={() => toggle(k)} aria-label={`${NAME[k]} 다시 돌리기`}
          className="data-[state=checked]:border-blue data-[state=checked]:bg-blue" />
        <button type="button" onClick={() => setFocus(k)} className={cn("flex flex-1 items-center gap-2 text-left text-[0.9375rem]", sel ? "font-semibold text-blue" : "text-g900")}>
          {NAME[k]}
          {edited[k] ? <span className="rounded border border-[#f0c36d] bg-[#fff8e6] px-1.5 text-[0.6875rem] font-semibold text-[#8a5a00]">수정됨</span> : null}
          {failed.includes(k) ? <span className="rounded border border-[#f3c4c4] bg-[#fdf0f0] px-1.5 text-[0.6875rem] font-semibold text-red-ink">지난번 실패</span> : null}
        </button>
        <span className="text-xs text-g700">{runs[k] ? `돌린 시각 · ${kst(runs[k]!)}` : ""}</span>
      </div>
    );
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle className="text-lg text-g900">모델 다시 돌리기</DialogTitle>
        <DialogDescription className="text-sm leading-[1.7] text-g800">다시 돌릴 단계를 고르세요. 법령 줄기는 이어진 구간으로 고르고, 업무 판정·과거 민원은 따로 고릅니다.{(window as any).DEPT_API ? null : <> 이 화면에서는 실제 모델이 돌지 않습니다.<Dev /></>}</DialogDescription>
      </DialogHeader>
      <div className="mt-2 grid grid-cols-[1fr_1fr] gap-5">
        <div className="space-y-3">
          <div className="overflow-hidden rounded-md border border-g300">
            {row("yoji")}
            <p className="border-b border-g300 bg-g50 px-4 py-1.5 pl-10 text-xs font-semibold text-g700">법령 → 초안</p>
            {MAIN.slice(1).map((k) => row(k, true))}
          </div>
          <div className="overflow-hidden rounded-md border border-g300">
            <p className="border-b border-g300 bg-g50 px-4 py-1.5 text-xs font-semibold text-g700">요지에서 따로</p>
            {SIDE.map((k) => row(k, true))}
          </div>
        </div>
        <Doc k={focus} edited={edited} runs={runs} />
      </div>
      {stale.length || over.length ? (
        <div className="space-y-1 text-sm text-g800" data-rerun-warn="">
          {over.length ? <p className="font-semibold text-red-ink">손으로 고친 {iga(over.map((k) => NAME[k]).join("·"))} 새 결과로 덮어써집니다.</p> : null}
          {stale.length ? <p>고르지 않은 {stale.map((k) => NAME[k]).join("·")} 단계는 바뀌기 전 결과를 바탕으로 한 채 남습니다.</p> : null}
        </div>
      ) : null}
      <DialogFooter>
        <Button variant="outline" onClick={onCancel}>취소</Button>
        <Button disabled={!picked.length} onClick={() => onGo(picked)} data-rerun-go="">{picked.length ? `${picked.length}개 단계 돌리기` : "단계를 고르세요"}</Button>
      </DialogFooter>
    </>
  );
}

// 오른쪽: 고른(누른) 단계 설명 — 틀만. '하는 일'은 나중에 STAGE_DOC에 채움
function Doc({ k, edited, runs }: { k: Key; edited: Runs; runs: Runs }) {
  const inp = inputOf(k), after = afterOf(k);
  return (
    <div className="space-y-4 rounded-md border border-g300 bg-g50 p-5" data-rerun-doc={k}>
      <p className="text-base font-semibold text-g900">{NAME[k]}</p>
      <dl className="space-y-3 text-sm leading-[1.6]">
        <div><dt className="text-xs font-semibold text-g700">하는 일</dt><dd className="text-g800">{STAGE_DOC[k] || "설명 준비 중입니다."}</dd></div>
        <div><dt className="text-xs font-semibold text-g700">받는 것</dt><dd className="text-g800">{inp ? `${NAME[inp]} 결과` : "민원 원문"}</dd></div>
        <div><dt className="text-xs font-semibold text-g700">다시 돌리면 영향받는 단계</dt><dd className="text-g800">{after.length ? after.map((x) => NAME[x]).join(" · ") : "없음"}</dd></div>
        <div><dt className="text-xs font-semibold text-g700">상태</dt><dd className="text-g800">
          {edited[k] ? `수정됨 · ${kst(edited[k]!)}` : "AI 결과 그대로"}{runs[k] ? ` / 돌린 시각 · ${kst(runs[k]!)}` : ""}
        </dd></div>
      </dl>
    </div>
  );
}


/** 띠 오른쪽 x: 이 민원을 보는 동안만 띠를 접음(제목 뒤 표지는 남음) */
function CloseX({ onClose, what, push = true }: { onClose?: () => void; what: string; push?: boolean }) {
  if (!onClose) return null;
  return (
    <button type="button" onClick={onClose} aria-label={`${what} 띠 닫기`} title="닫기" className={cn(push && "ml-auto", "flex size-6 shrink-0 items-center justify-center rounded text-g700 hover:bg-[#f6e3c6] hover:text-g900")}>
      <XIcon aria-hidden className="size-4" />
    </button>
  );
}

// ── 악성 의심 민원(12-17 사용자 1) ──
//  lawflow repeat.py가 제목+본문에 prompts/abuse_words.json 낱말(욕설·비하·협박 등)이 있으면 repeat 표 그 민원 행 abuse에 적음(모델 없음).
//  표시만 함(AI는 멈추지 않음). 데이터에 악성 라벨이 없어 맞는지 잰 적 없는 낱말 검사라 '의심'으로만 씀
type Abuse = { kind: string; word: string };
/** rp = r.lf.repeat(DB repeat 표 행), abuse가 비었으면 null */
export function AbuseLine({ rp, onClose }: { rp: { abuse?: Abuse[] } | null; onClose?: () => void }) {
  const xs = (rp && rp.abuse) || [];
  if (!xs.length) return null;
  const kinds = [...new Set(xs.map((x) => x.kind))];
  return (
    <div role="status" data-abuse-line="" className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-[#f3d9b1] bg-[#fff6ea] px-6 py-2 text-sm text-g900">
      <TriangleAlertIcon aria-hidden className="size-4 shrink-0 text-[#d9822b]" />
      <span className="font-semibold">악성 의심 민원</span>
      <span className="text-g800">
        {kinds.join("·")} 표현: {xs.map((x) => `‘${x.word}’`).join(", ")}
        <span className="text-g700"> · 낱말 목록으로 찾은 것이라 원문을 확인하세요</span>
      </span>
      <CloseX onClose={onClose} what="악성 의심 민원" />
    </div>
  );
}

// ── 반복 의심 민원(12-13 사용자 1) ──
//  새 민원 접수 때 lawflow(run.py --repeat-check)가 DB complaints 표의 접수가 앞선 민원과 글자 비교(3개 묶음 자카드 0.5)해 비슷한 것이 2건 이상이면 AI 단계 전에 멈춤.
//  반복·악성 민원은 고객소통처가 맡는다는 가정 → 제목 아래 줄에 경고와 비슷한 민원 바로가기, 고객소통처에게만 'AI 이어서 돌리기'(확인창 뒤 요지부터 일곱 단계)
type Hit = { cid: string; j: number };
/** rp = r.lf.repeat(DB repeat 표 행 {hits, held}), desk = 고객소통처인가, run = useRerun 결과. 반복 의심이 아니면 null */
export function RepeatLine({ cid, rp, desk, run, onNotice, onClose }: { cid: string; rp: { hits?: Hit[]; held?: boolean } | null; desk: boolean; run: ReturnType<typeof useRerun>; onNotice: (n: ExtNotice) => void; onClose?: () => void }) {
  const [ask, setAsk] = React.useState(false);
  const hits = run.held || (rp && rp.held ? rp.hits || [] : null);
  if (!hits) return null;
  const done = (run.steps || []).some((x: any) => x.stage === "yoji" && x.done);  // 요지를 돌렸으면(이어서 돌림) 경고만
  const can = desk && !done && !run.st && !!(window as any).DEPT_API;
  const go = () => {
    setAsk(false); run.begin(ORDER);
    /** POST /api/cases/{cid}/rerun 몸통 {stages: 여덟 단계 모두} — 서버는 반복 의심으로 멈춘 민원이면 고객소통처에게도 허용. 진행은 run 알림 */
    fetch(`/api/cases/${encodeURIComponent(cid)}/rerun`, { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ stages: ORDER }) })
      .then((r) => r.json().then((d) => ({ ok: r.ok, d })))
      .then(({ ok, d }) => {
        if (!ok || !d.run_id) { run.end(); onNotice({ head: `AI를 이어서 돌리지 못했습니다: ${d.error || "서버 오류"}`, text: "" }); return; }
        onNotice({ head: "AI를 요지부터 이어서 돌리는 중입니다. 단계를 마칠 때마다 결과가 바로 보입니다.", text: "" });
      })
      .catch(() => { run.end(); onNotice({ head: "AI를 이어서 돌리지 못했습니다: 서버에 연결하지 못했습니다.", text: "" }); });
  };
  return (
    <div role="status" data-repeat-line="" className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-[#f3d9b1] bg-[#fff6ea] px-6 py-2 text-sm text-g900">
      <TriangleAlertIcon aria-hidden className="size-4 shrink-0 text-[#d9822b]" />
      <span className="font-semibold">반복 의심 민원</span>
      <span className="text-g800">
        앞서 들어온 비슷한 민원 {hits.length}건:{" "}
        {hits.map((h, i) => (
          <React.Fragment key={h.cid}>{i ? ", " : ""}<a href={`#/review/${h.cid}`} className="font-medium text-blue underline-offset-4 hover:underline">{h.cid}</a><span className="text-xs text-g600"> ({Math.round(h.j * 100)}%)</span></React.Fragment>
        ))}
        {done ? null : <span className="text-g700"> · AI를 돌리지 않았습니다</span>}
      </span>
      {can ? <Button size="sm" variant="outline" className="ml-auto" onClick={() => setAsk(true)} data-repeat-resume="">AI 이어서 돌리기</Button> : null}
      <CloseX onClose={onClose} what="반복 의심 민원" push={!can} />
      <Dialog open={ask} onOpenChange={setAsk}>
        <DialogContent showCloseButton={false} className="max-w-[30rem]" data-repeat-ask="">
          <DialogHeader>
            <DialogTitle>AI를 이어서 돌릴까요?</DialogTitle>
            <DialogDescription>반복 의심으로 멈춘 민원입니다. 요지부터 업무 판정·과거 민원·참고 자료·법령·초안까지 차례로 돌립니다. 한 건에 몇 분 걸립니다.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAsk(false)}>취소</Button>
            <Button onClick={go} data-repeat-go="">이어서 돌리기</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
