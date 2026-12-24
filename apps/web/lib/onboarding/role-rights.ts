import "server-only";
import type { OrgSession } from "@smartboss/auth";
import { prisma } from "@smartboss/database";
import { readStore } from "@/modules/report_task/lib/db/org-store";
import { salaryAccess } from "@/modules/salary/lib/access";
import { boardHeads } from "./board-head";
import { rightsOf, type Rights } from "./rights";

const enabledModules = async (orgId: string) =>
  (await prisma.orgModule.findMany({ where: { orgId, isEnabled: true }, select: { module: { select: { code: true } } } })).map((m) => m.module.code);

/** สวิตช์ "หัวหน้าแผนกตรวจงานได้" ของโมดูลงาน (ค่าตั้งต้น = ได้) */
const headsReview = async (orgId: string) => (await readStore<{ headsCanReview?: boolean }>(orgId, "task-review-settings")).data?.headsCanReview !== false;

/** สิทธิ์ตามตำแหน่ง อ่านจากที่บริษัทตั้งไว้จริงตอนนี้ (แก้ที่หน้าบทบาทแล้วเปลี่ยนตาม) */
export async function rightsByRole(orgId: string, codes: string[], boss: string): Promise<Record<string, Rights>> {
  const [roles, modules, review] = await Promise.all([
    prisma.role.findMany({ where: { orgId, code: { in: codes } }, select: { code: true, permissions: { select: { permission: { select: { code: true } } } } } }),
    enabledModules(orgId),
    headsReview(orgId),
  ]);
  return Object.fromEntries(roles.map((r) => [r.code, rightsOf({ roles: [r.code], permissions: r.permissions.map((p) => p.permission.code), modules, boss, headsReview: review })]));
}

/** สิทธิ์ของคนที่เปิดหน้านี้อยู่ (รวมที่ได้เพิ่มจากการเป็นเจ้าของ / หัวหน้าแผนก / รายชื่อคนทำเงินเดือน) */
export async function myRights(s: OrgSession, boss: string): Promise<Rights> {
  const [modules, heads, departments, salary, review] = await Promise.all([
    enabledModules(s.orgId),
    boardHeads(s.orgId),
    prisma.department.findMany({ where: { orgId: s.orgId }, select: { id: true, name: true } }),
    salaryAccess(s),
    headsReview(s.orgId),
  ]);
  return rightsOf({ roles: s.roles, permissions: s.permissions, modules, boss, headOf: departments.filter((d) => heads.get(d.id)?.id === s.userId).map((d) => d.name), salary: salary.canEdit, headsReview: review });
}
