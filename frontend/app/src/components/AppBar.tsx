// 세 화면 공통 틀(12-05 plan_1205b 조각 A): 위 시연용 띠 한 줄 | 왼쪽 메뉴(채널톡·Intercom 받은편지함 문법).
//  - 메뉴: 화면 이동(아이콘+이름)만. 12-09 사용자 1: 왼쪽 메뉴는 모든 쪽에 같은 전체 메뉴 — 받은 민원에서만 보이던 진행 단계·소관 사업·처리 부서별 숫자 거르기는 뺌
//    (기관 요구 1의 현황 숫자를 어디에 둘지는 나중에, useCounts는 남겨 둠). 부서 사람에게는 목록 셋(내 담당·부서·지난 민원) 단추, 화면은 아직 없음
//  - 맨 위 로고는 뺌(12-09 사용자 1). 아래: 알림, 사용법, 가상 상태 처음으로, 맨 끝에 프로필(가상 로그인 상자, 역할(시연용) 고르기도 그 안). 드물게 쓰는 것은 아래로 모아 위 줄에서 뺌(진단 P1 '작은 링크 무더기')
//  - 위 줄 가로 탭(옛 조각 3)은 걷음. nav[aria-label="화면"]과 막힌 탭의 aria-disabled는 그대로(점검 걸이)
/* eslint-disable @typescript-eslint/no-explicit-any */
import * as React from "react";
import { ArchiveIcon, FilePlusIcon, XIcon, CircleHelpIcon, DownloadIcon, FilePenLineIcon, InboxIcon, LayoutDashboardIcon, ListTodoIcon, ActivityIcon, CalendarClockIcon, RefreshCwIcon, RotateCcwIcon, UserRoundIcon, UsersRoundIcon } from "lucide-react";
import { Profile } from "@/components/Profile";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { DEV, F, SERVER_FEEDBACK, isDesk, personMode, store } from "@/lib/staff";
import { pushRecent, removeRecent, useRecent } from "@/lib/recent";
import { inboxFilter } from "@/lib/inboxFilter";
import { hrefOf, type Route } from "@/lib/route";
import { DESK_LISTS, DUE_SUBS, TODO_Q, deskMenuCounts } from "@/screens/Home";
import { Bell } from "@/components/Bell";
import { SaveLog } from "@/components/SaveLog";
import { Dev } from "@/dev/Dev";
import { ResetFlow } from "@/dev/ResetFlow";

// 사용법(조각 8, 반대검토 #29): 처음 한 번 저절로 뜨지 않고 메뉴 아래 '사용법'에서만 연다
const GUIDE: [string, string][] = [  // 12-21 사용자 1: 지금 흐름(DB 서버·lawflow)에 맞게 다시 씀. 원본은 docs/담당자_사용법.md
  ["처리 흐름", "새로 들어옴 → 부서 배정 → 담당자 배정 → 답변 작성 → 제출 → 승인 → 답변됨 순서로 가요. 배정·제출·보완 요청·확정은 사람만 하고, 누가 언제 했는지 DB에 남아요."],
  ["고객소통처", "새 민원을 열어 '부서 배정'으로 부서를 정해요. 업무 외 민원은 '안내 확정'으로 끝내요. 부서가 낸 초안은 읽고 '보완 요청'(메모 필수) 또는 '최종 확정'을 고르고, 회신을 보냈으면 '답변됨으로'를 눌러요. AI 결과는 고치지 않고 읽기만 해요."],
  ["부서 담당자", "'민원 담당하기'로 내 담당을 만들어요. 우리 일이 아니면 '반려하기'로 고객소통처에 돌려보내요. 확인과 수정을 마치면 '초안 제출'을 누르고, 보완 요청이 오면 메모를 보고 고쳐 다시 내요."],
  ["검토 화면", "창 둘에 원문·요지·업무 판정·법령·참고 자료·과거 민원·초안·검토 가운데 하나씩 골라 나란히 봐요. 보통 왼쪽에 원문이나 법령, 오른쪽에 초안을 둬요."],
  ["AI 결과 고치기", "요지·업무 판정·법령 창 아래에서 고쳐요. 고치면 그 결과를 쓴 다음 단계 창 위에 주황 알림이 뜨고, 제목 줄 '모델 돌리기'로 그 단계부터 다시 돌리면 사라져요. 내가 맡아 처리 중인 민원만 고칠 수 있어요."],
  ["초안", "'수정'을 눌러 고쳐요. 빈칸이나 확인 필요가 남은 문단은 주황, AI가 쓴 그대로인 답은 파란 세로줄이에요. 범위를 좁히는 조문, 다른 기관 소관, 직접 확인해야 아는 사실은 꼭 다시 봐요."],
];

function RailButton({ icon: Icon, children, ...rest }: { icon: React.ComponentType<{ className?: string }>; children: React.ReactNode } & React.ButtonHTMLAttributes<HTMLButtonElement> & Record<`data-${string}`, string | undefined>) {
  return (
    <button type="button" {...rest}
      className={cn("flex h-8 w-full items-center gap-2 rounded-md px-2.5 text-left text-[0.8125rem] text-g800 hover:bg-[#e9ecf0] hover:text-g900 data-[state=open]:bg-[#e9ecf0]", rest.className)}>
      <Icon aria-hidden className="size-4 shrink-0 text-g700" />{children}
    </button>
  );
}

function Guide() {
  return (
    <Popover>
      <PopoverTrigger asChild><RailButton icon={CircleHelpIcon} data-guide-open="">사용법</RailButton></PopoverTrigger>
      <PopoverContent side="right" align="end" className="w-[27.5rem] space-y-2.5 p-5" data-guide="">
        <p className="text-base font-semibold text-g900">이 화면은 이렇게 쓰시면 돼요</p>
        <p className="text-sm leading-[1.6] text-g800">AI가 민원의 요지를 잡고 법령·참고 자료·과거 민원을 찾아 답변 초안을 써 두었어요. 담당자가 확인하고 고친 뒤 제출하면 고객소통처가 확정해요. 고친 내용은 서버에 저장돼 다른 사람도 같은 것을 봐요.</p>
        <dl className="space-y-1.5">
          {GUIDE.map(([k, t]) => (<div key={k}><dt className="text-xs font-semibold text-g900">{k}</dt><dd className="text-sm leading-[1.6] text-g800">{t}</dd></div>))}
        </dl>
      </PopoverContent>
    </Popover>
  );
}



// 옛 화면(demo_flow.js 띠)과 같은 뜻. 기관 회신 1항 "화면 위에 늘 표시". 역할이 로그인이 아니라는 말은 역할 고르기 옆으로 옮김
export const BAND_TEXT = "시연용 화면입니다. 진행상태·역할·알림·내부 회신기한은 시연용 값이고, 민원·요지·근거·초안·소관 사업 분류는 실제 처리 결과입니다.";  // 12-09 사용자 1: 부서 화면에서 배정 안내 뺌

export function DemoBand() {
  return (
    <div role="note" aria-label="시연용 안내" data-demo-band="" className="shrink-0 truncate border-b border-[#e3e6ea] bg-[#f6f7f9] px-5 py-1 text-xs text-g700" title={BAND_TEXT}>
      {BAND_TEXT}<Dev />
      {SERVER_FEEDBACK ? <span data-dev-band="" className="ml-2 font-semibold text-g900">개발 모드(?dev): 복사·안 씀 기록을 서버(/api/feedback)로 보냅니다.</span> : null}
    </div>
  );
}

// 소관 사업 이름(옛 demo_flow.js:51과 같은 글)
export const BIZ: [string, string][] = [["이력", "이력관리"], ["등급", "등급판정·품질평가"], ["유통정보", "유통조사·정보"], ["기타", "기타·업무 외"]];
export const bizName = (b: string) => (BIZ.find(([k]) => k === b) || [b, b])[1];


// 12-09 사용자 1: 메뉴 너비 256(옛 232). 끌어서 조절은 넣었다가 뺌
type Tab = { key: "inbox" | "review" | "past" | "feedback"; label: string; href: string | null; why?: string; icon: React.ComponentType<{ className?: string }> };

export function SideNav({ route, role, lastCid, flow }: { route: Route; role: string; lastCid: string | null; flow: any }) {
  const desk = isDesk(role);
  const person = personMode(flow, role);
  const home = desk ? "대시보드" : person ? "나의 업무" : "받은 민원";  // 12-11 사용자 1: 고객소통처 홈 = 대시보드  // 12-11 사용자 1: 부서 사람 홈 이름(화면 제목과 같게)
  const tabs0: Tab[] = [
    { key: "inbox", label: home, href: "#/inbox", icon: desk ? LayoutDashboardIcon : InboxIcon },
    { key: "review", label: "검토 중인 민원", href: lastCid ? `#/review/${lastCid}` : "#/review", icon: FilePenLineIcon },  // 12-11 사용자 1: 고른 민원이 없어도 눌리고 빈 자리에 안내
    // 12-11 사용자 1: '확정' 칸을 '과거 민원'으로 바꿈 — 모든 부서가 같이 보는 처리 끝난 민원 목록(부서 목록의 '처리 완료 민원'을 올려 합침).
    //  확정 작업은 나중에 '검토 중인 민원' 화면으로 합침(12-11 사용자 1). 고객소통처도 민원을 누르면 검토 화면으로 감(옛 확정 화면 안 씀)
    { key: "past", label: "과거 민원", href: "#/list/past", icon: ArchiveIcon },
    // 12-07 사용자 2: 환류는 기관이 추후에 하기로 해 이번 범위에서 뺌 — 메뉴는 ?dev에서만(코드·저장 층은 그대로)
    ...(DEV ? [{ key: "feedback" as const, label: "환류(개발)", href: desk ? "#/feedback" : null, why: "환류는 고객소통처가 해요", icon: RefreshCwIcon }] : []),
  ];
  // 12-11 사용자 1: 로그아웃이면 화면 이동 단추를 모두 막음(본문은 로그인 안내만)
  const tabs: Tab[] = flow.user ? tabs0 : tabs0.map((t) => ({ ...t, href: null, why: "로그인하면 열려요" }));
  // 12-09 사용자 1: 부서 사람 메뉴에 목록 셋(내 담당·부서·지난 민원). 12-11: 누르면 #/list/<key>로 그 목록 화면.
  //  지난 민원 = 이 화면 흐름에서 처리 완료된 민원(lawflow로 돌린 민원, screens/Past.tsx)
  const lists = React.useMemo(() => {
    // 12-11 사용자 1: 고객소통처 '목록' = 대시보드 판마다 한 화면(screens/Home.tsx DESK_LISTS). 숫자는 할 일·기한에만
    if (desk && flow.user) {
      const c = deskMenuCounts(flow), icon = { status: ActivityIcon, due: CalendarClockIcon };
      const at = (key: string, q: Record<string, string[]>) => route.name === "list" && route.key === key && JSON.stringify(route.q || {}) === JSON.stringify(q);
      const subQ = (q: Record<string, string[]>) => at("due", q);
      const todo = TODO_Q();
      return [...DESK_LISTS.flatMap(([key, label]) => [
        { key, label, n: c[key] as number | undefined, icon: icon[key] as typeof ActivityIcon | null, sub: false, href: `#/list/${key}`, on: route.name === "list" && route.key === key && !DUE_SUBS.some(([, , q]) => subQ(q)) && !(key === "status" && at("status", todo)) },
        // 내가 할 일(처리 현황 바로 아래, 같은 층): 처리 현황 + 상태 필터 5개
        ...(key === "status" ? [{ key: "todo", label: "내가 할 일", n: c.todo as number | undefined, icon: ListTodoIcon as typeof ActivityIcon | null, sub: false, href: hrefOf({ name: "list", key: "status", q: todo }), on: at("status", todo) }] : []),
        // 하위 목차(기한 임박 아래): 아이콘 없이 들여씀, 누르면 기한 임박 + 그 기한 필터
        ...(key === "due" ? DUE_SUBS.map(([lab, k, q]) => ({ key: `due-${k}`, label: lab, n: c[k] as number | undefined, icon: null, sub: true, href: hrefOf({ name: "list", key: "due", q }), on: subQ(q) })) : []),
      ]),
        // 12-13 사용자 1: 민원 넣기(고객소통처만) — 누르면 본문에 넣기 칸(screens/Intake.tsx)
        { key: "intake", label: "민원 넣기", n: undefined as number | undefined, icon: FilePlusIcon as typeof ActivityIcon | null, sub: false, href: "#/intake", on: route.name === "intake" }];
    }
    if (!person) return null;
    const its = Object.values(flow.items || {}).filter((it: any) => it.dept === role) as any[];
    const open = its.filter((it) => !F.G.CLOSED.includes(it.status));
    return [
      { key: "mine", label: "내 담당 민원", n: open.filter((it) => it.owner === flow.user).length, icon: UserRoundIcon, sub: false, href: "#/list/mine", on: route.name === "list" && route.key === "mine" },
      { key: "team", label: "부서 민원", n: open.length, icon: UsersRoundIcon, sub: false, href: "#/list/team", on: route.name === "list" && route.key === "team" },  // 12-11 사용자 1: 부서 목록은 내 것 포함
    ];
  }, [desk, person, flow, role, route]);
  // 12-11 사용자 1: 최근 열어본 민원 — 내 담당(검토 화면) / 지난 민원(처리 완료 한 건 화면) 따로. 연 화면을 여기서 기록
  // 12-12 사용자 1: 고객소통처 계정도 최근 연 민원을 둠 — 고객소통처는 모든 민원을 검토 화면으로 여니 담당·상태 거르지 않고 '최근 연 민원' 한 칸(저장 칸은 mine 그대로)
  const user: string | null = person || desk ? flow.user : null;
  const openCid = route.name === "review" || route.name === "past" ? route.cid : null;
  React.useEffect(() => {
    if (!user || !openCid) return;
    const it = (flow.items || {})[openCid] || {};
    if (route.name === "review" && (desk || (it.owner === user && !F.G.CLOSED.includes(it.status)))) pushRecent(user, "mine", openCid);
    if (route.name === "past" && F.G.CLOSED.includes(it.status)) pushRecent(user, "past", openCid);
  }, [user, desk, route.name, openCid]);  // eslint-disable-line react-hooks/exhaustive-deps
  const recent = useRecent(user);  // 12-20: 목록 행이 없을 수 있어 볼 수 있나는 흐름 상태로, 제목은 store.titleOf(서버 /api/titles)
  const recentGroups = desk && user ? ([
    { kind: "mine", label: "최근 연 민원", to: "review", cids: recent.mine.filter((c) => (flow.items || {})[c]) },
    { kind: "past", label: "최근 연 과거 민원", to: "past", cids: recent.past.filter((c) => (flow.items || {})[c] && F.G.CLOSED.includes(((flow.items || {})[c] || {}).status)) },
  ] as const) : person ? ([
    { kind: "mine", label: "최근 연 내 담당 민원", to: "review", cids: recent.mine.filter((c) => { const it = (flow.items || {})[c] || {}; return !!(flow.items || {})[c] && it.owner === user && !F.G.CLOSED.includes(it.status); }) },
    { kind: "past", label: "최근 연 과거 민원", to: "past", cids: recent.past.filter((c) => (flow.items || {})[c] && F.G.CLOSED.includes(((flow.items || {})[c] || {}).status)) },  // 12-11: 과거 민원은 모든 부서가 봄
  ] as const) : null;
  return (
    <aside aria-label="메뉴" className="relative flex w-[16rem] shrink-0 flex-col border-r border-[#e3e6ea] bg-[#f6f7f9]">
      <div className="min-h-0 flex-1 overflow-y-auto px-3 pt-3 pb-3">
        <nav aria-label="화면" className="space-y-0.5">
          {tabs.map((t) => {
            const on = t.key === "past" ? route.name === "past" || (route.name === "list" && route.key === "past") : route.name === t.key, Icon = t.icon;
            const cls = "flex h-9 items-center gap-2.5 rounded-md px-2.5 text-sm";
            if (!t.href) return (
              <span key={t.key} aria-disabled="true" title={t.why} className={cn(cls, "cursor-not-allowed text-g400")}>
                <Icon aria-hidden className="size-[1.125rem] shrink-0" />{t.label}
              </span>
            );
            return (
              <div key={t.key}>
                <a href={t.href} aria-current={on ? "page" : undefined} onClick={() => { if (t.key === "inbox") inboxFilter.set(null); }}
                  className={cn(cls, on && t.key !== "inbox" ? "bg-[#e4e8ee] font-semibold text-g900" : "text-g800 hover:bg-[#e9ecf0] hover:text-g900", on && "font-semibold text-g900")}>
                  <Icon aria-hidden className={cn("size-[1.125rem] shrink-0", on ? "text-g900" : "text-g700")} />
                  <span className="flex-1">{t.label}</span>
                </a>
              </div>
            );
          })}
        </nav>
        {lists ? (
          <div className="mt-5 border-t border-[#e3e6ea] pt-3" data-list-menu="">
            <p className="px-2.5 pb-1 text-xs font-semibold text-g700">목록</p>
            {lists.map((l) => (
              <a key={l.key} href={l.href} data-list-key={l.key} aria-current={l.on ? "page" : undefined}
                className={cn("flex h-8 w-full items-center gap-2 rounded-md pr-[0.9375rem] text-left text-sm text-g800 hover:bg-[#e9ecf0] hover:text-g900", l.sub ? "h-7 pl-14 text-[0.8125rem]" : "pl-5",
                  l.on && "bg-[#e4e8ee] font-semibold text-g900")}>
                {l.icon ? <l.icon aria-hidden className="size-4 shrink-0 text-g700" /> : null}
                <span className="min-w-0 flex-1 truncate">{l.label}</span>
                {l.n != null ? <span className="text-xs tabular-nums text-g700">{l.n}</span> : null}
              </a>
            ))}
          </div>
        ) : null}
        {/* 12-11 사용자 1: 두 묶음은 목차 안 목차가 아니라 아예 따로(목록 묶음과 같은 모양) */}
        {recentGroups ? recentGroups.map((g) => (
              <section key={g.kind} aria-labelledby={`recent-${g.kind}-h`} className="mt-5 border-t border-[#e3e6ea] pt-3" data-recent={g.kind}>
                <p id={`recent-${g.kind}-h`} className="px-2.5 pb-1 text-xs font-semibold text-g700">{g.label}</p>
                {/* 12-11 사용자 1: 비어도 '없음' 글자 없이 빈 자리(줄 두 칸 높이)로 묶음 사이를 띄움 */}
                {g.cids.length ? (
                  <ul className={cn("mt-0.5", g.kind === "mine" ? "min-h-30" : "min-h-16")}>
                    {g.cids.map((c) => {
                      const on = (route.name === "review" || route.name === "past") && route.name === g.to && route.cid === c;
                      return (
                        <li key={c} className="group/rc relative">
                          <a href={`#/${g.to}/${c}`} aria-current={on ? "page" : undefined} title={`${c} ${store.titleOf(c)}`}
                            className={cn("flex h-8 items-center gap-2 rounded-md pr-8 pl-5 text-sm text-g800 hover:bg-[#e9ecf0] hover:text-g900", on && "bg-[#e4e8ee] font-semibold text-g900")}>
                            <span className="shrink-0 text-xs tabular-nums text-g700">{c}</span>
                            <span className="min-w-0 flex-1 truncate">{store.titleOf(c)}</span>
                          </a>
                          {/* 12-11 사용자 1: 줄마다 ×로 직접 빼기(마우스 올리거나 키보드로 들어가면 보임) */}
                          <button type="button" onClick={() => removeRecent(user, g.kind, c)} aria-label={`${c} 최근 목록에서 빼기`} title="목록에서 빼기"
                            className="absolute top-1/2 right-1.5 flex size-6 -translate-y-1/2 items-center justify-center rounded text-g700 opacity-0 hover:bg-[#dde2e8] hover:text-g900 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-blue group-hover/rc:opacity-100">
                            <XIcon aria-hidden className="size-3.5" />
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                ) : <div aria-hidden className={cn("mt-0.5", g.kind === "mine" ? "h-30" : "h-16")} />}
              </section>
        )) : null}
      </div>
      <div className="shrink-0 border-t border-[#e3e6ea] px-3 py-1.5">
        <Bell flow={flow} role={role} />
        <Guide />
        <ResetFlow><RailButton icon={RotateCcwIcon} data-reset-flow="">상태 처음으로<Dev /></RailButton></ResetFlow>
        <SaveLog flow={flow} role={role} trigger={(t) => <RailButton icon={DownloadIcon} data-save-log="" {...t} className={t.disabled ? "cursor-not-allowed opacity-50 hover:bg-transparent" : undefined}>기록 내려받기(세 판·판단)</RailButton>} />
      </div>
      <div className="shrink-0 border-t border-[#e3e6ea]">
        <Profile />
      </div>
    </aside>
  );
}
