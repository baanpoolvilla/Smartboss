import "server-only";

import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { audit, loadAuthUser } from "@smartboss/auth";
import { prisma } from "@smartboss/database";
import { crossOrg } from "@smartboss/database/cross-org";
import { withActor } from "@/lib/audit-actor";
import { withWorkforceTenant } from "@/modules/report_task/lib/db/workforce-calendar";

/**
 * ลิงก์ครั้งเดียวสำหรับผูกบัญชี LINE โดยไม่ต้องใช้อีเมล/รหัสผ่าน (TOR แถว 17)
 *
 * ของที่ต้องมีครบจึงผูกได้: ลิงก์จากฝ่ายบุคคล (รหัส 256 บิต เก็บเฉพาะแฮช อายุ 7 วัน ใช้ครั้งเดียว)
 * + บัญชี LINE ที่ LINE ยืนยันแล้ว + เลขท้าย 4 ตัวของเบอร์โทรในทะเบียน (ผิดได้ไม่เกิน 5 ครั้ง)
 */

export const LINE_INVITE_DAYS = 7;
export const LINE_INVITE_MAX_ATTEMPTS = 5;

/** บัญชีระดับผู้ดูแลผูกทางนี้ไม่ได้ — ต้องผูกเองด้วยอีเมล/รหัสผ่าน */
const ADMIN_ROLES = ["SUPER_ADMIN", "ADMIN", "CEO"];
const ADMIN_PERMISSIONS = ["core.user.manage", "core.role.manage"];

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

/** เบอร์เดียว 9–12 หลัก ไม่งั้นถือว่ายังไม่มีเบอร์ที่ใช้ได้ */
export function phoneDigits(phone: string | null | undefined): string | null {
  const digits = (phone ?? "").replace(/\D/g, "");
  return digits.length >= 9 && digits.length <= 12 ? digits : null;
}

/** คนนี้ในทะเบียนพนักงาน — จับคู่ด้วย principal ก่อน ไม่มีค่อยใช้อีเมล (กฎเดียวกับ accountOfEmployment) */
export async function personOfUser(orgId: string, userId: string, email: string): Promise<{ id: string; phone: string | null } | null> {
  return withWorkforceTenant(orgId, async (tx) => {
    const byAccount = await tx.$queryRawUnsafe<{ id: string; phone: string | null }[]>(
      `SELECT pe.id::text AS id, pe.phone FROM workforce.principals p
         JOIN workforce.people pe ON pe.id = p.person_id
        WHERE p.subject = $1 LIMIT 1`,
      userId,
    );
    if (byAccount[0]) return byAccount[0];
    const byEmail = await tx.$queryRawUnsafe<{ id: string; phone: string | null }[]>(
      `SELECT id::text AS id, phone FROM workforce.people WHERE lower(email) = lower($1) LIMIT 2`,
      email,
    );
    // อีเมลซ้ำสองคน = ไม่รู้ว่าเบอร์ไหนของใคร ไม่เดา
    return byEmail.length === 1 ? byEmail[0]! : null;
  });
}

interface Target {
  email: string;
  lineUserId: string | null;
}

/** ตรวจว่าบัญชีนี้ผูกด้วยลิงก์ได้ไหม — ตรวจทั้งตอนสร้างและตอนใช้ลิงก์ (บทบาท/2 ชั้น/การปิดบัญชีอาจเปลี่ยนหลังสร้าง) */
export async function inviteEligibility(orgId: string, userId: string): Promise<{ ok: true; user: Target } | { ok: false; reason: string }> {
  const user = await prisma.user.findFirst({
    where: { id: userId, orgId },
    select: { email: true, lineUserId: true, isActive: true, totpEnabledAt: true },
  });
  if (!user) return { ok: false, reason: "ไม่พบบัญชีนี้ในบริษัท" };
  const auth = user.isActive ? await loadAuthUser(userId) : null;
  if (!auth || auth.orgId !== orgId) return { ok: false, reason: "บัญชีนี้เข้าระบบไม่ได้ (ปิดใช้งานหรือพ้นสภาพแล้ว)" };
  if (auth.isOwner || auth.roles.some((r) => ADMIN_ROLES.includes(r)) || auth.permissions.some((p) => ADMIN_PERMISSIONS.includes(p))) {
    return { ok: false, reason: "บัญชีระดับผู้ดูแลหรือหัวหน้าที่จัดการผู้ใช้ได้ ใช้ลิงก์ไม่ได้ ให้เจ้าตัวผูกเองด้วยอีเมลและรหัสผ่าน" };
  }
  if (user.totpEnabledAt) return { ok: false, reason: "บัญชีนี้เปิดยืนยันตัวตน 2 ชั้นไว้ ใช้ลิงก์ไม่ได้" };
  return { ok: true, user: { email: user.email, lineUserId: user.lineUserId } };
}

/** สร้างลิงก์ใหม่ (ของเก่าใช้ไม่ได้ทันที) — ผู้เรียกต้องตรวจสิทธิ์คนสร้างมาแล้ว */
export async function createLineInvite(
  orgId: string,
  userId: string,
  actorId: string,
): Promise<{ ok: true; token: string; expiresAt: Date } | { ok: false; error: string }> {
  const eligible = await inviteEligibility(orgId, userId);
  if (!eligible.ok) return { ok: false, error: eligible.reason };
  const person = await personOfUser(orgId, userId, eligible.user.email);
  if (!phoneDigits(person?.phone)) return { ok: false, error: "ยังไม่มีเบอร์โทรของคนนี้ในทะเบียนพนักงาน กรอกเบอร์ก่อนแล้วค่อยสร้างลิงก์" };

  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + LINE_INVITE_DAYS * 86_400_000);
  const row = { orgId, tokenHash: hashToken(token), expiresAt, attempts: 0, usedAt: null, revokedAt: null, createdBy: actorId, createdAt: new Date() };
  await withActor(prisma.lineInvite.upsert({ where: { userId }, create: { userId, ...row }, update: row }));
  await audit({ userId: actorId, action: "LINE_INVITE_CREATED", targetId: userId });
  return { ok: true, token, expiresAt };
}

/** ลิงก์ที่ยังใช้ได้ของคนนี้ (ไม่มี = null) */
export async function pendingLineInvite(orgId: string, userId: string): Promise<Date | null> {
  const row = await prisma.lineInvite.findFirst({
    where: { orgId, userId, usedAt: null, revokedAt: null, attempts: { lt: LINE_INVITE_MAX_ATTEMPTS }, expiresAt: { gt: new Date() } },
    select: { expiresAt: true },
  });
  return row?.expiresAt ?? null;
}

/**
 * ยกเลิกการผูก — ลิงก์ที่ค้างใช้ไม่ได้ และถ้าผูกอยู่จริงให้ออกจากระบบทุกอุปกรณ์
 * (ไม่งั้นมือถือเครื่องเดิมยังเข้าอยู่จนเซสชันหมดอายุ)
 */
export async function unlinkLine(orgId: string, userId: string, actorId: string | null): Promise<boolean> {
  await prisma.lineInvite.updateMany({ where: { orgId, userId, revokedAt: null }, data: { revokedAt: new Date() } });
  const clear = prisma.user.updateMany({ where: { orgId, id: userId, lineUserId: { not: null } }, data: { lineUserId: null } });
  // ไม่มีคนกด (ปิดบัญชีตามกำหนด) ต้องไม่จดชื่อคนที่บังเอิญเปิดแอปอยู่
  const done = await (actorId ? withActor(clear) : clear);
  if (done.count === 0) return false;
  await prisma.refreshToken.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
  await audit({ userId: actorId, action: "LINE_UNLINKED", targetId: userId });
  return true;
}

/** ตอนปิดบัญชีเพราะพ้นสภาพ — ปลด LINE ให้เอง · พลาดต้องไม่ทำให้การปิดบัญชีล้ม */
export async function releaseLineOnLeave(orgId: string, userId: string, actorId: string | null): Promise<void> {
  try {
    await unlinkLine(orgId, userId, actorId);
  } catch (err) {
    console.error("[line-invite] ปลดบัญชี LINE ตอนพ้นสภาพไม่สำเร็จ:", err instanceof Error ? err.message : err);
  }
}

export type RedeemResult =
  | { ok: true; userId: string; relinked: boolean }
  | { ok: false; status: number; code: string; error: string };

const no = (status: number, code: string, error: string): RedeemResult => ({ ok: false, status, code, error });

const NEW_LINK = "กรุณาขอลิงก์ใหม่จากฝ่ายบุคคล";
const LOCKED = () => no(423, "LINK_LOCKED", `กรอกเลขผิดครบ ${LINE_INVITE_MAX_ATTEMPTS} ครั้ง ลิงก์นี้ถูกล็อกแล้ว ${NEW_LINK}`);
const USED = () => no(410, "LINK_USED", `ลิงก์นี้ใช้ไปแล้วหรือถูกยกเลิก ${NEW_LINK}`);
// ข้อความเดียวกันทุกเหตุผล — คนที่ถือลิงก์ไม่ควรรู้ว่าบัญชีเป็นบัญชีแบบไหน
const BLOCKED = () => no(403, "ACCOUNT_BLOCKED", "บัญชีนี้ผูกด้วยลิงก์ไม่ได้ กรุณาติดต่อฝ่ายบุคคล");
const TAKEN = () => no(409, "LINE_ALREADY_LINKED", "บัญชี LINE นี้ถูกผูกกับพนักงานคนอื่นไปแล้ว แจ้งฝ่ายบุคคลให้ยกเลิกการผูกเดิมก่อน");

class Refused extends Error {
  constructor(readonly result: RedeemResult) {
    super("refused");
  }
}

/** ใช้ลิงก์ — `lineUserId` ต้องมาจาก verifyLineIdToken เท่านั้น */
export async function redeemLineInvite(input: {
  token: string;
  lineUserId: string;
  last4: string;
  ip: string;
  userAgent: string;
}): Promise<RedeemResult> {
  const { lineUserId, last4, ip, userAgent } = input;
  const tokenHash = hashToken(input.token);

  // ยังไม่รู้บริษัท — รหัสในลิงก์ unique ทั้งระบบและเป็นตัวบอกบริษัทเอง
  const invite = await crossOrg("auth:lookup-by-globally-unique-external-id", () =>
    prisma.lineInvite.findFirst({ where: { tokenHash } }),
  );
  if (!invite) return no(404, "LINK_INVALID", `ลิงก์นี้ใช้ไม่ได้ ${NEW_LINK}`);
  if (invite.usedAt || invite.revokedAt) return USED();
  if (invite.expiresAt.getTime() <= Date.now()) return no(410, "LINK_EXPIRED", `ลิงก์หมดอายุแล้ว ${NEW_LINK}`);
  if (invite.attempts >= LINE_INVITE_MAX_ATTEMPTS) return LOCKED();

  const { orgId, userId } = invite;
  const fail = async (result: RedeemResult, action: "LINE_LINK_FAILED" | "LINE_LINK_CONFLICT" = "LINE_LINK_FAILED") => {
    await audit({ userId, action, targetId: userId, ip, userAgent, detail: { via: "invite", code: result.ok ? null : result.code } });
    return result;
  };

  const eligible = await inviteEligibility(orgId, userId);
  if (!eligible.ok) return fail(BLOCKED());

  const taken = await crossOrg("auth:lookup-by-globally-unique-external-id", () =>
    prisma.user.findFirst({ where: { lineUserId, NOT: { id: userId } }, select: { id: true } }),
  );
  if (taken) return fail(TAKEN(), "LINE_LINK_CONFLICT");

  let phone: string | null;
  try {
    phone = phoneDigits((await personOfUser(orgId, userId, eligible.user.email))?.phone);
  } catch {
    return no(503, "TRY_AGAIN", "ตรวจเบอร์โทรไม่ได้ชั่วคราว กรุณาลองใหม่");
  }
  if (!phone) return no(409, "NO_PHONE", "ยังไม่มีเบอร์โทรของคุณในทะเบียน กรุณาแจ้งฝ่ายบุคคล");

  // จองครั้งที่ลอง *ก่อน* เทียบเลข — ยิงพร้อมกันกี่ครั้งก็เทียบได้ไม่เกินเพดาน
  const reserved = await prisma.lineInvite.updateMany({
    where: { orgId, userId, tokenHash, usedAt: null, revokedAt: null, expiresAt: { gt: new Date() }, attempts: { lt: LINE_INVITE_MAX_ATTEMPTS } },
    data: { attempts: { increment: 1 } },
  });
  if (reserved.count !== 1) return fail(LOCKED());

  const expected = Buffer.from(phone.slice(-4));
  const given = Buffer.from(last4);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    return fail(no(401, "WRONG_DIGITS", `เลข 4 ตัวท้ายไม่ตรง ผิดครบ ${LINE_INVITE_MAX_ATTEMPTS} ครั้ง ลิงก์จะถูกล็อก`));
  }

  const previous = eligible.user.lineUserId;
  const relinked = previous !== null && previous !== lineUserId;
  try {
    await prisma.$transaction(async (tx) => {
      const claimed = await tx.lineInvite.updateMany({
        where: { orgId, userId, tokenHash, usedAt: null, revokedAt: null, expiresAt: { gt: new Date() } },
        data: { usedAt: new Date() },
      });
      if (claimed.count !== 1) throw new Refused(USED());
      const linked = await tx.user.updateMany({
        where: { orgId, id: userId, isActive: true, totpEnabledAt: null },
        data: { lineUserId },
      });
      if (linked.count !== 1) throw new Refused(BLOCKED());
      // เปลี่ยนเครื่อง/บัญชี LINE = เครื่องเดิมต้องหลุด
      if (relinked) await tx.refreshToken.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
    });
  } catch (err) {
    if (err instanceof Refused) return err.result;
    // มีคนอื่นผูกบัญชี LINE นี้ตัดหน้า — ย้อนทั้งชุด ลิงก์ยังไม่ถูกใช้
    if ((err as { code?: string }).code === "P2002") return fail(TAKEN(), "LINE_LINK_CONFLICT");
    throw err;
  }

  await audit({
    userId,
    action: relinked ? "LINE_RELINKED" : "LINE_LINKED",
    targetId: userId,
    ip,
    userAgent,
    detail: { via: "invite", invitedBy: invite.createdBy },
  });
  return { ok: true, userId, relinked };
}
