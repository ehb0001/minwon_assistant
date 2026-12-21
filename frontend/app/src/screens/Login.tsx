// 12-20 사용자 1: 로그인 전 화면. 민원 자료는 로그인 뒤에만 받으므로(GET /api/boot·/api/rows) 로그인 전에는 이 화면만 뜬다.
//  들어가면 페이지를 다시 열어(main.tsx boot) 그 사람이 볼 수 있는 민원만 받는다. 비밀번호는 아직 확인하지 않음(기관 로그인은 기관 쪽에서 붙임)
import * as React from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { DevAccounts } from "@/dev/DevAccounts";

/** POST /api/login {id} → 성공이면 처음 화면으로 다시 열기. 반환: 실패 까닭 글 또는 null */
export async function loginAndReload(id: string): Promise<string | null> {
  try {
    const r = await fetch("/api/login", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: String(id || "").trim().toLowerCase() }) });
    if (!r.ok) return r.status === 404 || r.status === 400 ? "없는 아이디예요" : `서버가 받지 않았어요(${r.status})`;
  } catch (e) { return "서버에 연결하지 못했어요"; }
  location.hash = "#/inbox"; location.reload();
  return null;
}

export function Login() {
  const [id, setId] = React.useState("");
  const [err, setErr] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const go = async (v: string) => { setBusy(true); const e = await loginAndReload(v); if (e) { setErr(e); setBusy(false); } };
  return (
    <main className="grid min-h-screen place-items-center bg-[#f4f5f7] px-4">
      <form className="w-full max-w-sm space-y-4 rounded-lg border border-[#e3e6ea] bg-white p-6" onSubmit={(e) => { e.preventDefault(); go(id); }}>
        <h1 className="text-lg font-semibold text-g900">민원 답변 검토</h1>
        <div className="space-y-1.5"><Label htmlFor="login-id" className="text-xs text-g700">아이디</Label>
          <Input id="login-id" name="id" autoComplete="username" autoFocus className="h-9" value={id}
            aria-invalid={!!err} aria-describedby={err ? "login-err" : undefined} onChange={(e) => { setId(e.target.value); setErr(null); }} /></div>
        <div className="space-y-1.5"><Label htmlFor="login-pw" className="text-xs text-g700">비밀번호</Label>
          <Input id="login-pw" name="pw" type="password" autoComplete="current-password" className="h-9" /></div>
        {err ? <p id="login-err" role="alert" className="text-xs text-[#b42318]">{err}</p> : null}
        <Button type="submit" className="h-9 w-full" disabled={busy || !id.trim()}>{busy ? "들어가는 중…" : "로그인"}</Button>
        <DevAccounts onPick={go} />
      </form>
    </main>
  );
}
