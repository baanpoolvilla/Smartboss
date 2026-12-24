/**
 * กติกา "ต้องเปิดยืนยันตัวตน 2 ชั้นก่อนใช้งาน" (TOR แถว 136) — ส่วนที่ไม่แตะฐานข้อมูล ให้ proxy.ts ใช้ได้ด้วย
 * ตัวตรวจจริงอยู่ที่ two-factor-gate.ts
 */

/** proxy.ts เป็นคนตั้งหัวนี้เท่านั้น (ค่าที่ส่งมาจากข้างนอกถูกทับ/ลบทิ้งทุกเส้นทาง) — บอก getSession ว่าคำขอนี้เป็นแบบไหน */
export const TWO_FACTOR_MODE_HEADER = "x-sb-2fa";
/**
 * allow = เปิดหน้าตั้งค่า 2 ชั้น หรือเซิร์ฟเวอร์เว็บเรียก API กลางของตัวเอง · api = ต้องตอบ 403 · page = พาไปหน้าตั้งค่า
 */
export type TwoFactorMode = "allow" | "api" | "page";

/** หัวในคำตอบ 403 — lib/auth-fetch.ts ใช้พาไปหน้าตั้งค่า */
export const TWO_FACTOR_REQUIRED_HEADER = "x-sb-2fa-required";
export const TWO_FACTOR_REQUIRED_CODE = "TWO_FACTOR_SETUP_REQUIRED";
export const TWO_FACTOR_SETUP_PATH = "/account/security";
export const TWO_FACTOR_SETUP_URL = `${TWO_FACTOR_SETUP_PATH}?setup=required`;

/**
 * เฉพาะการ "เปิดดู" หน้าตั้งค่า — ปุ่มในหน้านั้น (POST) ไม่ผ่านด้วยเส้นทาง เพราะยิง action อื่นมาที่เส้นทางนี้ได้
 * ปุ่มที่คนยังไม่ผูกแอปต้องกดได้ ขออนุญาตเองด้วย requireAuthForTwoFactorSetup()
 */
export function twoFactorMode(method: string, pathname: string, trustedInternal: boolean): TwoFactorMode {
  if (trustedInternal) return "allow";
  if ((method === "GET" || method === "HEAD") && pathname === TWO_FACTOR_SETUP_PATH) return "allow";
  return pathname.startsWith("/api/") ? "api" : "page";
}

/** แพลตฟอร์มบังคับ 2 ชั้นกับผู้ดูแลสูงสุดไหม — ค่ารายตัวชนะ TOR_STRICT · ไม่ตั้งอะไร = ไม่บังคับ */
export function platformRequiresTwoFactor(env: Record<string, string | undefined> = process.env): boolean {
  return env.PLATFORM_SUPERADMIN_2FA ? env.PLATFORM_SUPERADMIN_2FA === "1" : env.TOR_STRICT === "1";
}
