/**
 * กรองด่วนบนบอร์ดแจ้งซ่อม (ผู้ใช้ 15/12/2569 "สถานะล่าสุดปิดอะไรไป · มีงานอะไรเปิดมาวันนี้ · ใกล้ก่อนสัปดาห์")
 * เทียบเป็นวันตามเวลาไทย
 */
export type QuickFilter = "today" | "closed" | "week" | "late";

export const QUICK_FILTERS: { key: QuickFilter; label: string }[] = [
  { key: "today", label: "เปิดวันนี้" },
  { key: "closed", label: "ปิดใน 7 วัน" },
  { key: "week", label: "ครบใน 7 วัน" },
  { key: "late", label: "เลยกำหนด" },
];

export function isQuickFilter(v: unknown): v is QuickFilter {
  return QUICK_FILTERS.some((f) => f.key === v);
}

export interface QuickRow {
  status?: string;
  reviewState?: string | null;
  createdAtIso?: string;
  completedAtIso?: string | null;
  dueDateIso?: string | null;
}

const dayNumber = (d: Date) => Math.floor((d.getTime() + 7 * 3_600_000) / 86_400_000);

/** แถวเบาของคอลัมน์เสร็จแล้วไม่มี status — มี completedAtIso = ปิดแล้ว (ใบยกเลิกไม่มี) */
export function matchesQuick(w: QuickRow, filter: QuickFilter, now: Date): boolean {
  const today = dayNumber(now);
  const running = w.status === "open" || w.status === "in_progress";
  if (filter === "today") return !!w.createdAtIso && dayNumber(new Date(w.createdAtIso)) === today;
  if (filter === "closed") {
    if (running || w.reviewState === "pending" || !w.completedAtIso) return false;
    return today - dayNumber(new Date(w.completedAtIso)) < 7;
  }
  if (!running || !w.dueDateIso) return false;
  const left = dayNumber(new Date(w.dueDateIso)) - today;
  return filter === "late" ? left < 0 : left >= 0 && left < 7;
}
