/* eslint-disable @typescript-eslint/no-explicit-any */
// 초안 줄 읽기(staff_core.js 전역 STAFF_CORE), 단계 이름 꼴, 한국 시각 줄임 표기
declare const STAFF_CORE: any;
export const SC: any = typeof STAFF_CORE !== "undefined" ? STAFF_CORE : (window as any).STAFF_CORE;

export type Step = { key: string; kind: "start" | "out" | "y" | "send"; y?: number; name: string };

export const kst =(iso: string | number | undefined) => iso == null ? "" : new Date(new Date(iso).getTime() + 9 * 3600e3).toISOString().slice(5, 16).replace("T", " ");
