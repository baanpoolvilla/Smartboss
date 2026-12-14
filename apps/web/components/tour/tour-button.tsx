"use client";

import { createContext, useContext } from "react";
import { CircleHelp } from "lucide-react";

export const TOUR_MENU_EVENT = "sb-tour-menu";

/** บัญชีนี้มีบทเรียนให้เลือกไหม (คนงาน/ผู้ให้บริการระบบไม่มี) — layout เป็นคนบอก */
const TourAvailable = createContext(false);
export const TourAvailableProvider = TourAvailable.Provider;

/**
 * ปุ่มสอนการใช้งานบนแถบบน ข้างกระดิ่ง (ผู้ใช้ 14/12/2569 — เดิมเป็นปุ่มลอยมุมจอ "มันรกตา")
 * กดแล้ว GuidedTour เปิดเมนูเลือกเรื่องใต้แถบ
 */
export function TourButton() {
  if (!useContext(TourAvailable)) return null;
  return (
    <button
      type="button"
      data-testid="tour-help"
      aria-label="สอนการใช้งาน"
      title="สอนการใช้งาน"
      onClick={() => window.dispatchEvent(new CustomEvent(TOUR_MENU_EVENT))}
      className="relative rounded-full p-2 text-(--app-strong) transition-colors hover:bg-(--bg-soft)"
    >
      <CircleHelp className="h-5 w-5" />
    </button>
  );
}
