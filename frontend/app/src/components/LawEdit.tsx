// 법령 고치기 패널(12-11 사용자 1): 법령 창만 어둡게 덮고 창 크기에 맞춰 뜸(옆 창은 그대로 씀). 취소·저장은 패널 안.
// 배치: 위 왼쪽 뿌리(법) · 위 오른쪽 조(법률·시행령·시행규칙별 목차) · 아래 줄(고른 조의 원문 줄마다 체크).
// 채울 수 있는 것: AI가 고른 뿌리·조·줄 + 화면 자료(STAFF_ARTS)에 있는 같은 법의 다른 조·줄.
//  개발 서버(DEPT_API)면 뿌리를 누를 때 그 법·시행령·시행규칙의 현행판 조 전부(GET /api/law/{뿌리}/toc), 조를 누를 때 조문 글(GET /api/law/{법}/art/{조})을 법령 원문에서 불러옴. 새 법 더하기는 없음.
// 별표는 항이 없어 조 칸에서 통째로 켜고 끔 — 줄 칸엔 별표 글을 그대로 보임.
import * as React from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { By, lawArtNo, lawFull, lawK, lawName, lawOfRoot, lawRootsAll, lawTitle, type LawArtT, type LawRootT, type LawSel } from "@/components/CaseViews";
import { setStageData } from "@/lib/stageEdit";
import { cn } from "@/lib/utils";

const ORDER = (lk: string) => (lk.endsWith("시행규칙") ? 2 : lk.endsWith("시행령") ? 1 : 0);
const numOf = (no: string) => { const m = String(no).match(/^(\d+)(?:의(\d+))?/); return m ? +m[1] * 1000 + (+(m[2] || 0)) : 1e9; };
const aiSel = (roots: LawRootT[]): LawSel => ({
  roots: roots.map((g) => g.key),
  arts: roots.flatMap((g) => g.arts.map((a) => lawK.art(a))),
  lines: roots.flatMap((g) => g.arts.flatMap((a) => a.lines.map((l) => lawK.line(a, l.text)))),
});
const toggle = (xs: string[], k: string, on: boolean) => (on ? (xs.includes(k) ? xs : [...xs, k]) : xs.filter((x) => x !== k));

type Cand = { key: string; lawKey: string; no: string; label: string; ai?: LawArtT };
type TocLaw = { law: string; name: string; arts: { no: string; title: string }[] };
const API = !!(window as any).DEPT_API;
const getJson = (url: string) => fetch(url).then((x) => (x.ok ? x.json() : null)).catch(() => null);

export function LawEdit({ cid, r, onClose, setGuard }: { cid: string; r: any; onClose: () => void; setGuard?: (g: (() => void) | null) => void }) {
  const items: any[] = r.items || [];
  const [y, setY] = React.useState(1);
  const base = React.useMemo(() => lawRootsAll(r, y), [r, y]);
  const [draft, setDraft] = React.useState<Record<number, LawSel>>(() => ({ ...(r.lawSel || {}) }));
  const sel: LawSel = draft[y] || aiSel(base);
  const put = (f: (s: LawSel) => LawSel) => setDraft((d) => ({ ...d, [y]: f(d[y] || aiSel(base)) }));

  const [fr, setFr] = React.useState<string | null>(null);   // 고른(누른) 뿌리
  const [fa, setFa] = React.useState<string | null>(null);   // 고른(누른) 조
  const g = base.find((x) => x.key === fr) || base[0];
  React.useEffect(() => { setFr(null); setFa(null); }, [y]);
  // 개발 서버: 누른 뿌리의 조 목록·누른 조의 글을 법령 원문에서(한 번 받은 것은 이 창 안에서 다시 안 받음)
  const [toc, setToc] = React.useState<Record<string, TocLaw[] | false>>({});
  const [texts, setTexts] = React.useState<Record<string, string | false>>({});
  const gk = g?.key;
  React.useEffect(() => {
    if (!API || !gk || gk in toc) return;
    getJson(`/api/law/${encodeURIComponent(gk)}/toc`).then((d) => setToc((t) => ({ ...t, [gk]: d ? d.laws : false })));
  }, [gk, toc]);

  // 조 후보: AI가 고른 조 + 화면 자료에 있는 같은 법(법률·시행령·시행규칙)의 다른 조
  const cands: Cand[] = React.useMemo(() => {
    if (!g) return [];
    const out = new Map<string, Cand>();
    g.arts.forEach((a) => { const k = lawK.art(a), lk = k.split("|")[0]; out.set(k, { key: k, lawKey: lk, no: a.no, label: `${lawArtNo(a.no)} ${a.title || ""}`.trim(), ai: a }); });
    Object.keys((window as any).STAFF_ARTS || {}).forEach((k) => {
      const [lk, no] = k.split("|");
      if (out.has(k) || !lawOfRoot(lk, g.key)) return;
      out.set(k, { key: k, lawKey: lk, no, label: `${lawArtNo(no)} ${lawTitle(lawFull(lk, no))}`.trim() });
    });
    (toc[g.key] || []).forEach((L) => L.arts.forEach((a) => { const k = `${L.law}|${a.no}`; if (!out.has(k)) out.set(k, { key: k, lawKey: L.law, no: a.no, label: `${lawArtNo(a.no)} ${a.title}`.trim() }); }));
    return [...out.values()].sort((a, b) => ORDER(a.lawKey) - ORDER(b.lawKey) || numOf(a.no) - numOf(b.no) || a.no.localeCompare(b.no));
  }, [g, toc]);
  const cur = cands.find((c) => c.key === fa) || cands.find((c) => sel.arts.includes(c.key)) || cands[0];
  const ck = cur && !cur.ai?.full && !cur.ai?.annex && !lawFull(cur.lawKey, cur.no) ? cur.key : null;  // 화면 자료에 글이 없는 조만 받음
  React.useEffect(() => {
    if (!API || !ck || ck in texts) return;
    const [lk, no] = ck.split("|");
    getJson(`/api/law/${encodeURIComponent(lk)}/art/${encodeURIComponent(no)}`).then((d) => setTexts((t) => ({ ...t, [ck]: d ? d.text : false })));
  }, [ck, texts]);

  const rootOn = (k: string) => sel.roots.includes(k), artOn = (k: string) => sel.arts.includes(k);
  const save = () => { setStageData(cid, "법령", { sel: draft }); onClose(); };
  // 12-11 사용자 1: 저장 말고 닫으면(취소·어두운 곳·Esc) 고친 게 있을 때 확인 창 — 확인 = 고친 것 버리고 닫음
  const norm = (x: LawSel) => JSON.stringify([...x.roots].sort()) + JSON.stringify([...x.arts].sort()) + JSON.stringify([...x.lines].sort());
  const dirty = Object.keys(draft).some((k) => { const yy = +k, was = (r.lawSel || {})[yy] || aiSel(lawRootsAll(r, yy)); return norm(draft[yy]) !== norm(was); });
  const [ask, setAsk] = React.useState(false);
  const leave = () => (dirty ? setAsk(true) : onClose());
  React.useEffect(() => { setGuard?.(leave); return () => setGuard?.(null); });

  return (
    <div className="relative flex h-full w-full flex-col overflow-hidden rounded-lg bg-white shadow-xl" role="dialog" aria-modal="true" aria-label="법령 고치기"
      onClick={(e) => e.stopPropagation()} data-law-edit="">
      {ask ? (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/30 p-5" data-law-leave="">
          <div className="w-full max-w-[26.25rem] rounded-lg bg-white p-6 shadow-xl" role="alertdialog" aria-modal="true" aria-label="고친 내용 버리기">
            <p className="text-base font-semibold text-g900">나가면 고친 내용이 사라집니다</p>
            <p className="mt-2 text-sm leading-[1.7] text-g800">저장하지 않고 나가면 이 패널에서 고친 법령은 반영되지 않습니다. 나가시겠습니까?</p>
            <div className="mt-5 flex justify-end gap-2">
              <Button variant="outline" onClick={() => setAsk(false)}>계속 고치기</Button>
              <Button onClick={() => { setAsk(false); onClose(); }} data-law-leave-go="">확인</Button>
            </div>
          </div>
        </div>
      ) : null}
      {/* 머리: 제목 + 요지 고르기 */}
      <div className="shrink-0 space-y-2 border-b border-line px-5 pt-4 pb-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <p className="text-lg font-semibold text-g900">법령 고치기</p>
          <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="요지 고르기">
            {items.map((_, i) => (
              <button key={i} type="button" role="tab" aria-selected={y === i + 1} onClick={() => setY(i + 1)}
                className={cn("h-7 rounded-md border px-2.5 text-sm", y === i + 1 ? "border-blue bg-[#eef4ff] font-semibold text-blue" : "border-g300 text-g800 hover:bg-g50")}>요지 {i + 1}</button>
            ))}
          </div>
        </div>
        <p className="line-clamp-2 text-sm leading-[1.6] text-g800">{(items[y - 1] || {}).summary}</p>
      </div>

      {/* 몸: 위 두 칸(뿌리 · 조), 아래 한 칸(줄) — 창 크기 따라 늘고 줄음 */}
      <div className="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)_minmax(0,1.15fr)] gap-3 bg-g50 p-3">
        <div className="grid min-h-0 grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)] gap-3">
          <Col title="뿌리(법)" foot={<Button size="xs" variant="ghost" disabled title="법령 원문 자료를 붙이면 됩니다">+ 법령 더하기(준비 중)</Button>}>
            {base.length ? base.map((x) => (
              <Row key={x.key} on={rootOn(x.key)} focus={g?.key === x.key} onCheck={(v) => put((s) => ({ ...s, roots: toggle(s.roots, x.key, v) }))} onFocus={() => { setFr(x.key); setFa(null); }}>
                {x.root}<By v={x.by} />
              </Row>
            )) : <Empty>AI가 고른 법령 없음</Empty>}
          </Col>
          <Col title={g ? `조 · ${g.root}` : "조"}>
            {g ? cands.map((c, i) => (
              <React.Fragment key={c.key}>
                {i === 0 || cands[i - 1].lawKey !== c.lawKey ? <p className="sticky top-0 z-10 border-b border-line bg-white px-3 py-1.5 text-xs font-semibold text-g700">{lawName(g, c.lawKey)}</p> : null}
                <Row on={artOn(c.key)} focus={cur?.key === c.key} disabled={!rootOn(g.key)} onCheck={(v) => put((s) => ({ ...s, arts: toggle(s.arts, c.key, v) }))} onFocus={() => setFa(c.key)}>
                  {c.label}{c.ai ? <By v={c.ai.by} /> : null}
                </Row>
              </React.Fragment>
            )) : <Empty>뿌리를 고르세요</Empty>}
          </Col>
        </div>
        <Col title={cur && g ? `줄 · ${lawName(g, cur.lawKey)} ${lawArtNo(cur.no)}` : "줄"}>
          {cur && g ? <Lines c={cur} sel={sel} disabled={!rootOn(g.key) || !artOn(cur.key)} put={put} text={ck ? texts[ck] : undefined} wait={!!ck && API && !(ck in texts)} /> : <Empty>조를 고르세요</Empty>}
        </Col>
      </div>

      <div className="flex shrink-0 items-center justify-end gap-2 border-t border-line bg-[#f7f9fd] px-5 py-3">
        <p className="mr-auto text-xs text-g700">{API ? "조 목록과 조문은 법령 원문(현행판)에서 불러옵니다. 새 법 더하기는 준비 중입니다." : "새 법 검색·법 전체 목차는 법령 원문 자료를 붙일 때 됩니다. 지금은 이 민원 자료에 있는 법·조만 보입니다."}</p>
        <Button variant="outline" onClick={leave}>취소</Button>
        <Button onClick={save} data-law-save="">저장</Button>
      </div>
    </div>
  );
}

// 줄 칸: 조문 원문을 줄(항·호)마다 체크. AI가 고른 줄과 겹치는 원문 줄은 그 AI 줄과 함께 켜고 끔. 원문에 없는 AI 줄은 맨 위에 따로
// text = 법령 원문에서 받은 조문 글(개발 서버, 화면 자료에 없는 조만. false = 못 받음), wait = 받는 중
function Lines({ c, sel, disabled, put, text, wait }: { c: Cand; sel: LawSel; disabled: boolean; put: (f: (s: LawSel) => LawSel) => void; text?: string | false; wait?: boolean }) {
  const a = c.ai, artKey = { law: c.lawKey, no: c.no };
  if (a?.annex) return <div className="px-3 py-2"><p className="mb-2 text-xs text-g700">별표는 줄을 나누지 않고 조 칸에서 통째로 켜고 끕니다.</p><p className="text-sm leading-[1.75] whitespace-pre-wrap text-g800">{a.annex}</p></div>;
  const full = a?.full || lawFull(c.lawKey, c.no) || text || "";
  const parts = full.split("\n");  // 첫 줄 "제N조(제목) …": 항이 없는 조는 그 줄 하나가 본문
  const rows = !full ? [] : parts.length > 1 ? parts.slice(1).map((t) => t.trim()).filter(Boolean) : [full.replace(/^제\d+조(?:의\d+)?\([^)]*\)\s*/, "").trim()].filter(Boolean);
  const aiLines = a?.lines || [];
  const hit = (row: string) => aiLines.filter((l) => row.includes(l.text) || l.text.includes(row));
  const loose = aiLines.filter((l) => !rows.some((row) => row.includes(l.text) || l.text.includes(row)));
  const on = (row: string, ls: { text: string }[]) => sel.lines.includes(lawK.line(artKey, row)) || ls.some((l) => sel.lines.includes(lawK.line(artKey, l.text)));
  const set = (row: string, ls: { text: string }[], v: boolean) => put((s) => {
    let lines = s.lines.filter((k) => k !== lawK.line(artKey, row) && !ls.some((l) => k === lawK.line(artKey, l.text)));
    if (v) lines = [...lines, ...(ls.length ? ls.map((l) => lawK.line(artKey, l.text)) : [lawK.line(artKey, row)])];
    return { ...s, lines };
  });
  if (!rows.length && !loose.length) return <Empty>{wait ? "조문을 불러오는 중…" : "이 조의 원문이 화면 자료에 없습니다"}</Empty>;
  return (
    <>
      {loose.map((l) => <Row key={"ai:" + l.text} on={on(l.text, [l])} disabled={disabled} onCheck={(v) => set(l.text, [l], v)} wrap>{l.text}<By v={l.by} /></Row>)}
      {rows.map((row, i) => { const ls = hit(row); return <Row key={i} on={on(row, ls)} disabled={disabled} onCheck={(v) => set(row, ls, v)} wrap>{row}{ls.length ? <By v={ls[0].by} /> : null}</Row>; })}
    </>
  );
}

function Col({ title, children, foot }: { title: string; children: React.ReactNode; foot?: React.ReactNode }) {
  return (
    <section className="flex min-h-0 flex-col overflow-hidden rounded-md border border-line bg-white">
      <p className="shrink-0 truncate border-b border-line px-3 py-2 text-xs font-semibold text-g700">{title}</p>
      <div className="relative min-h-0 flex-1 overflow-y-auto">{children}</div>
      {foot ? <div className="shrink-0 border-t border-line px-2 py-1">{foot}</div> : null}
    </section>
  );
}

function Row({ on, focus, disabled, onCheck, onFocus, wrap, children }: { on: boolean; focus?: boolean; disabled?: boolean; onCheck: (v: boolean) => void; onFocus?: () => void; wrap?: boolean; children: React.ReactNode }) {
  return (
    <div className={cn("flex items-start gap-2.5 px-3 py-1.5", focus && "bg-[#eef4ff]", disabled && "opacity-50")}>
      <Checkbox checked={on} disabled={disabled} onCheckedChange={(v) => onCheck(!!v)} className="mt-[0.1875rem] data-[state=checked]:border-blue data-[state=checked]:bg-blue" />
      <button type="button" onClick={onFocus} disabled={!onFocus}
        className={cn("min-w-0 flex-1 text-left text-sm leading-[1.6]", wrap ? "whitespace-pre-wrap" : "truncate", on ? "text-g900" : "text-g600", onFocus && "hover:underline")}>{children}</button>
    </div>
  );
}

const Empty = ({ children }: { children: React.ReactNode }) => <p className="px-3 py-3 text-sm text-g400">{children}</p>;
