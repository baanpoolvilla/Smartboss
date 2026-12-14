import "server-only";
import { prisma } from "@smartboss/database";
import { hasPermission, isSuperAdmin, type OrgSession } from "@smartboss/auth";

import { ADMIN_PERMS } from "@/modules/admin/permissions";
import { STAFF_LEVEL_ROLES } from "@/modules/admin/data/invites";

/**
 * ใครแตะบัญชีไหนได้ (14/12/2569) — กติกาเดียวกับตอนเชิญ
 *  - มีสิทธิ์จัดการบทบาท (ผู้ดูแลระบบ/เจ้าของ/Boss) = จัดการได้ทุกคนในบริษัทตามเดิม
 *  - มีแค่สิทธิ์จัดการผู้ใช้ (เช่น หัวหน้า) = เฉพาะบัญชีระดับพนักงาน และมอบได้แค่บทบาทระดับพนักงาน
 *    เดิมหัวหน้าติ๊กให้ตัวเองเป็น Boss หรือเปลี่ยนรหัสผ่าน Boss ได้ (ยึดบัญชีได้)
 */
export function canAssignAnyRole(session: OrgSession): boolean {
  return isSuperAdmin(session) || hasPermission(session, ADMIN_PERMS.roleManage);
}

/** บัญชีนี้ถือบทบาทที่สูงกว่าพนักงานไหม (บทบาทที่บริษัทสร้างเองนับเป็นสูงกว่าด้วย) */
async function holdsHigherRole(userId: string): Promise<boolean> {
  const n = await prisma.userRole.count({ where: { userId, role: { code: { notIn: STAFF_LEVEL_ROLES } } } });
  return n > 0;
}

/** null = จัดการได้ · ไม่งั้นคือเหตุผลที่จัดการไม่ได้ (เอาไปแสดงบนหน้าจอได้) */
export async function manageBlockReason(session: OrgSession, targetUserId: string): Promise<string | null> {
  if (targetUserId === session.userId || canAssignAnyRole(session)) return null;
  return (await holdsHigherRole(targetUserId)) ? "บัญชีนี้มีบทบาทสูงกว่าพนักงาน — ให้ผู้ดูแลระบบหรือ Boss เป็นคนจัดการ" : null;
}

export async function assertCanManage(session: OrgSession, targetUserId: string): Promise<void> {
  const reason = await manageBlockReason(session, targetUserId);
  if (reason) throw new Error(reason);
}

/** ตรวจบทบาทที่จะมอบ — คนที่จัดการบทบาทไม่ได้ มอบได้เฉพาะระดับพนักงาน และเปลี่ยนบทบาทตัวเองไม่ได้ */
export async function assertCanAssignRoles(session: OrgSession, targetUserId: string | null, roleIds: string[]): Promise<void> {
  if (canAssignAnyRole(session)) return;
  if (targetUserId === session.userId) throw new Error("เปลี่ยนบทบาทของตัวเองไม่ได้");
  if (targetUserId) await assertCanManage(session, targetUserId);
  const higher = await prisma.role.count({ where: { id: { in: roleIds }, code: { notIn: STAFF_LEVEL_ROLES } } });
  if (higher > 0) throw new Error("คุณมอบได้เฉพาะบทบาทพนักงาน");
}
