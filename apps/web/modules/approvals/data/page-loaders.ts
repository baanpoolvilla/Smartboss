import "server-only";
import { canViewAll, hasPermission, type OrgSession } from "@smartboss/auth";
import { prisma } from "@smartboss/database";

import { HR_PERMS } from "@/modules/hr/permissions";
import { MAINT_PERMS } from "@/modules/maintenance/permissions";
import { readStore } from "@/modules/report_task/lib/db/org-store";
import { REQ_PERMS } from "@/modules/requests/permissions";
import { salaryAccess } from "@/modules/salary/lib/access";
import { deptKey, pendingTotal } from "../lib/filter";
import { recallPendingCount, rememberPendingCount } from "./count-cache";

/** ข้อมูลของหน้า /approvals — หน้าเว็บอ่านผ่าน lib/data-api · โหลดตัวรวมเมื่อเรียกเท่านั้น */
async function approvalsList(session: OrgSession) {
  const { listPendingApprovals } = await import("./pending");
  const groups = await listPendingApprovals(session);
  rememberPendingCount(session.orgId, session.userId, pendingTotal(groups));
  return { groups };
}

/** ตัวเลขบนลิงก์หน้าแรก — นับด้วยตัวเดียวกับหน้ารายการ เลขจึงตรงกัน */
async function approvalsCount(session: OrgSession) {
  const hit = recallPendingCount(session.orgId, session.userId);
  return { total: hit ? hit.total : pendingTotal((await approvalsList(session)).groups) };
}

/**
 * ควรแสดงลิงก์ "รอคุณอนุมัติ" บนหน้าแรกไหม — ถามแค่ว่าเป็นคนอนุมัติได้หรือเปล่า ไม่นับรายการ (หน้าแรกต้องเบา)
 * นอกจากคนมีสิทธิ์อนุมัติ: คนที่สั่งงาน/เปิดใบงาน/เปิด PR/สร้างแผน PM/ดูแลโปรเจกต์/เป็นหัวหน้าแผนก ก็มีเรื่องให้อนุมัติได้
 */
async function approvalsEntry(session: OrgSession) {
  const approver =
    canViewAll(session) ||
    [HR_PERMS.leaveApprove, HR_PERMS.employeeManage, REQ_PERMS.approve, REQ_PERMS.approveCeo, REQ_PERMS.pettyTopup, MAINT_PERMS.poApprove].some((p) => hasPermission(session, p));
  if (approver || (await salaryAccess(session)).canApprove) return { show: true };
  const { orgId, userId } = session;
  const found = await Promise.all([
    prisma.reportTask.findFirst({ where: { orgId, assignedById: userId, NOT: { assigneeIds: { has: userId } } }, select: { id: true } }),
    prisma.workOrder.findFirst({ where: { orgId, createdBy: userId, NOT: { assignedTo: userId } }, select: { id: true } }),
    prisma.purchaseOrder.findFirst({ where: { orgId, createdBy: userId }, select: { id: true } }),
    prisma.pmSchedule.findFirst({ where: { orgId, createdBy: userId }, select: { id: true } }),
    prisma.department.findFirst({ where: { orgId, heads: { some: { userId } } }, select: { id: true } }),
    readStore<{ ownerId?: string }[]>(orgId, "projects").then((r) => (r.data ?? []).some((p) => p.ownerId === userId) || null),
  ]);
  return { show: found.some(Boolean) };
}

/** จำนวนรออนุมัติแยกแผนก สำหรับภาพรวมรายแผนกบนแดชบอร์ด — ชุดเดียวกับหน้ารายการ */
async function approvalsByDepartment(session: OrgSession) {
  const { groups } = await approvalsList(session);
  const byDept: Record<string, number> = {};
  for (const item of groups.flatMap((g) => g.items)) byDept[deptKey(item)] = (byDept[deptKey(item)] ?? 0) + 1;
  return { byDept, failed: groups.some((g) => g.failed) };
}

export const approvalsLoaders = { "approvals.byDept": approvalsByDepartment, "approvals.count": approvalsCount, "approvals.list": approvalsList, "approvals.entry": approvalsEntry };
