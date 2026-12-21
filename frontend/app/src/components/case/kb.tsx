// 참고 자료 창.
/* eslint-disable @typescript-eslint/no-explicit-any */
import * as React from "react";
import { cn } from "@/lib/utils";
import { ByYoji, Fold } from "./common";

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
