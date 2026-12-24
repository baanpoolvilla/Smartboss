import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@smartboss/database";
import { crossOrg } from "@smartboss/database/cross-org";
import { audit, hashPassword, rateLimit, revokeAllForUser } from "@smartboss/auth";
import { checkEmailCode, consumeEmailCode, issueEmailCode } from "@/lib/onboarding/codes";
import { hasNoEmail } from "@/lib/no-email";
import { sendMail } from "@/lib/onboarding/mailer";
import { loadSecuritySettings } from "@/lib/security-settings";
import { startSession } from "@/lib/onboarding/start-session";
import { clientIp, jsonError, userAgent } from "../_lib";

export const runtime = "nodejs";

/**
 * ลืมรหัสผ่าน (13/12/2569) — ขอรหัส 6 หลักทางอีเมล แล้วตั้งรหัสใหม่
 * ไม่บอกว่าอีเมลมีบัญชีไหม (ตอบเหมือนกันเสมอ) · ตั้งใหม่แล้วออกจากระบบทุกเครื่อง แล้วเข้าระบบให้เครื่องนี้
 */
const findUser = (email: string) =>
  crossOrg("auth:lookup-by-globally-unique-external-id", () => prisma.user.findUnique({ where: { email }, select: { id: true, orgId: true, isActive: true, name: true, totpEnabledAt: true } }));

export async function POST(req: NextRequest) {
  const ip = clientIp(req);
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const email = String(body?.email ?? "").trim().toLowerCase();
  if (!email) return jsonError("กรอกอีเมล", 400);

  if (body?.step === "start") {
    const rl = await rateLimit(`reset:${ip}`, 6, 600);
    if (!rl.allowed) return jsonError("ขอรหัสบ่อยเกินไป กรุณารอสักครู่", 429);
    const user = await findUser(email);
    if (!user?.isActive || hasNoEmail(email)) return NextResponse.json({ ok: true });
    const code = await issueEmailCode(email, "reset", { userId: user.id });
    const mail = await sendMail({
      to: email,
      subject: `รหัสตั้งรหัสผ่านใหม่ SmartBoss: ${code}`,
      lines: [`สวัสดีคุณ ${user.name}`, "ใส่รหัสนี้เพื่อตั้งรหัสผ่านใหม่ รหัสใช้ได้ 15 นาที", "ถ้าคุณไม่ได้ขอ ไม่ต้องทำอะไร รหัสผ่านเดิมยังใช้ได้"],
      code,
    });
    return NextResponse.json({ ok: true, ...(mail.devPreview ? { devCode: code } : {}) });
  }

  if (body?.step === "finish") {
    const check = await checkEmailCode(email, "reset", String(body.code ?? ""));
    if (!check.ok) return jsonError(check.error, 400);
    const user = await findUser(email);
    if (!user?.isActive || check.payload.userId !== user.id) return jsonError("บัญชีนี้ใช้งานไม่ได้", 400);
    const { passwordMinLength } = await loadSecuritySettings(user.orgId);
    const password = String(body.password ?? "");
    if (password.length < passwordMinLength) return jsonError(`รหัสผ่านต้องยาวอย่างน้อย ${passwordMinLength} ตัว`, 400);
    await prisma.user.update({ where: { id: user.id }, data: { passwordHash: await hashPassword(password), failedLogins: 0, lockedUntil: null } });
    await consumeEmailCode(check.id);
    await revokeAllForUser(user.id);
    await audit({ userId: user.id, action: "PASSWORD_RESET_BY_EMAIL", ip });
    // เปิดยืนยัน 2 ชั้นไว้ → ต้องเข้าด้วยรหัสผ่านใหม่ + รหัส 6 หลัก ไม่งั้นใครได้อีเมลไปก็ข้ามชั้นที่สองได้ (TOR แถว 136)
    if (user.totpEnabledAt) return NextResponse.json({ ok: true, next: "/login" });
    await startSession(user.id, ip, userAgent(req), "LOGIN_SUCCESS");
    return NextResponse.json({ ok: true, next: "/" });
  }

  return jsonError("ขั้นตอนไม่ถูกต้อง", 400);
}
