import { torStrict } from "./tor-strict";

/**
 * นโยบายของบัญชีระดับแพลตฟอร์ม (SUPER_ADMIN) — TOR แถว 135, 136
 * ปิดทั้งคู่จนกว่าจะตั้ง env (เปิดโดยยังไม่ผูกแอปยืนยันตัวตน = ถูกพาไปหน้าตั้งค่าทันที)
 *   PLATFORM_SUPERADMIN_2FA=1
 *   PLATFORM_SUPERADMIN_IDLE_MINUTES=30
 * (TOR_STRICT=1 เปิดทั้งคู่ให้เอง)
 * TOR แถว 136: บังคับ 2 ชั้นผู้ดูแลสูงสุด · แนะนำ: ผูกแอป Authenticator และเก็บรหัสสำรองก่อนเปิด
 */
export function platformAdminPolicy(env: Record<string, string | undefined> = process.env) {
  const minutes = Number(env.PLATFORM_SUPERADMIN_IDLE_MINUTES || (torStrict(env) ? 30 : 0));
  return {
    requireTwoFactor: env.PLATFORM_SUPERADMIN_2FA ? env.PLATFORM_SUPERADMIN_2FA === "1" : torStrict(env),
    // ช่วงเดียวกับที่บริษัทตั้งได้ (IDLE_LOGOUT_LIMITS: 5–720 นาที) · ไฟล์นี้ไม่ import security-settings เพราะเป็น server-only
    idleMinutes: minutes > 0 ? Math.min(720, Math.max(5, Math.round(minutes))) : 0,
  };
}

/** เวลาออกจากระบบที่เข้มกว่า (0 = ไม่ใช้) */
export function strictestIdle(a: number, b: number): number {
  if (a <= 0) return Math.max(0, b);
  if (b <= 0) return a;
  return Math.min(a, b);
}

/**
 * TOR แถว 135: ผู้บริหาร/แอดมินของบริษัทว่างเกิน 30 นาทีต้องเข้าใหม่ (เมื่อ TOR_STRICT=1)
 * แนะนำ: ให้แต่ละบริษัทตั้งเองที่ หลังบ้าน › ความปลอดภัย เพราะ 30 นาทีรบกวนคนที่เปิดจอทิ้งไว้ดูงาน
 */
export function strictAdminIdle(roles: readonly string[], env: Record<string, string | undefined> = process.env): number {
  return torStrict(env) && roles.some((r) => r === "CEO" || r === "ADMIN") ? 30 : 0;
}
