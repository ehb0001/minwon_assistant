// 12-16 사용자 1: 시연용 — 검토 화면 목차 '담당자 답변' 창. 그 민원에 기관 담당자가 실제로 보낸 답을 초안 창과 같은 꼴(왼쪽 칸 이름 + 세로줄 + 글)로 보임.
//  AI 초안 창과 나란히 열어 비교하라고 둠. 자료: 개발 서버 GET /api/staff-answer/{cid}. 배포 때는 이 창(목차 이름·이 파일·API)을 뺀다
/* eslint-disable @typescript-eslint/no-explicit-any */
import * as React from "react";
import { Dev } from "@/dev/Dev";

// 담당자 답 글 → 문단. '1.' '2.' 같은 머리 번호로 시작하는 줄에서 새 문단, 그 사이 줄은 앞 문단에 붙임
function paras(t: string): { name: string; lines: string[] }[] {
  const out: { name: string; lines: string[] }[] = [];
  String(t || "").split(/\r?\n/).forEach((raw) => {
    const x = raw.trimEnd(); if (!x.trim()) return;
    const m = x.match(/^\s*(\d{1,2})\.\s*(.*)$/);
    if (m) out.push({ name: `${m[1]}.`, lines: [m[2]] });
    else if (out.length) out[out.length - 1].lines.push(x.trim());
    else out.push({ name: "", lines: [x.trim()] });
  });
  return out;
}

export function StaffAnswerView({ cid }: { cid: string }) {
  const [d, setD] = React.useState<any | null | false>(null);
  React.useEffect(() => {
    setD(null);
    fetch(`/api/staff-answer/${encodeURIComponent(cid)}`, { credentials: "same-origin" }).then((x) => (x.ok ? x.json() : false)).then(setD).catch(() => setD(false));
  }, [cid]);
  if (d === null) return <p className="text-sm text-g700">불러오는 중…</p>;
  if (d === false) return <p className="text-sm text-g800">이 민원에는 담당자 답변이 없어요(새로 넣은 민원이거나 개발 서버가 아님).<Dev /></p>;
  const ps = paras(d.answer);
  return (
    <div data-staff-answer={d.src || cid}>
      <p className="mb-1 text-xs text-g700">기관 담당자가 실제로 보낸 답변{d.notified_at ? ` · 통지 ${String(d.notified_at).slice(0, 10)}` : ""}{d.src && d.src !== cid ? ` · 원래 민원 ${d.src}` : ""}<Dev /></p>
      <article aria-label="담당자 답변" className="relative mt-4 before:pointer-events-none before:absolute before:inset-y-0 before:left-[calc(5rem+0.5rem)] before:w-px before:bg-g300">
        {ps.map((p, i) => (
          <div key={i} className="mb-3 flex items-baseline gap-8">
            <span className="w-[5rem] shrink-0 text-sm text-g700 tabular-nums">{p.name}</span>
            <div className="min-w-0 flex-1 py-0.5 pr-2 pl-3">
              {p.lines.map((l, k) => <p key={k} className="text-pbody leading-[1.8] break-keep text-g800">{l}</p>)}
            </div>
          </div>
        ))}
      </article>
    </div>
  );
}
