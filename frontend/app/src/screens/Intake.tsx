// 12-13 사용자 1: 고객소통처 '민원 넣기'(#/intake) — 제목·본문·접수 시각을 넣으면 개발 서버 POST /api/cases(store.intake).
//  서버가 '새로 들어옴'으로 넣고 고객소통처에 '새 민원 접수' 알림을 보낸 뒤 AI를 전 단계(요지 → … → 초안) 돌림(한 건 약 $1·몇 분).
//  넣은 민원은 바로 목록에 '새로 들어옴'으로 뜨고, 열면 도는 단계의 창이 덮여 있음. 단계를 마칠 때마다 결과가 바로 채워짐(run 알림, store.applyPart).
//  실제 기관에서는 민원이 바깥(국민신문고 등)에서 들어오므로 시연용 장치(Dev 표시)
//  시험 민원 고르기(사용자 1: 최종 시연은 시험 민원으로): GET /api/testset의 시험 58건 중 하나를 고르면 제목·본문·접수 시각(원래 접수 시각)을 채움. 고친 뒤 넣어도 됨
/* eslint-disable @typescript-eslint/no-explicit-any */
import * as React from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { store } from "@/lib/staff";
import { Dev } from "@/dev/Dev";

export function IntakeScreen() {
  const [title, setTitle] = React.useState("");
  const [body, setBody] = React.useState("");
  const [at, setAt] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [msg, setMsg] = React.useState<{ ok: boolean; text: string; cid?: string } | null>(null);
  const [tests, setTests] = React.useState<any[] | null>(null);  // 시험 민원(못 받으면 빈 목록)
  const [pick, setPick] = React.useState("");
  React.useEffect(() => {
    fetch("/api/testset", { credentials: "same-origin" }).then((r) => (r.ok ? r.json() : [])).then(setTests).catch(() => setTests([]));
  }, []);
  const choose = (id: string) => {
    setPick(id); const t = (tests || []).find((x) => x.id === id);
    if (t) { setTitle(t.title || ""); setBody(t.body || ""); setAt(t.received_at || ""); setMsg(null); }
  };
  const go = () => {
    setBusy(true); setMsg(null);
    store.intake(title, body, at).then((res: any) => {
      setBusy(false);
      if (!res.ok) { setMsg({ ok: false, text: res.error }); return; }
      setTitle(""); setBody(""); setAt(""); setPick("");
      setMsg({ ok: true, text: `${res.cid} 민원을 넣었습니다. AI가 요지부터 초안까지 돌고 있습니다.`, cid: res.cid });
    });
  };
  return (
    <main aria-labelledby="intake-h" className="min-h-0 flex-1 overflow-auto bg-white" data-intake="">
      <div className="max-w-[51.25rem] px-10 pt-8 pb-14 min-[87.5rem]:px-12">
        <h1 id="intake-h" className="text-2xl font-semibold tracking-[-0.025em] text-g900">민원 넣기<Dev /></h1>
        <p className="mt-1 text-sm text-g700">넣으면 ‘새로 들어옴’으로 목록에 뜨고, AI가 요지부터 초안까지 돌립니다. 한 건에 몇 분 걸립니다.</p>
        <div className="mt-6 space-y-4">
          <label className="block max-w-[35rem]">
            <span className="text-sm font-semibold text-g900">시험 민원에서 고르기</span>
            <select value={pick} onChange={(e) => choose(e.target.value)} disabled={!tests || !tests.length}
              className="mt-1.5 block h-10 w-full rounded-md border border-input bg-white px-3 text-sm text-g900" data-intake-test="">
              <option value="">{tests === null ? "불러오는 중…" : tests.length ? `고르면 아래 칸을 채웁니다(${tests.length}건)` : "시험 민원을 못 불러왔습니다"}</option>
              {(tests || []).map((t) => <option key={t.id} value={t.id}>{t.id} · {t.title}</option>)}
            </select>
          </label>
          <label className="block">
            <span className="text-sm font-semibold text-g900">제목</span>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} className="mt-1.5" data-intake-title="" />
          </label>
          <label className="block">
            <span className="text-sm font-semibold text-g900">본문</span>
            <Textarea value={body} onChange={(e) => setBody(e.target.value)} className="mt-1.5 min-h-64 text-sm leading-[1.7]" data-intake-body="" />
          </label>
          <label className="block max-w-[17.5rem]">
            <span className="text-sm font-semibold text-g900">접수 시각</span>
            <Input value={at} onChange={(e) => setAt(e.target.value)} placeholder="비우면 지금(예 2026-12-13 14:30)" className="mt-1.5" data-intake-at="" />
          </label>
          <div className="flex items-center gap-3 pt-1">
            <Button disabled={busy || !title.trim() || !body.trim()} onClick={go} data-intake-go="">{busy ? "넣는 중…" : "민원 넣기"}</Button>
            {msg ? (
              <p role="status" className={msg.ok ? "text-sm text-g800" : "text-sm text-red-ink"} data-intake-msg="">
                {msg.text}{msg.cid ? <> <a href={`#/review/${msg.cid}`} className="font-medium text-blue underline-offset-4 hover:underline">열어 보기</a></> : null}
              </p>
            ) : null}
          </div>
        </div>
      </div>
    </main>
  );
}
