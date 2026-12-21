// 12-09 사용자 1: 검토 화면 두 창의 목차별 내용. 자료(data.js)만 단순하게 보인다(안내 문구 없음).
// 요지가 여럿이면 요지마다 아래로 나열하고, 각 요지 칸에 data-y를 달아 다른 창에서 그 자리로 갈 수 있게 한다.
/* eslint-disable @typescript-eslint/no-explicit-any */
import * as React from "react";
import { ChevronRightIcon, ExternalLinkIcon, ListTreeIcon } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";

export const TOC = ["원문", "요지", "업무 판정", "법령", "참고 자료", "과거 민원", "초안", "검토", "담당자 답변"] as const;  // 담당자 답변 = 시연용(dev/StaffAnswer, 12-16 사용자 1), 배포 때 뺌
export type Toc = (typeof TOC)[number];


// 원문: 제목(h2) · 정보 줄(접수 때 알 수 있는 것만: 접수일·처리기한·배정 부서·담당자·첨부) · 본문
export function OriginView({ r, meta }: { r: any; meta?: [string, string][] }) {
  const rows: [string, string][] = [["접수", r.received], ...(meta || []), ...((r.attachments || []).length ? [["첨부", r.attachments.join(", ")] as [string, string]] : [])];
  return (
    <article aria-label="민원 원문" className="space-y-3">
      <h2 className="pt-4 text-ptitle font-semibold leading-[1.4] text-g900">{r.title}</h2>
      <dl className="flex flex-wrap gap-x-5 gap-y-1 border-b border-line pb-4 text-sm">
        {rows.filter(([, v]) => v).map(([k, v]) => (
          <div key={k} className="flex gap-1.5"><dt className="text-g700">{k}</dt><dd className="text-g900 tabular-nums">{v}</dd></div>
        ))}
      </dl>
      <div className="pt-2 text-pbody leading-[1.8] break-keep whitespace-pre-wrap text-g800">{r.body}</div>
    </article>
  );
}

// 누가 만든 것인지(12-09 사용자 1: 지금은 화면에만, 기록은 나중에 데이터에서). 값이 없으면 AI
//  모양: 글자 오른쪽 위에 붙은 작은 표시(줄 간격은 그대로). AI는 회색 섞인 푸른빛, 담당자 등은 회색
export const By = ({ v }: { v?: string }) => (
  <span data-by={v || "AI"} className={cn("relative -top-[0.55em] ml-0.5 inline-block text-[0.6875rem] font-normal leading-none tracking-normal", v && v !== "AI" ? "text-g600" : "text-[#5d6f8e]")}>{v || "AI"}</span>
);

const posOf = (q: any): number => {
  const sp: any[] = q.spans || [];
  const t = sp.find((z) => z.f === "title"), bo = sp.find((z) => z.f === "body");
  return t ? -1e6 + (t.a || 0) : bo ? bo.a : 1e9;
};

// 요지: 번호 붙은 요지 목록, 요지마다 원문 인용을 하위 목록으로(역할 이름 + 인용 글). 각 요지에 data-y(다른 창에서 그 자리로)
// 인용 순서: 원문에 나오는 순서(제목 → 본문, 자리 못 찾은 것은 뒤). 담당자가 요지를 고쳐 저장했으면 그때 정한 순서(ord)
// 12-11 사용자 1: 읽기 화면과 고치기 화면이 같은 순서를 쓰게 한 곳에서
export function orderQuotes(quotes: any[]): any[] {
  const qs = quotes.filter((q: any) => q.text);
  if (qs.length && qs.every((q: any) => q.ord != null)) return qs.slice().sort((a: any, b: any) => a.ord - b.ord);
  return qs.map((q: any, j: number) => ({ q, j, at: posOf(q) })).sort((x: any, y: any) => x.at - y.at || x.j - y.j).map((x: any) => x.q);
}

export function YojiView({ r }: { r: any }) {
  const items: any[] = r.items || [];
  // 12-16 사용자 1: 요지 아래 인용을 요지마다 접기(처음엔 펼침)
  const [shut, setShut] = React.useState<Set<number>>(new Set());
  const flip = (i: number) => setShut((o) => { const n = new Set(o); if (n.has(i)) n.delete(i); else n.add(i); return n; });
  if (!items.length) return <p className="pt-4 text-base text-g700">요지 없음</p>;
  return (
    <ol className="space-y-7 pt-4">
      {items.map((it, i) => {
        const qs = orderQuotes(it.quotes || []);
        const open = !shut.has(i);
        return (
          <li key={i} data-y={i + 1} className="scroll-mt-4">
            <div className="flex items-baseline gap-3">
              {qs.length ? (
                <button type="button" aria-expanded={open} aria-label={`요지 ${i + 1} 인용 ${open ? "접기" : "펼치기"}`} title={open ? "인용 접기" : "인용 펼치기"} onClick={() => flip(i)}
                  className="relative h-fit shrink-0 rounded text-sm font-semibold text-g700 tabular-nums hover:text-g900 focus-visible:ring-2 focus-visible:outline-none">
                  <ChevronRightIcon aria-hidden className={cn("absolute top-[0.4rem] right-full mr-0.5 size-3.5 transition-transform", open && "rotate-90")} />요지 {i + 1}
                </button>
              ) : (
                <span className="shrink-0 text-sm font-semibold text-g700 tabular-nums">요지 {i + 1}</span>
              )}
              <p className="min-w-0 text-pbody font-semibold leading-[1.6] text-g900">{it.summary}<By v={it.by} /></p>
            </div>
            {qs.length && open ? (
              <ul className="mt-2.5 ml-[3.25rem] space-y-1.5 border-l-2 border-g200 pl-4">
                {qs.map((q: any, j: number) => (
                  <li key={j} className="flex gap-2.5 text-sm leading-[1.7]">
                    <span className="w-[4.5rem] shrink-0 text-g700">{q.role}</span>
                    <span className="min-w-0 text-g800">{q.text}</span>
                  </li>
                ))}
              </ul>
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}

// 업무 판정: 판정 줄(관련도·처리 — AI, 배정 부서 — 고객소통처) + 관련 업무 목록(업무 이름, 짚은 원문, 까닭)
export function WorkView({ r, dept }: { r: any; dept?: string }) {
  const W: any[] = r.work_items || [];
  const rows: [string, React.ReactNode][] = [
    ["관련도", <>{r.relevance || "판정 없음"}{r.relevance ? <By v={(r.judge_by || {}).relevance} /> : null}</>],
    ["처리", <>{r.group === "업무 외" ? "업무 외 안내" : "답변"}<By v={(r.judge_by || {}).group} /></>],
    ["배정 부서", dept || "아직 없음"],
  ];
  return (
    <div className="space-y-6 pt-4">
      <dl className="flex flex-wrap gap-x-6 gap-y-1.5 border-b border-line pb-4 text-base">
        {rows.map(([k, v]) => (
          <div key={k} className="flex items-baseline gap-2"><dt className="text-sm text-g700">{k}</dt><dd className="font-semibold text-g900">{v}</dd></div>
        ))}
      </dl>
      {W.length ? (
        <ol className="space-y-6">
          {W.map((w, i) => (
            <li key={i}>
              <p className="text-base font-semibold leading-[1.6] text-g900">{w.name}<By v={w.by} /></p>
              {w.quote || w.why ? (
                <div className="mt-2 space-y-2 border-l-2 border-g200 pl-4 text-sm leading-[1.7]">
                  {w.quote ? <p className="text-g800">{w.quote}</p> : null}
                  {/* 12-11 사용자 1: 까닭은 AI 근거 상자로 */}
                  {w.why ? (
                    <div className="rounded-md border border-[#d6e2fb] bg-[#f5f8ff] px-3 py-2" data-work-why="">
                      <p className="text-g800"><span className="mr-2 font-semibold text-g700">근거</span>{w.why}<By /></p>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </li>
          ))}
        </ol>
      ) : <p className="text-base text-g700">관련 업무 없음</p>}
    </div>
  );
}

// 법령: 요지마다 뿌리(법) → 조 → 고른 줄. 조문 전문은 접어 둠(12-09 사용자 1, lawflow 4~6단계 모양).
//  지금 자료(data.js mat)는 뿌리·판정이 없어서: 뿌리 = 법 이름(시행령·시행규칙을 한 법으로), 줄 = 항이 정해진 것만(그 항 글), 직접/근거 판정은 비움
const artNo = (no: string) => { if (String(no).startsWith("별표")) return String(no); const [a, b] = String(no).split("의"); return `제${a}조${b ? `의${b}` : ""}`; };
const fullOf = (law: string, no: string): string => ((window as any).STAFF_ARTS || {})[`${law.replace(/\s/g, "")}|${no}`] || "";
const SUB = /\s(시행령|시행규칙)$/;

type LawLine = { hang: string; text: string; label?: string; why?: string; by?: string; ref?: boolean; tag?: string; used?: boolean };  // used = 초안이 쓴 줄(drafts 쓴 줄→줄 id)
type LawArt = { law: string; no: string; title: string; lines: LawLine[]; full: string; kind?: string; ref?: boolean; by?: string; annex?: string };
type LawRoot = { key: string; root: string; arts: LawArt[]; by?: string };

function rootsOf(r: any, y: number): LawRoot[] {
  const arts: any[] = (((r.mat || {})[String(y)] || {}).arts || []).filter((a: any) => !a.out);
  const roots: LawRoot[] = [];
  arts.forEach((a) => {
    const root = String(a.law).replace(SUB, "");
    let g = roots.find((x) => x.root === root); if (!g) roots.push(g = { key: root, root, arts: [] });
    let t = g.arts.find((x) => x.law === a.law && String(x.no) === String(a.no));
    if (!t) g.arts.push(t = { law: a.law, no: String(a.no), title: a.title || "", lines: [], full: fullOf(a.law, String(a.no)) || (a.hang ? "" : a.clause || "") });
    if (a.hang && a.clause && !t.lines.some((l) => l.hang === String(a.hang))) t.lines.push({ hang: String(a.hang), text: a.clause });
  });
  return roots;
}

// 12-11 lawflow 표(r.lf: roots·arts·lines, 보이는 값 줄)에서: 뿌리 → 조(4~5단계 고른 조, 정의 조 포함) → 고른 줄(6단계, 직접/근거·까닭).
//  표 키는 띄어쓰기 없는 법 이름(art:<법>:<조>) → 보이는 이름은 줄 표의 law에서 찾고, 없으면 '<법> 시행령·시행규칙'으로 맞춰 봄, 그래도 없으면 키 그대로.
//  줄 표의 src ref = 고른 조가 가리키는 다른 조(참조)에서 온 줄. 조 표에 없는 조가 줄로만 들어오면 그 조에 '참조' 표시
const nos = (s: string) => String(s || "").replace(/\s/g, "");
const titleOf = (full: string) => (full.match(/^제[\d]+조(?:의\d+)?\(([^)]*)\)/) || [])[1] || "";
// 줄 tag 비교: '-'·'.'로 나눈 마디마다 — 숫자(N, N의M)는 수로, 목(가·나…)은 가나다로
const tagKey = (t?: string) => String(t || "").replace(/^[ab]/, "").split(/[-.]/).map((x) => { const m = x.match(/^(\d+)(?:의(\d+))?$/); return m ? [0, +m[1], +(m[2] || 0)] as const : [1, x, 0] as const; });
function tagCmp(p?: string, q?: string): number {
  if (!p || !q) return p ? -1 : q ? 1 : 0;
  const A = tagKey(p), B = tagKey(q);
  for (let i = 0; i < Math.min(A.length, B.length); i++) {
    const [ka, va, sa] = A[i], [kb, vb, sb] = B[i];
    if (ka !== kb) return ka - kb;
    const c = ka === 0 ? (va as number) - (vb as number) || sa - sb : String(va).localeCompare(String(vb), "ko");
    if (c) return c;
  }
  return A.length - B.length;
}
function lfRootsOf(r: any, y: number): LawRoot[] {
  const lf = r.lf || {};
  const name: Record<string, string> = {};
  (lf.lines || []).forEach((l: any) => { name[nos(l.law)] = l.law; });
  const disp = (k: string) => {
    if (name[k]) return name[k];
    const m = k.match(/^(.*?)(시행령|시행규칙)$/);
    return m && name[m[1]] ? `${name[m[1]]} ${m[2]}` : k;
  };
  const arts: any[] = (lf.arts || []).filter((a: any) => a.y === y);
  const rootOf: Record<string, string> = {};
  arts.forEach((a) => { rootOf[String(a.art).split(":")[1]] = String(a.root || "").replace(/^root:/, ""); });
  const roots: LawRoot[] = [];
  const group = (k: string, by?: string) => { let g = roots.find((x) => x.key === k); if (!g) roots.push(g = { key: k, root: disp(k), arts: [], by }); return g; };
  (lf.roots || []).filter((x: any) => x.y === y).forEach((x: any) => group(String(x.root || x.id).replace(/^root:/, ""), x.by));
  const seen = new Map<string, LawArt>();
  const put = (lawK: string, no: string, extra: Partial<LawArt>) => {
    const k = `${lawK}|${no}`;
    let t = seen.get(k);
    if (!t) {
      const full = no.startsWith("별표") ? "" : fullOf(lawK, no);
      t = { law: disp(lawK), no, title: titleOf(full), lines: [], full, ...extra };
      seen.set(k, t);
      group(rootOf[lawK] || lawK.replace(/(시행령|시행규칙)$/, "")).arts.push(t);
    }
    return t;
  };
  arts.forEach((a) => { const [, lawK, no] = String(a.art).split(":"); put(lawK, no, { kind: a.kind, by: a.by }); });
  // 12-16: 초안이 쓴 줄 id(drafts '쓴 줄' 번호 → '줄' 칸의 줄 id) — 별표는 이 줄만 펼쳐 보임
  const dr = (lf.drafts || []).find((d: any) => d.y === y) || {};
  const usedIds = new Set(((dr["쓴 줄"] || []) as string[]).map((t) => (dr["줄"] || {})[t]).filter(Boolean));
  (lf.lines || []).filter((l: any) => l.y === y).forEach((l: any) => {
    const ref = l.src === "ref", art = String(l.art);
    const ax = art.startsWith("별표") ? (lf.annexes || []).find((a: any) => a.law === l.law && a.annex === art) : null;
    const t = put(nos(l.law), art.startsWith("art:") ? art.split(":")[2] : art,
      ax ? { ref, by: "AI", annex: ax.text, title: (String(ax.text).split("\n")[0].match(/\]\s*(.+)$/) || [])[1] || "" } : { ref, by: "AI" });
    t.lines.push({ hang: l.id, text: l.line, label: l.label, why: l.why, by: l.by, ref, tag: l.tag, used: usedIds.has(l.id) });
  });
  // 12-16 사용자 1: 조 안 줄은 조문 순서로(표는 AI가 고른 순서로 쌓임) — tag(a1-2.3.가, b4-1) 차례, tag 없는 줄은 뒤에 그대로
  roots.forEach((g) => g.arts.forEach((a) => { a.lines = a.lines.map((l, i) => [l, i] as const).sort(([p, i], [q, j]) => tagCmp(p.tag, q.tag) || i - j).map(([l]) => l); }));
  return roots;
}

// AI 판단 상자(직접/근거 + 까닭)
function Judge({ l, small }: { l: LawLine; small?: boolean }) {
  if (!l.label && !l.why) return null;
  return (
    <p data-ai="" className={cn("mt-1 rounded-md border border-[#c4d3f0] bg-[#f5f8ff] leading-[1.6] text-g800", small ? "px-2 py-1 text-[0.75rem]" : "px-2.5 py-1.5 text-xs")}>
      {l.label ? <span className={cn("mr-1.5 font-semibold", l.label === "직접" ? "text-blue" : "text-g900")}>{l.label}</span> : null}
      {l.ref ? <span className="mr-1.5">참조 줄</span> : null}{l.why}<By v={l.by} />
    </p>
  );
}

// 12-11 별표: 법제처 원문은 │ 상자 문자로 그린 표라, 파이프라인이 고른 줄(tag bN = 빈 줄 뺀 N번째 줄)은 칸 글의 조각이다.
//  → 글을 표(행·칸)로 다시 짜서 고른 칸 항목을 칠하고, 그 아래에 항목 글 + 판단을 적는다. 표 밖 글(번호 문단)은 항목 글만.
type ALine = { n: number; s: string };
type ACell = { lines: ALine[]; span: number; id: number };
type ABlock = { kind: "p"; lines: ALine[] } | { kind: "t"; rows: ACell[][]; cols: number };
const MARK = /^(\d+\.|[가-힣]\.|\d+\)|[가-힣]\)|[①-⑳]|\(\d+\))\s?/;
// 새 항목 = 항목 표시로 시작하고 앞 줄이 문장 끝으로 끝남(원문이 '한/다.'처럼 끊겨 '다.'로 시작하는 이음 줄을 거름)
const isStart = (prev: string | undefined, s: string) => MARK.test(s) && (prev == null || /[.:)」]$/.test(prev) || /^[┌├└│]/.test(prev));  // 12-13: 앞 줄이 칸 안 작은 표 줄(끝이 ┘ 등)이어도 새 항목
// 12-16 사용자 1(C043 별표 5): 굵은 선·겹선·섞인 선 상자 표를 가는 선으로(lawflow lawdata.BOX_LIGHT와 같음). 글자 하나씩 바꾸므로 줄 번호 그대로
const BOX_LIGHT: [string, string][] = [["┏┍┎╔╒╓", "┌"], ["┓┑┒╗╕╖", "┐"], ["┗┕┖╚╘╙", "└"], ["┛┙┚╝╛╜", "┘"], ["┃║", "│"], ["━═", "─"],
  ["┣┝┞┟┠┡┢╠╞╟", "├"], ["┫┥┦┧┨┩┪╣╡╢", "┤"], ["┳┯┰┱┲┭┮╦╤╥", "┬"], ["┻┷┸┹┺┵┶╩╧╨", "┴"], ["╋┿╂╀╁╃╄╅╆╇╈╉╊┽┾╬╪╫", "┼"]];
const BOX_MAP = new Map(BOX_LIGHT.flatMap(([from, to]) => [...from].map((c) => [c, to] as [string, string])));
const boxLight = (t: string) => t.replace(/[\u2500-\u257F]/g, (c) => BOX_MAP.get(c) ?? c);
function parseAnnex(text: string): ABlock[] {
  text = boxLight(text);
  const out: ABlock[] = [];
  let n = 0, cid = 0, cur = 0, tb: Extract<ABlock, { kind: "t" }> | null = null, row: ACell[] | null = null;
  // 칸 수는 테두리 줄에서 셈(아래로 이어지는 칸 경계 = ┬·┼). 칸 안에 작은 표가 든 줄은 │가 더 많음 → 넘치는 것은 마지막 칸 글로
  const colsOf = (b: string) => (b.match(/[┬┼]/g) || []).length + 1;
  for (const raw of text.split("\n")) {
    if (!raw.trim()) continue;
    n++;
    const s = raw.trim();
    if (s.startsWith("┌")) { cur = colsOf(s); tb = { kind: "t", rows: [], cols: cur }; out.push(tb); row = null; continue; }
    if (tb && /^[├┝┠╞]/.test(s)) { cur = colsOf(s); tb.cols = Math.max(tb.cols, cur); row = null; continue; }
    if (tb && s.startsWith("└")) { tb = null; row = null; continue; }
    if (tb && s.startsWith("│")) {
      const all = s.replace(/^│/, "").replace(/│$/, "").split("│");
      const parts = all.length > cur ? [...all.slice(0, cur - 1), all.slice(cur - 1).join("│")] : all;
      if (!row || row.length !== parts.length) { row = parts.map(() => ({ lines: [], span: 1, id: ++cid })); tb.rows.push(row); }
      parts.forEach((p, i) => row![i].lines.push({ n, s: p.trim() }));
      tb.cols = Math.max(tb.cols, parts.length);
      continue;
    }
    tb = null; row = null;
    const last = out[out.length - 1];
    const para = last && last.kind === "p" ? last : (out.push({ kind: "p", lines: [] }), out[out.length - 1] as Extract<ABlock, { kind: "p" }>);
    para.lines.push({ n, s });
  }
  out.forEach((b) => { if (b.kind === "t") b.rows.forEach((r) => { r[r.length - 1].span = b.cols - r.length + 1; }); });
  return out;
}
// 고른 줄 n이 든 항목(가.·1. 등으로 시작하는 줄부터 다음 항목 앞까지). 한 줄에 칸이 여럿이면 항목 표시로 시작하는 칸, 없으면 가장 긴 칸
// 12-13 사용자 1: 표 칸 항목은 표지가 bN-c(c = 몇째 칸, lawdata._table_units) → col(0부터)을 주면 그 칸에서만 찾음
function itemOf(blocks: ABlock[], n: number, col?: number): { bi: number; cell: number; lines: ALine[] } | null {
  let cand: { bi: number; cell: number; ls: ALine[]; ci: number }[] = [];
  blocks.forEach((b, bi) => {
    const groups: [number, ALine[], number][] = b.kind === "p" ? [[-(bi + 1), b.lines, 0]] : b.rows.flatMap((r) => r.map((c, ci) => [c.id, c.lines, ci] as [number, ALine[], number]));
    groups.forEach(([cell, g, ci]) => { const ls = g.filter((l) => l.s); if (ls.some((l) => l.n === n)) cand.push({ bi, cell, ls, ci }); });
  });
  if (col != null && cand.some((x) => x.ci === col)) cand = cand.filter((x) => x.ci === col);
  if (!cand.length) return null;
  const at = (c: { ls: ALine[] }) => c.ls.find((l) => l.n === n)!.s;
  const c = cand.find((x) => isStart(x.ls[x.ls.findIndex((l) => l.n === n) - 1]?.s, at(x))) || cand.slice().sort((a, b) => at(b).length - at(a).length)[0];
  const i = c.ls.findIndex((l) => l.n === n);
  const st = (q: number) => isStart(c.ls[q - 1]?.s, c.ls[q].s);
  let j = i; while (j > 0 && !st(j)) j--;
  if (!st(j) && !MARK.test(c.ls[j].s)) j = i;  // 항목 표시가 없는 칸(구분 칸 등)은 그 줄부터
  let k = i + 1; while (k < c.ls.length && !st(k)) k++;
  return { bi: c.bi, cell: c.cell, lines: c.ls.slice(j, k) };
}

// 원문은 글자 수로 끊겨 단어 중간 끊김이 흔함 → 붙여 잇고, 앞 줄이 쉼표·마침표·닫는 괄호로 끝날 때만 띄움(단어 경계 일부는 붙어 보일 수 있음)
const gap = (prev: string) => (/[,.)」]$/.test(prev) ? " " : "");
// 칸 글을 항목(가.·1. … 로 시작하는 줄)마다 한 문단으로: 칸이 넓어지면 글도 같이 넓게 흐름. 칠하기는 칸 id + 줄 번호로
//  칸 안의 작은 표(┌│├└로 시작하는 줄이 이어짐)는 따로 표로 그림(칠하기 없음)
const BOX = /^[┌├└│]/;
// 12-17 사용자 1: 별표 전체 표의 칠한 글에 마우스(키보드 포커스)를 올리면 그 항목의 AI 근거(직접/근거 + 까닭)를 띄움.
//  마우스를 따라다님(줄 안에서), 색은 AI 판단 상자(Judge)와 같은 파란 테마
function Tip({ js, children }: { js: LawLine[]; children: React.ReactElement<any> }) {
  const [at, setAt] = React.useState<{ x: number; y: number } | null>(null);
  const move = (e: React.MouseEvent) => setAt({ x: e.clientX, y: e.clientY });
  const focus = (e: React.FocusEvent) => { const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); setAt({ x: r.left, y: r.bottom }); };
  const W = 384, left = at ? Math.max(8, Math.min(at.x + 14, window.innerWidth - W - 8)) : 0;
  const below = at ? at.y + 18 : 0, flip = at ? below + 120 > window.innerHeight : false;
  return (
    <>
      {React.cloneElement(children, { onMouseEnter: move, onMouseMove: move, onMouseLeave: () => setAt(null), onFocus: focus, onBlur: () => setAt(null) })}
      {at ? createPortal(
        <div role="tooltip" style={{ left, top: flip ? undefined : below, bottom: flip ? window.innerHeight - at.y + 10 : undefined, maxWidth: W }}
          className="pointer-events-none fixed z-50 space-y-1 break-normal rounded-md border border-[#c4d3f0] bg-[#f5f8ff] px-2.5 py-1.5 text-xs leading-[1.6] text-g800 shadow-md">
          {js.map((l, i) => (
            <p key={i}>{l.label ? <span className={cn("mr-1.5 font-semibold", l.label === "직접" ? "text-blue" : "text-g900")}>{l.label}</span> : null}{l.ref ? <span className="mr-1.5">참조 줄</span> : null}{l.why || "AI가 고른 줄"}</p>
          ))}
        </div>, document.body) : null}
    </>
  );
}
function CellText({ id, lines, hl, tips }: { id: number; lines: ALine[]; hl: Set<string>; tips?: Map<string, LawLine[]> }) {
  const ls = lines.filter((l) => l.s), paras: (ALine[] & { box?: boolean })[] = [];
  ls.forEach((l) => {
    const last = paras[paras.length - 1], box = BOX.test(l.s);
    if (box) { if (last && last.box) last.push(l); else paras.push(Object.assign([l], { box: true })); }
    else if (!last || last.box || isStart(last[last.length - 1].s, l.s)) paras.push([l]); else last.push(l);
  });
  return <>{paras.map((p) => p.box ? (
    <div key={p[0].n} className="my-1.5">
      {parseAnnex(p.map((l) => l.s).join("\n")).map((b, i) => b.kind === "t" ? <AnnexTable key={i} b={b} hl={new Set()} /> : null)}
    </div>
  ) : (
    <span key={p[0].n} className="block">
      {p.map((l, i) => {
        const k = `${id}:${l.n}`, js = tips?.get(k);
        const el = <span className={cn(hl.has(k) && "bg-[#dfe8fa] text-g900 box-decoration-clone", js && "cursor-help focus-visible:outline-2 focus-visible:outline-blue")} tabIndex={js ? 0 : undefined}>{l.s}</span>;
        return <React.Fragment key={l.n}>{i ? gap(p[i - 1].s) : ""}{js ? <Tip js={js}>{el}</Tip> : el}</React.Fragment>;
      })}
    </span>
  ))}</>;
}

function AnnexTable({ b, hl, tips }: { b: Extract<ABlock, { kind: "t" }>; hl: Set<string>; tips?: Map<string, LawLine[]> }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-xs leading-[1.6] text-g800">
        <tbody>
          {b.rows.map((r, ri) => (
            <tr key={ri}>
              {r.map((c, ci) => (
                <td key={ci} colSpan={c.span} className="border border-g300 px-2 py-1.5 align-top break-keep">
                  <CellText id={c.id} lines={c.lines} hl={hl} tips={tips} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function AnnexBody({ a }: { a: LawArt }) {
  const blocks = React.useMemo(() => parseAnnex(a.annex || ""), [a.annex]);
  // 고른 줄 → 항목으로 묶음(같은 항목을 가리킨 줄이 여럿이면 판단만 여럿)
  const items: { key: string; bi: number; cell: number; lines: ALine[]; js: LawLine[] }[] = [];
  a.lines.forEach((l) => {
    const m = /^b(\d+)(?:-(\d+))?$/.exec(String(l.tag || ""));  // bN(표 밖 글) · bN-c(표 c째 칸)
    const n = m ? Number(m[1]) : 0, col = m && m[2] ? Number(m[2]) - 1 : undefined;
    const it = n ? itemOf(blocks, n, col) : null;
    if (!it) { items.push({ key: "x" + items.length, bi: -1, cell: 0, lines: [{ n: 0, s: l.text.replace(/│/g, " ").replace(/\s+/g, " ").trim() }], js: [l] }); return; }
    const key = `${it.cell}:${it.lines[0].n}`, g = items.find((x) => x.key === key);
    if (g) g.js.push(l); else items.push({ key, bi: it.bi, cell: it.cell, lines: it.lines, js: [l] });
  });
  const hl = new Set(items.flatMap((x) => x.lines.map((l) => `${x.cell}:${l.n}`)));
  const tips = new Map(items.flatMap((x) => x.lines.map((l) => [`${x.cell}:${l.n}`, x.js] as [string, LawLine[]])));
  // 12-16 사용자 1: AI가 고른 항목은 초안이 썼든 안 썼든 다 펼침(초안이 쓴 항목을 앞에). 별표 전체 표만 접어 둠.
  //  초안이 별표를 근거로 썼으면 담당자 관행대로 답변서에 별표를 붙임으로 넣도록 권고(담당자 답 C027·C088 '별표14 … (별첨)')
  const used = items.filter((x) => x.js.some((l) => l.used)), rest = items.filter((x) => !x.js.some((l) => l.used));
  const box = (xs: typeof items) => (
    <div className="space-y-3 rounded-md border border-line bg-g50 px-3 py-2.5">
      {xs.map((x) => (
        <div key={x.key} className="space-y-0.5">
          {/* 12-13: 항목 안에 작은 표(┌│├└ 줄)가 있으면 날글로 잇지 않고 표로 그림(CellText가 칸 글·작은 표를 나눠 그림) */}
          <div className="text-xs leading-[1.7] text-g700"><CellText id={-1} lines={x.lines} hl={new Set()} /></div>
          {x.js.map((l) => <Judge key={l.hang} l={l} small />)}
        </div>
      ))}
    </div>
  );
  const fold = (label: string, body: React.ReactNode) => (
    <details className="group">
      <summary className="flex cursor-pointer list-none items-center gap-1 text-xs text-g700 hover:text-g900 [&::-webkit-details-marker]:hidden">
        <ChevronRightIcon aria-hidden className="size-3.5 transition-transform group-open:rotate-90" />{label}
      </summary>
      <div className="mt-1.5 space-y-2">{body}</div>
    </details>
  );
  return (
    <div className="space-y-3">
      {used.length ? (
        <>
          <p className="text-xs text-g800">초안이 이 별표를 근거로 썼습니다. 답변서에 별표를 붙임으로 첨부하세요.</p>
          {box(used)}
        </>
      ) : null}
      {rest.length ? (
        <>
          {used.length ? <p className="text-xs text-g700">AI가 고른 다른 항목</p> : null}
          {box(rest)}
        </>
      ) : null}
      {fold("별표 전체", blocks.map((b, bi) => b.kind === "t" ? <AnnexTable key={bi} b={b} hl={hl} tips={tips} /> : (
        <div key={bi} className="text-xs leading-[1.7] text-g700"><CellText id={-(bi + 1)} lines={b.lines} hl={hl} tips={tips} /></div>
      )))}
    </div>
  );
}

// 12-11 사용자 1: '조문 전체' 대신 국가법령정보센터로. 주소 꼴은 12-11에 열어 확인:
//  법령 /법령/<띄어쓰기 없는 이름>/제N조 → 그 법령 본문, 고시 등 /행정규칙/<이름>/제N조 → 그 행정규칙,
//  별표 /법령별표서식/(<이름>,N) → 그 법령의 별표 목록(그 별표로 바로 가지는 않음). 사이트는 현행판이라 파이프라인 판과 다를 수 있음
const LAW_SITE = "https://www.law.go.kr";
const isRule = (law: string) => !/(법|법률|령|규칙)$/.test(nos(law));
const lawUrl = (a: LawArt) => String(a.no).startsWith("별표")
  ? `${LAW_SITE}/법령별표서식/(${nos(a.law)},${String(a.no).replace(/^별표\s*/, "")})`
  : `${LAW_SITE}/${isRule(a.law) ? "행정규칙" : "법령"}/${nos(a.law)}/${artNo(a.no)}`;
const LawLink = ({ a }: { a: LawArt }) => (
  <a href={lawUrl(a)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-g700 hover:text-g900 hover:underline">
    <ExternalLinkIcon aria-hidden className="size-3.5" />{String(a.no).startsWith("별표") ? "법령 사이트 별표 목록" : "법령 사이트에서 보기"}<span className="sr-only">(새 창)</span>
  </a>
);

const artHead = (a: LawArt, root: string) => {
  const sub = (a.law.match(SUB) || [])[1];
  return <>{sub ? <span className="mr-1 text-g700">{sub}</span> : a.law !== root ? <span className="mr-1 text-g700">{a.law}</span> : null}{artNo(a.no)}{a.title ? `(${a.title})` : ""}</>;
};

// 12-11 사용자 1: 법령 고치기(가상) — 요지마다 켜 둔 뿌리·조·줄 목록(r.lawSel[y]). 없으면 AI가 고른 그대로.
//  열쇠: 뿌리 = 뿌리 key · 조 = '법열쇠|조번호'(법열쇠 = 법 이름 빈칸 뺀 것) · 줄 = '법열쇠|조번호|줄 글'
//  켜 둔 조·줄 가운데 AI가 고르지 않은 것은 화면 자료(STAFF_ARTS)의 조문 원문으로 만들어 '담당자' 표시
export type LawRootT = LawRoot;
export type LawArtT = LawArt;
export type LawSel = { roots: string[]; arts: string[]; lines: string[] };
export const lawK = { art: (a: { law: string; no: string }) => `${nos(a.law)}|${a.no}`, line: (a: { law: string; no: string }, text: string) => `${nos(a.law)}|${a.no}|${text}` };
export const lawFull = (lawKey: string, no: string) => fullOf(lawKey, no);
export const lawTitle = titleOf;
export const lawArtNo = artNo;
// 뿌리 열쇠에 딸린 법 열쇠인가(법률·시행령·시행규칙)
export const lawOfRoot = (lawKey: string, rootKey: string) => lawKey === rootKey || lawKey.replace(/(시행령|시행규칙)$/, "") === rootKey;
export const lawName = (g: LawRoot, lawKey: string) => (lawKey === g.key ? g.root : `${g.root} ${lawKey.slice(g.key.length)}`);
// 고르기 전 그대로(AI가 고른 것 전부)
export const lawRootsAll = (r: any, y: number): LawRoot[] => (r.lf ? lfRootsOf(r, y) : rootsOf(r, y));
// 화면에 보일 것
export function lawRoots(r: any, y: number): LawRoot[] {
  const base = lawRootsAll(r, y), sel: LawSel | undefined = (r.lawSel || {})[y];
  if (!sel) return base;
  const R = new Set(sel.roots), A = new Set(sel.arts), L = new Set(sel.lines);
  const addLines = (a: LawArt, have: LawLine[]) => sel.lines.filter((k) => k.startsWith(lawK.art(a) + "|")).map((k) => k.slice(lawK.art(a).length + 1))
    .filter((t) => !have.some((l) => l.text === t)).map((t) => ({ hang: "u:" + t, text: t, by: "담당자" }));
  return base.filter((g) => R.has(g.key)).map((g) => {
    const arts = g.arts.filter((a) => A.has(lawK.art(a))).map((a) => {
      const keep = a.lines.filter((l) => L.has(lawK.line(a, l.text)));
      return { ...a, lines: [...keep, ...addLines(a, a.lines)] };
    });
    sel.arts.filter((k) => !g.arts.some((a) => lawK.art(a) === k)).forEach((k) => {
      const [lk, no] = k.split("|");
      if (!lawOfRoot(lk, g.key)) return;
      const full = fullOf(lk, no), a: LawArt = { law: lawName(g, lk), no, title: titleOf(full), lines: [], full, by: "담당자" };
      a.lines = addLines(a, []);
      arts.push(a);
    });
    return { ...g, arts };
  });
}

// 법령 목차(법령 창 아래 단추 줄 왼쪽, Review가 StageFoot left로 넣음): 요지 → 법령 → 조. 누르면 그 자리까지 닫힌 칸을 열고 그리로 스크롤
//  찾는 곳 = 이 단추 줄 바로 위 글 상자(data-pane) — 같은 법령 창이 두 창에 떠도 제 창 안에서만 찾음
type TocY = { y: number; n: number; summary: string; roots: { g: LawRoot; shown: LawArt[] }[] };
// 줄을 고른 조만 펼쳐 보임(고른 줄 없는 조는 안 보임, 12-11 사용자 1) — 목차도 같은 것만
const lawToc = (r: any): TocY[] => (r.items || []).map((it: any, i: number) => ({ y: it.y ?? i + 1, n: i + 1, summary: it.summary, roots: lawRoots(r, it.y ?? i + 1).map((g) => ({ g, shown: r.lf ? g.arts.filter((a) => a.lines.length) : g.arts })) }));
export function LawToc({ r }: { r: any }) {
  const [open, setOpen] = React.useState(false);
  const btn = React.useRef<HTMLButtonElement>(null);
  const toc = lawToc(r);
  const go = (key: string) => {
    const box = btn.current?.closest("[data-stage-foot]")?.parentElement?.querySelector<HTMLElement>("[data-pane]");
    const el = box && box.querySelector<HTMLElement>(`[data-toc="${key}"]`); if (!box || !el) return;
    for (let n: HTMLElement | null = el; n && n !== box; n = n.parentElement) if (n instanceof HTMLDetailsElement) n.open = true;
    setOpen(false); requestAnimationFrame(() => el.scrollIntoView({ block: "start", behavior: "smooth" }));
  };
  const Item = ({ k, cls, children }: { k: string; cls: string; children: React.ReactNode }) => (
    <li><button type="button" onClick={() => go(k)} className={cn("block w-full truncate rounded px-2 py-1 text-left hover:bg-[#e9ecf0] hover:text-g900", cls)}>{children}</button></li>
  );
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button ref={btn} type="button" data-law-toc="" disabled={!toc.length} className="-ml-3 inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md border border-line bg-white px-2.5 text-[0.8125rem] text-g800 hover:bg-[#e9ecf0] hover:text-g900 disabled:opacity-50 data-[state=open]:bg-[#e9ecf0]">
          <ListTreeIcon aria-hidden className="size-4 text-g700" />목차
        </button>
      </PopoverTrigger>
      <PopoverContent side="top" align="start" className="max-h-[60vh] w-[22.5rem] overflow-y-auto p-2" aria-label="법령·조 목차">
        <ul className="space-y-1.5">
          {toc.map((t) => (
            <li key={t.y}>
              <ul>
                <Item k={`y${t.y}`} cls="text-[0.8125rem] font-semibold text-g900"><span className="mr-1.5 text-g700 tabular-nums">요지 {t.n}</span>{t.summary}</Item>
                {t.roots.map(({ g, shown }, gi) => (
                  <li key={g.key}>
                    <ul>
                      <Item k={`y${t.y}-${gi}`} cls="pl-5 text-[0.8125rem] text-g900">{g.root}</Item>
                      {shown.map((a, ai) => <Item key={a.law + a.no} k={`y${t.y}-${gi}-${ai}`} cls="pl-9 text-xs text-g800">{artHead(a, g.root)}</Item>)}
                    </ul>
                  </li>
                ))}
                {!t.roots.length ? <li className="pl-5 text-xs text-g700">고른 조문 없음</li> : null}
              </ul>
            </li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  );
}

// 12-16 사용자 1: 초안 글의 법 이름을 누르면 옆 법령 창에서 그 조로(DraftSheet → lf:law 이벤트 → Panes → 여기)
//  law = 법 이름 열쇠(lawKey), no = '17'·'17의2'·'별표5'·''(법 이름만). 요지(y) 안에서 먼저 찾고, 없으면 창 전체, 그래도 없으면 그 법(뿌리), 마지막은 요지
export type LawGo = { cid: string; y: number; law: string; no: string };
export const lawKey = (s: string) => String(s || "").replace(/[\s·ㆍ・]/g, "");
export function scrollToLaw(box: HTMLElement, d: LawGo) {
  const yo = box.querySelector<HTMLElement>(`[data-y="${d.y}"]`);
  const arts = (el: ParentNode | null) => Array.from(el?.querySelectorAll<HTMLElement>("[data-art-law]") || []);
  const hit = (el: HTMLElement) => el.dataset.artLaw === d.law && (!d.no || el.dataset.artNo === d.no);
  const root = (el: ParentNode | null) => Array.from(el?.querySelectorAll<HTMLElement>("[data-root]") || []).find((x) => x.dataset.root === d.law.replace(/(시행령|시행규칙)$/, ""));
  const el = arts(yo).find(hit) || arts(box).find(hit) || root(yo) || root(box) || yo;
  if (!el) return;
  for (let n: HTMLElement | null = el; n && n !== box; n = n.parentElement) if (n instanceof HTMLDetailsElement) n.open = true;
  if (el instanceof HTMLDetailsElement) el.open = true;
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  requestAnimationFrame(() => el.scrollIntoView({ block: "start", behavior: reduce ? "auto" : "smooth" }));
  el.classList.add("bg-[#fff4cc]", "transition-colors", "duration-500", "rounded-md");
  setTimeout(() => el.classList.remove("bg-[#fff4cc]"), 1600);
}

export function LawView({ r }: { r: any }) {
  const items: any[] = r.items || [];
  if (!items.length) return <p className="pt-4 text-base text-g700">요지 없음</p>;
  const toc = lawToc(r);
  return (
    <ol className="space-y-9 pt-4">
      {items.map((it, i) => {
        const roots = toc[i].roots.map((x) => x.g);
        return (
          <li key={i} data-y={toc[i].y} data-toc={`y${toc[i].y}`} className="scroll-mt-10">
            {/* 12-11 사용자 1: 요지마다도 열고 닫기(처음엔 열림) — 법률·조와 같은 화살표 */}
            <details open className="group/yoji">
            {/* 12-16 사용자 1: 요지 창과 같은 모양 — 화살표는 '요지 n' 바로 앞(왼쪽 여백), '요지 n'을 눌러야만 접힘(요지 글 누름은 막음) */}
            <summary className="flex cursor-default list-none items-baseline gap-3 [&::-webkit-details-marker]:hidden">
              <span title="펼치기·접기" className="relative shrink-0 cursor-pointer text-sm font-semibold text-g700 tabular-nums hover:text-g900">
                <ChevronRightIcon aria-hidden className="absolute top-[0.4rem] right-full mr-0.5 size-3.5 transition-transform group-open/yoji:rotate-90" />요지 {i + 1}
              </span>
              <span onClick={(e) => e.preventDefault()} className="min-w-0 cursor-text text-pbody font-semibold leading-[1.6] text-g900">{it.summary}</span>
            </summary>
            {roots.length ? (
              <div className="mt-3 ml-[3.25rem] space-y-5">
                {roots.map((g, gi) => {
                  const shown = toc[i].roots[gi].shown;
                  return (
                  // 12-11 사용자 1: 법률·조문마다 열고 닫기(처음엔 열림)
                  <details key={g.key} open className="group/law scroll-mt-10" data-toc={`y${toc[i].y}-${gi}`} data-root={lawKey(g.key)}>
                    <summary className="flex cursor-pointer list-none items-center gap-1 [&::-webkit-details-marker]:hidden">
                      <ChevronRightIcon aria-hidden className="size-4 shrink-0 text-g700 transition-transform group-open/law:rotate-90" />
                      <h4 className="text-base font-semibold text-g900 hover:underline">{g.root}<By v={g.by} /></h4>
                    </summary>
                    <div className="mt-2.5 space-y-2.5">
                    <ul className="ml-2 space-y-5 border-l border-g300 pl-4">
                      {shown.map((a, ai) => {
                        return (
                          <li key={a.law + a.no} data-toc={`y${toc[i].y}-${gi}-${ai}`} data-art-law={lawKey(a.law)} data-art-no={lawKey(a.no)} className="scroll-mt-10">
                            <details open className="group/art">
                            <summary className="flex cursor-pointer list-none items-center gap-1 [&::-webkit-details-marker]:hidden">
                              <ChevronRightIcon aria-hidden className="size-3.5 shrink-0 text-g700 transition-transform group-open/art:rotate-90" />
                              <p className="text-sm font-semibold text-g900 hover:underline">{artHead(a, g.root)}{a.kind === "정의" ? <span className="ml-1.5 text-xs font-normal text-g700">정의</span> : null}{a.ref ? <span className="ml-1.5 text-xs font-normal text-g700">참조</span> : null}<By v={a.by} /></p>
                            </summary>
                            {/* 조 안 내용: 세로선은 화살표(14px) 가운데 아래, 글은 조 제목 글자(화살표 14 + 사이 4 = 18px)와 같은 데서 시작 */}
                            <div className="mt-3 ml-[0.4375rem] space-y-3 border-l border-g300 pl-4">
                            {a.annex ? <AnnexBody a={a} /> : a.lines.map((l) => (
                              <div key={l.hang} className="space-y-0.5">
                                <p className="text-sm leading-[1.75] whitespace-pre-wrap text-g800">{l.text}</p>
                                <Judge l={l} />
                              </div>
                            ))}
                            <LawLink a={a} />
                            </div>
                            </details>
                          </li>
                        );
                      })}
                    </ul>
                    {/* 12-11 사용자 1: 고른 줄 없는 조(조 단계에선 뽑았지만 답에 쓸 줄은 없음)는 이름을 늘어놓지 않음 — 줄 있는 조가 하나도 없으면 '고른 조 없음' */}
                    {!shown.length ? <p className="pl-[1.5625rem] text-sm text-g700">고른 조 없음</p> : null}
                    </div>
                  </details>
                  );
                })}
              </div>
            ) : <p className="mt-2 ml-[3.25rem] text-sm text-g700">고른 조문 없음</p>}
            </details>
          </li>
        );
      })}
    </ol>
  );
}

// 요지마다 묶어 나열하는 틀(법령·참고 자료·과거 민원 공통 모양): 요지 n + 요지 글, 그 아래 들여 쓴 목록
function ByYoji({ r, empty, children }: { r: any; empty: string; children: (y: number) => React.ReactNode | null }) {
  const items: any[] = r.items || [];
  if (!items.length) return <p className="pt-4 text-base text-g700">요지 없음</p>;
  return (
    <ol className="space-y-9 pt-4">
      {items.map((it, i) => {
        const y = it.y ?? i + 1, body = children(y);  // y = 요지 번호(키), 보이는 번호는 차례(i + 1)
        return (
          <li key={i} data-y={y} className="scroll-mt-4">
            {/* 12-16 사용자 1: 요지마다 열고 닫기(처음엔 열림), 요지 창과 같은 화살표 */}
            <details open className="group/yoji">
            <summary className="flex cursor-default list-none items-baseline gap-3 [&::-webkit-details-marker]:hidden">
              <span title="펼치기·접기" className="relative shrink-0 cursor-pointer text-sm font-semibold text-g700 tabular-nums hover:text-g900">
                <ChevronRightIcon aria-hidden className="absolute top-[0.4rem] right-full mr-0.5 size-3.5 transition-transform group-open/yoji:rotate-90" />요지 {i + 1}
              </span>
              <span onClick={(e) => e.preventDefault()} className="min-w-0 cursor-text text-pbody font-semibold leading-[1.6] text-g900">{it.summary}</span>
            </summary>
            <div className="mt-2 ml-[3.25rem]">{body || <p className="text-sm text-g700">{empty}</p>}</div>
            </details>
          </li>
        );
      })}
    </ol>
  );
}

// 펼침 줄: 머리(한 줄) · 오른쪽 작은 값 → 펼치면 본문
function Fold({ head, sub, children }: { head: React.ReactNode; sub?: React.ReactNode; children: React.ReactNode }) {
  return (
    <details className="group border-b border-line last:border-b-0">
      <summary className="flex cursor-pointer list-none items-baseline gap-2 py-2.5 text-sm leading-[1.6] text-g900 hover:bg-g50 [&::-webkit-details-marker]:hidden">
        <ChevronRightIcon aria-hidden className="size-3.5 shrink-0 translate-y-0.5 text-g700 transition-transform group-open:rotate-90" />
        <span className="min-w-0 flex-1">{head}</span>
        {sub ? <span className="shrink-0 text-xs text-g700 tabular-nums">{sub}</span> : null}
      </summary>
      <div className="pb-4 pl-[1.375rem] text-sm leading-[1.75] break-keep whitespace-pre-wrap text-g800">{children}</div>
    </details>
  );
}

// 과거 민원: 요지마다 찾은 과거 민원(최근 날짜 먼저). 줄 = 그 민원 제목 + 아래에 검색에 걸린 그 민원의 요지 + 고른 까닭(AI)(12-11 사용자 1)
//  줄을 누르면 같은 창 안에서 그 과거 민원(제목·접수/답변 날짜·원문·그때 답변)으로 바뀌고, '← 목록'으로 보던 자리에 돌아옴
export function PastView({ r }: { r: any }) {
  const [sel, setSel] = React.useState<any>(null);
  const box = React.useRef<HTMLDivElement>(null), at = React.useRef(0);
  const pane = () => box.current?.closest("[data-pane]") as HTMLElement | null;
  const open = (p: any) => { at.current = pane()?.scrollTop || 0; setSel(p); };
  const first = React.useRef(true);
  React.useLayoutEffect(() => { if (first.current) { first.current = false; return; } const el = pane(); if (el) el.scrollTop = sel ? 0 : at.current; }, [sel]);
  if (sel) return (
    <div ref={box}><PastDoc p={sel} onBack={() => setSel(null)} /></div>
  );
  return (
    <div ref={box}>
    <ByYoji r={r} empty="찾은 과거 민원 없음">
      {(y) => {
        const past: any[] = ((r.refs || {})[y] || []).slice().sort((a: any, b: any) => (b.date || "").localeCompare(a.date || ""));
        return past.length ? (
          <ul className="overflow-hidden rounded-md border border-line bg-white">
            {past.map((p, i) => (
              <li key={p.uid || i} className="border-b border-line last:border-b-0">
                <button type="button" onClick={() => open(p)} className="group/row flex w-full cursor-pointer items-baseline gap-2 px-3 py-2.5 text-left text-sm leading-[1.6] text-g900 hover:bg-g50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring">
                  <span className="min-w-0 flex-1">
                    <span className="block"><span className="font-semibold group-hover/row:underline">{p.title || p.q}</span>{p.date ? <span className="ml-2 text-xs text-g700 tabular-nums">{p.date}</span> : null}{p.tag ? <span className="ml-2 text-xs text-g700">{p.tag}</span> : null}</span>
                    {p.title && p.q ? <span className="mt-0.5 block text-xs leading-[1.6] text-g700">{p.q}<By v={p.by} /></span> : null}
                    {p.why ? (
                      <span data-ai="" className="mt-1.5 block rounded-md border border-[#c4d3f0] bg-[#f5f8ff] px-2 py-1 text-[0.75rem] leading-[1.6] text-g800">
                        <span className="mr-1.5 font-semibold text-g900">고른 까닭</span>{p.why}<By v={p.by} />
                      </span>
                    ) : null}
                  </span>
                  <ChevronRightIcon aria-hidden className="size-4 shrink-0 translate-y-0.5 self-center text-g700" />
                </button>
              </li>
            ))}
          </ul>
        ) : null;
      }}
    </ByYoji>
    </div>
  );
}

// 과거 민원 한 건(창 안 보기): 제목 · 접수일·답변일 · 원문 · 그때 답변
function PastDoc({ p, onBack }: { p: any; onBack: () => void }) {
  const meta: [string, string][] = [["민원 번호", p.cid || ""], ["접수", p.received || ""], ["답변", p.date || ""]];
  return (
    <article aria-label="과거 민원" className="space-y-3 pt-2">
      <button type="button" onClick={onBack} className="inline-flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-1 -ml-1.5 text-sm text-g700 hover:bg-g50 hover:text-g900">
        <ChevronRightIcon aria-hidden className="size-4 rotate-180" />목록
      </button>
      <h2 className="text-[1.35rem] font-semibold leading-[1.4] text-g900">{p.title || p.q}</h2>
      <dl className="flex flex-wrap gap-x-5 gap-y-1 border-b border-line pb-3 text-sm">
        {meta.filter(([, v]) => v).map(([k, v]) => (
          <div key={k} className="flex gap-1.5"><dt className="text-g700">{k}</dt><dd className="text-g900 tabular-nums">{v}</dd></div>
        ))}
      </dl>
      <section className="space-y-1.5 pt-1">
        <h3 className="text-sm font-semibold text-g700">민원 원문</h3>
        <div className="text-pbody leading-[1.8] break-keep whitespace-pre-wrap text-g800">{p.body || "원문 없음"}</div>
      </section>
      <section className="space-y-1.5 border-t border-line pt-4">
        <h3 className="text-sm font-semibold text-g700">답변</h3>
        <div className="text-pbody leading-[1.8] break-keep whitespace-pre-wrap text-g800">{p.a || "답변 없음"}</div>
      </section>
    </article>
  );
}

// 참고 자료 본문 꼴(12-14 사용자 1): 말뭉치 글에는 표가 글로 들어 있어(조각 4.3만 중 마크다운 표 1.7천, '[표 머리]' 꼴 4.5천) 법령 별표처럼 표로 그림.
//  ① 마크다운 표: '| a | b |' 줄, 바로 아래 '| --- |' 구분줄이 오면 윗줄이 머리  ② '[표 머리] 칸 | 칸' 줄 + 그 아래 '칸 | 칸' 줄(칸이 모자란 행·'|' 없는 이음 줄은 마지막 칸을 넓힘, AnnexTable과 같음)
//  ③ '#' 제목은 굵게  ④ 이미지 링크(![..](..))는 파일이 없어 [그림]으로. 표가 아닌 글은 줄바꿈 그대로.
type KBlock = { kind: "p" | "h" | "img"; text: string } | { kind: "t"; head: string[] | null; rows: string[][]; cols: number };
const KB_SEP = /^\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/;
const KB_IMG = /^!\[[^\]]*\]\([^)]*\)\s*$/;
const kbCells = (s: string) => s.replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.replace(/<br\s*\/?>/gi, "\n").trim());
function parseKb(text: string): KBlock[] {
  const out: KBlock[] = [], ls = String(text || "").replace(/\r/g, "").split("\n");
  let p: string[] = [];
  const flush = () => { const t = p.join("\n").trim(); if (t) out.push({ kind: "p", text: t }); p = []; };
  let i = 0;
  while (i < ls.length) {
    const t = ls[i].trim();
    if (KB_IMG.test(t)) {
      flush(); let n = 0;
      while (i < ls.length && (KB_IMG.test(ls[i].trim()) || !ls[i].trim())) { if (ls[i].trim()) n++; i++; }
      out.push({ kind: "img", text: n > 1 ? `[그림 ${n}장]` : "[그림]" }); continue;
    }
    if (/^#{1,6}\s+/.test(t)) { flush(); out.push({ kind: "h", text: t.replace(/^#{1,6}\s+/, "") }); i++; continue; }
    if (t.startsWith("|")) {
      flush(); const rows: string[][] = []; let head: string[] | null = null;
      while (i < ls.length && ls[i].trim().startsWith("|")) {
        const s = ls[i].trim();
        if (KB_SEP.test(s)) { if (rows.length === 1 && !head) head = rows.shift()!; } else rows.push(kbCells(s));
        i++;
      }
      out.push({ kind: "t", head, rows, cols: Math.max(1, head?.length || 0, ...rows.map((r) => r.length)) }); continue;
    }
    if (t.startsWith("[표 머리]")) {
      flush(); const head = t.replace(/^\[표 머리\]\s*/, "").split(/\s*\|\s*/).map((c) => c.trim()), rows: string[][] = []; i++;
      while (i < ls.length) {
        const s = ls[i].trim();
        if (!s || /^(※|■|#|\[표 머리\]|!\[)/.test(s)) break;
        rows.push(s.split(/\s*\|\s*/).map((c) => c.trim())); i++;
      }
      out.push({ kind: "t", head, rows, cols: Math.max(1, head.length, ...rows.map((r) => r.length)) }); continue;
    }
    p.push(ls[i]); i++;
  }
  flush(); return out;
}
function KbTable({ b }: { b: Extract<KBlock, { kind: "t" }> }) {
  const cls = "border border-g300 px-2 py-1.5 align-top break-keep whitespace-pre-line";
  const span = (r: string[], i: number) => (i === r.length - 1 ? b.cols - r.length + 1 : 1);
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-xs leading-[1.6] text-g800">
        <tbody>
          {b.head ? <tr>{b.head.map((c, i) => <th key={i} colSpan={span(b.head!, i)} className={cn(cls, "bg-g50 text-left font-semibold")}>{c}</th>)}</tr> : null}
          {b.rows.map((r, ri) => <tr key={ri}>{r.map((c, i) => <td key={i} colSpan={span(r, i)} className={cls}>{c}</td>)}</tr>)}
        </tbody>
      </table>
    </div>
  );
}
function KbBody({ text }: { text: string }) {
  const bl = React.useMemo(() => parseKb(text), [text]);
  return (
    <div className="space-y-2">
      {bl.map((x, i) => x.kind === "t" ? <KbTable key={i} b={x} />
        : x.kind === "h" ? <p key={i} className="font-semibold text-g900">{x.text}</p>
        : x.kind === "img" ? <p key={i} className="text-xs text-g700">{x.text}</p>
        : <p key={i} className="whitespace-pre-wrap">{x.text}</p>)}
    </div>
  );
}

// 12-14 사용자 1: 축산물이력제 누리집 글은 POST로만 열려(GET 405) 링크가 목록으로 갔다 → kb 단계가 붙인 post({action, params})가 있으면
//  새 창에 숨은 폼을 POST해 그 글을 바로 연다(lawflow/kbsearch.post_of). 없으면 url(목록 주소) 그대로
function openPost(p: { action: string; params: Record<string, string> }) {
  const f = document.createElement("form");
  f.method = "post"; f.action = p.action; f.target = "_blank"; f.rel = "noreferrer";
  Object.entries(p.params || {}).forEach(([k, v]) => { const i = document.createElement("input"); i.type = "hidden"; i.name = k; i.value = String(v); f.appendChild(i); });
  document.body.appendChild(f); f.submit(); f.remove();
}

// 참고 자료: 요지마다 공개 자료(편람·누리집 등). 줄 = 종류 · 제목, 오른쪽 날짜, 펼치면 본문과 출처
export function KbView({ r }: { r: any }) {
  return (
    <ByYoji r={r} empty="참고 자료 없음">
      {(y) => {
        const kb: any[] = (r.kb || {})[y] || [];
        return kb.length ? (
          <div className="border-t border-line">
            {kb.map((k, i) => (
              <Fold key={i} sub={k["날짜"] || k.date || ""} head={<><span className="mr-2 text-g700">{k["종류"]}</span>{(k["제목"] || "").trim()}</>}>
                {k["까닭"] ? <p className="mb-2 text-sm text-g800" data-kb-why=""><span className="mr-1.5 text-xs text-g700">고른 까닭</span>{k["까닭"]}</p> : null}
                <KbBody text={k["본문"]} />
                {k["출처"] ? (
                  <span className="mt-2 block text-xs text-g700">
                    {k.post ? <a href={k.url || "#"} onClick={(e) => { e.preventDefault(); openPost(k.post); }} className="underline underline-offset-4 hover:text-g900" title="출처 글을 새 창에서 엽니다">{k["출처"]} · 글 바로 보기</a>
                      : k.url ? <a href={k.url} target="_blank" rel="noreferrer" className="underline underline-offset-4 hover:text-g900">{k["출처"]}</a> : k["출처"]}
                    {k["위치"] ? ` · ${k["위치"]}` : ""}
                  </span>
                ) : null}
              </Fold>
            ))}
          </div>
        ) : null;
      }}
    </ByYoji>
  );
}

// 검토: lawflow 단계마다 한 줄(위에서 아래로). 판정·주석을 달고, 그 단계에서 고친 것(AI 원본 → 지금 값, 누가·언제)이 저절로 보인다.
//  12-09 사용자 1: 이 표가 다시 돌리기(고친 단계 다음부터)와 환류 자료가 된다.
//  12-14 사용자 1: 담당자가 고친 것을 손으로 옮겨 적지 않게 — DB 결과 표에서 state가 init이 아닌 행을 단계별로 보이고, 다른 사람이 고치면(stage 알림) 다시 읽음.
//   판정·주석은 서버 DB(runs/db/reviews.jsonl, PUT /api/cases/{cid}/review/{단계}), 개발 서버가 아니면(묶음판) 이 브라우저에만.
//  12-15 사용자 1: 맞음·고침·틀림 판정 단추 뺌 — 고친 것은 위 고친 기록으로 보이고, 기록으로 안 남는 까닭(예: 조문이 틀려 답에서 직접 고침)만 주석에. reviews 행의 pick 칸은 비워 보냄(옛 값은 안 보임)
export const STAGES = [
  { k: "요지", tables: ["yoji", "quotes"] },
  { k: "업무 판정", tables: ["scope"] },
  { k: "과거 민원", tables: ["past_picks"] },
  { k: "참고 자료", tables: ["kb"] },
  { k: "법령", tables: ["roots", "arts", "lines"] },
  { k: "초안", tables: ["drafts"] },
] as const;
type Rv = Record<string, { pick?: string | null; note?: string; by?: string; at?: number }>;
const RV_KEY = (cid: string) => `dept:review:${cid}`;
const HAS_API = () => !!(window as any).DEPT_API;
// 결과 표 → 원본(init 줄) 단계 이름(backend/api/store.py STAGE_OF와 같게)
const INIT_STAGE: Record<string, string> = { yoji: "yoji", quotes: "yoji", scope: "scope", past_picks: "past", kb: "kb", roots: "roots", arts: "arts", lines: "lines", drafts: "draft" };
const TABLE_KO: Record<string, string> = { yoji: "요지", quotes: "인용", scope: "업무 판정", past_picks: "과거 민원", kb: "참고 자료", roots: "법령", arts: "조", lines: "줄", drafts: "초안" };
const META = new Set(["cid", "y", "id", "state", "by", "at"]);
const valOf = (r: any) => Object.fromEntries(Object.entries(r || {}).filter(([k]) => !META.has(k)));
const show = (v: any) => (v == null ? "" : typeof v === "string" ? v : JSON.stringify(v));
const when = (at: any) => {
  const d = typeof at === "number" ? new Date(at) : new Date(String(at || "").replace(" KST", "").replace(" ", "T") + "+09:00");
  return isNaN(+d) ? String(at || "") : new Date(+d + 9 * 3600e3).toISOString().slice(5, 16).replace("T", " ");  // KST 'MM-DD HH:MM'
};

/** 이 민원의 서버 표(GET /api/cases/{cid}의 tables)와 계정 이름. 그 민원에 stage·run 알림이 오면 다시 읽음. 개발 서버가 아니면 null */
function useCaseTables(cid: string): [Record<string, any[]> | null, Record<string, string>, () => void] {
  const [t, setT] = React.useState<Record<string, any[]> | null>(null);
  const [names, setNames] = React.useState<Record<string, string>>({});
  const load = React.useCallback(() => {
    if (!HAS_API()) return;
    fetch(`/api/cases/${encodeURIComponent(cid)}`, { credentials: "same-origin" }).then((r) => (r.ok ? r.json() : null)).then((d) => { if (d && d.tables) setT(d.tables); }).catch(() => { /* 다음 알림 때 다시 */ });
  }, [cid]);
  React.useEffect(() => {
    setT(null); load();
    if (!HAS_API() || typeof EventSource === "undefined") return;
    fetch("/api/accounts", { credentials: "same-origin" }).then((r) => (r.ok ? r.json() : [])).then((xs: any[]) => setNames(Object.fromEntries((xs || []).map((a) => [a.id, a.name || a.id])))).catch(() => { /* 이름 대신 id */ });
    const es = new EventSource("/api/events");
    const on = (e: Event) => { try { const x = JSON.parse((e as MessageEvent).data); if (x.cid === cid && (e.type === "stage" || x.status === "done")) load(); } catch { /* 무시 */ } };
    es.addEventListener("stage", on); es.addEventListener("run", on);
    return () => es.close();
  }, [cid, load]);
  return [t, names, load];
}

type Edit = { key: string; table: string; what: "고침" | "지움" | "더함"; by: string; at: any; fields: { k: string; before: string; after: string }[] };
/** 한 단계의 고친 행들: 결과 표에서 state가 init이 아닌 행 → 원본(init 줄)과 다른 칸만 */
function editsOf(T: Record<string, any[]>, tables: readonly string[]): Edit[] {
  const out: Edit[] = [];
  for (const t of tables) for (const r of T[t] || []) {
    if (!r.state || r.state === "init") continue;
    const L = (T.init || []).find((x: any) => x.stage === INIT_STAGE[t]);
    const o = L && ((L.tables || {})[t] || []).find((x: any) => (x.y ?? null) === (r.y ?? null) && (x.id ?? null) === (r.id ?? null));
    const before = o ? valOf(o) : null, after = r.state === "삭제됨" ? null : valOf(r);
    const ks = [...new Set([...Object.keys(before || {}), ...Object.keys(after || {})])].filter((k) => show((before || {})[k]) !== show((after || {})[k]));
    if (before && after && !ks.length) continue;
    const key = `${TABLE_KO[t] || t}${r.y ? ` ${r.y}` : ""}${r.id && t !== "drafts" ? ` · ${String(r.id).split("|").slice(1).join(" ") || r.id}` : ""}`;
    out.push({ key, table: t, what: !before ? "더함" : !after ? "지움" : "고침", by: r.by, at: r.at,
      fields: ks.map((k) => ({ k, before: show((before || {})[k]), after: show((after || {})[k]) })) });
  }
  return out.sort((a, b) => String(b.at).localeCompare(String(a.at)));
}

function useReview(cid: string, T: Record<string, any[]> | null, reload: () => void): [Rv, (k: string, v: Partial<Rv[string]>, now?: boolean) => void] {
  const read = (): Rv => { try { return JSON.parse(localStorage.getItem(RV_KEY(cid)) || "{}") as Rv; } catch { return {}; } };
  const [rv, setRv] = React.useState<Rv>(HAS_API() ? {} : read);
  // 서버 표가 오면 그것이 기준(reviews 행: id = 단계)
  React.useEffect(() => { if (!HAS_API()) { setRv(read()); return; } if (T) setRv(Object.fromEntries((T.reviews || []).map((r: any) => [r.id, { pick: r.pick, note: r.note, by: r.by, at: r.at }]))); }, [cid, T]);  // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k: string, v: Partial<Rv[string]>, now = true) => setRv((o) => {
    const n = { ...o, [k]: { ...o[k], ...v } };
    if (!HAS_API()) { try { localStorage.setItem(RV_KEY(cid), JSON.stringify(n)); } catch { /* 저장 공간 없음: 화면에는 남김 */ } }
    else if (now) fetch(`/api/cases/${encodeURIComponent(cid)}/review/${encodeURIComponent(k)}`, { method: "PUT", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ pick: null, note: n[k].note || "" }) })
      .then((r) => { if (r.ok) reload(); }).catch(() => { /* 화면에는 남김 */ });
    return n;
  });
  return [rv, set];
}

function Field({ label, value, onChange, onBlur, rows = 2 }: { label: string; value: string; onChange: (v: string) => void; onBlur?: () => void; rows?: number }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs text-g700">{label}</span>
      <textarea value={value} rows={rows} onChange={(e) => onChange(e.target.value)} onBlur={onBlur}
        className="block w-full resize-y rounded-md border border-g300 bg-white px-2.5 py-1.5 text-sm leading-[1.6] text-g900 outline-none focus:border-blue focus:ring-[0.1875rem] focus:ring-blue/20" />
    </label>
  );
}

const cut = (s: string, n = 220) => (s.length > n ? s.slice(0, n) + "…" : s);
function EditList({ edits, names }: { edits: Edit[]; names: Record<string, string> }) {
  if (!edits.length) return <p className="text-sm text-g700" data-edits="0">고친 것 없음 (AI 결과 그대로)</p>;
  return (
    <ul className="space-y-2" data-edits={edits.length}>
      {edits.map((e, i) => (
        <li key={i} className="rounded-md border border-line bg-g50 px-3 py-2 text-sm" data-edit={e.what}>
          <div className="flex flex-wrap items-baseline gap-x-2 text-g700">
            <span className="font-semibold text-g900">{e.key}</span>
            <span className={cn("rounded px-1.5 text-xs", e.what === "지움" ? "bg-[#fdeeee] text-[#b42318]" : e.what === "더함" ? "bg-[#eef3fd] text-blue" : "bg-white text-g800")}>{e.what}</span>
            <span className="ml-auto tabular-nums">{!e.by || e.by === "ai" ? "AI 다시 돌림" : names[e.by] || e.by} · {when(e.at)}</span>
          </div>
          {e.what === "고침" ? e.fields.map((f) => (
            <div key={f.k} className="mt-1.5 grid grid-cols-[4.5rem_1fr] gap-x-2 leading-[1.6]">
              <span className="text-xs text-g700">{f.k}</span>
              <div>
                <div className="text-g700 line-through decoration-g400">{cut(f.before) || "(없음)"}</div>
                <div className="text-g900">{cut(f.after) || "(없음)"}</div>
              </div>
            </div>
          )) : null}
        </li>
      ))}
    </ul>
  );
}

export function CheckView({ cid }: { cid: string }) {
  const [T, names, reload] = useCaseTables(cid);
  const [rv, set] = useReview(cid, T, reload);
  return (
    <ol className="divide-y divide-line pt-2">
      {STAGES.map((st, i) => {
        const v = rv[st.k] || {};
        const edits = T ? editsOf(T, st.tables) : null;
        return (
          <li key={st.k} data-stage={st.k} className="space-y-3 py-5">
            <h3 className="text-base font-semibold text-g900"><span className="mr-2 text-sm text-g700 tabular-nums">{i + 1}</span>{st.k}</h3>
            {edits ? <EditList edits={edits} names={names} /> : null}
            <Field label="주석" value={v.note || ""} onChange={(t) => set(st.k, { note: t }, false)} onBlur={() => set(st.k, {}, true)} />
            {v.by && v.note ? <p className="text-xs text-g700 tabular-nums">주석: {names[v.by] || v.by} · {when(v.at)}</p> : null}
          </li>
        );
      })}
    </ol>
  );
}

// 12-11 사용자 1: 목차 아래 패널 왼쪽 한 줄(목차마다 개수 서술)
export function paneSummary(r: any, k: string): string {
  const items: any[] = r.items || [], n = items.length;
  const sumOf = (m: any) => Object.values(m || {}).reduce((a: number, v: any) => a + (Array.isArray(v) ? v.length : 0), 0);
  if (k === "요지") return `요지 ${n}개 · 인용 ${items.reduce((a, it) => a + (it.quotes || []).filter((q: any) => q.text).length, 0)}개`;
  if (k === "업무 판정") return `관련도 ${r.relevance || "판정 없음"} · ${r.group === "업무 외" ? "업무 외 안내" : "답변"} · 관련 업무 ${(r.work_items || []).length}개`;
  if (k === "법령") {
    const roots = new Set<string>(), arts = new Set<string>();
    items.forEach((it: any, i: number) => lawRoots(r, it.y ?? i + 1).filter((rt) => rt.arts.some((a) => !r.lf || a.lines.length)).forEach((rt) => { roots.add(rt.root); rt.arts.forEach((a) => arts.add(a.law + " " + a.no)); }));
    return `요지 ${n}개 · 법령 ${roots.size}개 · 조 ${arts.size}개`;
  }
  if (k === "참고 자료") return `요지 ${n}개 · 참고 자료 ${sumOf(r.kb)}건`;
  if (k === "과거 민원") return `요지 ${n}개 · 찾은 과거 민원 ${sumOf(r.refs)}건`;
  return "";
}
