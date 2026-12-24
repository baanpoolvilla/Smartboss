import { NextResponse } from "next/server";
import { TWO_FACTOR_REQUIRED_CODE, TWO_FACTOR_REQUIRED_HEADER, TWO_FACTOR_SETUP_PATH, TWO_FACTOR_SETUP_URL, type TwoFactorMode } from "@smartboss/auth/two-factor-policy";

/**
 * ด่าน 2 ชั้นที่ proxy.ts (TOR แถว 136) — ตอบ 403 ก่อนถึงโค้ดของแต่ละเส้น
 * ตัวตรวจวางไว้ที่ globalThis โดย instrumentation-node.ts (proxy ไม่ต่อฐานข้อมูลเอง) · ยังไม่มี/พัง = ปล่อยไปให้ getSession() กัน
 */
type Who = { sub: string; orgId: string | null; roles: string[] };
type Checker = (who: { userId: string; orgId: string | null; roles: string[] }) => Promise<boolean>;

export async function twoFactorDenied(
  req: { method: string; headers: { get(name: string): string | null } },
  pathname: string,
  mode: TwoFactorMode,
  claims: Who,
): Promise<NextResponse | "setup" | null> {
  const check = (globalThis as { __sbTwoFactorBlocked?: Checker }).__sbTwoFactorBlocked;
  // ปุ่มในหน้าตั้งค่าเอง: แต่ละ action ตรวจเอง (requireAuth / requireAuthForTwoFactorSetup)
  if (!check || mode === "allow" || pathname === TWO_FACTOR_SETUP_PATH) return null;
  const blocked = await check({ userId: claims.sub, orgId: claims.orgId, roles: claims.roles }).catch(() => false);
  if (!blocked) return null;

  const opening = req.method === "GET" || req.method === "HEAD";
  // เปิดลิงก์ /api ตรง ๆ ในเบราว์เซอร์ (ดาวน์โหลดไฟล์) ก็พาไปหน้าตั้งค่าเหมือนหน้าเว็บ
  if (opening && (mode === "page" || req.headers.get("sec-fetch-mode") === "navigate")) return "setup";
  return NextResponse.json(
    { error: "ต้องเปิดยืนยันตัวตน 2 ชั้นก่อน — เปิดเว็บ SmartBoss ในเบราว์เซอร์ แล้วไปที่ บัญชีของฉัน › ความปลอดภัย", code: TWO_FACTOR_REQUIRED_CODE, setupUrl: TWO_FACTOR_SETUP_URL },
    { status: 403, headers: { "Cache-Control": "no-store", [TWO_FACTOR_REQUIRED_HEADER]: "1" } },
  );
}
