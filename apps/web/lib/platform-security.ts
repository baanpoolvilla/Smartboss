import { torStrict } from "./tor-strict";

/**
 * นโยบายของบัญชีระดับแพลตฟอร์ม (SUPER_ADMIN) — TOR แถว 135, 136
 * ปิดทั้งคู่จนกว่าจะตั้ง env (เปิดโดยยังไม่ผูกแอปยืนยันตัวตน = ถูกพาไปหน้าตั้งค่าทันที)
 *   PLATFORM_SUPERADMIN_2FA=1
 *   PLATFORM_SUPERADMIN_IDLE_MINUTES=30
 * (TOR_STRICT=1 เปิดเฉพาะ 2 ชั้น · เจ้าของระบบตัดสินว่าไม่ใช้การออกจากระบบ 30 นาที 24/12/2569)
 * TOR แถว 136: บังคับ 2 ชั้นผู้ดูแลสูงสุด · แนะนำ: ผูกแอป Authenticator และเก็บรหัสสำรองก่อนเปิด
 */
export function platformAdminPolicy(env: Record<string, string | undefined> = process.env) {
  const minutes = Number(env.PLATFORM_SUPERADMIN_IDLE_MINUTES || 0);
  return {
    requireTwoFactor: env.PLATFORM_SUPERADMIN_2FA ? env.PLATFORM_SUPERADMIN_2FA === "1" : torStrict(env),
    // ช่วงเดียวกับที่บริษัทตั้งได้ (IDLE_LOGOUT_LIMITS: 5–720 นาที) · ไฟล์นี้ไม่ import security-settings เพราะเป็น server-only
    idleMinutes: minutes > 0 ? Math.min(720, Math.max(5, Math.round(minutes))) : 0,
  };
}

/**
 * ค่าที่กำลังจะบันทึกทำให้เริ่มบังคับ 2 ชั้น ทั้งที่คนกดยังไม่ได้ผูกแอป = จะถูกพาไปหน้าตั้งค่าทุกหน้า กลับมาปิดเองไม่ได้
 * changes: ค่าใหม่ของแต่ละคีย์ (undefined = กลับไปใช้ค่าในไฟล์ env)
 */
export function wouldLockOut(linked: boolean, before: Record<string, string | undefined>, changes: Record<string, string | undefined>): boolean {
  return !linked && !platformAdminPolicy(before).requireTwoFactor && platformAdminPolicy({ ...before, ...changes }).requireTwoFactor;
}

/** เวลาออกจากระบบที่เข้มกว่า (0 = ไม่ใช้) */
export function strictestIdle(a: number, b: number): number {
  if (a <= 0) return Math.max(0, b);
  if (b <= 0) return a;
  return Math.min(a, b);
}
