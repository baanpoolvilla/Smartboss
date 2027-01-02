import "server-only";
import { hasPermission, hasRole, isSuperAdmin, type OrgSession } from "@smartboss/auth";
import { prisma } from "@smartboss/database";

import { ADMIN_PERMS } from "@/modules/admin/permissions";
import { canSeeHrLog } from "@/modules/hr/lib/change-log-params";
import { isDirectoryOwner } from "@/modules/report_task/lib/db/employee-directory";
import { listDepartmentsWithOverlay } from "@/modules/report_task/lib/db/departments";
import type { LogSectionKey } from "@/modules/admin/lib/log-feed";

/** ใครเห็นประวัติงานแค่ไหน — เจ้าของเห็นทั้งหมด หัวหน้าแผนกเห็นแผนกตัวเอง คนอื่น null */
export async function taskViewer(session: OrgSession) {
  const isOwner = isSuperAdmin(session) || (await isDirectoryOwner(session.orgId, session.userId));
  const headedDeptIds = new Set((await listDepartmentsWithOverlay(session.orgId)).filter((d) => d.headId === session.userId).map((d) => d.id));
  return isOwner || headedDeptIds.size > 0 ? { id: session.userId, isOwner, headedDeptIds } : null;
}

/** ประวัติของโมดูลที่คนนี้เปิดได้ — สิทธิ์เท่าหน้าเดิมในโมดูล + ต้องมีสิทธิ์ดูประวัติของหลังบ้าน · โมดูลที่ปิด = ไม่มี */
export async function logSections(session: OrgSession): Promise<LogSectionKey[]> {
  if (!hasPermission(session, ADMIN_PERMS.auditView)) return [];
  const on = new Set(
    (await prisma.orgModule.findMany({ where: { orgId: session.orgId, isEnabled: true }, select: { module: { select: { code: true } } } })).map((m) => m.module.code),
  );
  const out: LogSectionKey[] = ["security"];
  if (on.has("hr") && canSeeHrLog(session)) out.push("hr");
  if (on.has("maintenance") && (isSuperAdmin(session) || hasRole(session, "CEO"))) out.push("maintenance");
  if (on.has("report_task") && (await taskViewer(session))) out.push("tasks");
  return out;
}
