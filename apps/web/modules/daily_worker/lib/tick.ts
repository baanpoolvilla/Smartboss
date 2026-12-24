import type { DayRow } from "./data";

/** เหตุผลที่บันทึกเมื่อหัวหน้าติ๊กแทนเครื่องสแกน — ใช้แยกจากการแก้เวลาด้วยมือด้วย */
export const TICK_REASON = "หัวหน้าติ๊กว่ามาทำงาน (ยังไม่มีเครื่องสแกน)";

const bkk = (now: Date) => new Date(now.getTime() + 7 * 3_600_000).toISOString();

/**
 * เวลาที่จะใส่ให้เมื่อติ๊กว่ามา — null = ติ๊กไม่ได้ (มีเวลาอยู่แล้ว หยุด ลา หรือยังไม่มีกะ)
 * ยังไม่เลิกกะ: ใส่แค่เวลาเข้า · ติ๊กอีกครั้งหลังเลิกกะ (หรือวันถัดไป) เติมเวลาออกให้
 */
export function tickTimes(row: Pick<DayRow, "employmentId" | "shift" | "inAt" | "outAt" | "status" | "source" | "cell">, date: string, now: Date): { inAt: string; outAt: string | null } | null {
  if (!row.employmentId || !row.shift || row.source || row.cell?.override || ["o", "l", "r", "ns"].includes(row.status)) return null;
  const [start, end] = [row.shift.slice(0, 5), row.shift.slice(-5)];
  const at = bkk(now);
  const today = at.slice(0, 10);
  if (date > today || end <= start) return null;
  const clock = at.slice(11, 16);
  const over = date < today || clock >= end;
  const pending = !!row.cell?.edit && row.cell.edit.reason === TICK_REASON && !row.cell.edit.outAt;
  if (row.inAt && !pending) return null;
  if (pending) return over ? { inAt: row.inAt ?? start, outAt: end } : null;
  if (date === today && clock < start) return null;
  return { inAt: start, outAt: over ? end : null };
}
