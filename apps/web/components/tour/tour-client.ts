"use client";

/**
 * เริ่ม/หยุดทัวร์สอนใช้งานบนหน้าจริง (13/12/2569) — สถานะเก็บใน localStorage ของเครื่อง
 * ตัวแสดงผลอยู่ที่ components/tour/guided-tour.tsx (ฝังใน shell layout ทุกหน้า)
 */
export const TOUR_KEY = "sb-guided-tour";
export const TOUR_EVENT = "sb-guided-tour";

export interface TourState {
  id: string;
  /** ลำดับจุด (นับรวมทุกขั้นของทัวร์) */
  i: number;
  /** กลับไปหน้านี้เมื่อจบทัวร์ */
  returnTo?: string;
}

export function readTour(): TourState | null {
  try {
    const raw = localStorage.getItem(TOUR_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as TourState;
    return s && typeof s.id === "string" && typeof s.i === "number" ? s : null;
  } catch {
    return null;
  }
}

export function writeTour(s: TourState | null) {
  try {
    if (s) localStorage.setItem(TOUR_KEY, JSON.stringify(s));
    else localStorage.removeItem(TOUR_KEY);
  } catch {
    /* โหมดส่วนตัวบางเบราว์เซอร์เขียนไม่ได้ — ทัวร์ยังเดินได้ในหน้านี้ */
  }
  window.dispatchEvent(new CustomEvent(TOUR_EVENT, { detail: s }));
}

/** เริ่มทัวร์ — step = ขั้นที่เริ่ม (index ของ GuideStep) แปลงเป็นจุดในตัวแสดงผล */
export function startGuidedTour(id: string, opts: { step?: number; returnTo?: string } = {}) {
  window.dispatchEvent(new CustomEvent(`${TOUR_EVENT}:start`, { detail: { id, step: opts.step ?? 0, returnTo: opts.returnTo } }));
}
