// 12-09 사용자 1: 검토 화면 본문 = 똑같은 창 둘. 창마다 목차를 골라 보고, 다른 창이 보는 목차를 고르면 두 창이 서로 바뀐다.
// 한 창을 닫으면 남은 창이 넓어지고, 남은 창에서 다시 나눌 수 있다. 내용은 아직 비움(틀만).
import * as React from "react";
import { ChevronLeftIcon, ChevronRightIcon, Columns2Icon, XIcon } from "lucide-react";
import { TOC, type Toc, type LawGo, scrollToLaw } from "@/components/CaseViews";
import { cn } from "@/lib/utils";
import { Dev } from "@/dev/Dev";

export function usePanes(cid: string, init: Toc[] = ["원문", "요지"], toc: readonly Toc[] = TOC) {
  const [map, setMap] = React.useState<Record<string, Toc[]>>({});
  const panes = map[cid] || init;
  const set = (p: Toc[]) => setMap((m) => ({ ...m, [cid]: p }));
  const pick = (i: number, k: Toc) => {
    if (panes[i] === k) return;
    const j = panes.indexOf(k);
    if (j >= 0) { const p = [...panes]; p[j] = panes[i]; p[i] = k; set(p); }  // 다른 창이 보던 목차 → 서로 바꿈
    else set(panes.map((x, n) => (n === i ? k : x)));
  };
  const close = (i: number) => { if (panes.length > 1) set(panes.filter((_, n) => n !== i)); };
  const split = () => { if (panes.length === 1) set([panes[0], toc.find((k) => k !== panes[0])!]); };
  // k를 보이게: 이미 있으면 그대로, 창이 하나면 옆에 열고, 둘이면 keep(초안 등)이 아닌 창을 바꿈
  const show = (k: Toc, keep?: Toc) => {
    if (panes.includes(k)) return;
    if (panes.length === 1) set([panes[0], k]);
    else { const i = keep && panes[0] === keep ? 1 : keep && panes[1] === keep ? 0 : 1; set(panes.map((x, n) => (n === i ? k : x))); }
  };
  return { panes, pick, close, split, show };
}

// 좌우 여백: 원문은 창 폭 비례(7.5%, 16~120px), 나머지 목차는 고정 35px(12-09 사용자 1)
// 두 창 너비 비율(왼쪽 창 몫, 0~1). 12-09 사용자 1: 모든 민원 공통, 이 브라우저에 저장. 창마다 최소 MIN_W px
const RATIO_KEY = "dept:paneRatio", MIN_W = 320, GAP = 5;
const readRatio = () => { const v = Number(localStorage.getItem(RATIO_KEY)); return v > 0 && v < 1 ? v : 0.5; };

function useRatio(box: React.RefObject<HTMLDivElement | null>) {
  const [ratio, setRatioRaw] = React.useState(readRatio);
  const clamp = React.useCallback((r: number) => {
    const w = (box.current?.clientWidth || 0) - GAP * 3;  // 바깥 여백 둘 + 틈 하나
    if (w <= MIN_W * 2) return 0.5;
    return Math.min(1 - MIN_W / w, Math.max(MIN_W / w, r));
  }, [box]);
  const setRatio = React.useCallback((r: number) => { const c = clamp(r); setRatioRaw(c); try { localStorage.setItem(RATIO_KEY, String(c)); } catch { /* 저장 못 해도 화면은 움직임 */ } }, [clamp]);
  return { ratio, setRatio, clamp };
}

function Splitter({ box, ratio, setRatio }: { box: React.RefObject<HTMLDivElement | null>; ratio: number; setRatio: (r: number) => void }) {
  const [drag, setDrag] = React.useState(false);
  React.useEffect(() => {  // 끄는 동안 어디서나 좌우 커서, 글자 선택 막음
    if (!drag) return;
    const b = document.body.style, c = b.cursor, u = b.userSelect;
    b.cursor = "col-resize"; b.userSelect = "none";
    return () => { b.cursor = c; b.userSelect = u; };
  }, [drag]);
  const at = (x: number) => { const el = box.current; if (!el) return; const b = el.getBoundingClientRect(); setRatio((x - b.left - GAP - GAP / 2) / (b.width - GAP * 3)); };
  return (
    <div role="separator" aria-orientation="vertical" aria-label="창 너비 조절" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(ratio * 100)}
      tabIndex={0} title="끌어서 창 너비 조절 · 두 번 누르면 반반"
      onPointerDown={(e) => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); setDrag(true); }}
      onPointerMove={(e) => { if (drag) at(e.clientX); }}
      onPointerUp={(e) => { e.currentTarget.releasePointerCapture(e.pointerId); setDrag(false); }}
      onDoubleClick={() => setRatio(0.5)}
      onKeyDown={(e) => { if (e.key === "ArrowLeft" || e.key === "ArrowRight") { e.preventDefault(); setRatio(ratio + (e.key === "ArrowLeft" ? -0.02 : 0.02)); } else if (e.key === "Home" || e.key === "Enter") { e.preventDefault(); setRatio(0.5); } }}
      className="group relative cursor-col-resize touch-none outline-none">
      <span aria-hidden className={cn("absolute inset-y-2 left-[0.0625rem] w-[0.1875rem] rounded-full transition-colors",
        drag ? "bg-blue" : "bg-transparent group-hover:bg-[#9db7e8] group-focus-visible:bg-blue")} />
    </div>
  );
}

// 목차 줄: 한 줄, 스크롤 막대 없음. 넘칠 때만 양 끝에 ‹ › 단추(목차 위에 겹쳐 높이 그대로). 휠도 가로로, 고른 목차는 보이는 자리로
function TocStrip({ label, cur, children }: { label: string; cur: string; children: React.ReactNode }) {
  const ref = React.useRef<HTMLElement | null>(null);
  const [edge, setEdge] = React.useState({ l: false, r: false });
  const measure = React.useCallback(() => {
    const el = ref.current; if (!el) return;
    const l = el.scrollLeft > 1, r = el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
    setEdge((e) => (e.l === l && e.r === r ? e : { l, r }));
  }, []);
  React.useEffect(() => {
    const el = ref.current; if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (el.scrollWidth <= el.clientWidth || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      e.preventDefault(); el.scrollLeft += e.deltaY;
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    const ro = new ResizeObserver(measure); ro.observe(el); measure();
    return () => { el.removeEventListener("wheel", onWheel); ro.disconnect(); };
  }, [measure]);
  React.useEffect(() => { ref.current?.querySelector<HTMLElement>(`[data-toc="${cur}"]`)?.scrollIntoView({ block: "nearest", inline: "nearest" }); }, [cur]);
  const move = (d: number) => { const el = ref.current; if (el) el.scrollBy({ left: d * el.clientWidth * 0.6, behavior: "smooth" }); };
  const btn = "absolute inset-y-0 z-10 flex w-8 items-center justify-center text-g700 hover:text-g900";
  return (
    <div className="relative min-w-0 flex-1">
      <nav ref={ref} aria-label={label} onScroll={measure}
        className="flex flex-nowrap overflow-x-auto overflow-y-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {children}
      </nav>
      {edge.l ? <button type="button" tabIndex={-1} aria-label="목차 왼쪽으로" onClick={() => move(-1)} className={cn(btn, "left-0 bg-gradient-to-r from-[#f5f8ff] from-60% to-transparent")}><ChevronLeftIcon className="size-4" /></button> : null}
      {edge.r ? <button type="button" tabIndex={-1} aria-label="목차 오른쪽으로" onClick={() => move(1)} className={cn(btn, "right-0 bg-gradient-to-l from-[#f5f8ff] from-60% to-transparent")}><ChevronRightIcon className="size-4" /></button> : null}
    </div>
  );
}

// 12-11: 다른 화면에서도 씀(지난 민원 오른쪽) — toc: 쓸 목차, init: 처음 열 목차, noSplit: 창 하나만(나누기 단추 없음), bare: 창 틀(테두리·바깥 여백) 없이 바로. 안 주면 검토 화면 그대로
export function Panes({ cid, render, foot, top, cover, toc = TOC, init, noSplit, bare }: { cid: string; render?: (k: Toc) => React.ReactNode; foot?: (k: Toc) => React.ReactNode; top?: (k: Toc) => React.ReactNode; cover?: (k: Toc) => React.ReactNode; toc?: readonly Toc[]; init?: Toc[]; noSplit?: boolean; bare?: boolean }) {
  const { panes, pick, close, split, show } = usePanes(cid, init, toc);
  const box = React.useRef<HTMLDivElement | null>(null), box_ = box;
  const { ratio, setRatio, clamp } = useRatio(box);
  // 창 크기가 바뀌면 최소 너비를 지키도록 다시 맞춤
  const [, bump] = React.useState(0);
  React.useEffect(() => { const el = box.current; if (!el) return; const ro = new ResizeObserver(() => bump((n) => n + 1)); ro.observe(el); return () => ro.disconnect(); }, []);
  const r = panes.length > 1 ? clamp(ratio) : 1;
  const two = panes.length > 1;
  // 12-16 사용자 1: 초안 글의 법 이름(「법」 제N조)을 누르면(lf:law 이벤트, DraftSheet) 옆 창을 법령으로 바꾸고 그 조로 내려감
  const [goLaw, setGoLaw] = React.useState<LawGo | null>(null);
  React.useEffect(() => {
    if (!toc.includes("법령")) return;
    const on = (e: Event) => {
      const d = (e as CustomEvent<LawGo>).detail; if (!d || d.cid !== cid) return;
      show("법령", "초안");
      setGoLaw({ ...d });
    };
    window.addEventListener("lf:law", on);
    return () => window.removeEventListener("lf:law", on);
  });
  React.useEffect(() => {
    if (!goLaw || !panes.includes("법령")) return;
    const t = setTimeout(() => {  // 법령 창이 그려진 뒤
      const box = Array.from(box_.current?.querySelectorAll<HTMLElement>('[data-pane="법령"]') || [])[0];
      if (box) scrollToLaw(box, goLaw);
      setGoLaw(null);
    }, 60);
    return () => clearTimeout(t);
  }, [goLaw, panes]);
  return (
    <div ref={box} className={cn("grid min-h-0 flex-1", bare ? "bg-white" : "bg-g50 p-[0.3125rem]")}
      style={{ gridTemplateColumns: two ? `minmax(0, ${r}fr) ${GAP}px minmax(0, ${1 - r}fr)` : "minmax(0, 1fr)" }}>
      {panes.map((k, i) => (
        <React.Fragment key={i}>
        {i === 1 ? <Splitter box={box} ratio={r} setRatio={setRatio} /> : null}
        <section aria-label={`창 ${i + 1}: ${k}`} className={cn("@container flex min-h-0 flex-col overflow-hidden bg-white", !bare && "rounded-[0.625rem] border-[0.0938rem] border-[#c4d3f0]")}>
          <div className={cn("flex items-center gap-2 border-b px-4", bare ? "border-line bg-white" : "border-[#dbe5f8] bg-[#f5f8ff]")}>
            <TocStrip label={`창 ${i + 1} 목차`} cur={k}>
              {toc.map((t) => {
                const on = t === k, other = !on && panes.includes(t);
                return (
                  <button key={t} type="button" onClick={() => pick(i, t)} aria-current={on ? "page" : undefined} data-toc={t}
                    title={other ? "다른 창에 열려 있어요. 누르면 두 창이 서로 바뀌어요" : undefined}
                    className={cn("-mb-px shrink-0 border-b-2 px-2.5 py-2.5 text-sm whitespace-nowrap",
                      on ? "border-blue font-semibold text-g900" : "border-transparent text-g700 hover:text-g900",
                      other && "text-g500")}>
                    {t}{t === "담당자 답변" ? <Dev /> : null}{/* 12-16 사용자 1: 시연용 창은 이름에 dev */}
                  </button>
                );
              })}
            </TocStrip>
            {noSplit ? null : panes.length > 1
              ? <button type="button" onClick={() => close(i)} aria-label={`창 ${i + 1} 닫기`} title="이 창 닫기" className="shrink-0 rounded-md p-1.5 text-g700 hover:bg-g50 hover:text-g900"><XIcon className="size-4" /></button>
              : <button type="button" onClick={split} aria-label="창 나누기" title="창 나누기" className="shrink-0 rounded-md p-1.5 text-g700 hover:bg-g50 hover:text-g900"><Columns2Icon className="size-4" /></button>}
          </div>
          {/* relative: 안의 절대 위치 요소(sr-only 등)가 창 기준으로 자리 잡게 — 없으면 문서 기준이라 화면 전체 스크롤이 생김(12-11) */}
          {(() => { const cv = cover ? cover(k) : null; return (  // 12-13 사용자 1: 다시 돌리는 단계의 창은 덮개(cv)를 씌우고 안쪽은 누르거나 Tab으로 못 들어가게(inert). cover는 덮을 때만 요소, 아니면 null을 돌려줄 것(요소면 늘 inert → 스크롤도 막힘)
          <div className="relative flex min-h-0 flex-1 flex-col">
          <div className="flex min-h-0 flex-1 flex-col" inert={cv ? true : undefined}>
          {top ? top(k) : null}{/* 창 위 알림(앞 단계 고친 뒤 등) */}
          {k === "초안"  // 12-10 사용자 1: 초안은 글 상자(스크롤)와 빈칸·확인 패널을 나란한 상자로 — 스크롤·여백은 DraftSheet(bare)가 맡음
            ? <div className="relative flex min-h-0 flex-1 flex-col" data-pane={k}>{render ? render(k) : null}</div>
            : (() => {  // 12-11 사용자 1: 목차 아래 패널(foot)이 있으면 글 상자(스크롤) + 패널을 나란한 상자로 — 초안과 같은 꼴
                const sc = <div className={cn("relative min-h-0 flex-1 overflow-y-auto py-5", k === "원문" ? "px-[clamp(1rem,7.5cqw,7.5rem)]" : k === "업무 판정" ? "px-[3.5rem]" : "px-[2.1875rem]")} data-pane={k}>{render ? render(k) : null}</div>;  // 12-11 사용자 1: 업무 판정은 좌우 여백 넓게
                const f = foot ? foot(k) : null;
                return f ? <div className="relative flex min-h-0 flex-1 flex-col">{sc}{f}</div> : sc;
              })()}
          </div>
          {cv}
          </div>); })()}
        </section>
        </React.Fragment>
      ))}
    </div>
  );
}
