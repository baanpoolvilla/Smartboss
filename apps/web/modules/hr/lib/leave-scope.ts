import "server-only";

import { prisma } from "@smartboss/database";
import { hasPermission, type OrgSession } from "@smartboss/auth";
import { HR_PERMS } from "@/modules/hr/permissions";
import { withWorkforceTenant } from "@/modules/report_task/lib/db/workforce-calendar";

/**
 * อนุมัติลาได้ของใครบ้าง (ผู้ใช้ 23/12/2569 "จำกัดเฉพาะทีมตัวเอง")
 *   มีสิทธิ์ "อนุมัติใบลาได้ทุกแผนก" = ทุกคน
 *   มีแค่ "อนุมัติใบลา/วันหยุด"     = คนในแผนกที่ตัวเองเป็นหัวหน้า (หลังบ้าน › แผนก) เท่านั้น
 */
export interface LeaveScope {
  all: boolean;
  /** ทะเบียนพนักงานที่อยู่ในขอบเขต — ใช้เมื่อ all = false */
  employmentIds: string[];
}

export async function leaveScope(session: OrgSession): Promise<LeaveScope> {
  if (hasPermission(session, HR_PERMS.leaveApproveAll)) return { all: true, employmentIds: [] };
  const members = await prisma.user.findMany({
    where: { orgId: session.orgId, department: { orgId: session.orgId, heads: { some: { userId: session.userId } } } },
    select: { id: true },
  });
  if (members.length === 0) return { all: false, employmentIds: [] };
  const userIds = members.map((m) => m.id);
  const rows = await withWorkforceTenant(session.orgId, (tx) => tx.$queryRaw<{ id: string }[]>`
    SELECT e.id::text AS id
      FROM workforce.employments e
      JOIN workforce.principals p ON p.person_id = e.person_id
     WHERE p.subject = ANY(${userIds}::text[])`);
  return { all: false, employmentIds: rows.map((r) => r.id) };
}

export function inLeaveScope(scope: LeaveScope, employmentId: string): boolean {
  return scope.all || scope.employmentIds.includes(employmentId);
}

/** เจ้าของใบลา (core user id + ทะเบียนพนักงาน) — ไม่พบ = null */
export async function leaveRequestOwner(orgId: string, requestId: string): Promise<{ employmentId: string; userId: string | null } | null> {
  if (!/^[0-9a-f-]{36}$/i.test(requestId)) return null;
  const rows = await withWorkforceTenant(orgId, (tx) => tx.$queryRaw<{ employment_id: string; subject: string | null }[]>`
    SELECT lr.employment_id::text AS employment_id, p.subject
      FROM workforce.leave_requests lr
      JOIN workforce.employments e ON e.id = lr.employment_id
      LEFT JOIN workforce.principals p ON p.person_id = e.person_id
     WHERE lr.id = ${requestId}::uuid
     LIMIT 1`);
  return rows[0] ? { employmentId: rows[0].employment_id, userId: rows[0].subject } : null;
}

export const LEAVE_OUT_OF_SCOPE = "ใบนี้เป็นของคนนอกแผนกที่คุณเป็นหัวหน้า — ให้ฝ่ายบุคคลหรือ Boss จัดการ";

/** จัดการใบของคนอื่นได้ไหม — ใบของตัวเองผ่านเสมอ (กติกาเรื่องใบตัวเองอยู่ที่ workforce) */
export async function canActOnLeave(session: OrgSession, requestId: string): Promise<boolean> {
  if (hasPermission(session, HR_PERMS.leaveApproveAll)) return true;
  const owner = await leaveRequestOwner(session.orgId, requestId);
  if (!owner) return false;
  if (owner.userId === session.userId) return true;
  return inLeaveScope(await leaveScope(session), owner.employmentId);
}

/**
 * ตัดคนอนุมัติที่ไม่เกี่ยวกับผู้ขอออกจากรายชื่อที่จะแจ้งเตือน:
 * เหลือคนที่อนุมัติได้ทุกแผนก + หัวหน้าแผนกของผู้ขอ
 */
export async function approversForRequester(orgId: string, approverIds: string[], requesterUserId: string | null, allIds: string[]): Promise<string[]> {
  const requester = requesterUserId
    ? await prisma.user.findFirst({ where: { orgId, id: requesterUserId }, select: { department: { select: { heads: { select: { userId: true } } } } } })
    : null;
  const allowed = new Set([...allIds, ...(requester?.department?.heads.map((h) => h.userId) ?? [])]);
  return approverIds.filter((id) => allowed.has(id));
}
