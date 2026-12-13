import { NextResponse, type NextRequest } from "next/server";
import { randomBytes } from "node:crypto";
import { prisma } from "@smartboss/database";
import { crossOrg } from "@smartboss/database/cross-org";
import { hashPassword, rateLimit } from "@smartboss/auth";
import { checkEmailCode, consumeEmailCode, issueEmailCode, markEmailCodeVerified, sha256 } from "@/lib/onboarding/codes";
import { sendMail } from "@/lib/onboarding/mailer";
import { BUSINESS_TYPES, provisionSignupCompany } from "@/lib/onboarding/provision";
import { startSession } from "@/lib/onboarding/start-session";
import { tidyThaiMarks } from "@/modules/shared-text/tidy-thai";
import { SECURITY_DEFAULTS } from "@/lib/security-settings";
import { clientIp, jsonError, userAgent } from "../_lib";

export const runtime = "nodejs";

/**
 * สมัครใช้งานเอง (13/12/2569) — แบบสากล 3 ขั้น ในเส้นทางเดียว (step):
 *  start    : ชื่อ อีเมล รหัสผ่าน → ส่งรหัส 6 หลักทางอีเมล
 *  verify   : กรอกรหัส → ได้ ticket (ผูกขั้นสุดท้ายกับคนที่ยืนยันอีเมลจริง)
 *  complete : ข้อมูลบริษัท → สร้างบริษัท (คนสมัครเป็นเจ้าของ) แล้วเข้าระบบทันที
 */
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// ขั้นต่ำเดียวกับค่าตั้งต้นความปลอดภัยของบริษัทใหม่ (บริษัทปรับเองได้ทีหลังที่ /admin/security)
const SIGNUP_MIN_PASSWORD = SECURITY_DEFAULTS.passwordMinLength;

const emailTaken = (email: string) =>
  crossOrg("auth:lookup-by-globally-unique-external-id", () => prisma.user.findUnique({ where: { email }, select: { id: true } }));

export async function POST(req: NextRequest) {
  const ip = clientIp(req);
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return jsonError("รูปแบบข้อมูลไม่ถูกต้อง", 400);
  const step = String(body.step ?? "");
  const email = String(body.email ?? "").trim().toLowerCase();
  if (!EMAIL_RE.test(email)) return jsonError("อีเมลไม่ถูกต้อง", 400);

  if (step === "start") {
    const rl = await rateLimit(`signup:${ip}`, 8, 600);
    if (!rl.allowed) return jsonError("ขอรหัสบ่อยเกินไป กรุณารอสักครู่", 429);
    const name = tidyThaiMarks(String(body.name ?? "").trim());
    const password = String(body.password ?? "");
    if (name.length < 2) return jsonError("กรอกชื่อ-นามสกุล", 400);
    if (password.length < SIGNUP_MIN_PASSWORD) return jsonError(`รหัสผ่านต้องยาวอย่างน้อย ${SIGNUP_MIN_PASSWORD} ตัว`, 400);
    if (body.accept !== true) return jsonError("กรุณายอมรับเงื่อนไขการใช้งาน", 400);
    if (await emailTaken(email)) return jsonError("อีเมลนี้มีบัญชีอยู่แล้ว — เข้าสู่ระบบ หรือกด \"ลืมรหัสผ่าน\"", 409);
    const last = await prisma.emailCode.findFirst({ where: { email, purpose: "signup" }, orderBy: { createdAt: "desc" }, select: { createdAt: true } });
    if (last && Date.now() - last.createdAt.getTime() < 45_000) return jsonError("เพิ่งส่งรหัสไป รออีกสักครู่แล้วค่อยขอใหม่", 429);
    const code = await issueEmailCode(email, "signup", { name, passwordHash: await hashPassword(password) });
    const mail = await sendMail({
      to: email,
      subject: `รหัสยืนยันสมัครใช้งาน SmartBoss: ${code}`,
      lines: [`สวัสดีคุณ ${name}`, "ใส่รหัสนี้ในหน้าสมัครใช้งานเพื่อยืนยันอีเมลของคุณ รหัสใช้ได้ 15 นาที", "ถ้าคุณไม่ได้สมัคร ไม่ต้องทำอะไร"],
      code,
    });
    if (!mail.sent && !mail.devPreview) return jsonError("ส่งอีเมลไม่สำเร็จ ลองใหม่อีกครั้ง หรือติดต่อทีม SmartBoss", 503);
    return NextResponse.json({ ok: true, ...(mail.devPreview ? { devCode: code } : {}) });
  }

  if (step === "verify") {
    const check = await checkEmailCode(email, "signup", String(body.code ?? ""));
    if (!check.ok) return jsonError(check.error, 400);
    const ticket = randomBytes(18).toString("base64url");
    await markEmailCodeVerified(check.id, { ...check.payload, ticketHash: sha256(ticket) });
    return NextResponse.json({ ok: true, ticket });
  }

  if (step === "complete") {
    const row = await prisma.emailCode.findFirst({ where: { email, purpose: "signup", consumedAt: null }, orderBy: { createdAt: "desc" } });
    const payload = (row?.payload ?? {}) as { verified?: boolean; ticketHash?: string; name?: string; passwordHash?: string };
    if (!row || row.expiresAt.getTime() < Date.now() || !payload.verified || payload.ticketHash !== sha256(String(body.ticket ?? ""))) {
      return jsonError("การยืนยันอีเมลหมดอายุแล้ว เริ่มสมัครใหม่อีกครั้ง", 400);
    }
    const companyName = String(body.companyName ?? "").trim();
    const businessType = String(body.businessType ?? "other");
    const signerRole = body.signerRole === "it" ? "it" : "boss";
    if (companyName.length < 2) return jsonError("กรอกชื่อบริษัท", 400);
    if (!BUSINESS_TYPES.some((b) => b.code === businessType)) return jsonError("เลือกประเภทธุรกิจ", 400);
    if (await emailTaken(email)) return jsonError("อีเมลนี้มีบัญชีอยู่แล้ว", 409);
    const { userId } = await provisionSignupCompany({
      companyName,
      businessType,
      signerRole,
      bossTitle: String(body.bossTitle ?? "Boss"),
      email,
      name: payload.name ?? email,
      passwordHash: payload.passwordHash!,
    });
    await consumeEmailCode(row.id);
    await startSession(userId, ip, userAgent(req), "LOGIN_SUCCESS");
    return NextResponse.json({ ok: true, next: "/start" });
  }

  return jsonError("ขั้นตอนไม่ถูกต้อง", 400);
}
