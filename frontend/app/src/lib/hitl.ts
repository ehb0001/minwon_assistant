// hitl_core.js(window 전역 HITL)와 data.js(window.STAFF)를 그대로 쓴다. 판단 규칙은 이 파일에서 바꾸지 않는다.
/* eslint-disable @typescript-eslint/no-explicit-any */
declare const HITL: any;
declare global {
  interface Window { STAFF: any[] }
}

export const H: any = typeof HITL !== "undefined" ? HITL : (window as any).HITL;
