import "server-only";
import { prisma } from "@smartboss/database";
import { crossOrg } from "@smartboss/database/cross-org";
import { audit, hashPassword } from "@smartboss/auth";
import { newInviteToken, sha256 } from "@/lib/onboarding/codes";
import { sendMail } from "@/lib/onboarding/mailer";
import { loadSecuritySettings } from "@/lib/security-settings";
import { syncUserToWorkforce } from "@/modules/admin/data/user-guards";
import { tidyThaiMarks } from "@/modules/shared-text/tidy-thai";
import { mergeOnboarding, selfSignupState } from "@/lib/onboarding/state";
import { ensureRegistered } from "@/lib/onboarding/team-register";
import { hiredOnError } from "@/lib/onboarding/work-rules";

/**
 * เชิญคนเข้าบริษัท (ผู้ใช้ 13/12/2569) — แทนการที่ผู้ดูแลต้องพิมพ์อีเมล+ตั้งรหัสผ่านให้ทีละคน
 *  - ทางอีเมล: ลิงก์ส่วนตัว ใช้ได้ครั้งเดียว หมดอายุ 14 วัน
 *  - ลิงก์กลาง (ส่งในกลุ่ม LINE): หลายคนใช้ร่วมกัน หมดอายุตามที่ตั้ง (1–30 วัน) จำกัดจำนวนคน
 *  - คนรับตั้งชื่อ + รหัสผ่านเอง ได้บทบาท/แผนกตามที่เชิญ แล้วเข้าระบบทันที
 * ผู้เชิญต้องมีสิทธิ์จัดการผู้ใช้ · คนที่ไม่มีสิทธิ์จัดการบทบาท (เช่นหัวหน้า) เชิญได้เฉพาะบทบาทพนักงานทั่วไป
 */
export const EMAIL_INVITE_DAYS = 14;
export const STAFF_LEVEL_ROLES = ["STAFF", "TECHNICIAN", "CARETAKER"];

export class InviteError extends Error {}

export interface InviteActor {
  orgId: string;
  userId: string;
  canAssignAnyRole: boolean;
}

async function assertInvitable(actor: InviteActor, roleCode: string, departmentId: string | null) {
  if (roleCode === "SUPER_ADMIN") throw new InviteError("เลือกบทบาทนี้ไม่ได้");
  const role = await prisma.role.findFirst({ where: { orgId: actor.orgId, code: roleCode }, select: { id: true, name: true } });
  if (!role) throw new InviteError("ไม่พบบทบาทนี้ในบริษัท");
  if (!actor.canAssignAnyRole && !STAFF_LEVEL_ROLES.includes(roleCode)) throw new InviteError("คุณเชิญได้เฉพาะบทบาทพนักงาน");
  if (departmentId && !(await prisma.department.findFirst({ where: { orgId: actor.orgId, id: departmentId }, select: { id: true } }))) {
    throw new InviteError("ไม่พบแผนกนี้");
  }
  return role;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface EmailInviteResult {
  email: string;
  status: "sent" | "dev" | "not-sent" | "exists" | "invalid";
  /** ลิงก์ของคนนี้ — ให้คัดลอกส่งเองได้ถ้าอีเมลไม่ได้ส่ง */
  link?: string;
}

export async function createEmailInvites(actor: InviteActor, origin: string, rawEmails: string[], roleCode: string, departmentId: string | null): Promise<EmailInviteResult[]> {
  const role = await assertInvitable(actor, roleCode, departmentId);
  const org = await prisma.organization.findUniqueOrThrow({ where: { id: actor.orgId }, select: { name: true } });
  const inviter = await prisma.user.findFirst({ where: { orgId: actor.orgId, id: actor.userId }, select: { name: true } });
  const emails = [...new Set(rawEmails.map((e) => e.trim().toLowerCase()).filter(Boolean))].slice(0, 200);
  const out: EmailInviteResult[] = [];
  for (const email of emails) {
    if (!EMAIL_RE.test(email)) {
      out.push({ email, status: "invalid" });
      continue;
    }
    // อีเมลหนึ่งมีบัญชีได้บัญชีเดียวทั้งระบบ
    if (await crossOrg("auth:lookup-by-globally-unique-external-id", () => prisma.user.findUnique({ where: { email }, select: { id: true } }))) {
      out.push({ email, status: "exists" });
      continue;
    }
    // เชิญซ้ำ = ปิดลิงก์เก่าของอีเมลนี้ ใช้ลิงก์ใหม่
    await prisma.orgInvitation.updateMany({ where: { orgId: actor.orgId, kind: "email", email, status: "pending" }, data: { status: "revoked" } });
    const { token, hash } = newInviteToken();
    await prisma.orgInvitation.create({
      data: {
        orgId: actor.orgId,
        kind: "email",
        email,
        roleCode,
        departmentId,
        tokenHash: hash,
        invitedBy: actor.userId,
        expiresAt: new Date(Date.now() + EMAIL_INVITE_DAYS * 86_400_000),
        lastSentAt: new Date(),
      },
    });
    const link = `${origin}/join/${token}`;
    const mail = await sendMail({
      to: email,
      subject: `${inviter?.name ?? "ผู้ดูแล"} เชิญคุณเข้าใช้ SmartBoss ของ ${org.name}`,
      lines: [
        `${inviter?.name ?? "ผู้ดูแล"} เชิญคุณเข้าใช้งาน SmartBoss ของ ${org.name} ในบทบาท ${role.name}`,
        "กดปุ่มด้านล่าง ตั้งชื่อและรหัสผ่านของคุณ แล้วเริ่มใช้งานได้ทันที",
        `ลิงก์นี้ใช้ได้ ${EMAIL_INVITE_DAYS} วัน และใช้ได้ครั้งเดียว`,
      ],
      link: { url: link, label: "เข้าร่วมบริษัท" },
    });
    out.push({ email, status: mail.sent ? "sent" : mail.devPreview ? "dev" : "not-sent", link });
  }
  if (out.some((r) => r.status === "sent" || r.status === "dev" || r.status === "not-sent")) {
    await audit({ userId: actor.userId, action: "INVITE_CREATED", targetId: actor.orgId, detail: { kind: "email", count: out.filter((r) => r.link).length, roleCode } });
  }
  return out;
}

export async function createLinkInvite(actor: InviteActor, origin: string, roleCode: string, departmentId: string | null, days: number, maxUses: number): Promise<string> {
  await assertInvitable(actor, roleCode, departmentId);
  const d = Math.min(30, Math.max(1, Math.round(days)));
  const n = Math.min(500, Math.max(1, Math.round(maxUses)));
  const { token, hash } = newInviteToken();
  await prisma.orgInvitation.create({
    data: { orgId: actor.orgId, kind: "link", roleCode, departmentId, tokenHash: hash, invitedBy: actor.userId, maxUses: n, expiresAt: new Date(Date.now() + d * 86_400_000) },
  });
  await audit({ userId: actor.userId, action: "INVITE_CREATED", targetId: actor.orgId, detail: { kind: "link", roleCode, days: d, maxUses: n } });
  return `${origin}/join/${token}`;
}

export async function listOpenInvites(orgId: string) {
  const rows = await prisma.orgInvitation.findMany({
    where: { orgId, status: "pending", expiresAt: { gt: new Date() } },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  return rows.filter((r) => r.uses < r.maxUses);
}

export async function revokeInvite(actor: InviteActor, id: string): Promise<void> {
  const res = await prisma.orgInvitation.updateMany({ where: { orgId: actor.orgId, id, status: "pending" }, data: { status: "revoked" } });
  if (res.count) await audit({ userId: actor.userId, action: "INVITE_REVOKED", targetId: id });
}

/** ส่งอีเมลเชิญอีกครั้ง (ลิงก์ใหม่ ลิงก์เก่าใช้ไม่ได้) */
export async function resendEmailInvite(actor: InviteActor, origin: string, id: string): Promise<EmailInviteResult> {
  const row = await prisma.orgInvitation.findFirst({ where: { orgId: actor.orgId, id, kind: "email", status: "pending" } });
  if (!row || !row.email) throw new InviteError("ไม่พบคำเชิญนี้");
  const [res] = await createEmailInvites(actor, origin, [row.email], row.roleCode, row.departmentId);
  return res!;
}

export interface InviteLookup {
  ok: true;
  orgId: string;
  orgName: string;
  roleName: string;
  departmentName: string | null;
  email: string | null;
  inviterName: string | null;
  /**
   * บริษัทที่สมัครเอง (23/12/2569): ฟอร์มถามชื่อ-นามสกุลแยกช่อง แผนก และวันเริ่มงาน เพื่อขึ้นทะเบียนพนักงานให้เลย
   * departments ว่าง = ลิงก์กำหนดแผนกไว้แล้ว · null = บริษัทเดิม หรือเชิญเป็น Boss — ฟอร์มเดิมทุกช่อง
   */
  team: { departments: { id: string; name: string }[] } | null;
}

/** เปิดลิงก์เชิญ (ยังไม่ล็อกอิน) — token ไม่ซ้ำทั้งระบบ จึงหาข้ามบริษัทได้ */
export async function lookupInvite(token: string): Promise<InviteLookup | { ok: false; error: string }> {
  const row = await crossOrg("auth:lookup-by-globally-unique-external-id", () => prisma.orgInvitation.findUnique({ where: { tokenHash: sha256(token) } }));
  if (!row || row.status !== "pending") return { ok: false, error: "ลิงก์เชิญนี้ถูกยกเลิกแล้ว หรือไม่มีอยู่จริง — ขอลิงก์ใหม่จากผู้ดูแลบริษัท" };
  if (row.expiresAt.getTime() < Date.now()) return { ok: false, error: "ลิงก์เชิญนี้หมดอายุแล้ว — ขอลิงก์ใหม่จากผู้ดูแลบริษัท" };
  if (row.uses >= row.maxUses) return { ok: false, error: "ลิงก์เชิญนี้มีคนใช้ครบจำนวนแล้ว — ขอลิงก์ใหม่จากผู้ดูแลบริษัท" };
  const [org, role, dept, inviter] = await Promise.all([
    prisma.organization.findUnique({ where: { id: row.orgId }, select: { name: true, isActive: true } }),
    prisma.role.findFirst({ where: { orgId: row.orgId, code: row.roleCode }, select: { name: true } }),
    row.departmentId ? prisma.department.findFirst({ where: { orgId: row.orgId, id: row.departmentId }, select: { name: true } }) : null,
    prisma.user.findFirst({ where: { orgId: row.orgId, id: row.invitedBy }, select: { name: true } }),
  ]);
  if (!org?.isActive || !role) return { ok: false, error: "บริษัทนี้ปิดการใช้งานแล้ว" };
  const team =
    row.roleCode !== "CEO" && (await selfSignupState(row.orgId))
      ? { departments: dept ? [] : await prisma.department.findMany({ where: { orgId: row.orgId }, select: { id: true, name: true }, orderBy: { name: "asc" } }) }
      : null;
  return { ok: true, orgId: row.orgId, orgName: org.name, roleName: role.name, departmentName: dept?.name ?? null, email: row.email, inviterName: inviter?.name ?? null, team };
}

export interface AcceptInput {
  name: string;
  email: string;
  password: string;
  /** เฉพาะฟอร์มของบริษัทที่สมัครเอง (InviteLookup.team) — บริษัทอื่นส่งมาก็ไม่ใช้ */
  firstName?: string;
  lastName?: string;
  departmentId?: string;
  hiredOn?: string;
}

/** รับคำเชิญ: สร้างบัญชีในบริษัทตามบทบาท/แผนกที่เชิญ — คืน userId ให้เข้าระบบต่อ */
export async function acceptInvite(token: string, input: AcceptInput, ip?: string): Promise<string> {
  const row = await crossOrg("auth:lookup-by-globally-unique-external-id", () => prisma.orgInvitation.findUnique({ where: { tokenHash: sha256(token) } }));
  const check = await lookupInvite(token);
  if (!row || !check.ok) throw new InviteError(check.ok ? "ลิงก์เชิญใช้ไม่ได้" : check.error);
  const detail = check.team
    ? { firstName: tidyThaiMarks((input.firstName ?? "").trim()).slice(0, 100), lastName: tidyThaiMarks((input.lastName ?? "").trim()).slice(0, 100), hiredOn: input.hiredOn ?? "" }
    : null;
  let departmentId = row.departmentId;
  if (detail) {
    if (!detail.firstName) throw new InviteError("กรอกชื่อ");
    if (!detail.lastName) throw new InviteError("กรอกนามสกุล");
    if (!departmentId && check.team!.departments.length > 0) {
      if (!check.team!.departments.some((d) => d.id === input.departmentId)) throw new InviteError("เลือกแผนกของคุณ");
      departmentId = input.departmentId!;
    }
    const badDate = hiredOnError(detail.hiredOn);
    if (badDate) throw new InviteError(badDate);
  }
  const name = detail ? `${detail.firstName} ${detail.lastName}` : tidyThaiMarks(input.name.trim());
  const email = (row.kind === "email" ? row.email! : input.email).trim().toLowerCase();
  if (name.length < 2) throw new InviteError("กรอกชื่อ-นามสกุล");
  if (!EMAIL_RE.test(email)) throw new InviteError("อีเมลไม่ถูกต้อง");
  const security = await loadSecuritySettings(row.orgId);
  if (input.password.length < security.passwordMinLength) throw new InviteError(`รหัสผ่านต้องยาวอย่างน้อย ${security.passwordMinLength} ตัว`);
  if (await crossOrg("auth:lookup-by-globally-unique-external-id", () => prisma.user.findUnique({ where: { email }, select: { id: true } }))) {
    throw new InviteError("อีเมลนี้มีบัญชีอยู่แล้ว — กด \"เข้าสู่ระบบ\" แทน");
  }
  const role = await prisma.role.findFirst({ where: { orgId: row.orgId, code: row.roleCode }, select: { id: true } });
  if (!role) throw new InviteError("ไม่พบบทบาทของคำเชิญนี้");
  // นับการใช้ก่อน (กันลิงก์กลางเกินจำนวนเมื่อกดพร้อมกัน)
  const used = await prisma.orgInvitation.updateMany({ where: { orgId: row.orgId, id: row.id, status: "pending", uses: { lt: row.maxUses } }, data: { uses: { increment: 1 } } });
  if (used.count === 0) throw new InviteError("ลิงก์เชิญนี้มีคนใช้ครบจำนวนแล้ว");
  const user = await prisma.user.create({
    data: {
      email,
      name,
      passwordHash: await hashPassword(input.password),
      orgId: row.orgId,
      departmentId,
      roles: { create: { roleId: role.id } },
    },
  });
  await syncUserToWorkforce(user.id, row.orgId, row.invitedBy);
  if (detail) {
    await mergeOnboarding(row.orgId, "joins", { [user.id]: detail });
    await ensureRegistered(row.orgId, user.id);
  }
  await audit({ userId: user.id, action: "INVITE_ACCEPTED", targetId: row.id, ip, detail: { orgId: row.orgId, roleCode: row.roleCode } });
  return user.id;
}
