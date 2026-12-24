import "server-only";
import { prisma } from "@smartboss/database";
import { audit, verifyPassword } from "@smartboss/auth";
import { notifyUser } from "@/modules/maintenance/data/notify";
import { mergeOnboarding, selfSignupState } from "@/lib/onboarding/state";
import { syncUserToWorkforce } from "./user-guards";

/**
 * เจ้าของบริษัทและการโอน (ผู้ใช้ 13/12/2569) — แบบ Slack / Zoho / Lark:
 *  - บริษัทมีเจ้าของ 1 คน (Organization.ownerUserId) ได้สิทธิ์จัดการบริษัทเต็ม (loadAuthUser เติม CORE_PERMS)
 *  - โอนได้เฉพาะเจ้าของปัจจุบัน ให้สมาชิกที่ใช้งานอยู่ · ยืนยันรหัสผ่านก่อนส่ง · คนรับต้องกดยอมรับเอง (หมดอายุ 7 วัน)
 *  - เจ้าของเดิมยังอยู่ด้วยบทบาทเดิม (เช่น IT = ผู้ดูแลระบบ)
 *  - บริษัทเก่าที่ยังไม่มีเจ้าของ: CEO กดรับเองได้ · SUPER_ADMIN ตั้งให้ได้ (กรณีเจ้าของติดต่อไม่ได้ = ทีม SmartBoss ตรวจแล้วตั้งให้)
 */
export const TRANSFER_DAYS = 7;

export class OwnershipError extends Error {}

export async function loadOwnership(orgId: string) {
  const org = await prisma.organization.findUniqueOrThrow({ where: { id: orgId }, select: { ownerUserId: true } });
  const owner = org.ownerUserId
    ? await prisma.user.findFirst({ where: { orgId, id: org.ownerUserId }, select: { id: true, name: true, email: true } })
    : null;
  const pendingRow = await prisma.ownershipTransfer.findFirst({
    where: { orgId, status: "pending", expiresAt: { gt: new Date() } },
    orderBy: { createdAt: "desc" },
  });
  const pending = pendingRow
    ? {
        id: pendingRow.id,
        fromUserId: pendingRow.fromUserId,
        toUserId: pendingRow.toUserId,
        expiresAt: pendingRow.expiresAt,
        toName: (await prisma.user.findFirst({ where: { orgId, id: pendingRow.toUserId }, select: { name: true } }))?.name ?? "",
        fromName: (await prisma.user.findFirst({ where: { orgId, id: pendingRow.fromUserId }, select: { name: true } }))?.name ?? "",
      }
    : null;
  return { ownerUserId: org.ownerUserId, owner, pending };
}

export async function requestOwnershipTransfer(orgId: string, fromUserId: string, toUserId: string, password: string, ip?: string) {
  const org = await prisma.organization.findUniqueOrThrow({ where: { id: orgId }, select: { ownerUserId: true, name: true } });
  if (org.ownerUserId !== fromUserId) throw new OwnershipError("โอนได้เฉพาะเจ้าของบริษัท");
  if (toUserId === fromUserId) throw new OwnershipError("เลือกคนอื่นที่จะรับเป็นเจ้าของ");
  const me = await prisma.user.findFirst({ where: { orgId, id: fromUserId }, select: { passwordHash: true, name: true } });
  if (!me || !(await verifyPassword(me.passwordHash, password))) throw new OwnershipError("รหัสผ่านไม่ถูกต้อง");
  const to = await prisma.user.findFirst({ where: { orgId, id: toUserId, isActive: true }, select: { id: true, name: true } });
  if (!to) throw new OwnershipError("ไม่พบคนนี้ในบริษัท หรือบัญชีถูกปิดอยู่");
  await prisma.ownershipTransfer.updateMany({ where: { orgId, status: "pending" }, data: { status: "cancelled", decidedAt: new Date() } });
  const row = await prisma.ownershipTransfer.create({
    data: { orgId, fromUserId, toUserId, expiresAt: new Date(Date.now() + TRANSFER_DAYS * 86_400_000) },
  });
  await notifyUser(orgId, toUserId, {
    title: `${me.name} ขอโอนความเป็นเจ้าของบริษัทให้คุณ`,
    body: `เปิดหน้า "บัญชีของฉัน" แล้วกดยอมรับ หรือปฏิเสธ ภายใน ${TRANSFER_DAYS} วัน`,
    type: "general",
    referenceId: row.id,
  });
  await audit({ userId: fromUserId, action: "OWNERSHIP_TRANSFER_REQUESTED", targetId: orgId, ip, detail: { toUserId } });
  return row;
}

export async function cancelOwnershipTransfer(orgId: string, userId: string) {
  const res = await prisma.ownershipTransfer.updateMany({
    where: { orgId, fromUserId: userId, status: "pending" },
    data: { status: "cancelled", decidedAt: new Date() },
  });
  if (res.count > 0) await audit({ userId, action: "OWNERSHIP_TRANSFER_CANCELLED", targetId: orgId });
}

export async function decideOwnershipTransfer(orgId: string, userId: string, transferId: string, accept: boolean, ip?: string) {
  const row = await prisma.ownershipTransfer.findFirst({ where: { orgId, id: transferId, toUserId: userId, status: "pending" } });
  if (!row || row.expiresAt.getTime() < Date.now()) throw new OwnershipError("คำขอนี้หมดอายุหรือถูกยกเลิกแล้ว");
  if (!accept) {
    await prisma.ownershipTransfer.update({ where: { id: row.id }, data: { status: "declined", decidedAt: new Date() } });
    await notifyUser(orgId, row.fromUserId, { title: "คำขอโอนเจ้าของถูกปฏิเสธ", body: "คุณยังเป็นเจ้าของบริษัทเหมือนเดิม", type: "general", referenceId: row.id });
    await audit({ userId, action: "OWNERSHIP_TRANSFER_DECLINED", targetId: orgId });
    return;
  }
  // เจ้าของต้องยังเป็นคนที่ส่งคำขอ (กันกดซ้อนกับการโอนอื่น)
  const moved = await prisma.organization.updateMany({ where: { id: orgId, ownerUserId: row.fromUserId }, data: { ownerUserId: userId } });
  if (moved.count === 0) throw new OwnershipError("เจ้าของบริษัทเปลี่ยนไปแล้ว คำขอนี้ใช้ไม่ได้");
  await prisma.ownershipTransfer.update({ where: { id: row.id }, data: { status: "accepted", decidedAt: new Date() } });
  // บริษัทที่สมัครเอง: สิทธิ์ฝั่งระบบบุคคลตามเจ้าของคนใหม่ (ดู syncUserToWorkforce)
  const self = await selfSignupState(orgId);
  if (self) {
    // เจ้าของเดิมยังไม่ได้ตอบว่าลงเวลาไหม = คงเป็นคนที่ไม่ต้องลงเวลา ไม่ใช่ถูกขึ้นทะเบียนให้เองเพราะโอนบริษัท
    if (self.state.clock?.[row.fromUserId] === undefined) await mergeOnboarding(orgId, "clock", { [row.fromUserId]: false });
    await syncUserToWorkforce(userId, orgId, userId);
    await syncUserToWorkforce(row.fromUserId, orgId, userId);
  }
  const me = await prisma.user.findFirst({ where: { orgId, id: userId }, select: { name: true } });
  await notifyUser(orgId, row.fromUserId, {
    title: `${me?.name ?? "ผู้รับ"} รับเป็นเจ้าของบริษัทแล้ว`,
    body: "คุณยังใช้งานได้ตามบทบาทเดิม",
    type: "general",
    referenceId: row.id,
  });
  await audit({ userId, action: "OWNERSHIP_TRANSFERRED", targetId: orgId, ip, detail: { fromUserId: row.fromUserId } });
}

/** บริษัทที่ยังไม่มีเจ้าของ: CEO รับเอง (ไม่มี CEO ที่ใช้งานอยู่เลย = ADMIN รับได้) */
export async function claimOwnership(orgId: string, userId: string, roles: string[]) {
  const org = await prisma.organization.findUniqueOrThrow({ where: { id: orgId }, select: { ownerUserId: true } });
  if (org.ownerUserId) throw new OwnershipError("บริษัทนี้มีเจ้าของแล้ว");
  const hasCeo = (await prisma.user.count({ where: { orgId, isActive: true, roles: { some: { role: { code: "CEO" } } } } })) > 0;
  const allowed = roles.includes("CEO") || (!hasCeo && roles.includes("ADMIN"));
  if (!allowed) throw new OwnershipError(hasCeo ? "เฉพาะ CEO ที่รับเป็นเจ้าของได้" : "เฉพาะ CEO หรือผู้ดูแลระบบที่รับเป็นเจ้าของได้");
  const res = await prisma.organization.updateMany({ where: { id: orgId, ownerUserId: null }, data: { ownerUserId: userId } });
  if (res.count === 0) throw new OwnershipError("มีคนรับเป็นเจ้าของไปแล้ว");
  await audit({ userId, action: "OWNER_SET", targetId: orgId, detail: { by: "claim" } });
}

/** SUPER_ADMIN ตั้งเจ้าของให้ (บริษัทเก่า / เจ้าของติดต่อไม่ได้) */
export async function setOwnerBySupport(orgId: string, actorId: string, userId: string) {
  const user = await prisma.user.findFirst({ where: { orgId, id: userId, isActive: true }, select: { id: true } });
  if (!user) throw new OwnershipError("ไม่พบผู้ใช้นี้ในบริษัท");
  await prisma.ownershipTransfer.updateMany({ where: { orgId, status: "pending" }, data: { status: "cancelled", decidedAt: new Date() } });
  await prisma.organization.update({ where: { id: orgId }, data: { ownerUserId: userId } });
  await audit({ userId: actorId, action: "OWNER_SET", targetId: orgId, detail: { by: "support", ownerUserId: userId } });
}

/** ผู้ดูแลที่ "คุมบริษัทได้" (เจ้าของ + บทบาทที่จัดการผู้ใช้ได้) ยังใช้งานอยู่กี่คน — เตือนเมื่อเหลือคนเดียว */
export async function countControllers(orgId: string, ownerUserId: string | null): Promise<number> {
  const rows = await prisma.user.findMany({
    where: { orgId, isActive: true, roles: { some: { role: { permissions: { some: { permission: { code: "core.user.manage" } } } } } } },
    select: { id: true },
  });
  const ids = new Set(rows.map((r) => r.id));
  if (ownerUserId) ids.add(ownerUserId);
  return ids.size;
}
