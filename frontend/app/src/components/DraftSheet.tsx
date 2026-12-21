// 왼쪽 초안 판면(12-05 조각 4a). 옛 화면 staff.js renderSheet·openEdit와 hitl.js 판면 표시를 새로 그린 것. 규칙은 그대로:
//  - 문단을 누르면 그 자리에서 고친다(Ctrl+Enter·바깥 누름 = 저장, Esc = 취소). 저장은 저장 층 글 동작(store.setText) 하나.
//    고치면 그 요지 결정이 '다시 판단'이 되는 것(옛 D13)과 파란 줄이 사라지는 것(D22)은 글에서 저절로 따라온다(결정 서명·처음 초안 줄 대조).
//  - AI가 쓴 답 문단: 왼쪽 파란 줄(plan_1204 H15, 고치면 사라짐). 맞춰 볼 문장(48·49장 fill_risk): 빨간 점선, 까닭은 마우스를 올리면.
//  - 빈칸 [담당자 기입: …]은 글자 "[빈칸 n]"(요지마다 번호). 지금 단계 것만 파랑 굵게, 고른 빈칸은 밑줄. 빨강·상자 없음.
//  - 지금 단계 요지 문단만 또렷하고 나머지는 흐리다. 단계를 넘기면 앞 문맥이 조금 보이게 그 문단을 위에서 1/5쯤에 둔다.
/* eslint-disable @typescript-eslint/no-explicit-any */
import * as React from "react";
import { ArrowDownIcon, ArrowUpIcon, CheckIcon, ChevronRightIcon, CopyIcon, PlusIcon, TrashIcon, TriangleAlertIcon } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import { H } from "@/lib/hitl";
import { SC, kst } from "@/lib/review";
import { cn } from "@/lib/utils";
import { By } from "@/components/CaseViews";
import { setStageData, useStageData } from "@/lib/stageEdit";

type Props = {
  cid: string; r: any; text: string; focusY: number | null; selBlank: string | null; contact: Record<string, string>;
  editedAt: number | null; onSave: (text: string) => void; onGoY: (y: number, blankId?: string) => void;
  editReq?: { line: number; n: number } | null;  // 요지 카드가 연 편집(문장 고치기·직접 쓰기): 그 줄 편집칸을 열고 보이게
  bare?: boolean;  // 12-10 검토 화면 창 안: 자체 스크롤·바깥 여백·머리 안내 없이 글만
  // 12-12 사용자 1: 질문·답 묶음마다 이은 요지(번호 = 민원 번호와 합친 요지 키). 요지가 바뀌어도 묶음은 저절로 안 바뀜 — 사람이 잇고·옮기고·지우고·더함(창 안만)
  yojis?: { y: number; summary: string }[];  // 지금 요지(보이는 차례)
  links?: (number | null)[] | null;           // 묶음 차례대로 이은 요지 번호(없으면 AI 그대로: 묶음 k ↔ 요지 k)
  onLinks?: (links: (number | null)[]) => void;
  out?: boolean;  // 12-21 사용자 1: 업무 외 민원 — 요지 안 이음 경고 안 띄움
  readOnly?: boolean;  // 12-12: 고칠 권한 없음 — '수정' 단추 없이 보기·전체 복사만
};

// 초안 글 → 앞(인사·민원 정리·답변 안내) | 질문·답 묶음들 | 뒤(맺음). 묶음 = '(민원 요지n)' 줄부터 다음 묶음·맺음 전까지
const flat = (ls: string[]) => ls.map((x) => x.replace(/\n/g, " ")).join("\n");  // 수정 칸 안 줄바꿈은 칸 하나로(칸 번호 = 줄 번호)
function splitBlocks(ls: string[]): { head: string[]; blocks: string[][]; tail: string[] } {
  const L = SC.parse(flat(ls)), qs = L.filter((x: any) => x.kind === "q").map((x: any) => x.i as number);
  if (!qs.length) { const t = L.findIndex((x: any) => x.kind === "frame" && /^\s*4\./.test(x.raw)); return t < 0 ? { head: ls, blocks: [], tail: [] } : { head: ls.slice(0, t), blocks: [], tail: ls.slice(t) }; }
  const last = qs[qs.length - 1], t0 = L.findIndex((x: any) => x.i > last && x.kind === "frame"), t = t0 < 0 ? ls.length : t0;
  return { head: ls.slice(0, qs[0]), blocks: qs.map((q, k) => ls.slice(q, k + 1 < qs.length ? qs[k + 1] : t)), tail: ls.slice(t) };
}
// 묶음 차례대로 머리 번호를 다시 매김(묶음이 하나면 번호 없음 — draft.py letter와 같게). '(답변1·2)' 같은 묶음 머리는 건드리지 않음
function joinBlocks(x: { head: string[]; blocks: string[][]; tail: string[] }): string[] {
  const n = x.blocks.length, no = (k: number) => (n > 1 ? String(k + 1) : "");
  const B = x.blocks.map((b, k) => b.map((l) => l.replace(/^(\s*(?:-|□)?\s*\((?:민원\s*요지|질문|질의))\s*\d*(\))/gm, `$1${no(k)}$2`).replace(/^(\s*(?:-|□)?\s*\(답변)\s*\d*(\))/gm, `$1${no(k)}$2`)));
  return [...x.head, ...B.flat(), ...x.tail];
}
const NEW_BLOCK = ["□ (질의) [담당자 기입: 민원인이 물은 것을 써 주세요]", "□ (답변) [담당자 기입: 답을 써 주세요]"];

const CT: Record<string, string> = { "[담당 부서]": "dept", "[담당자]": "name", "[전화]": "tel", "[이메일 주소]": "mail" };
type Mark = { a: number; b: number; t: "blank" | "need" | "ref" | "ct" | "cut"; raw: string };

// 12-16 사용자 1: 답변 글에서 법 이름·조 자리 찾기 — 「법」(제N조|별표 N)?, 같은 법(시행령·시행규칙) 제N조, 앞에 나온 법을 잇는 맨 제N조·별표 N
//  law = 법 이름 열쇠(CaseViews lawKey와 같은 꼴), no = '17'·'17의2'·'별표5'·''(법 이름만)
const LAW_RE = /「([^」]+)」(\s*(?:제\d+조(?:의\d+)?|별표\s*\d+(?:의\d+)?))?|같은\s*(법|영|규칙)(\s*시행령|\s*시행규칙)?\s*(제\d+조(?:의\d+)?|별표\s*\d+(?:의\d+)?)|(제\d+조(?:의\d+)?|별표\s*\d+(?:의\d+)?)/g;
const lkey = (s: string) => s.replace(/[\s·ㆍ・]/g, "");
const lno = (s?: string) => { const t = lkey(s || ""); if (!t) return ""; if (t.startsWith("별표")) return t; const m = t.match(/^제(\d+)조(?:의(\d+))?/); return m ? m[1] + (m[2] ? `의${m[2]}` : "") : ""; };
function lawRanges(raw: string): { a: number; b: number; law: string; no: string }[] {
  //  맨 조·'같은 법'은 조를 붙여 인용한 마지막 법을 이음(이름만 나온 법은 건너뜀 — 「위생관리법」에 따른 검사 … 별표 5 = 앞 조의 법 별표)
  const out: { a: number; b: number; law: string; no: string }[] = []; let last = "", lastArt = "";
  for (const m of raw.matchAll(LAW_RE)) {
    const a = m.index!, b = a + m[0].length;
    if (m[1] != null) { last = lkey(m[1]); const no = lno(m[2]); if (no) lastArt = last; out.push({ a, b, law: last, no }); continue; }
    const ctx = lastArt || last; if (!ctx) continue;
    if (m[3] != null) { const root = ctx.replace(/(시행령|시행규칙)$/, ""); const law = m[4] ? root + lkey(m[4]) : m[3] === "법" ? root : ctx; lastArt = law; out.push({ a, b, law, no: lno(m[5]) }); }
    else out.push({ a, b, law: ctx, no: lno(m[6]) });
  }
  return out;
}

function marksOf(raw: string, blanksHere: any[]): Mark[] {
  const out: Mark[] = [];
  const needs = [...raw.matchAll(SC.NEED)] as RegExpMatchArray[];
  needs.forEach((m) => out.push({ a: m.index!, b: m.index! + m[0].length, t: blanksHere.some((b) => b.at[0] === m.index) ? "blank" : "need", raw: m[0] }));
  const inNeed = (k: number) => needs.some((n) => k >= n.index! && k < n.index! + n[0].length);
  for (const m of raw.matchAll(SC.REF)) out.push({ a: m.index!, b: m.index! + m[0].length, t: "ref", raw: m[0] });
  for (const m of raw.matchAll(/\(\[전화\],\s*\[이메일 주소\]\)|\[(?:담당 부서|담당자|전화|이메일 주소)\]/g)) if (!inNeed(m.index!)) out.push({ a: m.index!, b: m.index! + m[0].length, t: "ct", raw: m[0] });
  for (const m of raw.matchAll(SC.INTERNAL())) if (!inNeed(m.index!)) out.push({ a: m.index!, b: m.index! + m[0].length, t: "cut", raw: m[0] });
  return out.sort((x, y) => x.a - y.a);
}

export function DraftSheet({ cid, r, text, focusY, selBlank, contact, editedAt, onSave, onGoY, editReq, bare, yojis = [], links, onLinks, readOnly, out }: Props) {
  const [all, setAll] = React.useState<string[] | null>(null);
  const lines: any[] = React.useMemo(() => SC.parse(all && bare ? flat(all) : text), [text, all, bare]);  // 수정 중엔 고치는 칸 기준(묶음 옮기기·더하기가 바로 보이게)
  const orig = React.useMemo(() => (r.draft || "").split("\n") as string[], [r.draft]);
  const origSet = React.useMemo(() => new Set(orig), [orig]);
  // 12-12: 빈칸·확인 필요는 늘 '진짜 줄' 기준으로 셈(수정 중엔 고치는 칸을 줄로 펴서). 칸 하나에 여러 줄(질문·답 묶음)이라 칸 번호로 따로 옮김
  const viewText = all && bare ? all.join("\n") : text;
  const realLines: any[] = React.useMemo(() => SC.parse(viewText), [viewText]);
  const blanks: any[] = React.useMemo(() => H.blanksOf(viewText), [viewText]);
  const entryOf = React.useMemo(() => {  // 진짜 줄 번호 → 수정 칸 번호
    if (!(all && bare)) return (j: number) => j;
    const at: number[] = []; all.forEach((x, k) => x.split("\n").forEach(() => at.push(k)));
    return (j: number) => at[j] ?? j;
  }, [all, bare]);
  const sameCount = text.split("\n").length === orig.length;
  const [editing, setEditing] = React.useState<number | null>(null);
  React.useEffect(() => { setEditing(null); }, [cid]);
  // 12-10 사용자 1: 창 안(bare)은 '수정'을 누르면 모든 문단을 한꺼번에 고침(줄마다 편집칸, 왼쪽 이름 그대로). 저장 = 글 전체 한 번
  const [pend, setPend] = React.useState<(number | null)[]>([]);
  const [askDel, setAskDel] = React.useState<number | null>(null);  // 지울지 되묻는 묶음(0부터)
  const delBlock = (k: number) => { if (!all) return; const x = splitBlocks(all); x.blocks.splice(k, 1); setAll(joinBlocks(x)); setPend(pend.filter((_, i) => i !== k)); };  // 수정 중 묶음 연결(저장 때 함께 넘김, 취소면 버림)
  React.useEffect(() => { setAll(null); }, [cid]);
  React.useEffect(() => {
    if (!editReq) return; setEditing(editReq.line);
    const t = setTimeout(() => art.current?.querySelector('textarea[aria-label="문단 고치기"]')?.scrollIntoView({ block: "center", behavior: "smooth" }), 50);
    return () => clearTimeout(t);
  }, [editReq?.n]);  // eslint-disable-line react-hooks/exhaustive-deps
  const art = React.useRef<HTMLElement | null>(null);
  const anchors = React.useRef<Record<number, HTMLDivElement | null>>({});

  // 단계를 넘기면 그 요지 문단을 판면 위에서 1/5쯤에(앞 문맥이 남게). 시작·보내기 전은 맨 위
  React.useEffect(() => {
    const vp = art.current?.closest("[data-slot=scroll-area-viewport]") as HTMLElement | null; if (!vp) return;
    const behavior: ScrollBehavior = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
    const el = focusY ? anchors.current[focusY] : null;
    if (!el) { vp.scrollTo({ top: 0, behavior }); return; }
    const top = el.getBoundingClientRect().top - vp.getBoundingClientRect().top + vp.scrollTop - vp.clientHeight * 0.2;
    vp.scrollTo({ top: Math.max(0, top), behavior });
  }, [focusY, cid]);

  const save = (i: number, v: string) => { const ls = text.split("\n"); ls.splice(i, 1, v); const nt = ls.join("\n"); setEditing(null); if (nt !== text) onSave(nt); };
  const revert = (i: number) => { const ls = text.split("\n"); ls[i] = orig[i]; onSave(ls.join("\n")); };

  // 줄을 요지별 문단으로 묶음(틀 문단은 줄마다 따로)
  const nq = lines.filter((L) => L.kind === "q").length;
  // 묶음별 이은 요지: 저장된 것 → 없으면 AI 그대로(묶음 k ↔ 요지 번호 k). 묶음 수와 어긋나면 모자란 칸은 연결 없음
  const yset = new Set(yojis.map((y) => y.y));
  const saved: (number | null)[] = Array.from({ length: SC.parse(text).filter((L: any) => L.kind === "q").length }, (_, k) => (links ? links[k] ?? null : yset.has(k + 1) ? k + 1 : null));
  const link = all && bare ? pend : saved;
  // 12-12 사용자 1: 수정 칸은 질문·답 묶음마다 하나(질문 칸·답변 칸 따로 두지 않음). 저장은 칸을 줄바꿈으로 이어 그대로
  const startAll = () => { const x = splitBlocks(text.split("\n")); setAll([...x.head, ...x.blocks.map((b) => b.join("\n")), ...x.tail]); setPend(saved); };
  const saveAll = () => {
    if (all) { const nt = all.join("\n"); if (nt !== text) onSave(nt);
      const l = Array.from({ length: nq }, (_, k) => pend[k] ?? null); if (onLinks && JSON.stringify(l) !== JSON.stringify(saved)) onLinks(l); }
    setAll(null);
  };
  const gone = link.map((y, k) => (y != null && !yset.has(y) ? k + 1 : 0)).filter(Boolean);  // 지워진 요지에 이은 묶음
  const yLabel = (y: number) => { const i = yojis.findIndex((z) => z.y === y); return i < 0 ? "" : `요지 ${i + 1}`; };
  const lone = out ? [] : yojis.filter((y) => !link.includes(y.y));  // 어느 묶음에도 안 이은 요지(12-21 사용자 1: 업무 외 민원은 질문·답 묶음이 없으니 안 셈)
  // 12-12 사용자 1: 묶음 다루기는 '수정' 중에만 — 고치는 칸(all)과 연결(pend)만 바꾸고, 저장을 눌러야 넘어감
  const ops = bare && all && onLinks ? {
    move: (k: number, d: -1 | 1) => { const x = splitBlocks(all), j = k + d; if (j < 0 || j >= x.blocks.length) return;
      [x.blocks[k], x.blocks[j]] = [x.blocks[j], x.blocks[k]]; const l = Array.from({ length: nq }, (_, i) => pend[i] ?? null); [l[k], l[j]] = [l[j], l[k]]; setAll(joinBlocks(x)); setPend(l); },
    del: (k: number) => setAskDel(k),  // 12-12 사용자 1: 브라우저 확인 창 대신 화면 안에서 되물음(민원 담당하기와 같은 틀)
    add: () => { const x = splitBlocks(all); x.blocks.push([NEW_BLOCK.join("\n")]); setAll(joinBlocks(x)); setPend([...Array.from({ length: nq }, (_, i) => pend[i] ?? null), null]); },
    tie: (k: number, y: number | null) => { const l = Array.from({ length: nq }, (_, i) => pend[i] ?? null); l[k] = y; setPend(l); },
  } : null;

  // 12-10 사용자 1: 창 안 초안 아래 패널 — 빈칸([담당자 기입: …])과 확인 필요([확인 필요 …]·맞춰 볼 문장)
  // 12-12 사용자 1: 목록은 AI 원본 초안 기준으로 늘 둠. 그 표시·문장이 지금 글에서 없어지면 취소선(지우지 않음), 담당자가 항목마다 취소선 켜고 끔(이 브라우저).
  //   원본에 없던 것(질문·답 더하기로 넣은 빈칸 등)은 끝에 붙임. 같은 문구가 원본에 두 번이면 하나만 고쳐도 둘 다 남은 것으로 봄(위치까진 안 따짐)
  const strike = useStageData<Record<string, boolean>>(cid, "초안 확인") || {};
  const todo = React.useMemo(() => {
    if (!bare) return [] as Todo[];
    const collect = (t: string) => {
      const L: any[] = SC.parse(t), B: any[] = H.blanksOf(t), out: Todo[] = [], nB: Record<number, number> = {};
      B.forEach((b) => { nB[b.y] = (nB[b.y] || 0) + 1; out.push({ k: "빈칸", n: nB[b.y], y: b.y, line: b.line, at: b.at[0], text: b.what, mark: b.raw }); });
      L.forEach((x) => {
        for (const m of x.raw.matchAll(SC.NEED)) if (!B.some((b) => b.line === x.i && b.at[0] === m.index))
          out.push({ k: "확인", y: x.y, line: x.i, at: m.index!, text: m[0].replace(/^\[|\]$/g, ""), mark: m[0] });
      });
      [...new Set(L.filter((x) => x.kind === "a" && x.y).map((x) => x.y as number))].forEach((y) => {
        for (const z of SC.riskOf(r, y)) {
          const a = L.find((x) => x.kind === "a" && x.y === y && x.raw.includes(z.s));
          if (a) out.push({ k: "확인", y, line: a.i, at: a.raw.indexOf(z.s), text: z.s, why: z.why || "", mark: z.s });
        }
      });
      // 12-15 사용자 1: 조치 요청·재질의 확인. 글 안 표시가 없어 mark를 비움(저절로 취소선이 안 그어지고 담당자가 체크)
      //  조치 요청 = 요지 종류에 요구·청구나 신고가 있고 문의는 없으며 AI가 답변 갈래로 답한 요지(담당자 갈래는 담당자가 통째로 씀)
      //  재질의 = 초안 단계 점검 글 '앞선 답변 언급'(pipeline/lawflow/draft.prior_signal 낱말)
      const lf = r.lf || {}, br = (y: number) => ((lf.drafts || []).find((d: any) => d.y === y) || {})["갈래"];
      const qOf = (k: number) => { const q = L.find((x) => x.kind === "q" && x.y === k); return q ? q.i : 0; };
      if (r.group !== "업무 외") (r.items || []).forEach((it: any, i: number) => {
        const kd: string[] = it.kinds || [];
        if (kd.includes("문의") || !kd.some((x) => x === "요구·청구" || x === "신고") || br(it.y) !== "답변") return;
        out.push({ k: "확인", y: i + 1, line: qOf(i + 1), at: 0, mark: "", text: "조치 요청으로 보이는 사항: 처리 결과(조사·점검·조치 내용 또는 처리 불가 사유) 기재 필요 여부 확인",
          why: `민원인이 기관에 조치를 요청한 것으로 보입니다(요지 종류: ${kd.join("·")}). 조치 요청이 맞다면 법령 기준 설명만으로는 답변이 되지 않을 수 있습니다.` });
      });
      const pr = (lf.checks || []).find((c: any) => /^앞선 답변 언급/.test(c.text || ""));
      if (pr) { const h = (String(pr.text).match(/\(([^)]*)\)/) || [])[1] || "", f = L.find((x) => x.kind === "frame" && /^\s*2\./.test(x.raw));
        out.push({ k: "확인", y: 0, line: f ? f.i : 0, at: 0, mark: "", text: "재질의로 보이는 민원: 해당 여부 및 다시 질의한 사유 반영 필요 여부 확인",
          why: `민원 글에 앞선 답변을 언급한 것으로 보이는 표현이 있습니다(${h}).` }); }
      return out.sort((a, b) => a.line - b.line || a.at - b.at);
    };
    const base = collect(r.draft || ""), cur = collect(viewText), same = (a: Todo, b: Todo) => a.k === b.k && a.mark === b.mark && (!!a.mark || a.y === b.y);  // mark 빈 항목(12-15)은 질문 번호로 가름
    const qLine = (y: number) => { const q = realLines.find((x) => x.kind === "q" && x.y === y); return q ? q.i : Math.min(realLines.length - 1, 0); };
    const fin = (t: Todo, auto: boolean, line: number): Todo => { const key = `${t.k}|${t.y}|${t.mark}`; return { ...t, key, auto, done: strike[key] ?? auto, line: entryOf(line) }; };
    return [
      ...base.map((o) => { const c = cur.find((x) => same(x, o)); return fin(o, !viewText.includes(o.mark || ""), c ? c.line : qLine(o.y)); }),
      ...cur.filter((c) => !base.some((o) => same(o, c))).map((c) => fin(c, false, c.line)),
    ];
  }, [bare, realLines, viewText, r, entryOf, strike]);
  const toggle = (t: Todo) => { if (!t.key) return; const v = { ...strike }; if (!t.done === t.auto) delete v[t.key]; else v[t.key] = !t.done; setStageData(cid, "초안 확인", v); };
  const [flash, setFlash] = React.useState<number | null>(null);
  React.useEffect(() => { if (flash == null) return; const t = setTimeout(() => setFlash(null), 1600); return () => clearTimeout(t); }, [flash]);
  const goLine = (i: number) => {
    const el = art.current?.querySelector(`[data-line="${i}"]`);
    el?.scrollIntoView({ block: "center", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    setFlash(i);
  };
  const groups: { y: number; key: string; lines: any[] }[] = [];
  lines.forEach((L) => {
    const last = groups[groups.length - 1];
    if (last && L.kind !== "frame" && last.y === L.y && last.lines[0].kind !== "frame") last.lines.push(L);
    else groups.push({ y: L.kind === "frame" ? 0 : L.y, key: `${L.y}-${L.i}`, lines: [L] });
  });

  // 더하기 단추 자리 = 마지막 묶음 다음 문단 앞(묶음이 없으면 맺음 '4.' 앞, 그것도 없으면 끝)
  const lastB = groups.map((g) => g.y > 0).lastIndexOf(true);
  const addAt = lastB >= 0 ? lastB + 1 : (() => { const t = groups.findIndex((g) => g.lines[0].kind === "frame" && /^\s*4\./.test(g.lines[0].raw)); return t < 0 ? groups.length : t; })();

  const inline = (L: any) => {
    const raw: string = L.raw, here = blanks.filter((b) => b.line === L.i), mine = blanks.filter((b) => b.y === L.y);
    const live = focusY != null && L.y === focusY;
    // 12-16 사용자 1: 창 안(bare) 답변 문단의 법 이름·조를 누르면 옆 법령 창에서 그 조로(Panes가 lf:law를 받음)
    const lr = bare && L.kind === "a" && L.y ? lawRanges(raw) : [];
    const txt = (t: string, at: number, key: string): React.ReactNode[] => {
      if (!lr.length) return [t];
      const out: React.ReactNode[] = []; let p = 0;
      lr.forEach((g, j) => {
        const a = Math.max(g.a - at, p), b = Math.min(g.b - at, t.length); if (a >= b) return;
        if (a > p) out.push(t.slice(p, a));
        out.push(<button key={`${key}-l${j}`} type="button" title="옆 법령 창에서 이 조 보기"
          onClick={(e) => { e.stopPropagation(); window.dispatchEvent(new CustomEvent("lf:law", { detail: { cid, y: L.y, law: g.law, no: g.no } })); }}
          className="inline cursor-pointer text-left align-baseline underline decoration-g400 decoration-dotted decoration-[0.0938rem] underline-offset-4 hover:text-blue hover:decoration-blue">{t.slice(a, b)}</button>);
        p = b;
      });
      if (p < t.length) out.push(t.slice(p));
      return out;
    };
    const piece = (s: string, from: number, key: string) => {  // [from, from+s.length) 안의 표시를 그림
      const out: React.ReactNode[] = []; let pos = 0;
      marksOf(s, here.map((b) => ({ ...b, at: [b.at[0] - from, b.at[1] - from] }))).forEach((m) => {
        if (m.a < pos) return; if (m.a > pos) out.push(...txt(s.slice(pos, m.a), from + pos, `${key}-t${pos}`));
        const k = `${key}-${m.a}`;
        // 12-10 사용자 1: 창 안(bare)에서 빈칸·확인 필요는 AI가 담당자에게 묻는 것 — 이름 + 채울 내용. 글자 상자는 두지 않고 문단 전체에 옅은 바탕(아래 need)
        if (bare && (m.t === "blank" || m.t === "need")) {
          const b = m.t === "blank" ? here.find((x) => x.at[0] === m.a + from) : null, n = b ? mine.indexOf(b) + 1 : 0;
          const what = b ? b.what : m.raw.replace(/^\[(?:확인\s*필요|담당자\s*(?:기입|작성))\s*:?\s*|\]$/g, "");
          out.push(
            <span key={k} data-blank={b ? b.id : undefined} data-need={b ? undefined : ""}
              className="mx-0.5 text-g800">
              <span className="mr-1 font-semibold text-blue">{b ? `빈칸 ${n}` : "확인 필요"}</span><span className="font-semibold text-blue">[</span><span className="text-g700">{what}</span><span className="font-semibold text-blue">]</span>
            </span>);
          pos = m.b; return;
        }
        if (m.t === "blank") {
          const b = here.find((x) => x.at[0] === m.a + from), n = b ? mine.indexOf(b) + 1 : 0, sel = live && b && b.id === selBlank;
          out.push(
            <button key={k} type="button" data-blank={b ? b.id : ""} data-live={live ? "" : undefined} title={b ? `정할 것: ${b.what}` : m.raw}
              onClick={(e) => { e.stopPropagation(); if (b) onGoY(b.y, b.id); }}
              className={cn("mx-0.5 inline align-baseline outline-offset-2", live ? "font-semibold text-blue" : "font-medium text-g700",
                sel && "underline decoration-2 underline-offset-4", !live && "hover:text-g900")}>
              [빈칸 {n}]
            </button>);
        } else if (m.t === "need") out.push(<span key={k} data-need="" className="font-semibold text-g900">{m.raw}</span>);
        else if (m.t === "ref") out.push(<sup key={k} className="ml-0.5 text-xs font-medium text-g600">{m.raw.trim().replace(/^\[|\]$/g, "")}</sup>);
        else if (m.t === "ct") {
          // 12-09 사용자 1: 연락처 칸의 '([전화], [이메일 주소])'는 화면에서 뺌(계정 연동 뒤 백에서 채움)
          if (m.raw.startsWith("(")) { pos = m.b; return; }
          const v = contact[CT[m.raw]];
          out.push(v ? <span key={k} className="text-g800">{v}</span>
            : <span key={k} className="text-g700 underline decoration-g400 decoration-dotted decoration-[0.0938rem] underline-offset-4" title="담당자가 정해지면 그 담당자의 부서·이름으로 채워져요">{m.raw}</span>);
        } else out.push(<span key={k} data-cut="" className="text-g700 line-through" title="내부용 문장이에요. 보내기 전에 지워 주세요">{m.raw}</span>);
        pos = m.b;
      });
      if (pos < s.length) out.push(...txt(s.slice(pos), from + pos, `${key}-t${pos}`));
      return out;
    };
    if (L.kind !== "a" || !L.y) return piece(raw, 0, "p");
    // 맞춰 볼 문장(빨간 점선)과 근거 구절을 확인한 문장(마우스를 올리면 구절)
    const zs: [number, number, "risk" | "ok", string][] = [];
    for (const x of SC.riskOf(r, L.y)) { const a = raw.indexOf(x.s); if (a >= 0 && !zs.some(([p, q]) => a < q && a + x.s.length > p)) zs.push([a, a + x.s.length, "risk", x.why || ""]); }
    for (const x of ((r.fill_ok || {})[L.y] || [])) { const a = raw.indexOf(x.s); if (a >= 0 && !zs.some(([p, q]) => a < q && a + x.s.length > p)) zs.push([a, a + x.s.length, "ok", `근거에서 확인한 구절: “${x.q}” (${x.src})`]); }
    if (!zs.length) return piece(raw, 0, "p");
    zs.sort((p, q) => p[0] - q[0]);
    const out: React.ReactNode[] = []; let pos = 0;
    zs.forEach(([a, b, t, why], j) => {
      if (a < pos) return; if (a > pos) out.push(...piece(raw.slice(pos, a), pos, "g" + j));
      out.push(t === "risk"
        ? <span key={"z" + j} data-risk="" className="underline decoration-red-ink decoration-dotted decoration-[0.0938rem] underline-offset-4" title={`근거와 맞춰 볼 문장이에요. ${why}`}>{piece(raw.slice(a, b), a, "z" + j)}</span>
        : <span key={"z" + j} className="cursor-help" title={why}>{piece(raw.slice(a, b), a, "z" + j)}</span>);
      pos = b;
    });
    if (pos < raw.length) out.push(...piece(raw.slice(pos), pos, "t"));
    return out;
  };

  const body = (
      <article ref={art} aria-label="보낼 답변 초안" className={bare ? "relative mt-4 before:pointer-events-none before:absolute before:inset-y-0 before:left-[calc(5rem+0.5rem)] before:w-px before:bg-g300" : "mx-auto max-w-[51.25rem] px-10 pt-7 pb-[70vh]"}>
        {bare ? null : (
          <div className="mb-5 flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
            <h2 className="text-sm font-semibold text-g900">보낼 답변 초안</h2>
            <p className="text-xs text-g700">문단을 누르면 고쳐요. 파란 줄은 AI가 쓴 문단, 빨간 점선은 근거와 맞춰 볼 문장이에요.</p>
            {editedAt ? <p className="text-xs text-g700" data-saved="">고친 글 {kst(editedAt)} 저장(이 브라우저)</p> : null}
          </div>
        )}
        {!text.trim() ? <p className="text-sm text-g800" data-empty="">{bare ? "초안 없음" : "이 민원에는 초안이 없어요. 원문을 직접 읽고 답을 써야 해요(옛 화면에서 써요)."}</p> : null}
        {groups.map((g, gi) => {
          const dim = focusY != null && g.y !== focusY;
          const addHere = ops && gi === addAt;  // 질문·답 더하기는 본문(묶음) 끝, 맺음 앞
          return (<React.Fragment key={g.key}>
            {addHere ? <AddBlock onAdd={ops.add} /> : null}
            <div data-dim={dim} data-y={g.y} className="sheet-par mb-3"
              ref={(el) => { if (g.lines[0].kind === "q") anchors.current[g.y] = el; }}>
              {ops && g.lines[0].kind === "q" ? <BlockBar k={g.y - 1} n={nq} link={link[g.y - 1]} yojis={yojis} gone={link[g.y - 1] != null && !yset.has(link[g.y - 1] as number)} ops={ops} /> : null}
              {g.lines.map((L, li) => {
                if (!L.raw.trim() && editing !== L.i) return null;
                // 수정 중 칸은 질문·답 여러 줄을 합친 것 — 줄마다 원본과 맞춰 봄(합친 글 통째로 보면 늘 '고침'으로 잘못 나옴)
                const parts: string[] = all && bare ? (all[L.i] ?? "").split("\n").filter((x) => x.trim()) : [L.raw];
                const ai = all && bare ? parts.some((x, k) => k > 0 && origSet.has(x)) && parts.every((x) => origSet.has(x)) : L.kind === "a" && L.y > 0 && origSet.has(L.raw);
                const edited = parts.some((x) => !origSet.has(x));
                const cls = bare ? "text-pbody leading-[1.8] break-keep text-g800" : cn(
                  L.kind === "frame" && "text-sm leading-[1.6] text-g700",
                  L.kind === "q" && "mt-3 text-pbody font-semibold leading-[1.6] text-g900",
                  L.kind === "a" && "text-pbody leading-[1.7] text-g800",
                );
                const el = all && bare ? <AllLine key={L.i} i={L.i} value={all[L.i] ?? ""} className={cls} flash={flash === L.i} onChange={(v) => setAll((a) => a && a.map((x, k) => (k === L.i ? v : x)))} /> : editing === L.i ? <LineEditor key={L.i} value={L.raw} className={cls} onDone={(v) => save(L.i, v)} onCancel={() => setEditing(null)} /> : row(L, ai, edited, cls);
                if (!bare) return el;
                const name = nameOf(L, g.lines[li - 1], nq), need = L.raw.search(SC.NEED) >= 0;  // 빈칸·확인 필요가 남은 문단은 세로줄 주황(파랑 = AI 글)
                return (
                  <div key={L.i} className={cn("relative flex items-baseline gap-8", (ai || need) && "before:absolute before:inset-y-0 before:left-[calc(5.5rem-0.0625rem)] before:w-[0.1875rem]", need ? "before:bg-[#f2a23a]" : ai && "before:bg-[#b6e3ff]")}>
                    <span data-part={name || undefined} className="w-[5rem] shrink-0 text-sm text-g700 tabular-nums">{name}{name ? <By v={edited ? "담당자" : undefined} /> : null}</span>
                    <div className={cn("min-w-0 flex-1", need && "-mr-2 ml-[calc(0.125rem-1.5rem)] rounded-r-md bg-[#fff6ea] pr-2 pl-[calc(1.5rem-0.125rem)]")}>{el}</div>
                  </div>
                );
              })}
            </div>
          </React.Fragment>);
        })}
        {ops && addAt >= groups.length ? <AddBlock onAdd={ops.add} /> : null}
      </article>
  );
  function row(L: any, ai: boolean, edited: boolean, cls: string) {
    const goQ = L.kind === "q" && !bare;  // 창 안(bare)에는 요지 단계가 없어 요지 줄도 눌러서 고침
                return (
                  <div key={L.i} data-line={L.i} data-ai={ai ? "" : undefined} data-edited={edited ? "" : undefined}
                    className={cn("group/line relative rounded-lg py-0.5 pr-2 pl-3 transition-colors duration-500", !bare && "hover:bg-g50", L.raw.search(SC.NEED) >= 0 && !bare ? "shadow-[inset_3px_0_0_#f2a23a]" : ai && !bare && "shadow-[inset_3px_0_0_#b6e3ff]", flash === L.i && "bg-[#fff4cc] hover:bg-[#fff4cc]")}>
                    {bare ? <p className={cls}>{inline(L)}</p> : <p role="button" tabIndex={0} aria-label={goQ ? `요지 ${L.y}로 가기` : "문단 고치기"}
                      title={goQ ? "누르면 이 요지 단계로" : "눌러서 고치기"} className={cn(cls, "cursor-text")}
                      onClick={() => { if (String(getSelection() || "").trim()) return; if (goQ) onGoY(L.y); else setEditing(L.i); }}
                      onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (goQ && !e.shiftKey) onGoY(L.y); else setEditing(L.i); } }}>
                      {inline(L)}
                    </p>}
                    {edited ? (
                      <p className="mt-0.5 flex gap-3 text-xs text-g700">
                        <span>고친 문단</span>
                        {sameCount ? <button type="button" className="underline-offset-4 hover:text-g900 hover:underline" onClick={() => revert(L.i)}>이 문단 되돌리기</button> : null}
                      </p>
                    ) : null}
                  </div>
                );
  }
  return bare ? (
    <>
      {onLinks && text.trim() && (lone.length || gone.length) ? (
        <div role="status" data-lone-yoji={lone.map((y) => y.y).join(",")} className="flex shrink-0 items-start gap-2 border-b border-[#f3d9b1] bg-[#fff6ea] px-[2.1875rem] py-2 text-sm font-medium text-g900">
          <TriangleAlertIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-[#d9822b]" />
          <span className="min-w-0">
            {lone.length ? <span className="block">{lone.map((y) => `${yLabel(y.y)}(${y.summary.length > 24 ? y.summary.slice(0, 24) + "…" : y.summary})`).join(", ")}에 이은 질문·답이 없습니다.</span> : null}
            {gone.length ? <span className="block">질문 {gone.join(", ")}에 연결된 요지가 없어졌습니다. 수정에서 다른 요지로 잇거나 지워 주세요.</span> : null}
          </span>
        </div>
      ) : null}
      <div className="min-h-0 flex-1 overflow-y-auto px-[2.1875rem] py-5">{body}</div>
      <Dialog open={askDel != null} onOpenChange={(o) => { if (!o) setAskDel(null); }}>
        <DialogContent showCloseButton={false} className="max-w-[30rem]" data-block-del-ask="">
          <DialogHeader>
            <DialogTitle className="text-base leading-snug text-g900">질문 {(askDel ?? 0) + 1}과 그 답을 지우시겠습니까?</DialogTitle>
            <DialogDescription className="text-sm leading-[1.7] text-g800">
              확인을 누르면 이 질문·답 묶음이 고치는 중인 초안에서 빠집니다. 저장하기 전에 아래 패널의 취소를 누르면 이번에 고친 것 전체가 되돌아갑니다.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAskDel(null)}>취소</Button>
            <Button onClick={() => { if (askDel != null) delBlock(askDel); setAskDel(null); }} data-block-del-go="">확인</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {text.trim() ? (
        <TodoPanel todo={todo} nq={nq} onGo={goLine} onToggle={toggle} right={all ? (
          <>
            <Button key="cancel" size="sm" variant="ghost" onClick={() => setAll(null)}>취소</Button>
            <Button key="save" size="sm" onClick={saveAll}>저장</Button>
          </>
        ) : (
          <>
            <CopyAll text={text} />
            {readOnly ? null : <Button key="edit" size="sm" onClick={startAll}>수정</Button>}
          </>
        )} />
      ) : null}
    </>
  ) : <ScrollArea className="h-full">{body}</ScrollArea>;
}

// 12-12 사용자 1: 초안 글 전체 복사('수정' 옆). http로 IP 접속하면 clipboard API가 막혀서 옛 방식(execCommand)으로 한 번 더
function CopyAll({ text }: { text: string }) {
  const [ok, setOk] = React.useState<null | boolean>(null);
  React.useEffect(() => { if (ok == null) return; const t = setTimeout(() => setOk(null), 1500); return () => clearTimeout(t); }, [ok]);
  const old = () => { const t = document.createElement("textarea"); t.value = text; t.style.position = "fixed"; t.style.opacity = "0"; document.body.appendChild(t); t.select();
    let r = false; try { r = document.execCommand("copy"); } catch { r = false; } t.remove(); return r; };
  const copy = async () => { try { await navigator.clipboard.writeText(text); setOk(true); } catch { setOk(old()); } };
  return (
    <Button key="copy" size="sm" variant="outline" onClick={copy} aria-live="polite" title="초안 글 전체를 복사합니다">
      {ok ? <CheckIcon aria-hidden /> : <CopyIcon aria-hidden />}{ok ? "복사됨" : ok === false ? "복사 못 함" : "전체 복사"}
    </Button>
  );
}

function AddBlock({ onAdd }: { onAdd: () => void }) {
  return (
    <div className="mb-4 pl-[calc(5rem+2rem)]">
      <Button size="sm" variant="outline" onClick={onAdd} data-block-add=""><PlusIcon aria-hidden />질문·답 더하기</Button>
    </div>
  );
}

// 질문·답 묶음 머리 한 줄: 이은 요지 고르기(원문 인용 갈래 고르기와 같은 꼴) · 위로 · 아래로 · 지우기
type Ops = { move: (k: number, d: -1 | 1) => void; del: (k: number) => void; tie: (k: number, y: number | null) => void };
function BlockBar({ k, n, link, yojis, gone, ops }: { k: number; n: number; link: number | null; yojis: { y: number; summary: string }[]; gone: boolean; ops: Ops }) {
  const short = (t: string) => (t.length > 30 ? t.slice(0, 30) + "…" : t);
  return (
    <div className="mb-1 flex items-center gap-1.5 pl-[calc(5rem+2rem)] text-xs text-g700" data-block={k + 1}>
      <span className="shrink-0">이은 요지</span>
      <Select value={link == null ? "none" : String(link)} onValueChange={(v) => ops.tie(k, v === "none" ? null : +v)}>
        <SelectTrigger size="sm" aria-label={`질문 ${k + 1}에 이은 요지`} className="h-6 max-w-[22rem] min-w-0 gap-1 border-0 bg-transparent px-1.5 text-xs text-g900 shadow-none hover:bg-[#e9ecf0]">
          <SelectValue placeholder="연결 없음">{link == null ? "연결 없음" : gone ? "없어진 요지" : (() => { const i = yojis.findIndex((y) => y.y === link); return `요지 ${i + 1} · ${short(yojis[i].summary)}`; })()}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          {yojis.map((y, i) => <SelectItem key={y.y} value={String(y.y)}>요지 {i + 1} · {short(y.summary)}</SelectItem>)}
          <SelectItem value="none">연결 없음</SelectItem>
        </SelectContent>
      </Select>
      {gone ? <span className="text-[#b8650f]" data-gone-yoji="">연결된 요지가 없어졌습니다. 다른 요지로 잇거나 지워 주세요.</span> : null}
      <span className="ml-auto flex shrink-0 items-center">
        <Button size="icon-xs" variant="ghost" aria-label={`질문 ${k + 1} 위로`} title="위로" disabled={k === 0} onClick={() => ops.move(k, -1)}><ArrowUpIcon aria-hidden /></Button>
        <Button size="icon-xs" variant="ghost" aria-label={`질문 ${k + 1} 아래로`} title="아래로" disabled={k === n - 1} onClick={() => ops.move(k, 1)}><ArrowDownIcon aria-hidden /></Button>
        <Button size="icon-xs" variant="ghost" aria-label={`질문 ${k + 1} 지우기`} title="이 질문·답 지우기" onClick={() => ops.del(k)}><TrashIcon aria-hidden /></Button>
      </span>
    </div>
  );
}

type Todo = { k: "빈칸" | "확인"; n?: number; y: number; line: number; at: number; text: string; why?: string; mark?: string; key?: string; auto?: boolean; done?: boolean };

// 초안 창 아래에 붙어 있는 패널: 개수 줄(누르면 접기) + 목록(누르면 그 줄로 가서 잠깐 노랗게)
function TodoPanel({ todo, nq, onGo, onToggle, right }: { todo: Todo[]; nq: number; onGo: (line: number) => void; onToggle: (t: Todo) => void; right?: React.ReactNode }) {
  const [open, setOpen] = React.useState(true);
  const B = todo.filter((t) => t.k === "빈칸"), C = todo.filter((t) => t.k !== "빈칸");
  const left = (a: Todo[]) => a.filter((t) => !t.done).length;  // 남은/전체
  return (
    <div className="shrink-0 border-t border-line bg-[#f7f9fd] px-[2.1875rem] pt-2 pb-3" data-todo-panel={todo.length}>
      <div className="flex items-center gap-3">
        <button type="button" aria-expanded={open} disabled={!todo.length} onClick={() => setOpen((v) => !v)}
          className="flex min-w-0 flex-1 items-center gap-1.5 text-left text-sm text-g900 enabled:hover:underline enabled:hover:underline-offset-4 disabled:cursor-default">
          {todo.length ? <ChevronRightIcon aria-hidden className={cn("size-3.5 text-g700 transition-transform", open && "rotate-90")} /> : null}
          <span>빈칸 <b className="font-semibold tabular-nums">{left(B)}</b><span className="text-g700 tabular-nums">/{B.length}</span></span>
          <span className="text-g400">·</span>
          <span>확인 필요 <b className="font-semibold tabular-nums">{left(C)}</b><span className="text-g700 tabular-nums">/{C.length}</span></span>
        </button>
        {right ? <div className="flex shrink-0 items-center gap-1.5">{right}</div> : null}
      </div>
      {open && todo.length ? (
        <ul className="mt-2 max-h-[30vh] overflow-y-auto rounded-md border border-line bg-white py-1">  {/* 12-12 사용자 1: 목록 전체를 흰 박스 하나로(항목 사이 선 없음) */}
          {todo.map((t, i) => (
            <li key={t.key || i} data-done={t.done ? "" : undefined} className="flex items-center hover:bg-[#f2f5fa]">
              {/* 취소선 켜고 끄기: 글에서 없어지면 저절로 켜지고, 담당자가 눌러 바꿀 수 있음 */}
              <button type="button" aria-pressed={!!t.done} onClick={() => onToggle(t)}
                aria-label={t.done ? `${t.k === "빈칸" ? `빈칸 ${t.n}` : "확인"} 취소선 지우기` : `${t.k === "빈칸" ? `빈칸 ${t.n}` : "확인"} 처리함으로 취소선`}
                title={t.done ? "취소선 지우기(아직 남은 것으로)" : "처리함으로 취소선 긋기"}
                className={cn("ml-1.5 grid size-6 shrink-0 place-items-center rounded-md transition-colors hover:bg-[#e6ebf2] focus-visible:ring-[0.1875rem] focus-visible:ring-blue/30 focus-visible:outline-none", t.done ? "text-blue" : "text-g400")}>
                <CheckIcon aria-hidden className="size-4" />
              </button>
              <button type="button" onClick={() => onGo(t.line)} title={t.why ? `${t.text}\n${t.why}` : t.text}
                className="flex min-w-0 flex-1 items-baseline gap-3 py-1.5 pr-3 pl-1.5 text-left text-sm focus-visible:bg-[#f2f5fa] focus-visible:outline-none">
                <span className={cn("w-[3.25rem] shrink-0", t.done ? "text-g600" : t.k === "빈칸" ? "font-semibold text-blue" : "text-g700")}>{t.k === "빈칸" ? `빈칸 ${t.n}` : "확인"}</span>
                {nq > 1 && t.y ? <span className={cn("shrink-0 tabular-nums", t.done ? "text-g600" : "text-g700")}>질문 {t.y}</span> : null}
                <span className={cn("min-w-0 flex-1 truncate", t.done ? "text-g600 line-through decoration-g600" : "text-g800")}>{t.text}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

// 12-10 사용자 1: 창 안 초안은 줄 왼쪽에 무엇인지 이름. 양식 1~4는 내규 「민원 답변 양식」 순서(인사·민원 정리·답변 안내·맺음)
const FRAME = ["인사", "민원 정리", "답변 안내", "맺음"];
function nameOf(L: any, prev: any, nq: number): string {
  if (L.kind === "frame") { const n = +((L.raw.match(/^\s*([1-4])\./) || [])[1] || 0); return FRAME[n - 1] || ""; }
  if (L.kind === "q") return nq > 1 ? `질문 ${L.y}` : "질문";
  if (L.kind === "a" && L.y && !(prev && prev.kind === "a")) return nq > 1 ? `답변 ${L.y}` : "답변";
  return "";
}

// 한꺼번에 고치기의 줄 편집칸: 글에 맞춰 늘어남(창 너비가 바뀌어도)
function AllLine({ i, value, className, flash, onChange }: { i: number; value: string; className: string; flash: boolean; onChange: (v: string) => void }) {
  const ref = React.useRef<HTMLTextAreaElement | null>(null);
  const fit = () => { const t = ref.current; if (t) { t.style.height = "auto"; t.style.height = t.scrollHeight + 2 + "px"; } };
  React.useLayoutEffect(fit, [value]);
  React.useEffect(() => { const t = ref.current; if (!t) return; const ro = new ResizeObserver(fit); ro.observe(t); return () => ro.disconnect(); }, []);
  return (
    <div data-line={i} className="py-0.5">
      <textarea ref={ref} aria-label="문단 고치기" value={value} rows={1} onChange={(e) => onChange(e.target.value)}
        className={cn(className, "block w-full resize-none overflow-hidden rounded-md border border-g300 bg-white px-2.5 py-1 outline-none transition-colors duration-500 focus:border-blue focus:ring-[0.1875rem] focus:ring-blue/20", flash && "bg-[#fff4cc]")} />
    </div>
  );
}

// 그 자리 편집칸: 글에 맞춰 늘어남, Ctrl+Enter·바깥 누름 = 저장, Esc = 취소
function LineEditor({ value, className, onDone, onCancel }: { value: string; className: string; onDone: (v: string) => void; onCancel: () => void }) {
  const ref = React.useRef<HTMLTextAreaElement | null>(null);
  const [v, setV] = React.useState(value);
  const closed = React.useRef(false);
  const fit = () => { const t = ref.current; if (t) { t.style.height = "auto"; t.style.height = t.scrollHeight + "px"; } };
  React.useLayoutEffect(() => { fit(); const t = ref.current; if (t) { t.focus(); t.setSelectionRange(t.value.length, t.value.length); } }, []);
  const finish = (save: boolean) => { if (closed.current) return; closed.current = true; if (save) onDone(v); else onCancel(); };
  return (
    <div className="py-0.5 pl-3">
      <textarea ref={ref} aria-label="문단 고치기" value={v} rows={1}
        onChange={(e) => { setV(e.target.value); fit(); }}
        onBlur={() => finish(true)}
        onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); finish(false); } if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); finish(true); } }}
        className={cn(className, "block w-full resize-none rounded-lg border border-blue bg-white px-2.5 py-1.5 text-g900 outline-none ring-[0.1875rem] ring-blue/20")} />
      <p className="mt-1 text-xs text-g700">Ctrl+Enter나 바깥을 누르면 저장, Esc는 취소. [참고 n]은 복사할 때 지워져요.</p>
    </div>
  );
}
