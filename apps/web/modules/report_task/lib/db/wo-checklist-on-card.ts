import "server-only";
import { createStoreIfAbsent, readStore, writeStore } from "./org-store";

/**
 * ใบแจ้งซ่อมที่ติ๊ก "แสดงบนการ์ด" ให้รายการเช็กลิสต์ขึ้นบนการ์ดในบอร์ด (แบบ showChecklistOnCard ของงาน — SB-Comment 12/12)
 * เก็บเป็นก้อนเดียวใน report_task.stores ไม่ต้องมี migration · ไม่อยู่ใน whitelist ของ /api/report-task/store
 * แก้ได้ทาง setChecklistOnCardAction ที่ตรวจสิทธิ์เองเท่านั้น
 */
const KEY = "work-order-checklist-on-card";
type Data = { ids: string[] };

/** อ่านพลาด = ไม่โชว์รายการ (แถบความคืบหน้ายังอยู่) — ไม่ให้บอร์ดทั้งหน้าพัง */
export async function checklistOnCardIds(orgId: string): Promise<Set<string>> {
  try {
    const { data } = await readStore<Data>(orgId, KEY);
    return new Set(data?.ids ?? []);
  } catch {
    return new Set();
  }
}

export async function setChecklistOnCard(orgId: string, userId: string, workOrderId: string, on: boolean): Promise<void> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const { data, version } = await readStore<Data>(orgId, KEY);
    const rest = (data?.ids ?? []).filter((id) => id !== workOrderId);
    const next = { ids: on ? [...rest, workOrderId] : rest };
    const res = version === 0 ? await createStoreIfAbsent(orgId, KEY, next, userId) : await writeStore(orgId, KEY, next, version, userId);
    if (res.ok) return;
  }
  throw new Error("บันทึกไม่สำเร็จ มีคนแก้พร้อมกัน — ลองใหม่อีกครั้ง");
}
