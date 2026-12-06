/**
 * ประวัติการแก้ข้อความ (ความเห็นใบแจ้งซ่อม/ใบสั่งซื้อ) — [{ at, body }] เก่าสุดก่อน ไม่เกิน 20 ครั้งล่าสุด
 * ใช้คู่กับป้าย components/edited-badge.tsx
 */
export const MAX_EDIT_HISTORY = 20;

export type EditEntry = { at: string; body: string | null };

/** อ่านจาก JSON ในฐานข้อมูล — รูปแบบเพี้ยนทิ้งไป ไม่ทำให้หน้าใบงานพัง */
export function readEditHistory(raw: unknown): EditEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((e): e is { at: string; body?: unknown } => !!e && typeof e === "object" && typeof (e as { at?: unknown }).at === "string")
    .map((e) => ({ at: e.at, body: typeof e.body === "string" ? e.body : null }));
}

/** ต่อข้อความเดิมเข้าประวัติ (ตัดของเก่าสุดทิ้งเมื่อเกิน) */
export function appendEditHistory(raw: unknown, previousBody: string | null, at: Date): EditEntry[] {
  return [...readEditHistory(raw), { at: at.toISOString(), body: previousBody }].slice(-MAX_EDIT_HISTORY);
}
