import "server-only";

import { readStore, writeStore } from "@/modules/report_task/lib/db/org-store";

/**
 * ชื่อที่ซ่อนจากแถว "เคยลงไว้" ในหน้ายื่น OT (ผู้ใช้ 21/12/2569 "ลบออกได้ เผื่อพิมพ์ผิดหรือเขาออก")
 * ซ่อนอย่างเดียว — ใบเก่าของชื่อนี้ไม่ถูกลบ/แก้ และยังเห็นในหน้าพนักงาน (คนที่ยังไม่มีในระบบ) ตามเดิม
 * เก็บเป็น JSON ของบริษัท คีย์นี้ไม่อยู่ใน STORE_KEYS จึงเปิดจากหน้าเว็บตรง ๆ ไม่ได้ (เหมือน report-penalty-requests)
 */
export const HIDDEN_NAMES_KEY = "requests-hidden-names";

const MAX_NAMES = 500;
export const normName = (s: string) => s.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();

export async function loadHiddenNames(orgId: string): Promise<Set<string>> {
  const row = await readStore<{ names?: unknown }>(orgId, HIDDEN_NAMES_KEY);
  const names = Array.isArray(row.data?.names) ? (row.data!.names as unknown[]).filter((n): n is string => typeof n === "string") : [];
  return new Set(names);
}

/** ซ่อนชื่อนี้ (ตัวพิมพ์/ช่องว่างไม่สน) — ชนกันกับคนอื่นที่เขียนพร้อมกันให้ลองใหม่ 1 ครั้ง */
export async function hideTypedName(orgId: string, name: string, by: string): Promise<boolean> {
  const key = normName(name);
  if (!key) return false;
  for (let attempt = 0; attempt < 2; attempt++) {
    const row = await readStore<{ names?: unknown }>(orgId, HIDDEN_NAMES_KEY);
    const names = Array.isArray(row.data?.names) ? (row.data!.names as unknown[]).filter((n): n is string => typeof n === "string") : [];
    if (names.includes(key)) return true;
    const next = [...names, key].slice(-MAX_NAMES);
    const res = await writeStore(orgId, HIDDEN_NAMES_KEY, { names: next }, row.version, by);
    if (res.ok) return true;
  }
  return false;
}
