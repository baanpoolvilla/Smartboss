import "server-only";
import { audit, loadAuthUser } from "@smartboss/auth";
import { prisma } from "@smartboss/database";

import { withActor } from "@/lib/audit-actor";

import { LINE_INBOX_STATUSES, SENDABLE_STICKERS, type LineInboxStatus } from "../constants";
import { LINE_INBOX_PERMS } from "../permissions";
import { CODE_MINUTES, hashClaimCode, newClaimCode } from "./claim-code";
import { pushMessage, replyMessage, type LineOutMessage, type SendResult } from "./line-api";
import { publicMediaUrl, publicOrigin, safeExtension, storeLineFile } from "./media";
import { notifyAssignee } from "./notify";
import { allow } from "./rate";

/**
 * การทำงานจากหน้าเว็บ — ทุกฟังก์ชันรับ orgId จาก session (ผู้เรียกตรวจสวิตช์และสิทธิ์แล้ว ดู actor.ts)
 * ทุก query ผูก orgId เสมอ
 */
export class InboxError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

export interface Actor {
  orgId: string;
  userId: string;
  name: string;
  canManage: boolean;
}

export const MAX_OUT_FILE = 10 * 1024 * 1024;
/** LINE ไม่รับประกันอายุ reply token เกิน 1 นาที */
const REPLY_WINDOW_MS = 50_000;

/** เพดานข้อความเสียโควตาต่อบริษัทต่อเดือน — โควตา OA กลางใช้ร่วมกันทุกบริษัท */
export function monthlyPushLimit(): number {
  const raw = process.env.LINE_INBOX_PUSH_PER_MONTH;
  const n = raw === undefined || raw.trim() === "" ? 500 : Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : 500;
}

function monthStart(now = new Date()): Date {
  // ต้นเดือนตามเวลาไทย
  const th = new Date(now.getTime() + 7 * 3_600_000);
  return new Date(Date.UTC(th.getUTCFullYear(), th.getUTCMonth(), 1) - 7 * 3_600_000);
}

export async function pushUsed(orgId: string): Promise<number> {
  const sum = await prisma.lineGroupMessage.aggregate({ where: { orgId, direction: "out", createdAt: { gte: monthStart() } }, _sum: { billed: true } });
  return sum._sum.billed ?? 0;
}

const staffWhere = (orgId: string) => ({
  orgId,
  isActive: true,
  roles: { some: { role: { permissions: { some: { permission: { code: LINE_INBOX_PERMS.access } } } } } },
});

export async function assignees(orgId: string) {
  return prisma.user.findMany({ where: staffWhere(orgId), select: { id: true, name: true }, orderBy: { name: "asc" } });
}

const LIST_FIELDS = { id: true, name: true, partnerName: true, status: true, assigneeId: true, lastMessageAt: true, lastPreview: true, releasedAt: true } as const;

export async function listGroups(orgId: string, filter: { status?: string; q?: string; mine?: string }) {
  const q = filter.q?.trim().slice(0, 100);
  const status = LINE_INBOX_STATUSES.includes(filter.status as LineInboxStatus) ? filter.status : undefined;
  const found = q
    ? await prisma.lineGroupMessage.findMany({ where: { orgId, text: { contains: q, mode: "insensitive" } }, select: { groupId: true }, distinct: ["groupId"], take: 200 })
    : [];
  const [groups, counts] = await Promise.all([
    prisma.lineGroup.findMany({
      where: {
        orgId,
        ...(status ? { status } : {}),
        ...(filter.mine ? { assigneeId: filter.mine } : {}),
        ...(q
          ? { OR: [{ orgId, name: { contains: q, mode: "insensitive" as const } }, { orgId, partnerName: { contains: q, mode: "insensitive" as const } }, { orgId, id: { in: found.map((f) => f.groupId) } }] }
          : {}),
      },
      select: LIST_FIELDS,
      orderBy: { lastMessageAt: "desc" },
      take: 200,
    }),
    prisma.lineGroup.groupBy({ by: ["status"], where: { orgId }, _count: { _all: true } }),
  ]);
  return { groups, counts: Object.fromEntries(counts.map((c) => [c.status, c._count._all])) };
}

async function findGroup(orgId: string, groupId: string) {
  const group = await prisma.lineGroup.findFirst({ where: { orgId, id: groupId } });
  // ข้อความเดียวกันทั้งไม่มีจริงและของบริษัทอื่น
  if (!group) throw new InboxError("ไม่พบกลุ่มนี้", 404);
  return group;
}

export async function groupDetail(orgId: string, groupId: string) {
  const group = await findGroup(orgId, groupId);
  const messages = await prisma.lineGroupMessage.findMany({ where: { orgId, groupId }, orderBy: { createdAt: "desc" }, take: 200 });
  const members = [...new Set(messages.filter((m) => m.direction === "in" && m.senderName).map((m) => m.senderName))];
  // ไม่ส่ง reply token และรหัสผู้ใช้ LINE ออกหน้าเว็บ
  const { replyToken: _t, replyTokenAt, lineGroupId: _g, activeGroupId, ...safe } = group;
  return {
    group: { ...safe, connected: activeGroupId !== null, freeReply: _t !== null && replyTokenAt !== null && Date.now() - replyTokenAt.getTime() < REPLY_WINDOW_MS },
    members,
    messages: messages.reverse().map(({ senderLineId: _s, clientKey: _c, lineMessageId: _l, ...m }) => m),
  };
}

export interface GroupPatch {
  status?: string;
  assigneeId?: string | null;
  partnerName?: string;
  partnerContact?: string;
  partnerNote?: string;
}

export async function updateGroup(actor: Actor, groupId: string, patch: GroupPatch): Promise<void> {
  const group = await findGroup(actor.orgId, groupId);
  const data: GroupPatch = {};
  if (patch.status !== undefined) {
    if (!LINE_INBOX_STATUSES.includes(patch.status as LineInboxStatus)) throw new InboxError("สถานะไม่ถูกต้อง");
    data.status = patch.status;
  }
  if (patch.assigneeId !== undefined) {
    if (patch.assigneeId) {
      const user = await prisma.user.findFirst({ where: { orgId: actor.orgId, id: patch.assigneeId, isActive: true }, select: { id: true } });
      const auth = user ? await loadAuthUser(user.id) : null;
      if (!auth || !(auth.permissions.includes(LINE_INBOX_PERMS.access) || auth.roles.includes("SUPER_ADMIN"))) {
        throw new InboxError("มอบหมายได้เฉพาะคนในบริษัทที่มีสิทธิ์ใช้แชทนี้");
      }
    }
    data.assigneeId = patch.assigneeId || null;
  }
  for (const key of ["partnerName", "partnerContact", "partnerNote"] as const) {
    if (patch[key] !== undefined) data[key] = String(patch[key]).trim().slice(0, key === "partnerNote" ? 2000 : 200);
  }
  await withActor(prisma.lineGroup.updateMany({ where: { orgId: actor.orgId, id: groupId }, data }));
  if (data.assigneeId && data.assigneeId !== group.assigneeId && data.assigneeId !== actor.userId) {
    await notifyAssignee(actor.orgId, data.assigneeId, `${actor.name} มอบแชท ${group.partnerName || group.name || "กลุ่ม LINE"} ให้คุณดูแล`, groupId);
  }
}

export async function createClaimCode(actor: Actor, partnerName: string): Promise<{ code: string; expiresAt: Date }> {
  if (!allow(`code:${actor.orgId}`, 10, 3_600_000)) throw new InboxError("สร้างรหัสถี่เกินไป ลองใหม่ภายหลัง", 429);
  const code = newClaimCode();
  const expiresAt = new Date(Date.now() + CODE_MINUTES * 60_000);
  await withActor(prisma.lineClaimCode.create({ data: { orgId: actor.orgId, codeHash: hashClaimCode(code), partnerName: partnerName.trim().slice(0, 200), expiresAt, createdBy: actor.userId } }));
  await audit({ userId: actor.userId, action: "LINE_GROUP_CODE_CREATED", detail: { orgId: actor.orgId } });
  return { code, expiresAt };
}

export async function unclaimGroup(actor: Actor, groupId: string): Promise<void> {
  await findGroup(actor.orgId, groupId);
  await withActor(
    prisma.lineGroup.updateMany({ where: { orgId: actor.orgId, id: groupId }, data: { activeGroupId: null, releasedAt: new Date(), replyToken: null, status: "closed" } }),
  );
  await audit({ userId: actor.userId, action: "LINE_GROUP_UNCLAIMED", targetId: groupId, detail: { orgId: actor.orgId } });
}

export const quickReplies = (orgId: string) =>
  prisma.lineQuickReply.findMany({ where: { orgId }, select: { id: true, title: true, text: true }, orderBy: { createdAt: "asc" } });

export async function saveQuickReply(actor: Actor, title: string, text: string): Promise<void> {
  const t = title.trim().slice(0, 60);
  const body = text.trim().slice(0, 2000);
  if (!t || !body) throw new InboxError("กรอกชื่อและข้อความให้ครบ");
  if ((await prisma.lineQuickReply.count({ where: { orgId: actor.orgId } })) >= 50) throw new InboxError("มีข้อความสำเร็จรูปครบ 50 ข้อแล้ว");
  await withActor(prisma.lineQuickReply.create({ data: { orgId: actor.orgId, title: t, text: body, createdBy: actor.userId } }));
}

export async function deleteQuickReply(actor: Actor, id: string): Promise<void> {
  await withActor(prisma.lineQuickReply.deleteMany({ where: { orgId: actor.orgId, id } }));
}

/** รูปสำหรับ LINE: JPEG ตัวจริง + ตัวอย่างไม่เกิน 1 MB · ตัดพิกัด GPS/EXIF ทิ้งก่อนส่งออกนอกบริษัท */
async function lineImages(data: Buffer): Promise<{ full: Buffer; preview: Buffer } | null> {
  try {
    const { default: sharp } = await import("sharp");
    const jpeg = (edge: number) =>
      sharp(data).rotate().resize(edge, edge, { fit: "inside", withoutEnlargement: true }).flatten({ background: "#ffffff" }).jpeg({ quality: 82 }).toBuffer();
    const [full, preview] = await Promise.all([jpeg(2048), jpeg(480)]);
    return { full, preview };
  } catch (err) {
    console.error("[line-inbox] image", err instanceof Error ? err.message : err);
    return null;
  }
}

export interface ReplyInput {
  /** UUID จากหน้าเว็บ — กดซ้ำ/ส่งใหม่ใช้ค่าเดิม */
  clientKey: string;
  text?: string;
  sticker?: { packageId: string; stickerId: string };
  file?: { name: string; data: Buffer };
}

export async function sendReply(actor: Actor, groupId: string, input: ReplyInput): Promise<{ id: string; status: string; error: string | null }> {
  const { orgId } = actor;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(input.clientKey)) throw new InboxError("คำขอไม่ถูกต้อง");
  const group = await findGroup(orgId, groupId);
  if (!group.activeGroupId) throw new InboxError("กลุ่มนี้เลิกเชื่อมแล้ว ตอบไม่ได้", 409);
  if (!allow(`send:u:${actor.userId}`, 20, 60_000) || !allow(`send:o:${orgId}`, 60, 60_000)) throw new InboxError("ส่งถี่เกินไป รอสักครู่แล้วลองใหม่", 429);

  const text = input.text?.trim() ?? "";
  const kind = input.file ? "file" : input.sticker ? "sticker" : "text";
  if (kind === "text" && (!text || text.length > 5000)) throw new InboxError(text ? "ข้อความยาวเกิน 5,000 ตัวอักษร" : "พิมพ์ข้อความก่อนส่ง");
  if (input.sticker && !SENDABLE_STICKERS.some((s) => s.packageId === input.sticker!.packageId && s.stickerId === input.sticker!.stickerId)) throw new InboxError("สติกเกอร์นี้ส่งไม่ได้");

  // ส่งซ้ำของเดิม: สำเร็จแล้ว/กำลังส่ง = คืนผลเดิม · ล้ม = ลองใหม่บนแถวเดิม
  const existing = await prisma.lineGroupMessage.findFirst({ where: { orgId, groupId, clientKey: input.clientKey } });
  let row = existing;
  if (existing) {
    const retry = await prisma.lineGroupMessage.updateMany({ where: { orgId, id: existing.id, sendStatus: "failed" }, data: { sendStatus: "sending", sendError: null } });
    if (retry.count !== 1) return { id: existing.id, status: existing.sendStatus ?? "sent", error: existing.sendError };
  } else {
    let fileData: { kind: string; fileUrl: string; previewUrl: string | null; fileName: string; fileSize: number } | null = null;
    if (input.file) {
      const { data, name } = input.file;
      if (!data.length || data.length > MAX_OUT_FILE) throw new InboxError("ไฟล์ต้องไม่เกิน 10 MB", 413);
      if (!publicOrigin()) throw new InboxError("ยังไม่ได้ตั้งที่อยู่เว็บแบบ https จึงส่งรูปและไฟล์ไม่ได้", 409);
      const ext = safeExtension(data, name);
      // รูปแปลงเป็น JPEG ให้ LINE แสดงได้ · แปลงไม่ได้ (หรือไม่ใช่รูป) = ส่งเป็นลิงก์ไฟล์
      const image = ["jpg", "png", "webp"].includes(ext) ? await lineImages(data) : null;
      const fileUrl = await storeLineFile(orgId, image?.full ?? data, image ? "jpg" : ext);
      const previewUrl = image ? await storeLineFile(orgId, image.preview, "jpg") : null;
      fileData = { kind: image ? "image" : "file", fileUrl, previewUrl, fileName: (name || "ไฟล์").slice(0, 200), fileSize: (image?.full ?? data).length };
    }
    row = await prisma.lineGroupMessage.create({
      data: {
        orgId,
        groupId,
        direction: "out",
        clientKey: input.clientKey,
        userId: actor.userId,
        senderName: actor.name,
        kind,
        text: kind === "text" ? text : "",
        stickerPackageId: input.sticker?.packageId ?? null,
        stickerId: input.sticker?.stickerId ?? null,
        sendStatus: "sending",
        ...fileData,
      },
    });
  }

  const message = outgoing(row!);
  if (!message) return finish(orgId, row!.id, { sendStatus: "failed", sendError: "ยังไม่ได้ตั้งที่อยู่เว็บแบบ https จึงส่งรูปและไฟล์ไม่ได้" });

  // 1) reply token (ไม่เสียโควตา) — ใช้ได้ครั้งเดียว จึงต้องแย่งให้ได้ก่อน
  // รอบก่อน push แบบไม่รู้ว่าถึงไหม (sentVia ค้างไว้) = ลองใหม่ด้วย push + retry key เดิมเท่านั้น
  const token = existing?.sentVia !== "push" && group.replyToken && group.replyTokenAt && Date.now() - group.replyTokenAt.getTime() < REPLY_WINDOW_MS ? group.replyToken : null;
  let result: SendResult | null = null;
  let via = "reply";
  let billed = 0;
  if (token) {
    const taken = await prisma.lineGroup.updateMany({ where: { orgId, id: groupId, replyToken: token }, data: { replyToken: null } });
    if (taken.count === 1) result = await replyMessage(token, message);
  }
  // 2) push เฉพาะเมื่อแน่ใจว่า reply ไม่ถึง (LINE ปฏิเสธ) — หมดเวลา/5xx ห้ามส่งซ้ำ
  if (!result || (!result.ok && result.status >= 400 && result.status < 500)) {
    via = "push";
    billed = Math.max(1, group.memberCount);
    if ((await pushUsed(orgId)) + billed > monthlyPushLimit()) {
      return finish(orgId, row!.id, { sendStatus: "failed", sendError: "ใช้ข้อความ LINE แบบเสียโควตาครบเพดานของเดือนนี้แล้ว ตอบได้อีกครั้งหลังคนในกลุ่มพิมพ์เข้ามา (ภายใน 50 วินาที)" });
    }
    result = await pushMessage(group.activeGroupId, message, input.clientKey);
  }

  if (!result.ok) {
    const sendError = result.monthlyLimit
      ? "โควตาข้อความ LINE ของเดือนนี้หมดแล้ว"
      : result.status === 0 || result.status >= 500
        ? "LINE ไม่ตอบกลับ ตรวจในกลุ่มก่อนส่งใหม่"
        : "LINE ไม่รับข้อความนี้ (บอทอาจไม่อยู่ในกลุ่มแล้ว)";
    const unsure = via === "push" && (result.status === 0 || result.status >= 500);
    return finish(orgId, row!.id, { sendStatus: "failed", sendError, ...(unsure ? { sentVia: "push" } : {}) });
  }

  const done = await finish(orgId, row!.id, { sendStatus: "sent", sendError: null, sentVia: via, billed });
  await prisma.lineGroup.updateMany({
    where: { orgId, id: groupId },
    data: { status: "replied", lastMessageAt: new Date(), lastPreview: (row!.text || (row!.kind === "sticker" ? "ส่งสติกเกอร์" : row!.kind === "image" ? "ส่งรูป" : "ส่งไฟล์")).slice(0, 120) },
  });
  await audit({ userId: actor.userId, action: "LINE_GROUP_REPLY", targetId: groupId, detail: { orgId, messageId: row!.id, via, billed } });
  return done;
}

async function finish(orgId: string, id: string, data: { sendStatus: string; sendError: string | null; sentVia?: string; billed?: number }) {
  await prisma.lineGroupMessage.updateMany({ where: { orgId, id }, data });
  return { id, status: data.sendStatus, error: data.sendError };
}

/** แถวข้อความ → ของที่ส่งให้ LINE · LINE ไม่มีข้อความชนิดไฟล์สำหรับบอท จึงส่งเป็นลิงก์ */
function outgoing(row: { id: string; kind: string; text: string; fileName: string | null; stickerId: string | null; stickerPackageId: string | null }): LineOutMessage | null {
  if (row.kind === "text") return { type: "text", text: row.text };
  if (row.kind === "sticker") return { type: "sticker", packageId: row.stickerPackageId!, stickerId: row.stickerId! };
  const origin = publicOrigin();
  if (!origin) return null;
  if (row.kind === "image") return { type: "image", originalContentUrl: publicMediaUrl(origin, row.id, "file"), previewImageUrl: publicMediaUrl(origin, row.id, "preview") };
  return { type: "text", text: `ไฟล์: ${row.fileName}\n${publicMediaUrl(origin, row.id, "file")}` };
}
