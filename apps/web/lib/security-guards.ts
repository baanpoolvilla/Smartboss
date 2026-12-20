import "server-only";
import { getSession } from "@smartboss/auth";
import { prisma } from "@smartboss/database";
import { loadSecuritySettings, twoFactorRequiredFor } from "./security-settings";
import { platformAdminPolicy, strictAdminIdle, strictestIdle } from "./platform-security";

export interface SecurityGuardState {
  /** ไม่แตะหน้าจอกี่นาทีแล้วออกจากระบบเอง · 0 = ไม่ใช้ */
  idleMinutes: number;
  /** บริษัทบังคับให้บทบาทของคนนี้เปิดยืนยันตัวตน 2 ชั้น แต่เจ้าตัวยังไม่ได้เปิด */
  mustSetupTwoFactor: boolean;
}

const OFF: SecurityGuardState = { idleMinutes: 0, mustSetupTwoFactor: false };

/**
 * สิ่งที่บริษัทตั้งไว้ที่ หลังบ้าน › ความปลอดภัย ซึ่งมีผลกับผู้ใช้คนนี้ทุกหน้า
 * บริษัทที่ไม่เคยตั้งอะไร = ปิดทั้งคู่ (พฤติกรรมเดิม) และไม่ query ผู้ใช้เพิ่ม
 */
export async function loadSecurityGuards(): Promise<SecurityGuardState> {
  const session = await getSession();
  if (!session) return OFF;
  // Super Admin อาจไม่สังกัดบริษัท และหน้าตั้งค่าของบริษัทบังคับบทบาทนี้ไม่ได้ ⇒ คุมด้วย env ของแพลตฟอร์ม
  const platform = session.roles.includes("SUPER_ADMIN") ? platformAdminPolicy() : null;
  const settings = session.orgId ? await loadSecuritySettings(session.orgId).catch(() => null) : null;
  const companyNeeds = settings ? await twoFactorMissing(session.userId, session.roles, settings) : false;
  const platformNeeds = platform?.requireTwoFactor ? await twoFactorNotEnabled(session.userId) : false;
  return {
    idleMinutes: strictestIdle(strictestIdle(settings?.idleLogoutMinutes ?? 0, platform?.idleMinutes ?? 0), strictAdminIdle(session.roles)),
    mustSetupTwoFactor: companyNeeds || platformNeeds,
  };
}

/** ถูกบังคับให้เปิด 2 ชั้นแต่ยังไม่เปิด — ใช้ทั้งตัวพาไปหน้าตั้งค่า และด่านหน้าเงินเดือน (ฝั่งเซิร์ฟเวอร์) */
export async function twoFactorMissing(
  userId: string,
  roles: readonly string[],
  settings: { twoFactorRoles: string[] }
): Promise<boolean> {
  if (!twoFactorRequiredFor(settings, roles)) return false;
  return twoFactorNotEnabled(userId);
}

async function twoFactorNotEnabled(userId: string): Promise<boolean> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { totpEnabledAt: true } });
  return !user?.totpEnabledAt;
}
