"use client";

import { createContext, useContext, type ReactNode } from "react";
import type { Sticker } from "@/modules/report_task/types";

/**
 * สติกเกอร์บนการ์ดบอร์ดแจ้งซ่อม (ผู้ใช้ 13/12/2569 "เพิ่มทั้ง PR/PO และบอร์ดแจ้งซ่อม")
 * หน้าเพจ (server) บอกว่าคนที่ดูให้คะแนนได้ไหม (หัวหน้า/เจ้าของในรายชื่อพนักงาน) + ชุดสติกเกอร์ของบริษัท
 * ไม่มี provider = ไม่มีปุ่ม (ที่อื่นที่ใช้การ์ดเดียวกันไม่เปลี่ยน)
 */
export interface WoStickerConfig {
  canSticker: boolean;
  stickers: Sticker[];
  viewerId: string;
}

const Ctx = createContext<WoStickerConfig | null>(null);

export function WoStickerProvider({ value, children }: { value: WoStickerConfig; children: ReactNode }) {
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useWoStickerConfig(): WoStickerConfig | null {
  return useContext(Ctx);
}
