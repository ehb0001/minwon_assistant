// 가상 로그인(12-09 사용자 1): 왼쪽 메뉴 맨 아래 프로필 칸. 누르면 프로필 위로 상자가 뜬다.
//  - 계정은 부서마다 하나(u01 고객소통처, u02… 처리 부서, store.accounts()). 아이디만 맞으면 들어가고 비밀번호는 확인하지 않는다(백엔드와 함께 나중에).
//  - 들어가면 역할 = 그 계정의 부서, 첫 화면 '할 일' = 담당자(owner)가 나인 민원.
//  - 옛 '역할(시연용)' 고르기는 '시연 계정' 고르기로 바꿈(누르면 그 계정으로 바로 들어감).
import * as React from "react";
import { UserRoundIcon } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { store, useSnap } from "@/lib/staff";
import { inboxFilter } from "@/lib/inboxFilter";
import { Dev } from "@/dev/Dev";

type Account = { id: string; name: string; dept: string };

/** POST /api/login {id} → 성공이면 페이지를 다시 열어(main.tsx boot) 그 사람이 볼 수 있는 자료만 받음. 반환: 실패 까닭 글 또는 null */
async function loginAndReload(id: string): Promise<string | null> {
  try {
    const r = await fetch("/api/login", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: String(id || "").trim().toLowerCase() }) });
    if (!r.ok) return r.status === 404 || r.status === 400 ? "없는 아이디예요" : `서버가 받지 않았어요(${r.status})`;
  } catch { return "서버에 연결하지 못했어요"; }
  location.hash = "#/inbox"; location.reload();
  return null;
}

export function Profile() {
  const snap = useSnap();
  const [open, setOpen] = React.useState(false);
  const [id, setId] = React.useState("");
  const [err, setErr] = React.useState<string | null>(null);
  const accounts: Account[] = store.accounts();
  const me = accounts.find((a) => a.id === snap.user) || null;

  const enter = async (v: string) => {
    // 12-20: 계정을 바꾸면 볼 수 있는 민원이 달라지므로 페이지를 다시 열어 그 사람 자료만 받음(main.tsx boot)
    inboxFilter.set(null);
    const e = await loginAndReload(v);  // 서버 로그인(POST /api/login) → 다시 열기
    if (e) setErr(e);
  };

  return (
    <Popover open={open} onOpenChange={(o) => { setOpen(o); if (!o) setErr(null); }}>
      <PopoverTrigger asChild>
        <button type="button" data-profile="" aria-label={me ? `${me.name}, 계정 상자 열기` : "로그인 열기"}
          className="flex h-14 w-full shrink-0 items-center gap-2.5 px-5 text-left hover:bg-[#e9ecf0] data-[state=open]:bg-[#e9ecf0]">
          <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-full bg-[#dfe3e8] text-g700">
            <UserRoundIcon className="size-[1.125rem]" />
          </span>
          {me ? (
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold text-g900">{me.name.replace(me.dept + " ", "")}</span>
              <span className="block truncate text-xs text-g700">{me.dept}</span>
            </span>
          ) : <span className="min-w-0 flex-1 text-sm font-semibold text-g900">로그인하세요</span>}
        </button>
      </PopoverTrigger>
      <PopoverContent side="top" align="start" className="w-72 space-y-4" data-login-box="">
        {me ? (
          <div className="space-y-3">
            <div>
              <p className="text-base font-semibold text-g900">{me.name}</p>
              <p className="text-xs text-g700">아이디 {me.id} · {me.dept}</p>
            </div>
            <Button type="button" size="sm" variant="outline" className="w-full" data-logout=""
              onClick={async () => { setOpen(false); await store.logout(); location.hash = ""; location.reload(); }}>로그아웃</Button>
          </div>
        ) : (
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); enter(id); }}>
            <p className="text-base font-semibold text-g900">로그인</p>
            <div className="space-y-1.5"><Label htmlFor="login-id" className="text-xs text-g700">아이디</Label>
              <Input id="login-id" name="id" autoComplete="username" className="h-9" value={id}
                aria-invalid={!!err} aria-describedby={err ? "login-err" : undefined}
                onChange={(e) => { setId(e.target.value); setErr(null); }} /></div>
            <div className="space-y-1.5"><Label htmlFor="login-pw" className="text-xs text-g700">비밀번호</Label>
              <Input id="login-pw" name="pw" type="password" autoComplete="current-password" className="h-9" /></div>
            {err ? <p id="login-err" role="alert" className="text-xs text-[#b42318]">{err}</p> : null}
            <Button type="submit" size="sm" className="w-full">로그인</Button>
            <p className="text-xs text-g700">시연판이라 비밀번호는 확인하지 않아요.<Dev /></p>
          </form>
        )}
        <div className="border-t border-[#e3e6ea] pt-3">
          <span id="acct-label" className="mb-1 block text-xs text-g700">계정 골라 바로 들어가기<Dev /></span>
          <Select value={me ? me.id : ""} onValueChange={enter}>
            <SelectTrigger aria-labelledby="acct-label" className="h-9 w-full bg-white text-g900"><SelectValue placeholder="계정 고르기" /></SelectTrigger>
            <SelectContent position="popper" side="top" align="start">
              {accounts.map((a) => <SelectItem key={a.id} value={a.id}>{a.id} · {a.name}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
      </PopoverContent>
    </Popover>
  );
}
