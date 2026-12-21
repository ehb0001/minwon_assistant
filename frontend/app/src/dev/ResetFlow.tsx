// 시연·개발 때만 쓰는 되돌리기(배포 때 이 파일을 뺌): 왼쪽 메뉴 '상태 처음으로' 단추와 주소 끝 #reset
import * as React from "react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { DEMO_MODE, store } from "@/lib/staff";
import { clearRecent } from "@/lib/recent";
import { inboxFilter } from "@/lib/inboxFilter";

// '상태 처음으로' 단추(옛 demo_flow.js:42). 단추 모양(children)은 AppBar의 왼쪽 메뉴 단추: 고친 초안·확인 표시는 그대로, 진행상태·알림만
export function ResetFlow({ children }: { children: React.ReactElement }) {
  const [open, setOpen] = React.useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent side="right" align="end" className="w-80 space-y-3">
        <p className="text-sm leading-[1.6] text-g800">진행상태·알림을 처음 상태로 돌릴까요? 고친 초안·판단 기록은 그대로예요. 역할도 고객소통처로 돌아가요.{(window as any).DEPT_API ? " 개발 서버에서는 고친 값·다시 돌린 결과까지 모두 처음(백업)으로 돌아가고, 모든 계정에 적용되며 로그아웃돼요." : ""}</p>
        <div className="flex gap-2">
          <Button size="sm" onClick={() => { store.resetFlow(); clearRecent(); inboxFilter.set(null); setOpen(false); location.hash = "#/inbox"; }}>처음으로 돌리기</Button>
          <Button size="sm" variant="outline" onClick={() => setOpen(false)}>그만두기</Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

// 주소 끝 #reset: 고친 글·확인 표시·기록·내 연락처를 지우고 처음처럼 연다(옛 화면과 같은 README_시연판.txt 안내, 시연판에서만)
export function resetIfAsked() {
  if (!DEMO_MODE || location.hash !== "#reset") return;
  store.wipeBoard({ contact: true }); history.replaceState(null, "", location.pathname + location.search + "#/inbox"); location.reload();
}
