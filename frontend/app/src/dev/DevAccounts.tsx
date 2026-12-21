// 시연·개발용: 로그인 화면의 '계정 골라 바로 들어가기'(가상 계정 GET /api/accounts, 서버 backend/api/dev.py). 기관 로그인을 붙이면 뺌
import * as React from "react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dev } from "@/dev/Dev";

export function DevAccounts({ onPick }: { onPick: (id: string) => void }) {
  const [acc, setAcc] = React.useState<{ id: string; name: string }[]>([]);
  React.useEffect(() => { fetch("/api/accounts").then((r) => (r.ok ? r.json() : [])).then((d) => setAcc(Array.isArray(d) ? d : [])).catch(() => setAcc([])); }, []);
  if (!acc.length) return null;
  return (
    <div className="border-t border-[#e3e6ea] pt-3">
      <span id="acct-label" className="mb-1 block text-xs text-g700">계정 골라 바로 들어가기<Dev /></span>
      <Select value="" onValueChange={onPick}>
        <SelectTrigger aria-labelledby="acct-label" className="h-9 w-full bg-white text-g900"><SelectValue placeholder="계정 고르기" /></SelectTrigger>
        <SelectContent position="popper" side="bottom" align="start">
          {acc.map((a) => <SelectItem key={a.id} value={a.id}>{a.id} · {a.name}</SelectItem>)}
        </SelectContent>
      </Select>
    </div>
  );
}
