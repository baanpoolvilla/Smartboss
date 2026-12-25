import "server-only";
import { prisma } from "@smartboss/database";

import { reportError } from "@/lib/sentry-lite";
import type { RemovedItem } from "../removed-items";

/** เก็บรายการต่อหนึ่งแถวไม่เกินนี้ — จำนวนจริงอยู่ใน total */
const MAX_ITEMS = 100;

/**
 * ลงประวัติ "ลบอะไรไป" ของข้อมูลก้อนลง core.audit_logs (แก้/ลบไม่ได้ 90 วัน) — หนึ่งการบันทึกหนึ่งแถว
 * เรียกหลังบันทึกสำเร็จแล้ว · จดไม่ได้ไม่ทำให้การบันทึกพลาด แต่ต้องมีร่องรอย (log + Sentry)
 */
export async function logDeletions(
  orgId: string,
  userId: string | null | undefined,
  source: string,
  removed: RemovedItem[] | Record<string, unknown>[],
  action: "DATA_DELETED" | "SETTINGS_ACCESS_CHANGED" = "DATA_DELETED",
): Promise<void> {
  if (removed.length === 0) return;
  const detail = { orgId, source, total: removed.length, items: removed.slice(0, MAX_ITEMS), ...(userId ? { by: userId } : {}) };
  const row = { module: "report_task", action, targetId: source, detail: detail as never };
  // ไม่มีคนทำ (ระบบ) หรือรหัสไม่ใช่ผู้ใช้จริง: ผูกบริษัทด้วย actorOrgId หน้าประวัติของบริษัทจึงยังเห็น
  const bySystem = () => prisma.auditLog.create({ data: { ...row, actorOrgId: orgId, actorName: "ระบบ" } });
  try {
    if (!userId) await bySystem();
    else await prisma.auditLog.create({ data: { ...row, userId } }).catch(bySystem);
  } catch (err) {
    console.error("[audit] บันทึกประวัติการลบไม่สำเร็จ", source, JSON.stringify(detail), err);
    void reportError(err, `/audit/deletion/${source}`);
  }
}
