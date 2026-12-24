import "server-only";
import { prisma } from "@smartboss/database";
import { ORG_ROLES, ROLE_GRANTS, SELF_SIGNUP_CEO_GRANTS } from "@smartboss/database/defaults";
import { audit } from "@smartboss/auth";
import { nextOrganizationCode } from "@/lib/document-code";
import { todayBkkDate } from "@/modules/maintenance/lib/pm-rounds";
import { provisionWorkforceTenant } from "@/lib/workforce-provisioning";
import { syncUserToWorkforce } from "@/modules/admin/data/user-guards";
import { CEO_TITLE_KEY } from "@/lib/ceo-title";
import { createStoreIfAbsent } from "@/modules/report_task/lib/db/org-store";
import { BUSINESS_TYPES } from "./business-types";

export { BUSINESS_TYPES };

/**
 * สร้างบริษัทจากการสมัครเอง (13/12/2569) — แม่แบบบทบาท/สิทธิ์เดียวกับหน้า "เปิดบริษัทใหม่" ของทีมเรา
 * (createOrganizationAction ใน admin/actions.ts ไม่ได้แตะ) เพิ่ม: เจ้าของ = คนสมัคร, ทดลองใช้ฟรี, แผนกตั้งต้นตามประเภทธุรกิจ,
 * ชื่อเรียกหัวหน้า, เปิด 4 โมดูลหลัก (งาน · บุคคล · แจ้งซ่อม · แชท) + ไฟล์บริษัท
 */
export const TRIAL_DAYS = 30;
export const SIGNUP_MODULES = ["report_task", "hr", "maintenance", "chat", "company_files", "daily_worker"];


export interface SignupCompanyInput {
  companyName: string;
  businessType: string;
  /** boss = ผู้สมัครเป็นเจ้าของกิจการ (บทบาท CEO) · it = ผู้ดูแลระบบที่ตั้งระบบให้ (บทบาท ADMIN) */
  signerRole: "boss" | "it";
  bossTitle: string;
  email: string;
  name: string;
  passwordHash: string;
}

export async function provisionSignupCompany(input: SignupCompanyInput): Promise<{ orgId: string; userId: string }> {
  const permissionIdByCode = new Map((await prisma.permission.findMany({ select: { id: true, code: true } })).map((p) => [p.code, p.id]));
  const modules = await prisma.module.findMany({ where: { code: { in: SIGNUP_MODULES } }, select: { id: true } });
  const deptNames = (BUSINESS_TYPES.find((b) => b.code === input.businessType) ?? BUSINESS_TYPES.at(-1)!).departments;
  const bossTitle = input.bossTitle.trim().slice(0, 30) || "Boss";

  const result = await prisma.$transaction(async (tx) => {
    // ข้ามรหัสที่มีบริษัทใช้อยู่แล้ว (บริษัทแรกจาก seed ไม่ได้ผ่านตัวนับ — เจอตอนทดสอบ 13/12/2569)
    let code = await nextOrganizationCode(tx);
    for (let i = 0; i < 50 && (await tx.organization.findUnique({ where: { code }, select: { id: true } })); i++) code = await nextOrganizationCode(tx);
    const org = await tx.organization.create({
      data: {
        code,
        slug: code.toLowerCase(),
        name: input.companyName.trim().slice(0, 200),
        // ช่วงทดลองใช้ได้ทุกอย่างแบบแพ็กเกจ PRO
        planCode: "PRO",
        isActive: true,
        trialEndsAt: new Date(Date.now() + TRIAL_DAYS * 86_400_000),
        signupSource: "self",
        businessType: input.businessType,
      },
    });
    await tx.performanceSetting.create({ data: { orgId: org.id, pmRoundsFrom: todayBkkDate() } });
    await tx.role.createMany({
      data: ORG_ROLES.map((r) => ({ ...r, orgId: org.id, isSystem: false, ...(r.code === "CEO" ? { name: bossTitle } : {}) })),
    });
    const roles = await tx.role.findMany({ where: { orgId: org.id }, select: { id: true, code: true } });
    const roleIdByCode = new Map(roles.map((r) => [r.code, r.id]));
    const grants: { roleId: string; permissionId: string }[] = [];
    for (const [roleCode, codes] of Object.entries(ROLE_GRANTS)) {
      const roleId = roleIdByCode.get(roleCode);
      if (!roleId) continue;
      for (const c of roleCode === "CEO" ? [...codes, ...SELF_SIGNUP_CEO_GRANTS] : codes) {
        const permissionId = permissionIdByCode.get(c);
        if (permissionId) grants.push({ roleId, permissionId });
      }
    }
    await tx.rolePermission.createMany({ data: grants, skipDuplicates: true });
    await tx.orgModule.createMany({ data: modules.map((m) => ({ orgId: org.id, moduleId: m.id, isEnabled: true })), skipDuplicates: true });
    await tx.department.createMany({ data: deptNames.map((name) => ({ orgId: org.id, name })) });

    const roleId = roleIdByCode.get(input.signerRole === "boss" ? "CEO" : "ADMIN");
    if (!roleId) throw new Error("ไม่พบบทบาทตั้งต้น");
    const user = await tx.user.create({
      data: { email: input.email, name: input.name, passwordHash: input.passwordHash, orgId: org.id, roles: { create: { roleId } } },
    });
    await tx.organization.update({ where: { id: org.id }, data: { ownerUserId: user.id } });
    return { orgId: org.id, slug: org.slug, name: org.name, code: org.code, userId: user.id };
  });

  // ชื่อเรียกหัวหน้า (ใช้แทนคำว่า CEO ทั้งระบบ)
  await createStoreIfAbsent(result.orgId, CEO_TITLE_KEY, { ceo: bossTitle }, result.userId).catch(() => undefined);

  // นอก transaction — แบบเดียวกับการเปิดบริษัทของทีมเรา
  try {
    await provisionWorkforceTenant(result.orgId, result.slug, result.name, result.userId, result.code);
    await syncUserToWorkforce(result.userId, result.orgId, result.userId);
  } catch (err) {
    console.error("[signup] provision workforce tenant failed:", err);
  }
  await audit({ userId: result.userId, action: "SIGNUP_COMPLETED", targetId: result.orgId, detail: { businessType: input.businessType, signerRole: input.signerRole } });
  return { orgId: result.orgId, userId: result.userId };
}
