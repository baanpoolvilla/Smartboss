import { prisma } from "@smartboss/database";
import { cached, cacheTtl } from "./cache";
import { ROLE_GRANTS } from "@smartboss/database/defaults";

export interface AuthUser {
  id: string;
  orgId: string | null;
  email: string;
  name: string;
  avatarUrl: string | null;
  roles: string[];
  permissions: string[];
  /** เป็นเจ้าของบริษัท (Organization.ownerUserId) — ได้สิทธิ์ชุด ADMIN เพิ่มใน permissions แล้ว */
  isOwner?: boolean;
  /**
   * แผนกที่ user คนนี้เป็นหัวหน้าอยู่ — ใช้คุม data scope (เห็น/แก้ข้อมูลของทั้ง
   * แผนก) เท่านั้น ไม่ใช่สิทธิ์การใช้งานเมนู/ฟีเจอร์ (นั่นมาจาก Role อย่างเดียว)
   * ⚠ ห้ามใส่ลง JWT และห้ามส่งออกไปที่ client ตรงๆ — ต้อง derive ใหม่ทุก
   * request ฝั่ง server เพื่อให้การเพิ่ม/ถอดหัวหน้าแผนกมีผลทันที ไม่ต้องรอ
   * token หมดอายุ/refresh (ดู PLAN_role_only_department_heads_2.md Phase 2.1)
   */
  headOfDepartmentIds: string[];
  /** ใบเข้าสู่ระบบที่ออกก่อนเวลานี้ใช้ไม่ได้ (คนงานที่เข้าด้วย QR — เครื่องเก่าหลุดทันที) */
  sessionsFrom?: Date | null;
  /** เปิดยืนยันตัวตน 2 ชั้นแล้ว (ใช้กับ two-factor-gate.ts) */
  twoFactorOn?: boolean;
}

async function rolePermissionCodes(roleId: string): Promise<string[]> {
  const rows = await prisma.rolePermission.findMany({ where: { roleId }, select: { permission: { select: { code: true } } } });
  return rows.map((r) => r.permission.code);
}

/** โหลด roles (code) + permissions (code) ของ user จาก DB */
export async function loadAuthUser(userId: string): Promise<AuthUser | null> {
  // TOR แถว 13: เปิดแคชแล้ว "บทบาทนี้มีสิทธิ์อะไร" อ่านจากแคช — ตัวผู้ใช้/บทบาทที่ถือ/การปิดบัญชียังอ่านสดทุกครั้ง
  const ttl = cacheTtl();
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: {
      roles: {
        include: {
          role: {
            include: {
              permissions: ttl ? false : { include: { permission: true } },
            },
          },
        },
      },
      headOf: { select: { departmentId: true } },
      organization: { select: { ownerUserId: true } },
      workerAccess: { select: { managed: true, chatEnabled: true, sessionsFrom: true } },
    },
  });

  if (!user || !user.isActive) return null;
  // พนักงานพ้นสภาพที่ตั้งวันปิดบัญชีไว้ — ใช้ได้ถึงสิ้นวันนั้น (เวลาไทย) พ้นแล้วเข้าไม่ได้ทันที
  // ไม่รองานตั้งเวลา: ตัวพลิกสถานะเป็น "ปิดใช้งาน" (apps/web/lib/offboarding.ts) ตามมาทีหลังได้
  if (user.disableOn && Date.now() >= user.disableOn.getTime() + (24 - 7) * 3600_000) return null;

  const roles = user.roles.map((ur) => ur.role.code);
  // คนงานที่หัวหน้าเพิ่มให้และไม่ได้เปิดแชท = ไม่มีทางเข้าระบบ (สแกนนิ้วอย่างเดียว)
  if (user.workerAccess?.managed && !user.workerAccess.chatEnabled && roles.includes("WORKER")) return null;
  // สิทธิ์การใช้งานระบบมาจาก Role อย่างเดียว — แผนก/ตำแหน่งไม่มีสิทธิ์ของตัวเอง
  // อีกต่อไป (ดู DepartmentHead ที่คุม data scope แยกต่างหาก แทน)
  // เจ้าของบริษัท (13/12/2569) ได้สิทธิ์ระดับผู้ดูแลระบบ (ชุดของ ADMIN: ผู้ใช้ บทบาท โมดูล ตั้งค่าทุกโมดูล ความปลอดภัย ดูทั้งบริษัท) เพิ่มจากบทบาท
  // — เจ้าของที่เป็น Boss (CEO) ใช้งานคนเดียวได้ตั้งแต่วันแรก · ไม่รวมเงินเดือน (มาจากบทบาทเท่านั้น)
  const isOwner = !!user.orgId && user.organization?.ownerUserId === user.id;
  const roleCodes = ttl
    ? (await Promise.all(user.roles.map((ur) => cached(`role-perms:${ur.roleId}`, () => rolePermissionCodes(ur.roleId), ttl)))).flat()
    : user.roles.flatMap((ur) => (ur.role as unknown as { permissions: { permission: { code: string } }[] }).permissions.map((rp) => rp.permission.code));
  const permissions = Array.from(
    new Set([
      ...roleCodes,
      ...(isOwner ? (ROLE_GRANTS.ADMIN ?? []) : []),
    ])
  );

  return {
    id: user.id,
    orgId: user.orgId,
    email: user.email,
    name: user.name,
    avatarUrl: user.avatarUrl,
    roles,
    permissions,
    isOwner,
    headOfDepartmentIds: user.headOf.map((h) => h.departmentId),
    sessionsFrom: user.workerAccess?.sessionsFrom ?? null,
    twoFactorOn: !!user.totpEnabledAt,
  };
}
