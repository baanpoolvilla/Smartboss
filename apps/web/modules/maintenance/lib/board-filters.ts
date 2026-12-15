/** ตัวกรองในแผ่นตัวกรองบอร์ดแจ้งซ่อม (ผู้ใช้ 15/12/2569 — ให้ผู้ดูแลบ้านดูได้ง่าย) · วันเทียบตามเวลาไทย */
export type KindFilter = "all" | "repair" | "pm";
export type DueFilter = "all" | "late" | "today" | "week";

export const KIND_OPTIONS: { key: KindFilter; label: string }[] = [
  { key: "all", label: "ทั้งหมด" },
  { key: "repair", label: "แจ้งซ่อม" },
  { key: "pm", label: "งานประจำ (PM)" },
];
export const DUE_OPTIONS: { key: DueFilter; label: string }[] = [
  { key: "all", label: "ทั้งหมด" },
  { key: "late", label: "เลยกำหนด" },
  { key: "today", label: "ครบวันนี้" },
  { key: "week", label: "ครบใน 7 วัน" },
];

export const asKind = (v: unknown): KindFilter => (v === "repair" || v === "pm" ? v : "all");
export const asDue = (v: unknown): DueFilter => (v === "late" || v === "today" || v === "week" ? v : "all");

export interface FilterRow {
  isPm?: boolean;
  status?: string;
  dueDateIso?: string | null;
  reviewWaitsMe?: boolean;
}

const dayNumber = (d: Date) => Math.floor((d.getTime() + 7 * 3_600_000) / 86_400_000);

/** กำหนดส่งดูเฉพาะใบที่ยังไม่ปิด — แถวเบาของคอลัมน์เสร็จแล้วไม่มี status จึงหลุดออกเมื่อกรองกำหนดส่ง */
export function matchesBoardFilter(w: FilterRow, f: { kind: KindFilter; due: DueFilter; review: boolean }, now: Date): boolean {
  if (f.kind !== "all" && !!w.isPm !== (f.kind === "pm")) return false;
  if (f.review && !w.reviewWaitsMe) return false;
  if (f.due === "all") return true;
  if ((w.status !== "open" && w.status !== "in_progress") || !w.dueDateIso) return false;
  const left = dayNumber(new Date(w.dueDateIso)) - dayNumber(now);
  if (f.due === "late") return left < 0;
  return f.due === "today" ? left === 0 : left >= 0 && left < 7;
}
