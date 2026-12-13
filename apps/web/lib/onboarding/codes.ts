import "server-only";
import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { prisma, Prisma } from "@smartboss/database";

/**
 * รหัสยืนยัน 6 หลักทางอีเมล + token ของคำเชิญ (13/12/2569)
 * เก็บแค่ hash · รหัสหมดอายุ 15 นาที กรอกผิดได้ 5 ครั้ง · ขอรหัสใหม่ = รหัสเก่าใช้ไม่ได้
 */
export const CODE_TTL_MIN = 15;
export const CODE_MAX_ATTEMPTS = 5;

export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

export function newInviteToken(): { token: string; hash: string } {
  const token = randomBytes(24).toString("base64url");
  return { token, hash: sha256(token) };
}

export type CodePurpose = "signup" | "reset";

/** ออกรหัสใหม่ (ปิดรหัสเก่าของอีเมล/เรื่องเดียวกัน) */
export async function issueEmailCode(email: string, purpose: CodePurpose, payload: Record<string, unknown> | null): Promise<string> {
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  await prisma.emailCode.updateMany({ where: { email, purpose, consumedAt: null }, data: { consumedAt: new Date() } });
  await prisma.emailCode.create({
    data: {
      email,
      purpose,
      codeHash: sha256(code),
      payload: payload === null ? Prisma.DbNull : (payload as Prisma.InputJsonValue),
      expiresAt: new Date(Date.now() + CODE_TTL_MIN * 60_000),
    },
  });
  return code;
}

export type CodeCheck =
  | { ok: true; id: string; payload: Record<string, unknown> }
  | { ok: false; error: string };

/** ตรวจรหัส — ถูก = คืน payload (ยังไม่ปิด ให้ผู้เรียกปิดเมื่อทำขั้นต่อไปสำเร็จ) */
export async function checkEmailCode(email: string, purpose: CodePurpose, code: string): Promise<CodeCheck> {
  const row = await prisma.emailCode.findFirst({
    where: { email, purpose, consumedAt: null },
    orderBy: { createdAt: "desc" },
  });
  if (!row || row.expiresAt.getTime() < Date.now()) return { ok: false, error: "รหัสหมดอายุแล้ว กด \"ส่งรหัสอีกครั้ง\"" };
  if (row.attempts >= CODE_MAX_ATTEMPTS) return { ok: false, error: "กรอกผิดหลายครั้งเกินไป กด \"ส่งรหัสอีกครั้ง\"" };
  const a = Buffer.from(sha256(code.trim()));
  const b = Buffer.from(row.codeHash);
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    await prisma.emailCode.update({ where: { id: row.id }, data: { attempts: { increment: 1 } } });
    const left = CODE_MAX_ATTEMPTS - row.attempts - 1;
    return { ok: false, error: left > 0 ? `รหัสไม่ถูกต้อง ลองได้อีก ${left} ครั้ง` : "กรอกผิดหลายครั้งเกินไป กด \"ส่งรหัสอีกครั้ง\"" };
  }
  return { ok: true, id: row.id, payload: (row.payload ?? {}) as Record<string, unknown> };
}

export async function consumeEmailCode(id: string): Promise<void> {
  await prisma.emailCode.update({ where: { id }, data: { consumedAt: new Date() } });
}

/** อีเมลกลับมาใช้ payload ที่ยืนยันแล้ว (ขั้นสร้างบริษัทหลังกรอกรหัส) */
export async function markEmailCodeVerified(id: string, payload: Record<string, unknown>): Promise<void> {
  await prisma.emailCode.update({
    where: { id },
    data: { payload: { ...payload, verified: true } as Prisma.InputJsonValue, expiresAt: new Date(Date.now() + 60 * 60_000) },
  });
}
