import "server-only";
import { describeDevice, isMobileDevice, type OrgSession } from "@smartboss/auth";
import { prisma } from "@smartboss/database";
import { loadOwnership } from "@/modules/admin/data/ownership";
import { loadOwnNameParts } from "@/modules/hr/lib/own-name";
import { loadSecuritySettings } from "@/lib/security-settings";

/**
 * ข้อมูลหน้า "บัญชีของฉัน" — เรียกผ่าน lib/data-api (TOR แถว 8, 63, 69)
 * ใช้ได้แม้ผู้ใช้ยังไม่มีบริษัท (session.orgId อาจเป็น null)
 */
type Params = Record<string, string | undefined>;
type MaybeOrg = Omit<OrgSession, "orgId"> & { orgId: string | null };

async function accountHome(session: OrgSession) {
  const s = session as unknown as MaybeOrg;
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: s.userId },
    select: {
      name: true,
      email: true,
      avatarUrl: true,
      createdAt: true,
      organization: { select: { name: true } },
      roles: { select: { role: { select: { name: true } } } },
    },
  });
  // มีทะเบียนพนักงาน = แก้เป็นสามช่อง (ชื่อประกอบตามรูปแบบบริษัท)
  const nameParts = s.orgId ? await loadOwnNameParts(s.orgId, s.userId, user.email) : null;
  // ต้องตรงกับที่ changeOwnPasswordAction ใช้ตรวจจริง (ตั้งได้ที่ /admin/security)
  const { passwordMinLength, requireCurrentPassword } = await loadSecuritySettings(s.orgId ?? null);
  // เจ้าของบริษัท: คำขอโอนที่ส่งมาหาเรา · บริษัทที่ยังไม่มีเจ้าของ
  const ownership = s.orgId ? await loadOwnership(s.orgId) : null;
  return { user, nameParts, passwordMinLength, requireCurrentPassword, ownership };
}

async function accountSecurity(session: OrgSession) {
  const s = session as unknown as MaybeOrg;
  const [user, tokens, settings] = await Promise.all([
    prisma.user.findUniqueOrThrow({
      where: { id: s.userId },
      select: { totpEnabledAt: true, totpRecoveryHashes: true, lineUserId: true },
    }),
    prisma.refreshToken.findMany({
      where: { userId: s.userId, revokedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: "desc" },
      take: 30,
      select: { id: true, deviceInfo: true, ip: true, createdAt: true },
    }),
    loadSecuritySettings(s.orgId ?? null),
  ]);
  const devices = tokens.map((t) => ({
    id: t.id,
    label: describeDevice(t.deviceInfo),
    mobile: isMobileDevice(t.deviceInfo),
    createdAt: t.createdAt,
    ip: t.ip,
  }));
  return { user, devices, settings };
}

export const accountLoaders = {
  "account.home": accountHome,
  "account.security": accountSecurity,
};
