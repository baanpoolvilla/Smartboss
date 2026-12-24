"use client";

import { useTranslations } from "next-intl";
import { createContext, useContext } from "react";
import { CircleHelp } from "lucide-react";
import { useShellTx } from "@/lib/area-tx/shell";

export const TOUR_MENU_EVENT = "sb-tour-menu";

/**
 * layout เป็นคนบอก · available = บัญชีนี้มีบทเรียนให้เลือก (คนงาน/ผู้ให้บริการระบบไม่มี)
 * icon = ขึ้นปุ่มบนแถบบน: เฉพาะคนใหม่ที่ยังเรียนไม่จบสักเรื่อง (ผู้ใช้ 15/12/2569) — เรียนแล้วปุ่มหาย เปิดใหม่ได้ที่หน้าบัญชี
 */
const TourAvailable = createContext({ available: false, icon: false });
export const TourAvailableProvider = TourAvailable.Provider;

/**
 * ปุ่มสอนการใช้งานบนแถบบน ข้างกระดิ่ง (ผู้ใช้ 14/12/2569 — เดิมเป็นปุ่มลอยมุมจอ "มันรกตา")
 * กดแล้ว GuidedTour เปิดเมนูเลือกเรื่องใต้แถบ
 */
export function TourButton() {
  const tx = useShellTx();
  if (!useContext(TourAvailable).icon) return null;
  return (
    <button
      type="button"
      data-testid="tour-help"
      aria-label={tx.raw("k134")}
      title={tx.raw("k134")}
      onClick={() => window.dispatchEvent(new CustomEvent(TOUR_MENU_EVENT))}
      className="relative rounded-full p-2 text-(--app-strong) transition-colors hover:bg-(--bg-soft)"
    >
      <CircleHelp className="h-5 w-5" />
    </button>
  );
}

/** หน้าบัญชี: ทางเปิดเรียนอีกครั้ง */
export function TourReplayRow() {
  const tr = useTranslations("tourRow");
  if (!useContext(TourAvailable).available) return null;
  return (
    <button
      type="button"
      data-testid="tour-replay"
      onClick={() => window.dispatchEvent(new CustomEvent(TOUR_MENU_EVENT))}
      className="flex w-full items-center justify-between rounded-lg border border-(--line) px-3 py-2.5 text-sm font-medium text-(--ink) hover:bg-(--bg-soft)"
    >
      <span className="inline-flex items-center gap-2">
        <CircleHelp className="h-4 w-4" /> {tr("replay")}
      </span>
      <span className="text-(--ink-soft)">›</span>
    </button>
  );
}
