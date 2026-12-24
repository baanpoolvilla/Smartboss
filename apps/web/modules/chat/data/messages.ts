import "server-only";
import { isChannelClosed } from "./project-room";
import { NOT_WORKER } from "@/lib/worker-role";
import { DEPT_MENTION_PREFIX } from "../constants";
import { isSingleEmoji } from "@/lib/emoji";
import { prisma } from "@smartboss/database";
import { rateLimit } from "@smartboss/auth/ratelimit";

import { isAdsBotChannelId, type ChatAttachment, type ChatMessageDTO, type ChatReactionDTO } from "../types";
import { broadcastToChannel, channelMemberIds, getChannelAccess, orgChannelId } from "./channels";
import { ChatError, hydrateMessages, reactionsFor, readEdits, type ChatActor } from "./serialize";
import { autoKeepOwnMessage } from "./keep";
import { tidyThaiMarks } from "@/modules/shared-text/tidy-thai";

export type { ChatAttachment, ChatMessageDTO };

const DEFAULT_PAGE_SIZE = 50;
const MAX_BODY_LENGTH = 5000;
const MAX_ATTACHMENTS = 20;
/** กันสแปม/สคริปต์ยิงรัว — ต่อคน ไม่กระทบคนอื่นในบริษัทหรือบริษัทอื่น */
const SEND_LIMIT = { count: 40, windowSeconds: 20 };

function parseSeq(value: string, name: string): bigint {
  try {
    return BigInt(value);
  } catch {
    throw new ChatError(`คำขอไม่ถูกต้อง (${name})`, 400);
  }
}

/**
 * โหลดข้อความของห้อง (เรียงเก่า → ใหม่ให้ client วาดตรง ๆ)
 *  - ไม่มี cursor = ล่าสุด N ข้อความ
 *  - before=<seq> = เลื่อนขึ้นดูข้อความเก่ากว่านั้น
 *  - after=<seq>  = ดึงส่วนที่พลาดไปตอนเน็ตหลุด/ต่อท่อสดใหม่
 * รวมข้อความที่ยกเลิกแล้ว (เป็นร่องรอย "ยกเลิกข้อความ") เพื่อให้ลำดับบนจอตรงกับทุกเครื่อง
 */
export async function listMessages(
  actor: ChatActor,
  channelId: string,
  opts: { after?: string; before?: string; limit?: number } = {}
): Promise<{ messages: ChatMessageDTO[]; hasMore: boolean }> {
  await getChannelAccess(actor, channelId);
  const limit = Math.min(Math.max(opts.limit ?? DEFAULT_PAGE_SIZE, 1), 100);
  const base = { orgId: actor.orgId, channelId };

  if (opts.after) {
    const rows = await prisma.chatMessage.findMany({
      where: { ...base, seq: { gt: parseSeq(opts.after, "after") } },
      orderBy: { seq: "asc" },
      take: limit + 1,
    });
    const hasMore = rows.length > limit;
    return { messages: await hydrateMessages(actor.orgId, rows.slice(0, limit)), hasMore };
  }

  const rows = await prisma.chatMessage.findMany({
    where: { ...base, ...(opts.before ? { seq: { lt: parseSeq(opts.before, "before") } } : {}) },
    orderBy: { seq: "desc" },
    take: limit + 1,
  });
  const hasMore = rows.length > limit;
  return { messages: await hydrateMessages(actor.orgId, rows.slice(0, limit).reverse()), hasMore };
}

/** ไฟล์แนบต้องเป็นไฟล์ที่อัปขึ้นแชทของบริษัทนี้จริง (มีแถวใน chat.files) — กันแนบ URL
 * มั่ว ๆ หรือไฟล์ของบริษัทอื่น ข้อมูลขนาด/ชนิดเชื่อจากฐานข้อมูล ไม่เชื่อ client */
export async function validateAttachments(orgId: string, input: unknown): Promise<ChatAttachment[]> {
  if (!Array.isArray(input) || input.length === 0) return [];
  if (input.length > MAX_ATTACHMENTS) throw new ChatError(`แนบได้ครั้งละไม่เกิน ${MAX_ATTACHMENTS} ไฟล์`, 400);
  const items = input.filter((a): a is ChatAttachment => typeof a?.url === "string");
  const urls = items.flatMap((a) => [a.url, ...(typeof a.thumbUrl === "string" ? [a.thumbUrl] : [])]);
  const files = await prisma.chatFile.findMany({ where: { orgId, url: { in: urls } }, select: { url: true, size: true, mime: true, kind: true } });
  const byUrl = new Map(files.map((f) => [f.url, f]));

  return items.map((a) => {
    const file = byUrl.get(a.url);
    if (!file) throw new ChatError("ไฟล์แนบไม่ถูกต้อง ลองอัปโหลดใหม่", 400);
    const thumb = typeof a.thumbUrl === "string" && byUrl.has(a.thumbUrl) ? a.thumbUrl : undefined;
    const num = (v: unknown, max: number) => (typeof v === "number" && Number.isFinite(v) && v > 0 && v <= max ? Math.round(v) : undefined);
    return {
      url: file.url,
      name: typeof a.name === "string" ? a.name.slice(0, 200) : "ไฟล์",
      mime: file.mime,
      size: file.size,
      kind: file.kind as ChatAttachment["kind"],
      ...(thumb ? { thumbUrl: thumb } : {}),
      ...(num(a.width, 20000) ? { width: num(a.width, 20000) } : {}),
      ...(num(a.height, 20000) ? { height: num(a.height, 20000) } : {}),
      ...(num(a.durationMs, 60 * 60 * 1000) ? { durationMs: num(a.durationMs, 60 * 60 * 1000) } : {}),
    };
  });
}

export interface CreateMessageInput {
  body?: string;
  attachments?: unknown;
  replyToId?: string;
  mentions?: string[];
  clientId?: string;
}

/**
 * บันทึกข้อความใหม่ แล้วส่งสดถึงทุกคนในห้อง
 * clientId ซ้ำ (เครื่องส่งซ้ำเพราะเน็ตหลุดระหว่างรอคำตอบ) → คืนข้อความเดิม ไม่สร้างใหม่
 */
export async function createMessage(
  actor: ChatActor,
  channelId: string,
  input: CreateMessageInput
): Promise<{ message: ChatMessageDTO; created: boolean; channelType: string; memberIds: string[] }> {
  const access = await getChannelAccess(actor, channelId);
  // ห้องของโปรเจกต์ที่ปิดแล้ว (งานจบ) — อ่านได้ ส่งใหม่ไม่ได้ (project-room.ts)
  if (access.type === "group" && (await isChannelClosed(actor.orgId, channelId))) {
    throw new ChatError("ห้องนี้ปิดแล้ว — อ่านย้อนหลังได้ แต่ส่งข้อความใหม่ไม่ได้", 403);
  }
  const clientId = typeof input.clientId === "string" ? input.clientId.slice(0, 64) : null;

  if (clientId) {
    const existing = await prisma.chatMessage.findUnique({
      where: { channelId_authorId_clientId: { channelId, authorId: actor.userId, clientId } },
    });
    if (existing) {
      const [message] = await hydrateMessages(actor.orgId, [existing]);
      return { message: message!, created: false, channelType: access.type, memberIds: [] };
    }
  }

  const limited = await rateLimit(`chat:send:${actor.userId}`, SEND_LIMIT.count, SEND_LIMIT.windowSeconds);
  if (!limited.allowed) throw new ChatError("ส่งข้อความเร็วเกินไป รอสักครู่แล้วลองใหม่", 429);

  // สระ/วรรณยุกต์ซ้อนผิดปกติ ตัดตั้งแต่ตอนบันทึก (24/11/2569)
  const body = tidyThaiMarks(input.body?.trim().slice(0, MAX_BODY_LENGTH) ?? "") || null;
  const attachments = await validateAttachments(actor.orgId, input.attachments);
  if (!body && attachments.length === 0) throw new ChatError("พิมพ์ข้อความหรือแนบไฟล์อย่างน้อยหนึ่งอย่าง", 400);

  let replyToId: string | null = null;
  if (typeof input.replyToId === "string" && input.replyToId) {
    const target = await prisma.chatMessage.findFirst({
      where: { id: input.replyToId, orgId: actor.orgId, channelId },
      select: { id: true },
    });
    replyToId = target?.id ?? null;
  }

  const memberIds = access.type === "org" ? [] : await channelMemberIds(actor.orgId, channelId);
  // แท็กได้เฉพาะคนในห้อง (ห้อง org = ทุกคนในบริษัท ตรวจกับ core.users)
  let mentions: string[] = [];
  if (Array.isArray(input.mentions) && body) {
    const wanted = Array.from(new Set(input.mentions.filter((m): m is string => typeof m === "string"))).slice(0, 50);
    const all = wanted.includes("all") && access.type !== "dm";
    const userIds = wanted.filter((m) => m !== "all" && !m.startsWith(DEPT_MENTION_PREFIX) && m !== actor.userId);
    const valid =
      access.type === "org"
        ? (await prisma.user.findMany({ where: { orgId: actor.orgId, isActive: true, id: { in: userIds }, ...NOT_WORKER }, select: { id: true } })).map((u) => u.id)
        : userIds.filter((id) => memberIds.includes(id));
    // @แผนก — เก็บป้าย "dept:<id>" ไว้แสดงชื่อแผนก + กางเป็นรายชื่อคนในแผนกที่อยู่ในห้องนี้
    // (ทุกอย่างที่อ่าน mentions อยู่แล้ว — แจ้งเตือน, ตัวนับ "ถูกแท็ก", เด้งแม้ปิดเสียง — ใช้ได้เลย)
    const deptIds = access.type === "dm" ? [] : wanted.filter((m) => m.startsWith(DEPT_MENTION_PREFIX)).map((m) => m.slice(DEPT_MENTION_PREFIX.length));
    const deptMembers =
      deptIds.length === 0
        ? []
        : await prisma.user.findMany({
            where: {
              orgId: actor.orgId,
              isActive: true,
              departmentId: { in: deptIds },
              ...(access.type === "org" ? {} : { id: { in: memberIds } }),
            },
            select: { id: true, departmentId: true },
          });
    const tagged = new Set(deptMembers.map((u) => u.departmentId));
    mentions = [
      ...(all ? ["all"] : []),
      ...deptIds.filter((id) => tagged.has(id)).map((id) => `${DEPT_MENTION_PREFIX}${id}`),
      ...new Set([...valid, ...deptMembers.map((u) => u.id).filter((id) => id !== actor.userId)]),
    ];
  }

  let row;
  try {
    row = await prisma.chatMessage.create({
      data: {
        orgId: actor.orgId,
        channelId,
        authorId: actor.userId,
        body,
        attachments: attachments as unknown as object,
        replyToId,
        mentions,
        clientId,
      },
    });
  } catch (err) {
    // สองคำขอ clientId เดียวกันมาพร้อมกัน — อีกอันบันทึกไปแล้ว ใช้อันนั้น
    if (clientId && (err as { code?: string }).code === "P2002") {
      const existing = await prisma.chatMessage.findUnique({
        where: { channelId_authorId_clientId: { channelId, authorId: actor.userId, clientId } },
      });
      if (existing) {
        const [message] = await hydrateMessages(actor.orgId, [existing]);
        return { message: message!, created: false, channelType: access.type, memberIds };
      }
    }
    throw err;
  }

  // ส่งเข้าห้อง Keep Memo ของตัวเอง = เก็บลงคลัง Keep ด้วย (ห้องอื่นไม่ทำอะไร)
  await autoKeepOwnMessage(actor, channelId, row);
  // พิมพ์ในห้องบอท Ads Agent ของตัวเอง = ส่งต่อให้ AI บน n8n (import ตอนใช้ — กันโมดูลแชทกับ ads import วนกัน)
  if (isAdsBotChannelId(channelId)) {
    void import("@/modules/ads/data/bot").then((m) => m.forwardToAgent(actor, channelId, row)).catch((err) => console.error("[chat] ส่งต่อให้บอท Ads ไม่สำเร็จ:", err));
  }

  // ผู้ส่งถือว่าอ่านถึงข้อความที่ตัวเองส่งแล้ว
  await prisma.chatReadState.upsert({
    where: { channelId_userId: { channelId, userId: actor.userId } },
    update: { lastReadSeq: row.seq, lastReadAt: row.createdAt },
    create: { channelId, userId: actor.userId, orgId: actor.orgId, lastReadSeq: row.seq, lastReadAt: row.createdAt },
  });

  const [[message], author] = await Promise.all([
    hydrateMessages(actor.orgId, [row]),
    prisma.user.findUnique({ where: { id: actor.userId }, select: { name: true } }),
  ]);
  await broadcastToChannel(
    actor.orgId,
    channelId,
    { type: "chat.message", channelId, message: message!, authorName: author?.name, channelName: access.name, channelType: access.type },
    memberIds
  );
  return { message: message!, created: true, channelType: access.type, memberIds };
}

/** ยกเลิกข้อความ (unsend) — ของตัวเอง หรือแอดมินห้องลบของคนอื่นได้ */
export async function deleteMessage(actor: ChatActor, channelId: string, messageId: string): Promise<void> {
  const access = await getChannelAccess(actor, channelId);
  const message = await prisma.chatMessage.findFirst({ where: { id: messageId, orgId: actor.orgId, channelId } });
  if (!message || message.deletedAt) throw new ChatError("ไม่พบข้อความนี้", 404);
  if (message.kind === "note") throw new ChatError("ลบโน้ตได้จากหน้าโน้ต", 400);
  if (message.kind !== "text") throw new ChatError("ลบข้อความระบบไม่ได้", 400);
  if (message.authorId !== actor.userId && !access.canManage) throw new ChatError("ลบได้เฉพาะข้อความที่ตัวเองส่ง", 403);

  await prisma.$transaction([
    prisma.$executeRaw`SELECT set_config('smartboss.actor', ${actor.userId}, true)`,
    prisma.chatMessage.update({ where: { id: messageId }, data: { deletedAt: new Date() } }),
    prisma.chatReaction.deleteMany({ where: { orgId: actor.orgId, messageId } }),
    prisma.chatChannel.updateMany({ where: { orgId: actor.orgId, id: channelId, announcementId: messageId }, data: { announcementId: null } }),
  ]);
  await broadcastToChannel(actor.orgId, channelId, { type: "chat.message.deleted", channelId, messageId });
}

const MAX_EDIT_HISTORY = 20;

/**
 * แก้ไขข้อความ (ผู้ใช้ 6/12/2569 "แก้ข้อความที่พิมพ์ผิดไม่ได้ มีแต่ยกเลิก ... บอกว่าแก้ตอนไหน แบบไหน")
 * เฉพาะข้อความของตัวเอง (แอดมินห้องลบของคนอื่นได้ แต่แก้คำพูดของคนอื่นไม่ได้) — ข้อความธรรมดา/มีรูปหรือไฟล์ก็แก้คำอธิบายได้
 * เก็บข้อความเดิมทุกครั้งไว้ใน edit_history (ไม่เกิน 20 ครั้ง) + เวลาที่แก้ · ไม่แจ้งเตือน/ไม่นับยังไม่อ่านซ้ำ · ส่งข้อความใหม่ไปทุกเครื่องทางท่อสด
 */
export async function editMessage(actor: ChatActor, channelId: string, messageId: string, input: { body?: unknown }): Promise<ChatMessageDTO> {
  const access = await getChannelAccess(actor, channelId);
  if (access.type === "group" && (await isChannelClosed(actor.orgId, channelId))) {
    throw new ChatError("ห้องนี้ปิดแล้ว — แก้ไขข้อความไม่ได้", 403);
  }
  const message = await prisma.chatMessage.findFirst({ where: { id: messageId, orgId: actor.orgId, channelId } });
  if (!message || message.deletedAt) throw new ChatError("ไม่พบข้อความนี้", 404);
  if (message.kind !== "text") throw new ChatError("แก้ไขได้เฉพาะข้อความธรรมดา", 400);
  if (message.authorId !== actor.userId) throw new ChatError("แก้ไขได้เฉพาะข้อความที่ตัวเองส่ง", 403);

  const limited = await rateLimit(`chat:edit:${actor.userId}`, SEND_LIMIT.count, SEND_LIMIT.windowSeconds);
  if (!limited.allowed) throw new ChatError("แก้ไขเร็วเกินไป รอสักครู่แล้วลองใหม่", 429);

  const body = tidyThaiMarks(typeof input.body === "string" ? input.body.trim().slice(0, MAX_BODY_LENGTH) : "") || null;
  const hasFiles = Array.isArray(message.attachments) && message.attachments.length > 0;
  if (!body && !hasFiles) throw new ChatError("ข้อความว่างไม่ได้ — ถ้าไม่ต้องการแล้วให้กดยกเลิกข้อความ", 400);
  if ((body ?? "") === (message.body ?? "")) throw new ChatError("ข้อความยังไม่เปลี่ยน", 400);

  const now = new Date();
  const history = [...readEdits(message.editHistory), { at: now.toISOString(), body: message.body ?? "" }].slice(-MAX_EDIT_HISTORY);
  // คนที่ถูกแท็กแล้วแต่ข้อความใหม่ไม่มีชื่อนั้น — ปล่อยไว้ (ไม่แจ้งเตือนซ้ำ) แต่ไม่เพิ่มแท็กใหม่จากการแก้
  const row = await prisma.chatMessage.update({
    where: { id: messageId },
    data: { body, editedAt: now, editHistory: history },
  });
  const [dto] = await hydrateMessages(actor.orgId, [row]);
  await broadcastToChannel(actor.orgId, channelId, { type: "chat.message.updated", channelId, message: dto! });
  return dto!;
}

/** กดอีโมจิ — กดซ้ำอันเดิม = เอาออก */
export async function toggleReaction(actor: ChatActor, channelId: string, messageId: string, emoji: string): Promise<ChatReactionDTO[]> {
  await getChannelAccess(actor, channelId);
  // แถบด่วน (CHAT_REACTION_EMOJIS) + ตัวเลือกชุดเต็ม — รับอิโมจิตัวเดียวอะไรก็ได้ ไม่รับข้อความ
  if (!isSingleEmoji(emoji)) throw new ChatError("อีโมจินี้ใช้ไม่ได้", 400);
  const message = await prisma.chatMessage.findFirst({
    where: { id: messageId, orgId: actor.orgId, channelId, deletedAt: null, kind: { in: ["text", "note"] } },
    select: { id: true },
  });
  if (!message) throw new ChatError("ไม่พบข้อความนี้", 404);

  const key = { messageId_userId_emoji: { messageId, userId: actor.userId, emoji } };
  const existing = await prisma.chatReaction.findUnique({ where: key });
  if (existing) await prisma.chatReaction.delete({ where: key });
  else await prisma.chatReaction.create({ data: { messageId, userId: actor.userId, orgId: actor.orgId, emoji } }).catch(() => {});

  const reactions = await reactionsFor(actor.orgId, messageId);
  await broadcastToChannel(actor.orgId, channelId, { type: "chat.reaction", channelId, messageId, reactions });
  return reactions;
}

/**
 * อีโมจิที่คนนี้กด: กี่ครั้ง + ล่าสุดเมื่อไร — นับจากที่กดจริงในฐานข้อมูล ไม่ได้เก็บในเครื่อง
 * เลยตามไปทุกเครื่อง ออกจากระบบ/ปิด LINE แล้วเข้าใหม่ก็ไม่หาย
 */
export async function myReactionUsage(actor: ChatActor): Promise<Record<string, { n: number; last: string }>> {
  const rows = await prisma.chatReaction.groupBy({
    by: ["emoji"],
    where: { orgId: actor.orgId, userId: actor.userId },
    _count: { _all: true },
    _max: { createdAt: true },
  });
  return Object.fromEntries(rows.map((r) => [r.emoji, { n: r._count._all, last: r._max.createdAt?.toISOString() ?? "" }]));
}

/** ค้นหาข้อความในห้อง (ล่าสุดก่อน) */
export async function searchMessages(actor: ChatActor, channelId: string, q: string): Promise<ChatMessageDTO[]> {
  await getChannelAccess(actor, channelId);
  const term = q.trim().slice(0, 100);
  if (term.length < 1) return [];
  const rows = await prisma.chatMessage.findMany({
    where: { orgId: actor.orgId, channelId, deletedAt: null, kind: "text", body: { contains: term, mode: "insensitive" } },
    orderBy: { seq: "desc" },
    take: 40,
  });
  return hydrateMessages(actor.orgId, rows);
}

/** ข้อความรอบ ๆ ข้อความหนึ่ง (กดผลค้นหา/กดข้อความที่ถูกตอบ แล้วกระโดดไปดู) */
export async function messagesAround(actor: ChatActor, channelId: string, messageId: string): Promise<{ messages: ChatMessageDTO[]; hasMore: boolean }> {
  await getChannelAccess(actor, channelId);
  const target = await prisma.chatMessage.findFirst({ where: { id: messageId, orgId: actor.orgId, channelId }, select: { seq: true } });
  if (!target) throw new ChatError("ไม่พบข้อความนี้", 404);
  const base = { orgId: actor.orgId, channelId };
  const [older, newer] = await Promise.all([
    prisma.chatMessage.findMany({ where: { ...base, seq: { lte: target.seq } }, orderBy: { seq: "desc" }, take: 31 }),
    prisma.chatMessage.findMany({ where: { ...base, seq: { gt: target.seq } }, orderBy: { seq: "asc" }, take: 30 }),
  ]);
  const hasMore = older.length > 30;
  return { messages: await hydrateMessages(actor.orgId, [...older.slice(0, 30).reverse(), ...newer]), hasMore };
}

export type MediaKind = "media" | "file" | "link";

/** คลังรูป/ไฟล์/ลิงก์ของห้อง (ใหม่ → เก่า, แบ่งหน้าด้วย before=<seq>) */
export async function listChannelMedia(
  actor: ChatActor,
  channelId: string,
  kind: MediaKind,
  before?: string
): Promise<{ messages: ChatMessageDTO[]; hasMore: boolean }> {
  await getChannelAccess(actor, channelId);
  const take = 60;
  const seqFilter = before ? { seq: { lt: parseSeq(before, "before") } } : {};
  const base = { orgId: actor.orgId, channelId, deletedAt: null, ...seqFilter };
  const where =
    kind === "link"
      ? { ...base, body: { contains: "http", mode: "insensitive" as const } }
      : kind === "media"
        ? { ...base, OR: [{ attachments: { array_contains: [{ kind: "image" }] } }, { attachments: { array_contains: [{ kind: "video" }] } }] }
        : { ...base, OR: [{ attachments: { array_contains: [{ kind: "file" }] } }, { attachments: { array_contains: [{ kind: "audio" }] } }] };
  const rows = await prisma.chatMessage.findMany({ where, orderBy: { seq: "desc" }, take: take + 1 });
  return { messages: await hydrateMessages(actor.orgId, rows.slice(0, take)), hasMore: rows.length > take };
}

/** คนในห้องที่ไม่ใช่ผู้ส่ง — ใช้ตัดสินว่าจะแจ้งเตือนใคร (ห้อง org = ทุกคนในบริษัท) */
export async function otherMemberIds(orgId: string, channelId: string, excludeUserId: string): Promise<string[]> {
  if (channelId === orgChannelId(orgId)) {
    const rows = await prisma.user.findMany({
      // คนงานไม่อยู่ในห้องรวมทั้งบริษัท — ไม่แจ้งเตือนคนงาน
      where: { orgId, isActive: true, id: { not: excludeUserId }, ...NOT_WORKER },
      select: { id: true },
    });
    return rows.map((r) => r.id);
  }
  return (await channelMemberIds(orgId, channelId)).filter((id) => id !== excludeUserId);
}
