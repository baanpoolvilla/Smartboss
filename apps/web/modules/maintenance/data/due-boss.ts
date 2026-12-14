import "server-only";
import { isSuperAdmin, type OrgSession } from "@smartboss/auth";

import { directoryOwnerIds } from "@/modules/report_task/lib/db/employee-directory";

/** ใครเลื่อน/อนุมัติกำหนดส่งใบแจ้งซ่อมได้เลย (นอกจากคนเปิดใบ) — Boss ตามกติกาเดียวกับงาน */
export async function isDueBoss(session: OrgSession): Promise<boolean> {
  return isSuperAdmin(session) || (await directoryOwnerIds(session.orgId)).has(session.userId);
}

/** คนที่ได้แจ้งเตือนคำขอเลื่อนเมื่อไม่มีคนเปิดใบอนุมัติ */
export async function dueBossIds(orgId: string): Promise<string[]> {
  return [...(await directoryOwnerIds(orgId))];
}
