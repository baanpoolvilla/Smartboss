"use server";

import { todayBkkDate } from "@/modules/maintenance/lib/pm-rounds";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import {
  requireOrg,
  hasPermission,
  hashPassword,
  audit,
  isSuperAdmin,
  type OrgSession,
} from "@smartboss/auth";
import { prisma } from "@smartboss/database";
import { withActor } from "@/lib/audit-actor";
import { uncache } from "@/lib/cache";
import { ADMIN_PERMS } from "@/modules/admin/permissions";
import { organizationExists } from "@/modules/admin/data/orgs";
import { PERFORMANCE_CATEGORIES, loadPerformanceSettings } from "@/lib/performance";
import { historyToJson, nextGradeHistory, sortThresholds } from "@/lib/grade-thresholds";
import { buildGradeCommissionUpdate } from "@/modules/hr/lib/commission-data";
import { salaryAccess } from "@/modules/salary/lib/access";
import { shiftMonth } from "@/lib/performance-month";
import { clampIdleLogout, clampSecuritySetting, loadSecuritySettings, parseIpList } from "@/lib/security-settings";
import { notifyUser } from "@/modules/maintenance/data/notify";
import { nextOrganizationCode } from "@/lib/document-code";
import {
  provisionWorkforceTenant,
  setWorkforcePrincipalStatus,
  syncWorkforceCompanyName,
} from "@/lib/workforce-provisioning";
import { assertManageableUser, syncUserToWorkforce } from "@/modules/admin/data/user-guards";
import { assertCanAssignRoles, assertCanManage } from "@/modules/admin/data/role-authority";
import { DW_PERMS, WORKERS_MENU_CODE } from "@/modules/daily_worker/permissions";
import { activeWorkerCount } from "@/lib/worker-role";
import { REQ_PERMS } from "@/modules/requests/permissions";
import {
  BASELINE_PERMS,
  ENABLED_MODULES,
  ORG_ROLES,
  ROLE_GRANTS,
} from "@smartboss/database/defaults";
import { editableScorePeriodMonths, scorePeriodOf } from "@/lib/score-period";
import { loadScorePeriodConfig, saveScorePeriodConfig } from "@/lib/score-period-config";
import { ceoTitle, CEO_TITLE_KEY, forgetCeoTitle } from "@/lib/ceo-title";
import { normalizeCeoTitle } from "@/lib/ceo-title-shared";
import { readStore, writeStore } from "@/modules/report_task/lib/db/org-store";
import { tidyThaiMarks } from "@/modules/shared-text/tidy-thai";

/** คนนี้เป็นเจ้าของบริษัทไหม (13/12/2569) */
async function isOrgOwner(orgId: string, userId: string): Promise<boolean> {
  const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { ownerUserId: true } });
  return org?.ownerUserId === userId;
}

/** ทุก action ต้องผ่านด่านนี้ก่อน — คืน session ที่มี orgId แน่นอน */
async function guard(permission: string) {
  const session = await requireOrg();
  if (!hasPermission(session, permission)) redirect("/admin");
  return session;
}

/**
 * บริษัทที่ action นี้จะไปเขียนข้อมูล
 *
 * ปกติ = บริษัทของผู้ใช้เอง ห้ามข้าม แม้จะยิง orgId แปลก ๆ เข้ามาใน form
 * SUPER_ADMIN เท่านั้นที่ระบุบริษัทอื่นได้ (ใช้ในหน้าเพิ่ม/ย้ายผู้ใช้ข้ามบริษัท)
 */
async function resolveTargetOrgId(
  session: OrgSession,
  formData: FormData
): Promise<string> {
  const requested = String(formData.get("orgId") ?? "").trim();
  if (!requested || requested === session.orgId) return session.orgId;

  if (!isSuperAdmin(session)) throw new Error("ไม่มีสิทธิ์จัดการข้อมูลข้ามบริษัท");
  if (!(await organizationExists(requested))) throw new Error("ไม่พบบริษัทนี้");
  return requested;
}

/**
 * role ที่บริษัทนี้ "แก้ได้" ต้องเป็นของบริษัทตัวเองและไม่ใช่ role ระบบ
 * เช็คทุกครั้งก่อนเขียน เพื่อไม่ให้ยิง id ข้ามบริษัทเข้ามาแก้ได้
 */
async function assertEditableRole(orgId: string, roleId: string) {
  const role = await prisma.role.findFirst({ where: { id: roleId, orgId } });
  if (!role || role.isSystem) {
    throw new Error("ไม่มีสิทธิ์แก้ไขบทบาทนี้");
  }
  return role;
}

/** role ที่กำหนดให้ผู้ใช้ได้ = ของบริษัทตัวเอง (role ระบบต้องตั้งจากแพลตฟอร์มเท่านั้น) */
async function assertAssignableRole(orgId: string, roleId: string) {
  const role = await prisma.role.findFirst({ where: { id: roleId, orgId } });
  if (!role) throw new Error("ไม่พบบทบาทนี้ในบริษัท");
  return role;
}

/** แผนกที่บริษัทนี้ "แก้ได้" ต้องเป็นของบริษัทตัวเอง — ไม่มีแผนกระดับระบบเหมือน role */
async function assertEditableDepartment(orgId: string, departmentId: string) {
  const department = await prisma.department.findFirst({ where: { id: departmentId, orgId } });
  if (!department) throw new Error("ไม่มีสิทธิ์แก้ไขแผนกนี้");
  return department;
}

/* ═══════════════════════ ผู้ใช้งาน ═══════════════════════ */

/** ความยาวขั้นต่ำตั้งได้รายบริษัท ⇒ สร้าง schema ตอนรู้แล้วว่าเป็นบริษัทไหน */
function createUserSchema(minLength: number) {
  return z.object({
    email: z.string().email("อีเมลไม่ถูกต้อง"),
    name: z.string().min(1, "กรุณากรอกชื่อ").max(120),
    password: z
      .string()
      .min(minLength, `รหัสผ่านอย่างน้อย ${minLength} ตัวอักษร`),
    roleId: z.string().min(1, "กรุณาเลือกบทบาท"),
  });
}

/* ═════════════ เชื่อมผู้ใช้ไปยังโมดูลบุคคล (workforce) ═════════════
   assertManageableUser/syncUserToWorkforce ย้ายไป
   modules/admin/data/user-guards.ts แล้ว (เพื่อให้เทสต์ import ได้ —
   ไฟล์นี้เป็น "use server" export อะไรจากที่นี่กลายเป็น server action
   ที่เรียกตรงจาก client ได้ทันที ไม่เหมาะเอาไว้ export ให้แค่เทสต์เรียก) */

export async function createUserAction(formData: FormData) {
  const session = await guard(ADMIN_PERMS.userManage);
  const security = await loadSecuritySettings(session.orgId);
  const parsed = createUserSchema(security.passwordMinLength).parse({
    email: String(formData.get("email") ?? "").trim().toLowerCase(),
    name: tidyThaiMarks(String(formData.get("name") ?? "").trim()),
    password: String(formData.get("password") ?? ""),
    roleId: String(formData.get("roleId") ?? ""),
  });

  // SUPER_ADMIN เลือกบริษัทปลายทางได้ คนอื่นถูกล็อกที่บริษัทตัวเอง
  const targetOrgId = await resolveTargetOrgId(session, formData);
  await assertAssignableRole(targetOrgId, parsed.roleId);
  await assertCanAssignRoles(session, null, [parsed.roleId]);

  // แผนกเลือกได้ตอนสร้างเลย ไม่บังคับ — ว่าง = ยังไม่สังกัดแผนกไหน ไปตั้งทีหลังได้
  const departmentId = String(formData.get("departmentId") ?? "").trim();
  if (departmentId) await assertEditableDepartment(targetOrgId, departmentId);

  const existing = await prisma.user.findUnique({ where: { email: parsed.email } });
  if (existing) throw new Error("อีเมลนี้ถูกใช้งานแล้ว");

  const user = await withActor(prisma.user.create({
    data: {
      email: parsed.email,
      name: parsed.name,
      passwordHash: await hashPassword(parsed.password),
      orgId: targetOrgId,
      departmentId: departmentId || null,
      roles: { create: { roleId: parsed.roleId } },
    },
  }));

  await syncUserToWorkforce(user.id, targetOrgId, session.userId);

  await audit({
    userId: session.userId,
    action: "USER_CREATED",
    targetId: user.id,
    detail: { email: user.email, orgId: targetOrgId, departmentId: departmentId || null },
  });
  revalidatePath("/admin/users");
}

export async function updateUserAction(formData: FormData) {
  const session = await guard(ADMIN_PERMS.userManage);
  const userId = String(formData.get("userId") ?? "");
  const target = await assertManageableUser(session, userId);
  await assertCanManage(session, userId);

  const name = tidyThaiMarks(String(formData.get("name") ?? "").trim());
  const lineUserId = String(formData.get("lineUserId") ?? "").trim();
  if (!name) throw new Error("กรุณากรอกชื่อ");

  await withActor(prisma.user.update({
    where: { id: userId },
    // ช่อง LINE ไม่ได้ถูกแก้ = ไม่เขียนทับ — หน้าที่เปิดค้างไว้ต้องไม่ย้อนการผูก/ยกเลิกที่เกิดหลังเปิดหน้า
    data: { name, ...(formData.get("lineUserIdBefore") === lineUserId ? {} : { lineUserId: lineUserId || null }) },
  }));

  await syncUserToWorkforce(userId, target.orgId ?? "", session.userId);

  await audit({ userId: session.userId, action: "USER_UPDATED", targetId: userId });
  revalidatePath("/admin/users");
  revalidatePath(`/admin/users/${userId}`);
}

/**
 * ย้ายผู้ใช้ไปอีกบริษัท — SUPER_ADMIN เท่านั้น
 *
 * บทบาทผูกกับบริษัท (Role.orgId) การย้ายจึงต้องล้างบทบาทเดิมทิ้งแล้วมอบใหม่
 * ในบริษัทปลายทาง ไม่งั้นผู้ใช้จะถือสิทธิ์ของบริษัทที่ไม่ได้สังกัดแล้ว
 *
 * ตัด session ที่ค้างอยู่ด้วย เพราะ token เดิมฝัง orgId เก่าไว้
 */
export async function moveUserOrgAction(formData: FormData) {
  const session = await guard(ADMIN_PERMS.userManage);
  if (!isSuperAdmin(session)) throw new Error("เฉพาะผู้ดูแลระบบสูงสุดเท่านั้น");

  const userId = String(formData.get("userId") ?? "");
  const roleId = String(formData.get("roleId") ?? "");
  if (!roleId) throw new Error("กรุณาเลือกบทบาทในบริษัทใหม่");

  const target = await assertManageableUser(session, userId);
  if (userId === session.userId) throw new Error("ย้ายบริษัทของบัญชีตัวเองไม่ได้");

  const targetOrgId = await resolveTargetOrgId(session, formData);
  if (targetOrgId === target.orgId) throw new Error("ผู้ใช้อยู่บริษัทนี้อยู่แล้ว");
  await assertAssignableRole(targetOrgId, roleId);

  await prisma.$transaction([
    prisma.$executeRaw`SELECT set_config('smartboss.actor', ${session.userId}, true)`,
    // role ระบบ (SUPER_ADMIN) ไม่ผูกบริษัท จึงคงไว้ ตัดเฉพาะ role ของบริษัทเดิม
    prisma.userRole.deleteMany({ where: { userId, role: { isSystem: false } } }),
    // แผนก/สถานะหัวหน้าแผนกเดิมเป็นของบริษัทที่กำลังจะย้ายออกไป — ไม่ล้างจะ
    // ค้างชี้ไปแผนกของบริษัทเก่า (departmentId) และยังนับเป็นหัวหน้าแผนกที่นั่น
    // อยู่ (department_heads) ทั้งที่ไม่ได้สังกัดบริษัทนั้นแล้ว
    prisma.departmentHead.deleteMany({ where: { userId } }),
    prisma.user.update({ where: { id: userId }, data: { orgId: targetOrgId, departmentId: null } }),
    prisma.userRole.create({ data: { userId, roleId } }),
    prisma.refreshToken.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    }),
  ]);

  // ตัดสิทธิ์ที่บริษัทเดิมก่อน แล้วค่อยเปิดที่บริษัทใหม่ — ถ้าไม่ปิดของเดิม
  // principal ที่บริษัทเก่ายังใช้งานได้ต่อทั้งที่ผู้ใช้ย้ายออกไปแล้ว
  if (target.orgId) {
    try {
      await setWorkforcePrincipalStatus(target.orgId, userId, false, session.userId);
    } catch (err) {
      console.error("[workforce] disable principal in old org failed:", userId, err);
    }
  }
  await syncUserToWorkforce(userId, targetOrgId, session.userId);

  await audit({
    userId: session.userId,
    action: "USER_ORG_MOVED",
    targetId: userId,
    detail: { fromOrgId: target.orgId, toOrgId: targetOrgId, roleId },
  });
  revalidatePath("/admin/users");
  revalidatePath(`/admin/users/${userId}`);
}

export async function setUserRolesAction(formData: FormData) {
  const session = await guard(ADMIN_PERMS.userManage);
  const userId = String(formData.get("userId") ?? "");
  // role ที่มอบได้ต้องเป็นของบริษัท "ที่ผู้ใช้คนนั้นสังกัด" ไม่ใช่บริษัทของคนกด
  const target = await assertManageableUser(session, userId);
  if (!target.orgId) throw new Error("ผู้ใช้ระดับแพลตฟอร์มไม่มีบทบาทรายบริษัท");

  const roleIds = formData.getAll("roleIds").map(String).filter(Boolean);
  for (const id of roleIds) await assertAssignableRole(target.orgId, id);
  await assertCanAssignRoles(session, userId, roleIds);

  // role ระบบที่ผู้ใช้ถืออยู่ต้องคงไว้ — หน้าจอนี้จัดการเฉพาะ role ของบริษัท
  const systemRoleIds = (
    await prisma.userRole.findMany({
      where: { userId, role: { isSystem: true } },
      select: { roleId: true },
    })
  ).map((r) => r.roleId);

  await prisma.$transaction([
    prisma.$executeRaw`SELECT set_config('smartboss.actor', ${session.userId}, true)`,
    prisma.userRole.deleteMany({
      where: { userId, roleId: { notIn: systemRoleIds.length ? systemRoleIds : ["-"] } },
    }),
    prisma.userRole.createMany({
      data: roleIds.map((roleId) => ({ userId, roleId })),
      skipDuplicates: true,
    }),
  ]);

  // บทบาทฝั่ง workforce มาจากสิทธิ์ชุดนี้ — ไม่ sync ต่อ การถอนสิทธิ์จะมีผลแค่
  // ใน Smartboss ส่วนโมดูลบุคคลยังให้สิทธิ์เดิมจนกว่าจะมีคนไปรัน wf:sync เอง
  await syncUserToWorkforce(userId, target.orgId, session.userId);

  await audit({
    userId: session.userId,
    action: "USER_ROLES_CHANGED",
    targetId: userId,
    detail: { roleIds },
  });
  revalidatePath("/admin/users");
  revalidatePath(`/admin/users/${userId}`);
}

export async function setUserActiveAction(formData: FormData) {
  const session = await guard(ADMIN_PERMS.userManage);
  const userId = String(formData.get("userId") ?? "");
  const isActive = String(formData.get("isActive") ?? "") === "1";
  const target = await assertManageableUser(session, userId);
  await assertCanManage(session, userId);

  if (userId === session.userId && !isActive) {
    throw new Error("ปิดการใช้งานบัญชีตัวเองไม่ได้");
  }
  // เจ้าของบริษัทต้องมีอยู่เสมอ (13/12/2569) — โอนเจ้าของให้คนอื่นก่อนถึงปิดบัญชีได้
  if (!isActive && target.orgId && (await isOrgOwner(target.orgId, userId))) {
    throw new Error("คนนี้เป็นเจ้าของบริษัท — โอนความเป็นเจ้าของให้คนอื่นก่อน ถึงจะปิดบัญชีได้");
  }

  await withActor(prisma.user.update({
    where: { id: userId },
    // เปิดคืน = ล้างวันปิดอัตโนมัติที่ตั้งไว้ตอนแจ้งพ้นสภาพด้วย ไม่งั้นจะถูกปิดซ้ำเอง
    data: { isActive, disableOn: null, ...(isActive ? { failedLogins: 0, lockedUntil: null } : {}) },
  }));

  // ปิดใช้งาน = ตัด session ที่ค้างอยู่ทิ้งด้วย ไม่งั้น token เดิมยังใช้ได้จนหมดอายุ
  if (!isActive) {
    await prisma.refreshToken.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  // ตัด refresh token อย่างเดียวไม่พอ — access token ที่ยังไม่หมดอายุยิง
  // workforce API ได้ตรง ๆ จึงต้องปิดที่ principal ด้วย
  await syncUserToWorkforce(userId, target.orgId ?? "", session.userId);

  await audit({
    userId: session.userId,
    action: isActive ? "USER_ENABLED" : "USER_DISABLED",
    targetId: userId,
  });
  revalidatePath("/admin/users");
}

export async function resetPasswordAction(formData: FormData) {
  const session = await guard(ADMIN_PERMS.userManage);
  const userId = String(formData.get("userId") ?? "");
  const password = String(formData.get("password") ?? "");
  const { passwordMinLength } = await loadSecuritySettings(session.orgId);
  if (password.length < passwordMinLength) {
    throw new Error(`รหัสผ่านอย่างน้อย ${passwordMinLength} ตัวอักษร`);
  }
  const pwTarget = await assertManageableUser(session, userId);
  await assertCanManage(session, userId);
  // รหัสผ่านของเจ้าของบริษัท ตั้งใหม่ได้เฉพาะเจ้าตัว (ปิด/ลบบัญชีเจ้าของกันอยู่แล้ว) — คนอื่นตั้งได้ = ยึดบริษัทได้
  if (pwTarget.orgId && userId !== session.userId && !isSuperAdmin(session) && (await isOrgOwner(pwTarget.orgId, userId))) {
    throw new Error("คนนี้เป็นเจ้าของบริษัท — ตั้งรหัสผ่านใหม่ได้เฉพาะเจ้าตัว (กด \"ลืมรหัสผ่าน\" ที่หน้าเข้าสู่ระบบ)");
  }

  await withActor(prisma.user.update({
    where: { id: userId },
    data: {
      passwordHash: await hashPassword(password),
      failedLogins: 0,
      lockedUntil: null,
    },
  }));
  // เปลี่ยนรหัสผ่านแล้วต้องเตะ session เดิมออกทั้งหมด
  await prisma.refreshToken.updateMany({
    where: { userId, revokedAt: null },
    data: { revokedAt: new Date() },
  });

  await audit({
    userId: session.userId,
    action: "USER_PASSWORD_RESET",
    targetId: userId,
  });
  revalidatePath(`/admin/users/${userId}`);
}

export async function deleteUserAction(formData: FormData) {
  const session = await guard(ADMIN_PERMS.userManage);
  const userId = String(formData.get("userId") ?? "");
  if (userId === session.userId) throw new Error("ลบบัญชีตัวเองไม่ได้");
  const delTarget = await assertManageableUser(session, userId);
  await assertCanManage(session, userId);
  if (delTarget.orgId && (await isOrgOwner(delTarget.orgId, userId))) {
    throw new Error("คนนี้เป็นเจ้าของบริษัท — โอนความเป็นเจ้าของให้คนอื่นก่อน ถึงจะลบได้");
  }

  // ลบ user ที่เป็นหัวหน้าแผนกอยู่ยังทำได้ (คนอื่นในแผนกไม่ได้หายไปด้วย) แต่
  // department_heads แถวนั้นจะถูก cascade ทิ้งไปเงียบๆ — เตือนไว้ก่อนลบจริง
  const headOfCount = await prisma.departmentHead.count({ where: { userId } });
  if (headOfCount > 0 && String(formData.get("confirmHeadRemoval") ?? "") !== "1") {
    throw new Error(
      `คนนี้เป็นหัวหน้าแผนกอยู่ ${headOfCount} แผนก — ลบแล้วแผนกนั้นจะไม่มีหัวหน้า กดยืนยันอีกครั้งเพื่อลบต่อ`
    );
  }

  // ปิด principal ก่อนลบ — ลบแถวใน core.users แล้วจะหา orgId ไม่เจออีก และ
  // principal ที่ค้างอยู่จะยังรับ token เดิมได้จนหมดอายุ
  // (ไม่ลบ principal ทิ้ง เพราะ audit/ผลลงเวลาเก่ายังอ้างถึงอยู่)
  const doomed = await prisma.user.findUnique({
    where: { id: userId },
    select: { orgId: true },
  });
  if (doomed?.orgId) {
    try {
      await setWorkforcePrincipalStatus(doomed.orgId, userId, false, session.userId);
    } catch (err) {
      console.error("[workforce] disable principal before delete failed:", userId, err);
    }
  }

  await withActor(prisma.user.delete({ where: { id: userId } }));
  await audit({ userId: session.userId, action: "USER_DELETED", targetId: userId });
  redirect("/admin/users");
}

/* ═══════════════════════ บทบาท & สิทธิ์ ═══════════════════════ */

export async function createRoleAction(formData: FormData) {
  const session = await guard(ADMIN_PERMS.roleManage);
  const code = String(formData.get("code") ?? "").trim().toUpperCase();
  const name = String(formData.get("name") ?? "").trim();
  const description = String(formData.get("description") ?? "").trim();

  if (!/^[A-Z0-9_]{2,40}$/.test(code)) {
    throw new Error("รหัสบทบาทใช้ได้เฉพาะ A-Z 0-9 _ ความยาว 2-40 ตัว");
  }
  if (!name) throw new Error("กรุณากรอกชื่อบทบาท");

  const dup = await prisma.role.findFirst({
    where: { code, OR: [{ orgId: session.orgId }, { orgId: null }] },
  });
  if (dup) throw new Error("มีบทบาทรหัสนี้อยู่แล้ว");

  const role = await withActor(prisma.role.create({
    data: { orgId: session.orgId, code, name, description: description || null },
  }));

  // บทบาทที่สร้างใหม่ได้ชุดพื้นฐานติดตัวไปเลย — กติกาของระบบคือทุกคนเข้าถึงได้
  // ทุกโมดูล ต่างกันที่สิทธิ์การใช้งานข้างใน ถ้าเริ่มจากศูนย์ คนที่ถูกย้ายมาถือ
  // บทบาทใหม่จะล็อกอินเข้ามาเจอหน้าเปล่าจนกว่าแอดมินจะไล่ติ๊กเอง
  const baseline = await prisma.permission.findMany({
    where: { code: { in: BASELINE_PERMS } },
    select: { id: true },
  });
  await withActor(prisma.rolePermission.createMany({
    data: baseline.map((p) => ({ roleId: role.id, permissionId: p.id })),
    skipDuplicates: true,
  }));

  await audit({
    userId: session.userId,
    action: "ROLE_CREATED",
    targetId: role.id,
    detail: { code },
  });
  redirect(`/admin/roles/${role.id}`);
}

export async function updateRoleAction(formData: FormData) {
  const session = await guard(ADMIN_PERMS.roleManage);
  const roleId = String(formData.get("roleId") ?? "");
  await assertEditableRole(session.orgId, roleId);

  const name = String(formData.get("name") ?? "").trim();
  const description = String(formData.get("description") ?? "").trim();
  if (!name) throw new Error("กรุณากรอกชื่อบทบาท");

  // แผนกที่ role นี้เกี่ยวข้องด้วย — ไม่บังคับ ไม่มีผลต่อสิทธิ์ใดๆ แค่จัดกลุ่ม/
  // เป็นทางลัดตั้งหัวหน้าแผนก (ดู addRoleHeadAction ด้านล่าง)
  const departmentId = String(formData.get("departmentId") ?? "").trim();
  if (departmentId) await assertEditableDepartment(session.orgId, departmentId);

  await withActor(prisma.role.update({
    where: { id: roleId },
    data: { name, description: description || null, departmentId: departmentId || null },
  }));
  await audit({
    userId: session.userId,
    action: "ROLE_UPDATED",
    targetId: roleId,
    detail: { departmentId: departmentId || null },
  });
  revalidatePath(`/admin/roles/${roleId}`);
  revalidatePath("/admin/roles");
}

export async function setRolePermissionsAction(formData: FormData) {
  const session = await guard(ADMIN_PERMS.roleManage);
  const roleId = String(formData.get("roleId") ?? "");
  await assertEditableRole(session.orgId, roleId);

  const permissionIds = formData.getAll("permissionIds").map(String).filter(Boolean);

  // รับเฉพาะ id ที่มีจริงในแคตตาล็อก — กันค่าที่ยิงมั่วมาจากฟอร์ม
  const picked = await prisma.permission.findMany({
    where: { id: { in: permissionIds } },
    select: { id: true, code: true },
  });
  // คนงานรายวัน: จัดการ/แก้สถานะได้ = ต้องเห็นตารางด้วย (เมนูผูกกับสิทธิ์ดู) — ติ๊กให้เอง
  const valid = [...picked];
  if (picked.some((p) => p.code === DW_PERMS.manage || p.code === DW_PERMS.override || p.code === DW_PERMS.pay) && !picked.some((p) => p.code === DW_PERMS.view)) {
    const view = await prisma.permission.findUnique({ where: { code: DW_PERMS.view }, select: { id: true, code: true } });
    if (view) valid.push(view);
  }
  // เบิกจ่าย & OT: ได้สิทธิ์ตัวไหนของโมดูลก็ต้องเข้าโมดูลได้ (เมนูหลักผูกกับ access) — ติ๊กให้เอง
  if (picked.some((p) => p.code.startsWith("requests.") && p.code !== REQ_PERMS.access) && !valid.some((p) => p.code === REQ_PERMS.access)) {
    const access = await prisma.permission.findUnique({ where: { code: REQ_PERMS.access }, select: { id: true, code: true } });
    if (access) valid.push(access);
  }

  await prisma.$transaction([
    prisma.$executeRaw`SELECT set_config('smartboss.actor', ${session.userId}, true)`,
    prisma.rolePermission.deleteMany({ where: { roleId } }),
    prisma.rolePermission.createMany({
      data: valid.map((p) => ({ roleId, permissionId: p.id })),
      skipDuplicates: true,
    }),
  ]);
  await uncache(`role-perms:${roleId}`);

  await audit({
    userId: session.userId,
    action: "ROLE_PERMISSIONS_CHANGED",
    targetId: roleId,
    detail: { count: valid.length },
  });
  // สิทธิ์ฝั่งระบบบุคคลคิดจากสิทธิ์ของบทบาท — ไม่ซิงก์ต่อ ติ๊กเพิ่มแล้วกดใช้ไม่ได้ (403) และติ๊กออกแล้วสิทธิ์ยังค้าง
  const holders = await prisma.userRole.findMany({ where: { roleId, user: { orgId: session.orgId, isActive: true } }, select: { userId: true } });
  for (const h of holders) await syncUserToWorkforce(h.userId, session.orgId, session.userId);
  revalidatePath(`/admin/roles/${roleId}`);
  revalidatePath("/admin/roles");
}

export async function deleteRoleAction(formData: FormData) {
  const session = await guard(ADMIN_PERMS.roleManage);
  const roleId = String(formData.get("roleId") ?? "");
  await assertEditableRole(session.orgId, roleId);

  const inUse = await prisma.userRole.count({ where: { roleId } });
  if (inUse > 0) {
    throw new Error(`ยังมีผู้ใช้ ${inUse} คนถือบทบาทนี้อยู่ — ย้ายผู้ใช้ออกก่อน`);
  }

  await withActor(prisma.role.delete({ where: { id: roleId } }));
  await uncache(`role-perms:${roleId}`);
  await audit({ userId: session.userId, action: "ROLE_DELETED", targetId: roleId });
  redirect("/admin/roles");
}

/* ═══════════════════════ แผนก ═══════════════════════ */

export async function createDepartmentAction(formData: FormData) {
  const session = await guard(ADMIN_PERMS.departmentManage);
  const name = String(formData.get("name") ?? "").trim();
  const description = String(formData.get("description") ?? "").trim();
  if (!name) throw new Error("กรุณากรอกชื่อแผนก");

  const department = await withActor(prisma.department.create({
    data: { orgId: session.orgId, name, description: description || null },
  }));
  await uncache(`departments:${session.orgId}`);
  await audit({
    userId: session.userId,
    action: "DEPARTMENT_CREATED",
    targetId: department.id,
    detail: { name },
  });
  redirect(`/admin/departments/${department.id}`);
}

export async function updateDepartmentAction(formData: FormData) {
  const session = await guard(ADMIN_PERMS.departmentManage);
  const departmentId = String(formData.get("departmentId") ?? "");
  await assertEditableDepartment(session.orgId, departmentId);

  const name = String(formData.get("name") ?? "").trim();
  const description = String(formData.get("description") ?? "").trim();
  if (!name) throw new Error("กรุณากรอกชื่อแผนก");

  await withActor(prisma.department.update({
    where: { id: departmentId },
    data: { name, description: description || null },
  }));
  await uncache(`departments:${session.orgId}`);
  await audit({ userId: session.userId, action: "DEPARTMENT_UPDATED", targetId: departmentId });
  revalidatePath(`/admin/departments/${departmentId}`);
  revalidatePath("/admin/departments");
}

/**
 * ตั้ง/ถอดหัวหน้าแผนก — คุม data scope (เห็น/แก้ข้อมูลของทั้งแผนก) คนละเรื่อง
 * กับสิทธิ์การใช้เมนู (มาจาก Role อย่างเดียว) แผนกหนึ่งมีหัวหน้าได้หลายคน
 *
 * ใช้ร่วมกันทั้งจากหน้า "แก้ไขแผนก" ตรงๆ และทางลัดจากหน้า "แก้ไขบทบาท"
 * (ผ่าน `viaRoleId` — role ที่ผูกแผนกไว้แล้ว, Role.departmentId) สิทธิ์ที่ต้อง
 * มีเหมือนกันทั้งสองทาง (departmentManage เสมอ — role ผูกกับแผนกแค่ไหนก็ไม่ได้
 * ปลดล็อกสิทธิ์นี้ให้)
 */
async function setDepartmentHead(
  session: OrgSession,
  { departmentId, userId, present, viaRoleId }: { departmentId: string; userId: string; present: boolean; viaRoleId?: string }
) {
  await assertEditableDepartment(session.orgId, departmentId);

  if (present) {
    const target = await prisma.user.findFirst({ where: { id: userId, orgId: session.orgId } });
    if (!target) throw new Error("ไม่พบผู้ใช้รายนี้ในบริษัท");
    await withActor(prisma.departmentHead.upsert({
      where: { departmentId_userId: { departmentId, userId } },
      create: { departmentId, userId },
      update: {},
    }));
  } else {
    await withActor(prisma.departmentHead.deleteMany({ where: { departmentId, userId } }));
  }

  await audit({
    userId: session.userId,
    action: present ? "DEPARTMENT_HEAD_ADDED" : "DEPARTMENT_HEAD_REMOVED",
    targetId: departmentId,
    detail: viaRoleId ? { userId, viaRoleId } : { userId },
  });
  revalidatePath(`/admin/departments/${departmentId}`);
  if (viaRoleId) revalidatePath(`/admin/roles/${viaRoleId}`);
}

export async function addDepartmentHeadAction(formData: FormData) {
  const session = await guard(ADMIN_PERMS.departmentManage);
  await setDepartmentHead(session, {
    departmentId: String(formData.get("departmentId") ?? ""),
    userId: String(formData.get("userId") ?? ""),
    present: true,
  });
}

export async function removeDepartmentHeadAction(formData: FormData) {
  const session = await guard(ADMIN_PERMS.departmentManage);
  await setDepartmentHead(session, {
    departmentId: String(formData.get("departmentId") ?? ""),
    userId: String(formData.get("userId") ?? ""),
    present: false,
  });
}

/** ทางลัดตั้ง/ถอดหัวหน้าแผนกจากหน้า "แก้ไขบทบาท" โดยตรง — ดู setDepartmentHead */
export async function addRoleHeadAction(formData: FormData) {
  const session = await guard(ADMIN_PERMS.departmentManage);
  await setDepartmentHead(session, {
    departmentId: String(formData.get("departmentId") ?? ""),
    userId: String(formData.get("userId") ?? ""),
    present: true,
    viaRoleId: String(formData.get("roleId") ?? ""),
  });
}

export async function removeRoleHeadAction(formData: FormData) {
  const session = await guard(ADMIN_PERMS.departmentManage);
  await setDepartmentHead(session, {
    departmentId: String(formData.get("departmentId") ?? ""),
    userId: String(formData.get("userId") ?? ""),
    present: false,
    viaRoleId: String(formData.get("roleId") ?? ""),
  });
}

export async function deleteDepartmentAction(formData: FormData) {
  const session = await guard(ADMIN_PERMS.departmentManage);
  const departmentId = String(formData.get("departmentId") ?? "");
  await assertEditableDepartment(session.orgId, departmentId);

  // orgId ซ้ำซ้อนกับ assertEditableDepartment ด้านบนที่เช็คไปแล้วว่า
  // departmentId เป็นของ org นี้จริง — แต่เติมไว้เป็นกำแพงชั้นสองของ query
  // นี้เอง เผื่อวันหน้ามีใคร refactor ตัดการเช็คด้านบนออกโดยไม่ตั้งใจ
  const inUse = await prisma.user.count({ where: { orgId: session.orgId, departmentId } });
  if (inUse > 0) {
    throw new Error(`ยังมีผู้ใช้ ${inUse} คนอยู่แผนกนี้ — ย้ายคนออกก่อน`);
  }
  // แผนกที่ไม่มีสมาชิกแล้วแต่ยังมีคนถูกตั้งเป็นหัวหน้าอยู่ (สังกัดแผนกอื่นก็
  // ถูกตั้งเป็นหัวหน้าแผนกนี้ได้ — ไม่บังคับว่าหัวหน้าต้องสังกัดแผนกตัวเอง) —
  // ลบแผนกไปแบบนี้จะพา department_heads แถวนั้น cascade หายไปเงียบๆ
  const headCount = await prisma.departmentHead.count({ where: { departmentId } });
  if (headCount > 0) {
    throw new Error(`ยังมีหัวหน้าแผนก ${headCount} คน — ถอดหัวหน้าออกก่อน`);
  }

  await withActor(prisma.department.delete({ where: { id: departmentId } }));
  await uncache(`departments:${session.orgId}`);
  await audit({ userId: session.userId, action: "DEPARTMENT_DELETED", targetId: departmentId });
  redirect("/admin/departments");
}

/**
 * ตั้งแผนก "ปัจจุบัน" ของผู้ใช้คนเดียว — คนละอย่างกับบทบาท (ถือได้หลายอัน)
 * แผนกมีได้แค่หนึ่งต่อคน ว่าง = เลือก "ไม่ระบุ"
 */
export async function setUserDepartmentAction(formData: FormData) {
  const session = await guard(ADMIN_PERMS.userManage);
  const userId = String(formData.get("userId") ?? "");
  await assertCanManage(session, userId);
  const target = await assertManageableUser(session, userId);
  if (!target.orgId) throw new Error("ผู้ใช้ระดับแพลตฟอร์มไม่มีแผนก");

  const departmentId = String(formData.get("departmentId") ?? "").trim();
  if (departmentId) await assertEditableDepartment(target.orgId, departmentId);

  await withActor(prisma.user.update({
    where: { id: userId },
    data: { departmentId: departmentId || null },
  }));

  await audit({
    userId: session.userId,
    action: "USER_DEPARTMENT_CHANGED",
    targetId: userId,
    detail: { departmentId: departmentId || null },
  });
  revalidatePath("/admin/users");
  revalidatePath(`/admin/users/${userId}`);
}

/* ═══════════════════════ โมดูล & บริษัท ═══════════════════════ */

export async function toggleModuleAction(formData: FormData) {
  const session = await guard(ADMIN_PERMS.moduleManage);
  const moduleId = String(formData.get("moduleId") ?? "");
  const enable = String(formData.get("enable") ?? "") === "1";

  const mod = await prisma.module.findUnique({ where: { id: moduleId } });
  if (!mod) throw new Error("ไม่พบโมดูล");
  // หน้าจอปิดปุ่มไว้แล้ว — มาถึงตรงนี้ได้แค่หน้าที่เปิดค้างไว้ก่อนมีคนงาน: โหลดหน้าใหม่ให้เห็นเหตุผล ไม่ปิดให้
  if (mod.code === WORKERS_MENU_CODE && !enable && (await activeWorkerCount(session.orgId)) > 0) {
    revalidatePath("/admin/modules");
    return;
  }

  await withActor(prisma.orgModule.upsert({
    where: { orgId_moduleId: { orgId: session.orgId, moduleId } },
    update: { isEnabled: enable },
    create: { orgId: session.orgId, moduleId, isEnabled: enable },
  }));
  await uncache(`modules:${session.orgId}`);

  await audit({
    userId: session.userId,
    action: enable ? "MODULE_ENABLED" : "MODULE_DISABLED",
    targetId: moduleId,
    detail: { code: mod.code },
  });
  revalidatePath("/admin/modules");
  revalidatePath("/", "layout");
}

export async function updateOrganizationAction(formData: FormData) {
  const session = await guard(ADMIN_PERMS.orgManage);
  const name = String(formData.get("name") ?? "").trim();
  if (!name) throw new Error("กรุณากรอกชื่อบริษัท");

  await withActor(prisma.organization.update({
    where: { id: session.orgId },
    data: { name },
  }));

  // 1 บริษัท = 1 นิติบุคคลฝั่ง workforce ชื่อจึงต้องเป็นค่าเดียวกันเสมอ
  try {
    await syncWorkforceCompanyName(session.orgId, name, session.userId);
  } catch (err) {
    console.error("[workforce] sync company name failed:", session.orgId, err);
  }

  await audit({
    userId: session.userId,
    action: "ORG_UPDATED",
    targetId: session.orgId,
  });
  revalidatePath("/admin/organization");
}

/**
 * ชื่อเรียกตำแหน่งสูงสุดของบริษัท (CEO / Boss / ...) — ผู้ใช้ 8/11/2569 "เปลี่ยนจาก CEO เป็น Boss"
 * แสดงแทนคำว่า CEO ทั้งระบบ (lib/ceo-title.ts) · บทบาท/สิทธิ์จริงยังเป็นรหัส CEO เหมือนเดิม
 * ชื่อบทบาท CEO ของบริษัทเปลี่ยนตามด้วย ถ้ายังเป็นชื่อเรียกเดิมอยู่ (ไม่ทับชื่อที่ตั้งเองไว้อย่างอื่น)
 */
export async function updateCeoTitleAction(formData: FormData) {
  const session = await guard(ADMIN_PERMS.orgManage);
  const title = normalizeCeoTitle(formData.get("ceo_title"));
  const before = await ceoTitle(session.orgId);
  const { version } = await readStore<unknown>(session.orgId, CEO_TITLE_KEY);
  const saved = await writeStore(session.orgId, CEO_TITLE_KEY, { ceo: title }, version, session.userId);
  if (!saved.ok) throw new Error("มีคนแก้พร้อมกัน — ลองบันทึกอีกครั้ง");
  forgetCeoTitle(session.orgId);
  await withActor(prisma.role.updateMany({
    where: { orgId: session.orgId, code: "CEO", name: { in: [before, "CEO"] } },
    data: { name: title },
  }));
  await audit({ userId: session.userId, action: "ORG_UPDATED", targetId: session.orgId });
  revalidatePath("/", "layout");
}

/* ═══════════════════════ เกณฑ์คะแนนผลงาน ═══════════════════════ */

/**
 * บันทึกเกณฑ์คะแนนของบริษัท
 *
 * ทุกตัวเลขที่ตัดสินว่า "ผลงานดีหรือไม่ดี" ตั้งได้ที่นี่ ไม่มีค่าฝังในโค้ด
 * เพราะแต่ละบริษัทผ่อนผันไม่เท่ากัน — บางที่สาย 5 นาทีถือว่าสาย บางที่ 30 นาที
 *
 * ไม่ย้อนไปแก้เหตุการณ์ที่บันทึกไปแล้ว (points ถูกตรึงไว้ตอนบันทึก)
 * ตั้งใจให้เป็นอย่างนั้น — ไม่งั้นการปรับเกณฑ์วันนี้จะเปลี่ยนคะแนนย้อนหลัง
 * ของทุกคนโดยไม่มีใครรู้ตัว
 */
const perfNumbers = z.object({
  baseScore: z.number().int().min(0).max(1000),
  // ผ่อนผันการมาสายไม่ได้ตั้งที่นี่แล้ว — ใช้ของนโยบายการลงเวลาที่เดียว (ดู lib/attendance-performance.ts)
  pmGraceDays: z.number().int().min(0).max(365),
  workOrderGraceDays: z.number().int().min(0).max(365),
});

/** ช่องว่าง = ใช้ค่าเริ่มต้น ไม่ใช่ 0 — Number("") คืน 0 ซึ่งผิดความหมาย */
function optionalInt(value: FormDataEntryValue | null): number | null {
  const raw = String(value ?? "").trim();
  if (!raw) return null;
  const n = Number(raw);
  return Number.isInteger(n) ? n : null;
}

export async function savePerformanceSettingsAction(formData: FormData) {
  const session = await guard(ADMIN_PERMS.performanceSettingManage);
  const orgId = await resolveTargetOrgId(session, formData);

  const numbers = perfNumbers.parse({
    baseScore: Number(formData.get("baseScore")),
    pmGraceDays: Number(formData.get("pmGraceDays")),
    workOrderGraceDays: Number(formData.get("workOrderGraceDays")),
  });

  // เก็บเฉพาะคีย์ที่ระบบรู้จัก — ที่เหลือปล่อยว่างไว้ให้ใช้ค่าเริ่มต้น
  // (เหตุการณ์ชนิดใหม่ที่เพิ่มทีหลังจึงไม่ต้องให้ทุกบริษัทมาตั้งใหม่)
  const rulePoints: Record<string, number> = {};
  for (const key of Object.keys(PERFORMANCE_CATEGORIES)) {
    const n = optionalInt(formData.get(`rule_${key}`));
    if (n !== null && n >= -100 && n <= 100) rulePoints[key] = n;
  }

  // เกรดตั้งชื่อเองได้ (A-F, ผ่าน/ไม่ผ่าน, ดีมาก/ดี/พอใช้ ...) แถวที่เว้นว่างถูกตัดทิ้ง
  const gradeThresholds: Record<string, number> = {};
  for (const [index, name] of formData.getAll("gradeName").entries()) {
    const label = String(name).trim();
    const min = optionalInt(formData.getAll("gradeMin")[index] ?? null);
    if (!label || min === null || min < 0 || min > 1000) continue;
    if (label in gradeThresholds) throw new Error(`ชื่อเกรด "${label}" ซ้ำกัน`);
    gradeThresholds[label] = min;
  }
  if (Object.keys(gradeThresholds).length === 0) {
    throw new Error("ต้องมีเกณฑ์เกรดอย่างน้อยหนึ่งระดับ");
  }

  // เกณฑ์เปลี่ยน → รอบก่อน "เริ่มใช้" คงเกณฑ์เดิม (ค่าคอม/เกรดย้อนหลังไม่เปลี่ยนตาม) · "all" = ทุกรอบรวมย้อนหลัง (แบบเดิม)
  const before = await loadPerformanceSettings(orgId);
  const gradeFromRaw = String(formData.get("gradeFrom") ?? "current");
  const currentRound = scorePeriodOf(await loadScorePeriodConfig(orgId), new Date());
  const effectiveFrom = gradeFromRaw === "all" ? null : gradeFromRaw === "next" ? shiftMonth(currentRound, 1) : currentRound;
  // ค่าคอมของแต่ละเกรด (คอลัมน์ในตารางเกรด) — ตรวจครบทุกช่องก่อนบันทึกอะไรเลย · เฉพาะคนแก้เงินเดือนได้ + บริษัทของตัวเอง
  let commissionUpdate: Awaited<ReturnType<typeof buildGradeCommissionUpdate>> = null;
  const commRaw = formData.getAll("gradeComm").map(String);
  if (commRaw.length > 0 && orgId === session.orgId && (await salaryAccess(session)).canEdit) {
    const names = formData.getAll("gradeName").map((n) => String(n).trim());
    const entries: [string, string][] = [];
    names.forEach((n, i) => {
      if (n && n in gradeThresholds) entries.push([n, commRaw[i] ?? ""]);
    });
    entries.push(["F", String(formData.get("gradeCommF") ?? "")]);
    commissionUpdate = await buildGradeCommissionUpdate(orgId, entries);
  }

  const gradeThresholdHistory = historyToJson(
    nextGradeHistory(before.gradeThresholds, before.gradeHistory, sortThresholds(gradeThresholds), effectiveFrom),
  );

  const startRaw = String(formData.get("scoringStartDate") ?? "").trim();
  if (startRaw && !/^\d{4}-\d{2}-\d{2}$/.test(startRaw)) {
    throw new Error("วันที่เริ่มนับคะแนนไม่ถูกต้อง");
  }
  const scoringStartDate = startRaw ? new Date(`${startRaw}T00:00:00Z`) : null;

  const data = {
    enabled: formData.get("enabled") === "1",
    ...numbers,
    scoringStartDate,
    missingPunchCountsAsAbsent: formData.get("missingPunchCountsAsAbsent") === "1",
    rulePoints,
    gradeThresholds,
    gradeThresholdHistory,
    updatedBy: session.userId,
  };

  await prisma.$transaction([
    prisma.$executeRaw`SELECT set_config('smartboss.actor', ${session.userId}, true)`,
    prisma.performanceSetting.upsert({
      where: { orgId },
      update: data,
      create: { orgId, ...data },
    }),
    ...(commissionUpdate
      ? [
          prisma.commissionSetting.upsert({
            where: { orgId },
            update: { ...commissionUpdate, updatedBy: session.userId },
            create: { orgId, ...commissionUpdate, updatedBy: session.userId },
          }),
        ]
      : []),
  ]);

  await audit({
    userId: session.userId,
    action: "PERFORMANCE_SETTINGS_UPDATED",
    targetId: orgId,
    detail: commissionUpdate ? { ...data, commission: commissionUpdate } : data,
  });
  revalidatePath("/salary/commission");
  revalidatePath("/admin/performance");
  revalidatePath("/admin/performance/settings");
  revalidatePath("/hr/settings/scoring");
  revalidatePath("/hr/employees");
}

/**
 * วันตัดรอบเกรด (lib/score-period.ts) — วันปกติของทุกเดือน + เปลี่ยนเฉพาะเดือน (รอบปัจจุบันและ 11 รอบถัดไป)
 * รอบที่ผ่านไปแล้วแก้ไม่ได้ (เก็บค่าที่ตั้งไว้เดิม) — ไม่งั้นเกรดย้อนหลังที่ใช้คิดเงินไปแล้วจะเปลี่ยน
 */
export async function saveScorePeriodAction(formData: FormData) {
  const session = await guard(ADMIN_PERMS.performanceSettingManage);
  const orgId = await resolveTargetOrgId(session, formData);

  const cutoffDay = Number(formData.get("cutoffDay"));
  if (!Number.isInteger(cutoffDay) || cutoffDay < 1 || cutoffDay > 31) {
    throw new Error("วันตัดรอบปกติต้องเป็นวันที่ 1–31");
  }
  const previous = await loadScorePeriodConfig(orgId);
  const editableMonths = editableScorePeriodMonths(previous);
  const current = editableMonths[0]!;
  const editable = new Set(editableMonths);
  // รอบที่ผ่านไปแล้ว: เก็บค่าเดิมไว้ตามเดิม
  const overrides: Record<string, number> = Object.fromEntries(
    Object.entries(previous.overrides).filter(([month]) => month < current)
  );
  for (const month of editable) {
    const raw = String(formData.get(`override_${month}`) ?? "").trim();
    if (!raw) continue;
    const day = Number(raw);
    if (!Number.isInteger(day) || day < 1 || day > 31) throw new Error(`วันตัดรอบของ ${month} ไม่ถูกต้อง`);
    if (day !== cutoffDay) overrides[month] = day;
  }

  const config = { cutoffDay, overrides, calendarMonthsUntil: previous.calendarMonthsUntil };
  await saveScorePeriodConfig(orgId, config, session.userId);
  await audit({ userId: session.userId, action: "SCORE_PERIOD_UPDATED", targetId: orgId, detail: config });
  revalidatePath("/admin/performance");
  revalidatePath("/admin/performance/settings");
  revalidatePath("/hr/settings/scoring");
  revalidatePath("/hr/my-score");
  revalidatePath("/hr/employees");
}

/* ═══════════════════════ ความปลอดภัยตอนเข้าสู่ระบบ ═══════════════════════ */

/**
 * ตั้งค่าล็อกบัญชี / ความยาวรหัสผ่าน / อายุ session ของบริษัท
 *
 * ค่าที่รับมาถูกบีบเข้าขอบเขตด้วย clampSecuritySetting เสมอ ไม่ใช่แค่พึ่ง
 * `min`/`max` ในฟอร์ม — คนที่ยิง action ตรง ๆ ข้ามการตรวจฝั่งหน้าจอได้หมด
 * และค่าอย่าง maxFailedLogins = 0 จะล็อกทุกคนออกจากระบบตั้งแต่ครั้งแรกที่พิมพ์ผิด
 */
export async function saveSecuritySettingsAction(formData: FormData) {
  const session = await guard(ADMIN_PERMS.securitySettingManage);
  const orgId = await resolveTargetOrgId(session, formData);

  const data = {
    maxFailedLogins: clampSecuritySetting(
      "maxFailedLogins",
      Number(formData.get("maxFailedLogins"))
    ),
    lockMinutes: clampSecuritySetting(
      "lockMinutes",
      Number(formData.get("lockMinutes"))
    ),
    passwordMinLength: clampSecuritySetting(
      "passwordMinLength",
      Number(formData.get("passwordMinLength"))
    ),
    // ── สวิตช์เพิ่ม 11/11/2569 — ไม่ติ๊ก/เว้นว่าง = ปิด (พฤติกรรมเดิม) ──
    requireCurrentPassword: formData.get("requireCurrentPassword") === "on",
    idleLogoutMinutes: clampIdleLogout(Number(formData.get("idleLogoutMinutes"))),
    // รับเฉพาะรหัสบทบาทที่มีจริงในบริษัทนี้ — กันยิงค่าแปลก ๆ เข้ามา
    twoFactorRoles: await validRoleCodes(orgId, formData.getAll("twoFactorRoles").map(String)),
    salaryAllowedIps: parseIpList(String(formData.get("salaryAllowedIps") ?? "")),
    notifyNewDevice: formData.get("notifyNewDevice") === "on",
    updatedBy: session.userId,
  };

  await withActor(prisma.securitySetting.upsert({
    where: { orgId },
    update: data,
    create: { orgId, ...data },
  }));

  await audit({
    userId: session.userId,
    action: "SECURITY_SETTINGS_UPDATED",
    targetId: orgId,
    detail: data,
  });
  revalidatePath("/admin/security");
}

async function validRoleCodes(orgId: string, codes: string[]): Promise<string[]> {
  if (codes.length === 0) return [];
  const roles = await prisma.role.findMany({
    where: { OR: [{ orgId }, { orgId: null }], code: { in: codes } },
    select: { code: true },
  });
  return Array.from(new Set(roles.map((r) => r.code)));
}

/**
 * ล้างยืนยันตัวตน 2 ชั้นให้ผู้ใช้ (มือถือหาย + ไม่มีรหัสสำรอง) — เจ้าตัวเข้าได้ด้วยรหัสผ่านแล้วตั้งใหม่เอง
 * บันทึกประวัติ + แจ้งเจ้าของบัญชีทุกครั้ง เพราะเป็นการลดการป้องกันของบัญชีคนอื่น
 */
export async function resetTwoFactorAction(formData: FormData) {
  const session = await guard(ADMIN_PERMS.userManage);
  const userId = String(formData.get("userId") ?? "");
  await assertCanManage(session, userId);
  await assertManageableUser(session, userId);
  const target = await prisma.user.findUnique({ where: { id: userId }, select: { orgId: true, totpEnabledAt: true } });
  if (!target?.totpEnabledAt) return;

  await withActor(prisma.user.update({
    where: { id: userId },
    data: { totpSecret: null, totpEnabledAt: null, totpRecoveryHashes: [], totpLastStep: null },
  }));
  await audit({ userId: session.userId, action: "TWO_FACTOR_RESET_BY_ADMIN", targetId: userId });
  if (target.orgId) {
    await notifyUser(target.orgId, userId, {
      title: "ผู้ดูแลล้างยืนยันตัวตน 2 ชั้นของคุณแล้ว",
      body: "ตอนนี้เข้าสู่ระบบได้ด้วยรหัสผ่านอย่างเดียว — ตั้งใหม่ได้ที่ บัญชีของฉัน › ความปลอดภัย · ถ้าคุณไม่ได้ขอ แจ้งผู้ดูแลทันที",
      type: "account_security",
    }).catch(() => undefined);
  }
  revalidatePath(`/admin/users/${userId}`);
}

/**
 * ปลดล็อกบัญชีที่โดนล็อกจากการกรอกรหัสผิด
 *
 * มีไว้เพราะทางเลือกอื่นแย่กว่า: รอ 15 นาที (คนทำงานหยุดรอ) หรือให้คนที่
 * เข้าฐานข้อมูลได้ไปสั่ง UPDATE เอง (ไม่มีบันทึกว่าใครปลดให้ใครเมื่อไหร่)
 */
export async function unlockUserAction(formData: FormData) {
  const session = await guard(ADMIN_PERMS.userManage);
  const userId = String(formData.get("userId") ?? "");
  const orgId = await resolveTargetOrgId(session, formData);

  // จำกัดให้ปลดได้เฉพาะคนในบริษัทเดียวกัน — กันแอดมินบริษัทหนึ่งไปยุ่งกับอีกบริษัท
  const target = await prisma.user.findFirst({
    where: { id: userId, orgId },
    select: { id: true, email: true },
  });
  if (!target) throw new Error("ไม่พบผู้ใช้รายนี้ในบริษัท");

  await withActor(prisma.user.update({
    where: { id: target.id },
    data: { failedLogins: 0, lockedUntil: null },
  }));

  await audit({
    userId: session.userId,
    action: "ACCOUNT_UNLOCKED",
    targetId: target.id,
    detail: { email: target.email },
  });
  revalidatePath("/admin/users");
}

/* ═══════════════════════ บริษัทใหม่ (SUPER_ADMIN) ═══════════════════════ */

const createOrgSchema = z.object({
  name: z.string().min(1, "กรุณากรอกชื่อบริษัท").max(120),
  slug: z
    .string()
    .regex(/^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/, "รหัสบริษัทใช้ได้เฉพาะ a-z 0-9 และ - ความยาว 3-40 ตัว"),
  planCode: z.enum(["FREE", "PRO", "ENTERPRISE"]),
  adminEmail: z.string().email("อีเมลไม่ถูกต้อง"),
  adminName: z.string().min(1, "กรุณากรอกชื่อผู้ดูแล").max(120),
  adminPassword: z.string().min(12, "รหัสผ่านอย่างน้อย 12 ตัวอักษร"),
});

/**
 * เปิดบริษัทใหม่ทั้งชุด — SUPER_ADMIN เท่านั้น
 *
 * "ชุด" คือทุกอย่างที่บริษัทต้องมีถึงจะใช้งานได้จริงตั้งแต่วันแรก:
 *   1. core.organizations
 *   2. บทบาททั้ง 10 + สิทธิ์ตั้งต้นของแต่ละบทบาท   (@smartboss/database/defaults)
 *   3. โมดูลที่เปิดให้ใช้
 *   4. tenant ฝั่ง workforce + role ระบบของ tenant นั้น
 *   5. ผู้ดูแลคนแรกของบริษัท (บทบาท ADMIN)
 *
 * ทำไมต้องครบชุดในครั้งเดียว: ถ้าขาดข้อไหนไป ระบบจะไม่พังทันที แต่จะ
 * "ว่างเปล่าเงียบ ๆ" — เช่นขาดข้อ 4 ทุกหน้าในโมดูลบุคคลจะไม่มีข้อมูลเลย
 * โดยไม่มี error ให้เห็น เพราะ RLS กรองทิ้ง หาสาเหตุยากมาก
 *
 * ข้อ 1-3 และ 5 อยู่ใน transaction เดียวกัน — ล้มกลางทางแล้วไม่เหลือบริษัทครึ่ง ๆ
 * ข้อ 4 อยู่นอก transaction เพราะต้องสลับ role ของ connection (SET LOCAL ROLE)
 * ทำในทรานแซกชันเดียวกับ Prisma ปกติไม่ได้ — ถ้าข้อนี้ล้มจะบอกให้ไปกดซ้ำ
 * ที่หน้ารายชื่อบริษัท (เรียกซ้ำได้ ไม่สร้างซ้ำ)
 */
export async function createOrganizationAction(formData: FormData) {
  const session = await requireOrg();
  // ตรวจสองชั้น: การเปิดบริษัทใหม่คืออำนาจระดับแพลตฟอร์ม ไม่ใช่ของแอดมินบริษัท
  if (!isSuperAdmin(session)) throw new Error("เฉพาะผู้ดูแลระบบสูงสุดเท่านั้น");
  if (!hasPermission(session, ADMIN_PERMS.orgCreate)) {
    throw new Error("ไม่มีสิทธิ์เปิดบริษัทใหม่");
  }

  const parsed = createOrgSchema.parse({
    name: String(formData.get("name") ?? "").trim(),
    slug: String(formData.get("slug") ?? "").trim().toLowerCase(),
    planCode: String(formData.get("planCode") ?? "PRO"),
    adminEmail: String(formData.get("adminEmail") ?? "").trim().toLowerCase(),
    adminName: String(formData.get("adminName") ?? "").trim(),
    adminPassword: String(formData.get("adminPassword") ?? ""),
  });

  // เช็คก่อนเข้า transaction เพื่อให้ได้ข้อความผิดพลาดที่อ่านรู้เรื่อง
  // (ปล่อยให้ unique constraint ยิงเองจะได้แค่ P2002 ที่ผู้ใช้อ่านไม่ออก)
  if (await prisma.organization.findUnique({ where: { slug: parsed.slug } })) {
    throw new Error(`รหัสบริษัท "${parsed.slug}" ถูกใช้แล้ว`);
  }
  if (await prisma.user.findUnique({ where: { email: parsed.adminEmail } })) {
    throw new Error("อีเมลนี้ถูกใช้งานแล้วในระบบ");
  }

  const passwordHash = await hashPassword(parsed.adminPassword);
  const permissionIdByCode = new Map(
    (await prisma.permission.findMany({ select: { id: true, code: true } })).map(
      (p) => [p.code, p.id]
    )
  );
  const modules = await prisma.module.findMany({
    // ไฟล์บริษัทเปิดให้บริษัทใหม่ด้วย เหมือนบริษัทที่สมัครเอง (ผู้ใช้ 14/12/2569)
    where: { code: { in: [...ENABLED_MODULES, "company_files", WORKERS_MENU_CODE] } },
    select: { id: true, code: true },
  });

  const org = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('smartboss.actor', ${session.userId}, true)`;
    const created = await tx.organization.create({
      data: {
        // รหัส SM0001 จองในทรานแซกชันเดียวกับการสร้างบริษัท —
        // ถ้าแยกกันแล้วสร้างล้มทีหลัง เลขจะถูกกินไปเปล่า ๆ
        code: await nextOrganizationCode(tx),
        slug: parsed.slug,
        name: parsed.name,
        planCode: parsed.planCode,
        isActive: true,
      },
    });
    // PM แบบนับรอบเป็นค่าพื้นฐาน — บริษัทใหม่เริ่มตั้งแต่วันสร้าง
    await tx.performanceSetting.create({ data: { orgId: created.id, pmRoundsFrom: todayBkkDate() } });

    await tx.role.createMany({
      data: ORG_ROLES.map((r) => ({ ...r, orgId: created.id, isSystem: false })),
    });
    const roles = await tx.role.findMany({
      where: { orgId: created.id },
      select: { id: true, code: true },
    });
    const roleIdByCode = new Map(roles.map((r) => [r.code, r.id]));

    const grants: { roleId: string; permissionId: string }[] = [];
    for (const [roleCode, codes] of Object.entries(ROLE_GRANTS)) {
      const roleId = roleIdByCode.get(roleCode);
      if (!roleId) continue;
      for (const code of codes) {
        const permissionId = permissionIdByCode.get(code);
        // ข้ามสิทธิ์ที่ยังไม่มีในแคตตาล็อก (โมดูลที่ยังไม่ได้ seed) แทนที่จะล้มทั้งชุด
        if (permissionId) grants.push({ roleId, permissionId });
      }
    }
    await tx.rolePermission.createMany({ data: grants, skipDuplicates: true });

    await tx.orgModule.createMany({
      data: modules.map((m) => ({
        orgId: created.id,
        moduleId: m.id,
        isEnabled: true,
      })),
      skipDuplicates: true,
    });

    const adminRoleId = roleIdByCode.get("ADMIN");
    if (!adminRoleId) throw new Error("ไม่พบบทบาท ADMIN ที่เพิ่งสร้าง");
    const admin = await tx.user.create({
      data: {
        email: parsed.adminEmail,
        name: parsed.adminName,
        passwordHash,
        orgId: created.id,
        roles: { create: { roleId: adminRoleId } },
      },
    });

    return { ...created, adminUserId: admin.id };
  });

  // นอก transaction — ต้องใช้ SET LOCAL ROLE ซึ่งอยู่ร่วมทรานแซกชันข้างบนไม่ได้
  let workforceNote: string | null = null;
  try {
    // ส่ง org.code (SM0001) เป็นรหัสนิติบุคคล ไม่ใช่ slug — เป็นรหัสที่ลูกค้าเห็น
    await provisionWorkforceTenant(
      org.id,
      org.slug,
      org.name,
      session.userId,
      org.code
    );
    // ผู้ดูแลคนแรกต้องเข้าโมดูลบุคคลได้ทันทีวันแรก ไม่ต้องรอใครไปรัน wf:sync
    await syncUserToWorkforce(org.adminUserId, org.id, session.userId);
  } catch (err) {
    // ไม่ล้มทั้งการสร้างบริษัท — บริษัทใช้โมดูลอื่นได้แล้ว เหลือแต่โมดูลบุคคล
    console.error("[createOrganization] provision workforce tenant failed:", err);
    workforceNote = "workforce-tenant-failed";
  }

  await audit({
    userId: session.userId,
    action: "ORG_CREATED",
    targetId: org.id,
    detail: {
      slug: org.slug,
      name: org.name,
      planCode: org.planCode,
      adminEmail: parsed.adminEmail,
      ...(workforceNote ? { warning: workforceNote } : {}),
    },
  });

  revalidatePath("/admin/organizations");
  redirect(`/admin/organizations?created=${org.slug}${workforceNote ? "&warn=1" : ""}`);
}

/**
 * เปิด tenant ฝั่ง workforce ให้บริษัทที่ยังไม่มี — ปุ่มซ่อมสำหรับกรณีข้างบนล้ม
 * เรียกซ้ำได้ ไม่สร้างซ้ำ
 */
export async function repairWorkforceTenantAction(formData: FormData) {
  const session = await requireOrg();
  if (!isSuperAdmin(session)) throw new Error("เฉพาะผู้ดูแลระบบสูงสุดเท่านั้น");

  const orgId = String(formData.get("orgId") ?? "");
  const org = await prisma.organization.findUnique({ where: { id: orgId } });
  if (!org) throw new Error("ไม่พบบริษัทนี้");

  const result = await provisionWorkforceTenant(
    org.id,
    org.slug,
    org.name,
    session.userId,
    org.code
  );

  // ซ่อมให้ครบชุด: บริษัทที่เปิดไว้ก่อนหน้านี้มีแต่ tenant ผู้ใช้ทุกคนจึงยังไม่มี
  // principal และเข้าโมดูลบุคคลไม่ได้ — ปุ่มนี้ต้องแก้ให้จบในครั้งเดียว
  const members = await prisma.user.findMany({
    where: { orgId: org.id },
    select: { id: true },
  });
  for (const member of members) {
    await syncUserToWorkforce(member.id, org.id, session.userId);
  }

  await audit({
    userId: session.userId,
    action: "ORG_WORKFORCE_PROVISIONED",
    targetId: org.id,
    detail: { ...result, principalsSynced: members.length },
  });
  revalidatePath("/admin/organizations");
}
