import "server-only";
import { cookies } from "next/headers";
import { audit, type AuditAction, issueRefreshToken, loadAuthUser, setAccessCookie, setRefreshCookie, signAccessToken } from "@smartboss/auth";

/** เข้าสู่ระบบให้ทันทีหลังสมัคร/รับคำเชิญ/ตั้งรหัสใหม่ — ทางเดียวกับหน้าเข้าสู่ระบบ (api/auth/login) */
export async function startSession(userId: string, ip: string, ua: string, action: AuditAction, ttlSeconds?: number): Promise<boolean> {
  const authUser = await loadAuthUser(userId);
  if (!authUser) return false;
  const accessToken = await signAccessToken({ sub: authUser.id, orgId: authUser.orgId, roles: authUser.roles, permissions: authUser.permissions });
  const refreshToken = await issueRefreshToken(authUser.id, ua, ip, ttlSeconds);
  const store = await cookies();
  setAccessCookie(store, accessToken);
  setRefreshCookie(store, refreshToken, ttlSeconds);
  await audit({ userId, action, ip, userAgent: ua });
  return true;
}
