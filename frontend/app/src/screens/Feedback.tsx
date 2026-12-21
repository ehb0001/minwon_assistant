// 환류 화면(#/feedback, 고객소통처, 12-05 plan_1205 조각 7): 환류 승인 대기 · 무작위 다시 보기 · 환류 창고 상태표 · 판단 기록 내려받기.
// 자리를 따로 둔 까닭: 이 넷은 민원 하나의 일이 아니라 고객소통처가 쌓인 기록 전체를 보는 일이다. 확정 화면은 민원마다 열리고,
// 받은 민원은 241줄 표라 그 아래에 두면 묻힌다. 옛 화면의 현황판 아래 칸(hitl.js BOARD_EXTRA)을 고객소통처 전용 한 자리로 옮겼다.
// 규칙은 다시 쓰지 않는다: 승인 = store.decideFeedback, 무작위 = store.startReread(HITL.pickRandom), 내려받기 = store.payload(옛 download와 같은 꼴),
// 창고 상태는 게시 스냅숏(window.STAFF_HWANRYU, build_staff.py hwanryu_js)을 보이기만 한다. 판정은 site/hwanryu.py 한 곳.
/* eslint-disable @typescript-eslint/no-explicit-any */
import * as React from "react";
import { DownloadIcon } from "lucide-react";
import { Block, Meta, Say } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { F, store, useSnap } from "@/lib/staff";
import { cn } from "@/lib/utils";
import { Dev } from "@/dev/Dev";

const STATUS = ["검증", "미검증", "재검토", "보관"] as const;
const DEV = typeof location !== "undefined" && /[?&]dev\b/.test(location.search);

export function FeedbackScreen() {
  const snap = useSnap();
  const fb: Record<string, any> = snap.hitl.fb || {};
  const pend = Object.entries(fb).filter(([, v]) => v.s === "대기");
  const decided = Object.entries(fb).filter(([, v]) => v.s !== "대기");
  const doneIds = Object.entries(snap.flow.items as Record<string, any>).filter(([, v]) => F.G.CLOSED.includes(v.status)).map(([k]) => k);
  const rr = snap.hitl.reread;
  const [msg, setMsg] = React.useState<{ t: string; bad?: boolean } | null>(null);

  const pick = () => {
    const res = store.startReread();
    if (!res.ok) { setMsg({ t: res.error, bad: true }); return; }
    location.hash = `#/confirm/${res.cid}`;
  };
  const download = async () => {  // 12-20: 기록이 있는 민원만 전체 행을 받아 만듦(store.exportPayload)
    const blob = new Blob([JSON.stringify(await store.exportPayload(), null, 1)], { type: "application/json" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `판단기록_${new Date().toISOString().slice(0, 10)}.json`;
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    setMsg({ t: `판단 기록 ${snap.hitl.log.length}건을 내려받았어요.` });
  };

  return (
    <main aria-labelledby="fb-h" className="min-h-0 flex-1 overflow-auto bg-white">
      <div className="max-w-[82.5rem] space-y-9 px-6 pt-6 pb-16">
        <header className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
          <h1 id="fb-h" className="text-xl font-semibold tracking-[-0.02em] text-g900">환류</h1>
          <p className="text-sm text-g700">확정한 답과 판단 기록이 다음 초안의 재료가 되는 과정을 보는 곳이에요.</p>
          <div className="min-w-0 flex-1"><Say msg={msg} /></div>
        </header>

        <Block id="fb-approve" title={`환류 승인 대기 ${pend.length}건`}
          help={<><p>담당자가 '틀림'으로 판단한 주장이 기댄 과거 답이에요. 승인하면 다음 초안의 참고 묶음에서 '담당자 틀림'으로 표시돼요.</p><p>거절하면 표시하지 않아요. 연습 중 판단은 여기 오지 않아요.</p></>}>
          {pend.length ? (
            <ul className="divide-y divide-line border-y border-line" data-fb-pending={pend.length}>
              {pend.map(([uid, v]) => (
                <li key={uid} data-fb-uid={uid} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2.5">
                  <p className="min-w-0 flex-1 text-sm leading-[1.6] text-g900">
                    <span className="font-semibold tabular-nums">{uid}</span> <span className="text-g700">←</span>{" "}
                    <a href={`#/confirm/${v.from}`} className="font-medium underline-offset-4 hover:underline">{v.from}</a> 요지 {v.y}
                    <span className="block text-g800">{v.reason}</span>
                  </p>
                  <div className="flex gap-2">
                    <Button size="sm" onClick={() => { const res = store.decideFeedback(uid, true); setMsg(res.ok ? { t: `${uid}를 승인했어요. 다음 초안에서 '담당자 틀림'으로 표시돼요.` } : { t: res.error, bad: true }); }}>승인</Button>
                    <Button size="sm" variant="outline" onClick={() => { const res = store.decideFeedback(uid, false); setMsg(res.ok ? { t: `${uid} 표시 요청을 거절했어요.` } : { t: res.error, bad: true }); }}>거절</Button>
                  </div>
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-g800" data-fb-none="">대기 중인 요청이 없어요. 담당자가 지난 답에 기댄 주장을 '틀림'으로 판단하면 여기 올라와요.</p>}
          {decided.length ? <Meta>처리함: 승인 {decided.filter(([, v]) => v.s === "승인").length}건, 거절 {decided.filter(([, v]) => v.s === "거절").length}건</Meta> : null}
        </Block>

        <Block id="fb-reread" title="무작위 다시 보기"
          help={<p>완료한 민원 가운데 날짜로 하나를 골라 다시 읽어요. 드러난 문제를 찾는 읽기예요. 이것으로 AI가 괜찮다고 증명하지는 않아요.</p>}>
          <div className="flex flex-wrap items-center gap-3">
            <Button variant="outline" disabled={!doneIds.length} onClick={pick} data-reread-start="">무작위 다시 보기(완료 {doneIds.length}건 중 오늘 1건)</Button>
            {rr ? <a href={`#/confirm/${rr.cid}`} className="text-sm font-medium text-blue underline-offset-4 hover:underline" data-reread-open={rr.cid}>{rr.cid} 이어서 보기(결과를 아직 남기지 않았어요)</a> : null}
          </div>
        </Block>

        <Block id="fb-store" title="환류 창고(최종 답 쌓기·반영)"
          help={<><p>고리: 판단 기록 내려받기 → 들여오기 → 게시(재검토일·법령 바뀜·계보를 다시 본 뒤 '검증'만) → 다음 초안이 '검증' 답을 과거 답 재료로 써요.</p><p>틀림으로 승인된 답은 재료에서 빠지고, 그 답을 기댄 답은 재검토로 내려가요.</p></>}>
          <Store />
        </Block>

        <Block id="fb-download" title="판단 기록 내려받기">
          <div className="flex flex-wrap items-center gap-3">
            <Button variant="outline" onClick={download} data-download=""><DownloadIcon aria-hidden />이 브라우저의 판단 기록 내려받기(JSON)</Button>
            <p className="text-sm text-g800">판단 기록 {snap.hitl.log.length}건 · 복사 기록 {(snap.log || []).length}건. 환류 들여오기의 유일한 입구예요.</p>
          </div>
          {DEV ? <p className="text-xs text-g700" data-dev="">{store.payload().how}</p> : null}
        </Block>
      </div>
    </main>
  );
}

// 창고 상태표: 게시 스냅숏을 보이기만 한다
function Store() {
  const H2: any = (window as any).STAFF_HWANRYU;
  if (!H2) return <p className="text-sm font-semibold text-g900" data-store-none="">아직 게시된 스냅숏이 이 화면 자료에 없어요. 화면 자료를 게시 스냅숏과 함께 다시 만들면 보여요.</p>;
  const E: [string, any][] = Object.entries(H2.status || {}), cnt: Record<string, number> = {};
  E.forEach(([, s]) => { cnt[s.status] = (cnt[s.status] || 0) + 1; });
  const drift = H2.drift && H2.drift.비율 != null ? Math.round(H2.drift.비율 * 100) : null;
  const amount = (s: any) => (s["고친 양(AI→부서, 부서→최종)"] || []).map((x: number | null) => (x == null ? "-" : `${Math.round((1 - x) * 100)}%`)).join(" · ");
  return (
    <div className="space-y-3" data-store="">
      <p className="text-sm text-g800" data-store-counts="">
        게시 {String(H2.made || "").slice(0, 16).replace("T", " ")}{H2.today ? `(기준일 ${H2.today})` : ""} · {STATUS.map((k) => `${k} ${cnt[k] || 0}`).join(" · ")}
        {drift != null ? <> · 검증 답 중 AI 초안 바탕 <b className="font-semibold text-g900">{drift}%</b>(쏠림 지표)</> : null}
      </p>
      <p className="text-xs text-g700">역할은 시연용 선택값이라 독립 확인(판단 역할 ≠ 확정 역할)은 운영에서 로그인 계정으로 바꿔야 해요.<Dev /></p>
      {E.length ? (
        <table className="w-full table-fixed border-collapse text-sm" data-store-table="">
          <colgroup><col className="w-[10%]" /><col /><col className="w-[4.75rem]" /><col className="w-[22%]" /><col className="w-[15%]" /><col className="w-[11%]" /><col className="w-[11%]" /></colgroup>
          <thead>
            <tr className="text-left text-xs font-semibold text-g700">
              {["창고 답", "물음", "상태", "까닭", "판단 → 확정", "기댄 답(계보)", "고친 양(AI→부서·부서→최종)"].map((h) => (
                <th key={h} scope="col" className="sticky top-0 z-10 border-b border-g300 bg-white px-3 py-2 font-semibold">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {E.map(([uid, s]) => (
              <tr key={uid} data-hw-status={s.status} className="border-b border-line align-top">
                <td className="px-3 py-2.5 tabular-nums text-g900">{uid}{s.판 > 1 ? ` (판 ${s.판})` : ""}</td>
                <td className="px-3 py-2.5 leading-[1.6] text-g800">{s.q || ""}</td>
                <td className={cn("px-3 py-2.5", s.status === "검증" ? "text-g800" : "font-semibold text-g900")}>{s.status}</td>
                <td className="px-3 py-2.5 leading-[1.6] text-g800">{(s.why || []).join(" / ") || "검증 문 모두 넘음"}</td>
                <td className="px-3 py-2.5 text-g800">{`${s.판단 || "?"} → ${s.확정자 || "?"}`}</td>
                <td className="px-3 py-2.5 tabular-nums text-g700">{(s.계보 || []).join(", ")}</td>
                <td className="px-3 py-2.5 tabular-nums text-g700">{amount(s)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : <p className="text-sm text-g800">게시된 창고 답이 아직 없어요.</p>}
      {(H2.flags || []).length ? <p className="text-sm text-g800" data-store-flags="">틀림 표시: {H2.flags.map((f: any) => `${f.uid} ${f.status}`).join(", ")}</p> : null}
    </div>
  );
}

