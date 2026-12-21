// 검토 창: 단계마다 판정·주석과 그 단계에서 고친 기록.
/* eslint-disable @typescript-eslint/no-explicit-any */
import * as React from "react";
import { cn } from "@/lib/utils";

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
