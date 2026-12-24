import "server-only";
import { audit } from "@smartboss/auth";
import { prisma } from "@smartboss/database";
import { crossOrg } from "@smartboss/database/cross-org";

import { deleteFile } from "@/lib/storage";

import { hashClaimCode, parseClaimCode } from "./claim-code";
import { lineInboxConfigured, lineInboxEnabled } from "./env";
import { downloadContent, groupMemberCount, groupName, memberName, replyMessage } from "./line-api";
import { safeExtension, storeLineFile } from "./media";
import { notifyAssignee } from "./notify";
import { allow } from "./rate";

/**
 * เหตุการณ์จากกลุ่ม LINE (ตรวจลายเซ็นมาแล้วที่ route)
 * กลุ่มที่ยังไม่มีบริษัทเชื่อม = ไม่เก็บอะไรเลย · รับซ้ำได้ (LINE redelivery) ไม่เกิดข้อความซ้ำ
 */
export interface LineEvent {
  type?: string;
  timestamp?: number;
  replyToken?: string;
  source?: { type?: string; groupId?: string; userId?: string };
  message?: { id?: string; type?: string; text?: string; fileName?: string; fileSize?: number; packageId?: string; stickerId?: string; contentProvider?: { type?: string } };
  unsend?: { messageId?: string };
}

/** งานที่ทำหลังตอบ LINE แล้ว (โหลดไฟล์) */
export type Deferred = () => Promise<void>;

const EXTERNAL_ID = "auth:lookup-by-globally-unique-external-id" as const;
const isDuplicate = (err: unknown) => (err as { code?: string } | null)?.code === "P2002";

const activeGroup = (lineGroupId: string) => crossOrg(EXTERNAL_ID, () => prisma.lineGroup.findFirst({ where: { activeGroupId: lineGroupId } }));

export async function handleLineGroupEvents(events: LineEvent[]): Promise<Deferred[]> {
  if (!lineInboxConfigured()) return [];
  const deferred: Deferred[] = [];
  let failed: unknown = null;
  for (const event of events) {
    if (event?.source?.type !== "group" || !event.source.groupId) continue;
    try {
      const job = await handleEvent(event, event.source.groupId);
      if (job) deferred.push(job);
    } catch (err) {
      failed = err;
    }
  }
  // ให้ route ตอบ 500 แล้ว LINE ส่งมาใหม่ — ตัวที่บันทึกแล้วไม่ซ้ำ
  if (failed) throw failed;
  return deferred;
}

async function handleEvent(event: LineEvent, lineGroupId: string): Promise<Deferred | null> {
  const code = event.type === "message" && event.message?.type === "text" ? parseClaimCode(event.message.text ?? "") : null;
  if (code) {
    await claim(event, lineGroupId, code);
    return null;
  }

  const group = await activeGroup(lineGroupId);
  if (!group) {
    // เลิกเชื่อมแล้วแต่บอทยังอยู่ในกลุ่ม: การยกเลิกข้อความยังต้องลบเนื้อหาในประวัติให้
    if (event.type === "unsend" && event.unsend?.messageId) await unsendReleased(lineGroupId, event.unsend.messageId);
    return null;
  }
  // บอทถูกเอาออกจากกลุ่ม = เลิกเชื่อม แม้บริษัทปิดสวิตช์อยู่
  if (event.type === "leave") {
    await prisma.lineGroup.updateMany({
      where: { orgId: group.orgId, id: group.id, activeGroupId: lineGroupId },
      data: { activeGroupId: null, releasedAt: new Date(), replyToken: null },
    });
    await audit({ userId: null, action: "LINE_GROUP_UNCLAIMED", targetId: group.id, detail: { reason: "bot_left", orgId: group.orgId } });
    return null;
  }
  if (event.type === "unsend" && event.unsend?.messageId) {
    // ยกเลิกข้อความต้องลบให้ แม้บริษัทปิดสวิตช์อยู่
    await unsend(group.orgId, group.id, event.unsend.messageId);
    return null;
  }
  if (!(await lineInboxEnabled(group.orgId))) return null;
  // เหตุการณ์ก่อนเชื่อมกลุ่ม (ส่งซ้ำมาทีหลัง) ไม่เก็บ
  if (!event.timestamp || event.timestamp < group.claimedAt.getTime()) return null;
  if (event.type === "memberJoined" || event.type === "memberLeft") {
    const count = await groupMemberCount(lineGroupId);
    if (count) await prisma.lineGroup.updateMany({ where: { orgId: group.orgId, id: group.id }, data: { memberCount: count } });
    return null;
  }
  if (event.type !== "message" || !event.message?.id) return null;
  return store(event, group);
}

type Group = NonNullable<Awaited<ReturnType<typeof activeGroup>>>;

const PREVIEWS: Record<string, string> = { image: "ส่งรูป", file: "ส่งไฟล์", sticker: "ส่งสติกเกอร์", other: "ส่งข้อความแบบที่ยังไม่รองรับ" };

async function store(event: LineEvent, group: Group): Promise<Deferred | null> {
  const m = event.message!;
  const orgId = group.orgId;
  const external = m.contentProvider?.type === "external";
  const kind = m.type === "text" || m.type === "sticker" || ((m.type === "image" || m.type === "file") && !external) ? m.type! : "other";
  const hasFile = kind === "image" || kind === "file";
  const sender = event.source?.userId ?? null;
  const tooBig = (m.fileSize ?? 0) > 20 * 1024 * 1024;

  const fileJob = (rowId: string): Deferred => () => fetchFile(orgId, rowId, m.id!, m.fileName ?? "");

  let senderName = "";
  if (sender) {
    const known = await prisma.lineGroupMessage.findFirst({
      where: { orgId, groupId: group.id, senderLineId: sender, senderName: { not: "" } },
      orderBy: { createdAt: "desc" },
      select: { senderName: true },
    });
    senderName = known?.senderName ?? (await memberName(group.lineGroupId, sender));
  }

  const text = kind === "text" ? String(m.text ?? "").slice(0, 5000) : "";
  let rowId: string;
  try {
    // ข้อความกับสถานะกลุ่มต้องสำเร็จพร้อมกัน ไม่งั้นรอบส่งซ้ำจะเจอข้อความแล้วข้ามการเปิดเรื่อง
    rowId = await prisma.$transaction(async (tx) => {
      const row = await tx.lineGroupMessage.create({
      data: {
        orgId,
        groupId: group.id,
        direction: "in",
        lineMessageId: m.id!,
        senderLineId: sender,
        senderName,
        kind,
        text,
        fileName: kind === "file" ? (m.fileName ?? "ไฟล์").slice(0, 200) : null,
        fileSize: m.fileSize ?? null,
        fileStatus: hasFile ? (tooBig ? "too_big" : "pending") : null,
        stickerPackageId: kind === "sticker" ? (m.packageId ?? null) : null,
        stickerId: kind === "sticker" ? (m.stickerId ?? null) : null,
        createdAt: new Date(event.timestamp!),
      },
      select: { id: true },
      });
      await tx.lineGroup.updateMany({
        where: { orgId, id: group.id },
        data: {
          status: "open",
          lastMessageAt: new Date(event.timestamp!),
          lastPreview: (text || PREVIEWS[kind] || "").slice(0, 120),
          ...(event.replyToken ? { replyToken: event.replyToken, replyTokenAt: new Date() } : {}),
        },
      });
      return row.id;
    });
  } catch (err) {
    if (!isDuplicate(err)) throw err;
    // ส่งซ้ำ: ไม่แตะสถานะ · โหลดไฟล์ที่ค้างจากรอบก่อนให้
    const old = await prisma.lineGroupMessage.findFirst({ where: { orgId, lineMessageId: m.id!, fileStatus: "pending", unsentAt: null }, select: { id: true } });
    return old ? fileJob(old.id) : null;
  }

  // เตือนเฉพาะข้อความแรกที่ยังไม่ได้ตอบ
  if (group.status !== "open" && group.assigneeId) await notifyAssignee(orgId, group.assigneeId, `ข้อความใหม่จาก ${group.partnerName || group.name || "กลุ่ม LINE"}`, group.id);
  return hasFile && !tooBig ? fileJob(rowId) : null;
}

async function fetchFile(orgId: string, rowId: string, lineMessageId: string, name: string): Promise<void> {
  const got = await downloadContent(lineMessageId);
  if (!got.ok) {
    await prisma.lineGroupMessage.updateMany({ where: { orgId, id: rowId, fileStatus: "pending" }, data: { fileStatus: got.reason } });
    return;
  }
  let url: string;
  try {
    url = await storeLineFile(orgId, got.data, safeExtension(got.data, name));
  } catch (err) {
    console.error("[line-inbox] store file", err instanceof Error ? err.message : err);
    await prisma.lineGroupMessage.updateMany({ where: { orgId, id: rowId, fileStatus: "pending" }, data: { fileStatus: "failed" } });
    return;
  }
  const saved = await prisma.lineGroupMessage.updateMany({
    where: { orgId, id: rowId, fileStatus: "pending", unsentAt: null },
    data: { fileUrl: url, fileSize: got.data.length, fileStatus: null },
  });
  // ถูกยกเลิกข้อความระหว่างโหลด หรืออีกรอบเก็บไปแล้ว
  if (saved.count !== 1) await deleteFile(url);
}

async function unsendReleased(lineGroupId: string, lineMessageId: string): Promise<void> {
  const row = await crossOrg(EXTERNAL_ID, () =>
    prisma.lineGroupMessage.findFirst({ where: { lineMessageId }, select: { orgId: true, groupId: true } }),
  );
  if (!row) return;
  const owner = await prisma.lineGroup.findFirst({ where: { orgId: row.orgId, id: row.groupId, lineGroupId }, select: { id: true } });
  if (owner) await unsend(row.orgId, owner.id, lineMessageId);
}

async function unsend(orgId: string, groupId: string, lineMessageId: string): Promise<void> {
  const row = await prisma.lineGroupMessage.findFirst({ where: { orgId, groupId, lineMessageId }, select: { id: true, fileUrl: true } });
  if (!row) {
    // ยกเลิกมาถึงก่อนตัวข้อความ — จองรหัสไว้ ตัวข้อความที่ตามมาจะไม่ถูกเก็บ
    try {
      await prisma.lineGroupMessage.create({ data: { orgId, groupId, direction: "in", lineMessageId, kind: "other", unsentAt: new Date() } });
    } catch (err) {
      if (!isDuplicate(err)) throw err;
      return unsend(orgId, groupId, lineMessageId);
    }
    return;
  }
  await prisma.lineGroupMessage.updateMany({
    where: { orgId, id: row.id },
    data: { unsentAt: new Date(), text: "", fileUrl: null, fileName: null, fileStatus: null, stickerId: null, stickerPackageId: null },
  });
  if (row.fileUrl) await deleteFile(row.fileUrl);
  // ตัวอย่างข้อความในรายการต้องไม่ค้างเนื้อหา
  await prisma.lineGroup.updateMany({ where: { orgId, id: groupId }, data: { lastPreview: "ยกเลิกข้อความ" } });
}

const INVALID = "รหัสนี้ใช้ไม่ได้หรือหมดอายุแล้ว ขอรหัสใหม่จากผู้ดูแลในระบบ";
const ALREADY = "กลุ่มนี้เชื่อมกับระบบอยู่แล้ว ใช้รหัสนี้ไม่ได้";

class Lost extends Error {}

async function claim(event: LineEvent, lineGroupId: string, code: string): Promise<void> {
  const say = async (text: string) => {
    if (event.replyToken) await replyMessage(event.replyToken, { type: "text", text });
  };
  // กันเดารหัส — เงียบไปเลยเมื่อเกิน
  if (!allow(`claim:g:${lineGroupId}`, 5, 600_000) || !allow(`claim:u:${event.source?.userId ?? lineGroupId}`, 5, 600_000)) return;

  const row = await crossOrg(EXTERNAL_ID, () => prisma.lineClaimCode.findFirst({ where: { codeHash: hashClaimCode(code) } }));
  if (row?.usedAt && row.usedGroupId === lineGroupId) return; // ส่งซ้ำของการเชื่อมที่สำเร็จแล้ว
  if (!row || row.usedAt || row.expiresAt.getTime() <= Date.now() || !(await lineInboxEnabled(row.orgId))) return say(INVALID);

  const orgId = row.orgId;
  const holder = await activeGroup(lineGroupId);
  if (holder) return say(holder.orgId === orgId ? "กลุ่มนี้เชื่อมกับบริษัทนี้อยู่แล้ว" : ALREADY);

  const [name, memberCount] = await Promise.all([groupName(lineGroupId), groupMemberCount(lineGroupId)]);
  const claimedAt = new Date(event.timestamp ?? Date.now());
  const data = { activeGroupId: lineGroupId, claimedBy: row.createdBy, claimedAt, releasedAt: null, status: "open", memberCount, ...(name ? { name } : {}), lastMessageAt: claimedAt };
  let groupRowId: string;
  try {
    groupRowId = await prisma.$transaction(async (tx) => {
      const used = await tx.lineClaimCode.updateMany({
        where: { orgId, id: row.id, usedAt: null, expiresAt: { gt: new Date() } },
        data: { usedAt: new Date(), usedGroupId: lineGroupId },
      });
      if (used.count !== 1) throw new Lost();
      // บริษัทเดิมเชื่อมกลุ่มเดิมอีกครั้ง = ใช้ประวัติของตัวเองต่อ
      const old = await tx.lineGroup.findFirst({ where: { orgId, lineGroupId }, select: { id: true } });
      if (old) {
        await tx.lineGroup.updateMany({ where: { orgId, id: old.id }, data: { ...data, ...(row.partnerName ? { partnerName: row.partnerName } : {}) } });
        return old.id;
      }
      return (await tx.lineGroup.create({ data: { orgId, lineGroupId, partnerName: row.partnerName, ...data }, select: { id: true } })).id;
    });
  } catch (err) {
    if (err instanceof Lost) return say(INVALID);
    if (isDuplicate(err)) return say(ALREADY);
    throw err;
  }

  await audit({ userId: row.createdBy, action: "LINE_GROUP_CLAIMED", targetId: groupRowId, detail: { orgId } });
  const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { name: true } });
  await say(`เชื่อมกลุ่มนี้กับ ${org?.name ?? "บริษัท"} แล้ว ข้อความในกลุ่มต่อจากนี้จะถูกเก็บในระบบของบริษัท เพื่อให้ทีมงานติดตามและตอบกลับ`);
}
