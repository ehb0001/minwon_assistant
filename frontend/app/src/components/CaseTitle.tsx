// 민원 제목 표시(옛 화면 staff.js titleNode·weakTitle·MASKT와 같은 규칙, 12-04 3단계).
// - 제목은 원본 그대로 쓰고, 개인정보 가림 표시([이름] 등)는 흐리게
// - 정보가 없는 제목(한글 3자 이하, '민원서'처럼 이름뿐)은 본문 앞 40자를 덧붙임
// - 전체 제목은 마우스를 올리면(titleAttr)
import * as React from "react";

const MASKT = /\[(?:이름|민원번호|전화|주소|이메일|직원)\]/g;
export const weakTitle = (t: string) =>
  (String(t).match(/[가-힣]/g) || []).length <= 3 || /^(?:민원|민원서|질의서|문의|질의|건의|문의드립니다|민원입니다)[.!?\s]*$/.test(String(t).trim());
const squash = (s: unknown) => String(s || "").replace(/\s+/g, " ");

export const titleAttr = (r: { id: string; title: string; body?: string }) =>
  `${r.id} ${r.title}${weakTitle(r.title) ? ` — 본문: ${squash(r.body).slice(0, 60)}` : ""}`;

export function CaseTitle({ title, body }: { title: string; body?: string | null }) {
  const t = String(title || ""), parts: React.ReactNode[] = [];
  let pos = 0;
  for (const m of t.matchAll(MASKT)) {
    parts.push(t.slice(pos, m.index));
    parts.push(<span key={m.index} data-masked="" className="font-normal text-g700" title="원본 제목 그대로예요. 개인정보를 가린 곳">{m[0]}</span>);
    pos = (m.index ?? 0) + m[0].length;
  }
  parts.push(t.slice(pos));
  return (
    <>
      {parts}
      {body != null && weakTitle(t) ? <span data-titlehint="" className="font-normal text-g700">{` — ${squash(body).slice(0, 40)}`}</span> : null}
    </>
  );
}
