// 화면 안 알림(12-05 plan_1205 조각 6, 기관 의견 3·회신 의견 3): 배정·제출·보완 요청·확정·기한 연장·내부 회신기한 임박.
// 왼쪽 메뉴 아래 '알림'을 누르면 사이드바 오른쪽 끝에서 서랍이 나와 본문 위를 덮음(전체 높이, 사용자 1).
//  서랍 = 받은 알림 전체(FLOW.inbox 그대로, 새것 먼저), 읽은 것은 흐리게. 줄을 누르면 읽음으로 하고 그 민원 검토 화면으로, 서랍은 닫힘.
//  닫기: ×·Esc·서랍 밖 누르기·'알림' 다시 누르기. 서랍 자리는 SideNav의 aside(relative) 기준.
//  계산된 기한 알림(내부 회신기한 D-n)은 읽음 표시가 없다.
/* eslint-disable @typescript-eslint/no-explicit-any */
import * as React from "react";
import { BellIcon, Trash2Icon, XIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { F, flowRows, store } from "@/lib/staff";
import { Dev } from "@/dev/Dev";

const noteBy = (n: any) => n.by ? ((store.accounts() as any[]).find((a) => a.id === n.by) || {}).name || n.by : "";
// at = 밀리초(서버·브라우저 Date.now()) → "MM-DD HH:MM" KST
const noteAt = (n: any) => typeof n.at === "number" ? new Date(n.at + 9 * 3600e3).toISOString().slice(5, 16).replace("T", " ") : String(n.at || "");

// 12-16 사용자 1: 서랍 위 책갈피(갈래) — 누르면 그 갈래 알림만
const CATS: { key: string; label: string; test: (k: string) => boolean }[] = [
  { key: "all", label: "전체", test: () => true },
  { key: "assign", label: "배정·접수", test: (k) => /새 민원|재분류/.test(k) },
  { key: "flow", label: "제출·확정", test: (k) => /초안 제출|보완 요청|최종 확정|답변 완료/.test(k) },
  { key: "due", label: "기한", test: (k) => /기한/.test(k) },
  { key: "ai", label: "AI 실행", test: (k) => /모델|반복 의심/.test(k) },
];
const catOf = (k: string) => (CATS.slice(1).find((c) => c.test(k)) || { key: "etc" }).key;
// 계산된 기한 알림은 저장 자리가 없어 이 브라우저에만 지운 표시를 둠
const HID_KEY = "dept.hiddenComputedNotes";
const hidLoad = (): string[] => { try { return JSON.parse(localStorage.getItem(HID_KEY) || "[]"); } catch { return []; } };

export function Bell({ flow, role }: { flow: any; role: string }) {
  const [open, setOpen] = React.useState(false);
  const btn = React.useRef<HTMLButtonElement | null>(null), box = React.useRef<HTMLDivElement | null>(null), closeBtn = React.useRef<HTMLButtonElement | null>(null);
  const [cat, setCat] = React.useState("all");
  const [hidC, setHidC] = React.useState<string[]>(hidLoad);
  const ck = (n: any) => `${n.cid}|${n.kind}`;
  const all: any[] = React.useMemo(() => F.inbox(flow, flowRows(flow), role).filter((n: any) => !(n.computed && hidC.includes(ck(n)))), [flow, role, hidC]);
  const shown = cat === "all" ? all : all.filter((n) => catOf(n.kind) === cat);
  const unread = all.filter((n) => !n.read).length;
  const del = (n: any) => {
    if (n.computed) { const v = [...hidC, ck(n)]; setHidC(v); localStorage.setItem(HID_KEY, JSON.stringify(v)); return; }
    const i = flow.notes.indexOf(n); if (i >= 0) store.hideNote(i);
  };
  React.useEffect(() => {
    if (!open) return;
    closeBtn.current?.focus();
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); btn.current?.focus(); } };
    const down = (e: MouseEvent) => { const t = e.target as Node; if (!box.current?.contains(t) && !btn.current?.contains(t)) setOpen(false); };
    document.addEventListener("keydown", key); document.addEventListener("mousedown", down);
    return () => { document.removeEventListener("keydown", key); document.removeEventListener("mousedown", down); };
  }, [open]);
  const go = (n: any) => {
    if (!n.computed) { const i = flow.notes.indexOf(n); if (i >= 0) store.readNote(i); }
    setOpen(false);
    location.hash = `#/review/${n.cid}`;
  };
  return (
    <>
      <button ref={btn} type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} aria-controls="note-drawer"
        className={cn("flex h-8 w-full items-center gap-2 rounded-md px-2.5 text-left text-[0.8125rem] text-g800 hover:bg-[#e9ecf0] hover:text-g900", open && "bg-[#e9ecf0]")}
        aria-label={unread ? `알림, 읽지 않은 것 ${unread}개` : "알림"} data-bell="" data-unread={unread}>
        <BellIcon aria-hidden className="size-4 shrink-0 text-g700" />
        <span className="flex-1">알림</span>
        {unread ? <span className="rounded-[0.25rem] bg-g900 px-1.5 text-xs font-semibold leading-5 text-white tabular-nums">{unread}</span> : null}
      </button>
      {open ? (
        <div ref={box} id="note-drawer" role="dialog" aria-labelledby="note-drawer-h" data-note-drawer=""
          className="absolute inset-y-0 left-full z-40 flex w-[28.75rem] flex-col border-r border-[#e3e6ea] bg-white shadow-[0.25rem_0_16px_rgba(0,0,0,0.08)]">
          <div className="flex items-center gap-2 border-b border-line px-5 py-3">
            <h2 id="note-drawer-h" className="flex-1 text-base font-semibold text-g900">알림 <span className="text-sm font-normal text-g700">{all.length}건{unread ? ` · 읽지 않은 것 ${unread}건` : ""}</span></h2>
            <button ref={closeBtn} type="button" onClick={() => { setOpen(false); btn.current?.focus(); }} aria-label="알림 닫기" className="rounded-md p-1.5 text-g700 hover:bg-g50 hover:text-g900"><XIcon className="size-4" /></button>
          </div>
          <p className="border-b border-line px-5 py-2 text-xs text-g700">화면 안 알림이에요. 메일·메신저로는 보내지 않아요. 새것 먼저.<Dev /></p>
          <div role="tablist" aria-label="알림 갈래" className="flex gap-1 border-b border-line px-4 pt-2">
            {CATS.map((c) => {
              const cnt = c.key === "all" ? all.length : all.filter((n) => catOf(n.kind) === c.key).length;
              return (
                <button key={c.key} type="button" role="tab" aria-selected={cat === c.key} onClick={() => setCat(c.key)} data-note-cat={c.key}
                  className={cn("-mb-px rounded-t-md border border-b-0 px-2.5 py-1.5 text-xs", cat === c.key ? "border-line bg-white font-semibold text-g900" : "border-transparent bg-g50 text-g700 hover:text-g900")}>
                  {c.label} <span className="tabular-nums">{cnt}</span>
                </button>
              );
            })}
          </div>
          {!shown.length ? <p className="px-5 py-6 text-sm text-g800">{all.length ? "이 갈래에 알림이 없어요." : "받은 알림이 없어요."}</p> : (
            <ul className="min-h-0 flex-1 divide-y divide-line overflow-y-auto">
              {shown.map((n, i) => {
                const full = `${n.cid} ${store.titleOf(n.cid)}`;  // 12-20: 제목은 서버 알림(/api/notes title)·/api/titles에서
                return (
                  <li key={i} className="group relative">
                    <button type="button" onClick={() => go(n)} title={full} data-note-row="" data-read={n.read ? "" : undefined}
                      className="block w-full py-2.5 pl-5 pr-11 text-left hover:bg-g50 focus-visible:bg-g50">
                      <span className="flex items-baseline gap-2 text-xs">
                        <span className={cn("flex-1", n.read ? "text-g700" : "font-semibold text-g900")} data-note-kind="">{n.kind}{n.by ? <span className="font-normal text-g700"> · {noteBy(n)}</span> : null}</span>
                        <span className="shrink-0 text-g700 tabular-nums">{noteAt(n)}</span>
                      </span>
                      <span className={cn("mt-0.5 line-clamp-2 text-sm leading-[1.5]", n.read ? "text-g700" : "text-g800")} data-note-title="">{full}</span>
                    </button>
                    <button type="button" onClick={() => del(n)} aria-label={`알림 지우기: ${n.kind} ${n.cid}`} title="이 알림 지우기" data-note-del=""
                      className="absolute right-3 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-g700 hover:bg-[#e9ecf0] hover:text-g900"><Trash2Icon className="size-4" /></button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      ) : null}
    </>
  );
}
