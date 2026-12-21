// 시연·개발 때만 쓰는 값·기능 표시. 배포 때는 이 표시가 붙은 문구·기능을 뺀다(찾기: <Dev, "(dev)", data-dev)
//  모양: 'AI' 표시(CaseViews By)와 같은 꼴 — 글자 오른쪽 위 작은 글씨, 줄 간격은 그대로. 빨강은 오류·기한 몫이라 안 씀
export const Dev = () => (
  <span data-dev="" title="시연·개발용(배포 때 빠짐)" className="relative -top-[0.55em] ml-0.5 inline-block text-[0.6875rem] font-normal leading-none tracking-normal text-[#8a6a1c]">dev</span>
);

// 표 머리처럼 문자열만 넘기는 곳: 시연·개발용 이름이면 뒤에 dev 표시
export const DEV_HEADS = ["내부 회신기한"];
export const DevText = ({ t }: { t: string }) => <>{t}{DEV_HEADS.includes(t) ? <Dev /> : null}</>;

// 법정 처리기한 = 내부 회신기한 + LEGAL_GAP일로 셈(시연 자료의 처리기한이 2023~2026-01이라 실제 오늘로 재면 다 지남). Home ⑤가 씀
export const LEGAL_GAP = 2;
