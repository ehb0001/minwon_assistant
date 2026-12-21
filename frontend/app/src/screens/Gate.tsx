// 검토·확정 화면 앞의 문(12-05 plan_1205 조각 3): 없는 민원, 열람 권한 없음(옛 D8과 같은 뜻), 고객소통처 전용 자리를 부서가 열었을 때
/* eslint-disable @typescript-eslint/no-explicit-any */
import * as React from "react";
import { Dev } from "@/dev/Dev";

function Panel({ title, children }: { title: React.ReactNode; children: React.ReactNode }) {
  return (
    <main className="min-h-0 flex-1 overflow-auto bg-white">
      <div className="max-w-[47.5rem] px-6 pt-10 pb-12">
        <h1 className="text-xl font-semibold tracking-[-0.02em] text-g900">{title}</h1>
        <div className="mt-3 space-y-3 text-sm leading-[1.7] text-g800">{children}</div>
      </div>
    </main>
  );
}
const Back = () => <p><a href="#/inbox" className="font-medium text-blue underline-offset-4 hover:underline">받은 민원으로</a></p>;

// 12-11 사용자 1: '검토 중인 민원'을 눌렀는데 연 민원이 없을 때 — 두 창이 뜨는 자리 가운데에 안내
// 12-11 사용자 1: 로그아웃 상태면 본문엔 아무것도 띄우지 않고 로그인만 안내(로그인은 왼쪽 메뉴 맨 아래)
export function LoginFirst() {
  return (
    <main aria-labelledby="login-h" className="flex min-h-0 flex-1 items-center justify-center bg-white px-6">
      <div className="text-center" role="status">
        <h1 id="login-h" className="text-lg font-semibold tracking-[-0.02em] text-g900">로그인이 필요합니다.</h1>
        <p className="mt-2 text-sm text-g700">왼쪽 아래에서 로그인하십시오.</p>
      </div>
    </main>
  );
}

export function NoPick({ home }: { home: string }) {
  return (
    <main aria-labelledby="nopick-h" className="flex min-h-0 flex-1 items-center justify-center bg-white px-6">
      <div className="text-center" role="status">
        <h1 id="nopick-h" className="text-lg font-semibold tracking-[-0.02em] text-g900">선택한 민원이 없습니다.</h1>
        <p className="mt-2 text-sm text-g700">{home === "나의 업무" ? `${home} 또는 '최근 연 내 담당 민원'에서` : `${home}에서`} 민원을 선택하십시오.</p>
        <p className="mt-4 text-sm"><a href="#/inbox" className="font-medium text-blue underline-offset-4 hover:underline">{home}{home.endsWith("업무") ? "로" : "으로"} 이동</a></p>
      </div>
    </main>
  );
}

export function NotFound({ cid }: { cid: string }) {
  return <Panel title={`민원 ${cid}를 찾지 못했어요`}><p>번호를 확인해 주세요. 시연 묶음에서는 발표하지 않는 민원이 빠져 있어요.<Dev /></p><Back /></Panel>;
}

export function NoAccess({ cid }: { cid: string; role?: string }) {
  return (
    <Panel title="열람 권한 없음">
      <p data-no-access="">{cid}는 내 담당 민원이 아니에요. 이 계정으로는 열 수 없어요.</p>
      <p className="text-xs text-g700">시연에서는 위 줄에서 고른 역할로 권한을 가릅니다. 로그인이 아니라 보안 권한은 없어요.<Dev /></p>
      <Back />
    </Panel>
  );
}

export function DeskOnly({ cid, what }: { cid?: string; what?: "feedback" }) {
  if (what === "feedback") {
    return (
      <Panel title="환류는 고객소통처가 해요">
        <p>환류 승인·무작위 다시 보기·환류 창고는 고객소통처가 확인해요.</p>
        <Back />
      </Panel>
    );
  }
  return (
    <Panel title="확정은 고객소통처가 해요">
      <p>부서는 검토 화면에서 답을 다듬어 고객소통처에 제출합니다.</p>
      <p><a href={`#/review/${cid}`} className="font-medium text-blue underline-offset-4 hover:underline">{cid} 검토 화면으로</a></p>
      <Back />
    </Panel>
  );
}
