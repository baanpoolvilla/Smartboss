import "server-only";
import type { OrgSession } from "@smartboss/auth";
import { prisma } from "@smartboss/database";

import { withWorkforceTenant } from "@/modules/report_task/lib/db/workforce-calendar";
import type { PendingGroup } from "./types";

/** ทะเบียนพนักงาน (employment) → บัญชีผู้ใช้ ของบริษัทนี้ — คนที่ไม่มีบัญชีจะไม่อยู่ในผล */
async function usersOfEmployments(orgId: string): Promise<Map<string, string>> {
  try {
    const rows = await withWorkforceTenant(orgId, (tx) =>
      tx.$queryRaw<{ id: string; subject: string }[]>`
        SELECT e.id::text AS id, p.subject
          FROM workforce.employments e JOIN workforce.principals p ON p.person_id = e.person_id
         WHERE p.subject IS NOT NULL`,
    );
    return new Map(rows.map((r) => [r.id, r.subject]));
  } catch (error) {
    console.error("[approvals] employments", error instanceof Error ? error.message : error);
    return new Map();
  }
}

/** เติมคนและแผนกให้รายการ — อ่านครั้งเดียวสำหรับทุกหัวข้อ · หาไม่ได้ = ปล่อยว่าง (หน้าจอจัดเป็น "ไม่ระบุ") */
export async function attachPeople(s: OrgSession, groups: PendingGroup[]): Promise<PendingGroup[]> {
  const items = groups.flatMap((g) => g.items);
  const unresolved = items.filter((i) => !i.personId && i.employmentId);
  if (unresolved.length) {
    const users = await usersOfEmployments(s.orgId);
    for (const item of unresolved) item.personId = users.get(item.employmentId!);
  }
  const ids = [...new Set(items.flatMap((i) => (i.personId ? [i.personId] : [])))];
  if (!ids.length) return groups;
  // อ่านไม่ได้ = รายการยังขึ้นครบ แค่ไม่มีแผนก (ห้ามทำให้ทั้งหน้าล้ม)
  const rows = await prisma.user
    .findMany({ where: { orgId: s.orgId, id: { in: ids } }, select: { id: true, name: true, departmentId: true, department: { select: { name: true } } } })
    .catch((error: unknown) => {
      console.error("[approvals] people", error instanceof Error ? error.message : error);
      return [];
    });
  const byId = new Map(rows.map((r) => [r.id, r]));
  for (const item of items) {
    const user = item.personId ? byId.get(item.personId) : undefined;
    if (user) item.personName = user.name;
    if (user?.departmentId) {
      item.departmentId = user.departmentId;
      item.department = user.department?.name;
    }
  }
  return groups;
}
