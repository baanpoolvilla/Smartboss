import "server-only";
import { prisma } from "@smartboss/database";

import type { ChatAttachment, ChatAttachmentKind, ChatMessageDTO, ChatMessageEdit, ChatNotePreview, ChatReactionDTO, ChatReplyPreview, ChatAlbumCard, ChatTaskCard } from "../types";
import { EXPIRING_KINDS, mediaExpiresAt } from "../lib/retention";
import { isKeepChannelId } from "../types";
import { proposalViewer } from "@/modules/ads/data/proposal-view";
import type { ChatApprovalInfo, ChatReviewInfo } from "../types";
import { liveApprovalStatuses, liveReviewStatuses } from "./approval-status";
import { readStore } from "@/modules/report_task/lib/db/org-store";

/** ข้อผิดพลาดที่มีสถานะ HTTP — route แปลงเป็นคำตอบให้เอง (ดู lib/respond.ts) */
export class ChatError extends Error {
  constructor(
    message: string,
    public status: number
  ) {
    super(message);
  }
}

/** ผู้ที่กำลังทำรายการ — isChatAdmin = มีสิทธิ์ chat.manage (จัดการได้ทุกห้องในบริษัท) */
export interface ChatActor {
  orgId: string;
  userId: string;
  isChatAdmin: boolean;
  /** CEO / ผู้ดูแลระบบสูงสุด / ฝ่าย IT (ADMIN) — เปลี่ยนชื่อได้ทุกห้อง (ยกเว้นแชทส่วนตัว) */
  isTopAdmin?: boolean;
  /** สิทธิ์ chat.sticker.manage — แยกจาก isChatAdmin: คนที่ดูแลสติกเกอร์ (IT/การตลาด) ไม่จำเป็นต้องคุมทุกห้อง */
  canManageStickers?: boolean;
}

export interface MessageRow {
  id: string;
  seq: bigint;
  channelId: string;
  authorId: string;
  kind: string;
  body: string | null;
  attachments: unknown;
  replyToId: string | null;
  mentions: string[];
  clientId: string | null;
  deletedAt: Date | null;
  editedAt?: Date | null;
  editHistory?: unknown;
  createdAt: Date;
  /** การ์ดอัลบั้ม (kind "album") — { albumId, count, created, items } */
  meta?: unknown;
}

/** ข้อความย่อของโน้ต (บรรทัดแรก ๆ) — ใช้เป็นเนื้อการ์ดในห้อง, รายการห้อง, แจ้งเตือน */
export function noteExcerpt(body: string): string {
  return body.replace(/\s+/g, " ").trim().slice(0, 140);
}

export function notePreview(note: { id: string; body: string; attachments: unknown }): ChatNotePreview {
  const images = ((note.attachments as ChatAttachment[] | null) ?? []).filter((a) => a.kind === "image");
  return {
    id: note.id,
    excerpt: noteExcerpt(note.body),
    thumbUrl: images[0] ? (images[0].thumbUrl ?? images[0].url) : null,
    imageCount: images.length,
  };
}

export function firstAttachmentKind(attachments: unknown): ChatAttachmentKind | null {
  const list = (attachments as ChatAttachment[] | null) ?? [];
  return list[0]?.kind ?? null;
}

function groupReactions(rows: { messageId: string; userId: string; emoji: string }[]): Map<string, ChatReactionDTO[]> {
  const byMessage = new Map<string, Map<string, string[]>>();
  for (const r of rows) {
    const byEmoji = byMessage.get(r.messageId) ?? new Map<string, string[]>();
    const users = byEmoji.get(r.emoji) ?? [];
    users.push(r.userId);
    byEmoji.set(r.emoji, users);
    byMessage.set(r.messageId, byEmoji);
  }
  const out = new Map<string, ChatReactionDTO[]>();
  for (const [messageId, byEmoji] of byMessage) {
    out.set(
      messageId,
      Array.from(byEmoji, ([emoji, userIds]) => ({ emoji, userIds }))
    );
  }
  return out;
}

export async function reactionsFor(orgId: string, messageId: string): Promise<ChatReactionDTO[]> {
  const rows = await prisma.chatReaction.findMany({
    where: { orgId, messageId },
    orderBy: { createdAt: "asc" },
    select: { messageId: true, userId: true, emoji: true },
  });
  return groupReactions(rows).get(messageId) ?? [];
}

/**
 * แปลงแถวเป็น DTO พร้อม "ตอบกลับข้อความไหน" และอีโมจิ — query รวมครั้งเดียวต่อชุด
 * ไม่ยิงทีละข้อความ ข้อความที่ยกเลิกแล้วเหลือแค่ร่องรอย (ไม่ส่งเนื้อหาออกไป)
 */
/** การ์ดงาน (kind "task") — meta ที่ data/task-cards.ts เขียนไว้ · ข้อมูลไม่ครบ = null (การ์ดขึ้นเป็นข้อความธรรมดา) */
/** ชื่อ/กำหนดส่ง/ชื่อโปรเจกต์ล่าสุดของการ์ดงาน — อ่านรวมครั้งเดียวต่อชุดข้อความ · หาไม่เจอ (ลบแล้ว) = คงค่าเดิม */
async function refreshCardLabels(orgId: string, list: ChatTaskCard[]): Promise<void> {
  const taskIds = [...new Set(list.filter((c) => !c.target).map((c) => c.taskId))];

  const poIds = [...new Set(list.filter((c) => c.target === "purchase_order").map((c) => c.taskId))];
  const woIds = [...new Set(list.filter((c) => c.target === "work_order").map((c) => c.taskId))];
  const [tasks, wos, pos] = await Promise.all([
    taskIds.length
      ? prisma.reportTask.findMany({ where: { orgId, id: { in: taskIds } }, select: { id: true, title: true, dueDate: true, data: true } })
      : Promise.resolve([]),
    woIds.length
      ? prisma.workOrder.findMany({ where: { orgId, id: { in: woIds } }, select: { id: true, title: true, dueDate: true } })
      : Promise.resolve([]),
    poIds.length ? prisma.purchaseOrder.findMany({ where: { orgId, id: { in: poIds } }, select: { id: true, title: true } }) : Promise.resolve([]),
  ]);
  const poById = new Map(pos.map((p) => [p.id, p]));
  const taskById = new Map(tasks.map((t) => [t.id, t]));
  const woById = new Map(wos.map((w) => [w.id, w]));
  // ประชุมถูกแก้ชื่อ/เวลา/สถานที่ → การ์ดตามค่าล่าสุด
  type M = { id?: string; title?: string; start?: string; end?: string; location?: string };
  const meetings = list.some((c) => c.target === "meeting")
    ? await readStore<M[]>(orgId, "meetings").then((r) => (Array.isArray(r.data) ? r.data : [])).catch(() => [] as M[])
    : [];
  const needProjects = list.some((c) => c.project);
  type P = { id?: string; name?: string; sections?: { id?: string; name?: string }[] };
  const projects = needProjects
    ? await readStore<P[]>(orgId, "projects").then((r) => (Array.isArray(r.data) ? r.data : [])).catch(() => [] as P[])
    : [];
  for (const c of list) {
    if (c.target === "purchase_order") {
      const po = poById.get(c.taskId);
      if (po?.title) c.title = po.title;
      continue;
    }
    if (c.target === "meeting") {
      const m = meetings.find((x) => x?.id === c.taskId);
      if (m && typeof m.start === "string") {
        if (m.title) c.title = m.title;
        c.meeting = { start: m.start, end: m.end ?? "", location: m.location ?? "" };
      }
      continue;
    }
    if (c.target === "work_order") {
      const w = woById.get(c.taskId);
      if (!w) continue;
      if (w.title) c.title = w.title;
      c.dueDate = w.dueDate ? w.dueDate.toISOString() : c.dueDate;
      continue;
    }
    const t = taskById.get(c.taskId);
    if (!t) continue;
    if (t.title) c.title = t.title;
    if (t.dueDate) c.dueDate = t.dueDate;
    if (c.project) {
      const data = t.data && typeof t.data === "object" ? (t.data as Record<string, unknown>) : null;
      const link = data?.project && typeof data.project === "object" ? (data.project as Record<string, unknown>) : null;
      const p = projects.find((x) => x?.id === (typeof link?.projectId === "string" ? link.projectId : c.project!.id));
      if (p && typeof p.name === "string") {
        const section = p.sections?.find((s) => s?.id === link?.sectionId)?.name;
        c.project = { id: p.id ?? c.project.id, name: p.name.slice(0, 120), ...(typeof section === "string" && section ? { section: section.slice(0, 80) } : {}) };
      }
    }
  }
}

function taskCard(row: MessageRow): ChatTaskCard | null {
  const m = row.meta && typeof row.meta === "object" ? (row.meta as Partial<ChatTaskCard>) : null;
  if (!m || typeof m.taskId !== "string" || typeof m.title !== "string") return null;
  const link = typeof m.link === "string" && m.link.startsWith("/") ? m.link : `/report-task/tasks?task=${encodeURIComponent(m.taskId)}`;
  return {
    taskId: m.taskId,
    title: m.title,
    dueDate: typeof m.dueDate === "string" ? m.dueDate : null,
    link,
    ...(m.target === "work_order" || m.target === "purchase_order" || m.target === "meeting" ? { target: m.target } : {}),
    ...(m.target === "meeting" && m.meeting && typeof m.meeting === "object" && typeof m.meeting.start === "string"
      ? { meeting: { start: m.meeting.start, end: typeof m.meeting.end === "string" ? m.meeting.end : "", location: typeof m.meeting.location === "string" ? m.meeting.location.slice(0, 200) : "" } }
      : {}),
    ...(typeof m.code === "string" && m.code ? { code: m.code.slice(0, 40) } : {}),
    ...(Array.isArray(m.tags) ? { tags: m.tags.filter((t): t is string => typeof t === "string").slice(0, 4) } : {}),
    ...(m.project && typeof m.project === "object" && typeof m.project.id === "string" && typeof m.project.name === "string"
      ? {
          project: {
            id: m.project.id,
            name: m.project.name.slice(0, 120),
            ...(typeof m.project.section === "string" && m.project.section ? { section: m.project.section.slice(0, 80) } : {}),
          },
        }
      : {}),
    ...(Array.isArray(m.assignees) && m.assignees.length
      ? { assignees: m.assignees.filter((n): n is string => typeof n === "string").slice(0, 8).map((n) => n.slice(0, 60)) }
      : {}),
    ...(approvalOf(m.approval) ? { approval: approvalOf(m.approval)! } : {}),
    ...(reviewOf(m.review) ? { review: reviewOf(m.review)! } : {}),
  };
}

/** การ์ด "รอตรวจ" (data/approval-cards.ts) — meta.review · ข้อมูลไม่ครบ = การ์ดงานธรรมดา */
function reviewOf(v: unknown): ChatReviewInfo | null {
  if (!v || typeof v !== "object") return null;
  const r = v as Partial<ChatReviewInfo>;
  if (r.source !== "task" && r.source !== "work_order") return null;
  if (typeof r.submitterId !== "string" || typeof r.submittedAt !== "string") return null;
  return {
    source: r.source,
    submitterId: r.submitterId,
    ...(typeof r.submitterName === "string" ? { submitterName: r.submitterName.slice(0, 60) } : {}),
    submittedAt: r.submittedAt,
    // สถานะจริงเติมทีหลังใน hydrateMessages (อ่านสดจากงาน/ใบงาน)
    status: "pending",
  };
}

/** การ์ดคำขออนุมัติ (data/approval-cards.ts) — meta.approval · ข้อมูลไม่ครบ = ไม่ใช่การ์ดคำขอ (ขึ้นเป็นการ์ดงานธรรมดา) */
function approvalOf(v: unknown): ChatApprovalInfo | null {
  if (!v || typeof v !== "object") return null;
  const a = v as Partial<ChatApprovalInfo>;
  if (a.source !== "task" && a.source !== "work_order" && a.source !== "expense" && a.source !== "purchase_order") return null;
  if (typeof a.requestId !== "string" || typeof a.requesterId !== "string" || typeof a.newDate !== "string") return null;
  return {
    source: a.source,
    requestId: a.requestId,
    requesterId: a.requesterId,
    ...(typeof a.requesterName === "string" ? { requesterName: a.requesterName.slice(0, 60) } : {}),
    previousDate: typeof a.previousDate === "string" ? a.previousDate : null,
    newDate: a.newDate,
    reason: typeof a.reason === "string" ? a.reason.slice(0, 500) : "",
    ...(Array.isArray(a.forNames) ? { forNames: a.forNames.filter((n): n is string => typeof n === "string").slice(0, 20) } : {}),
    ...(typeof a.memberCount === "number" ? { memberCount: a.memberCount } : {}),
    // สถานะจริงเติมทีหลังใน hydrateMessages (อ่านสดจากคำขอ)
    status: "pending",
  };
}

/** ประวัติการแก้ไขที่เก็บเป็น JSON → รายการที่ใช้ได้ (ตัดค่าเพี้ยน) */
export function readEdits(raw: unknown): ChatMessageEdit[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((e): e is { at: string; body: string } => !!e && typeof e === "object" && typeof (e as { at?: unknown }).at === "string" && typeof (e as { body?: unknown }).body === "string")
    .map((e) => ({ at: e.at, body: e.body }));
}

export async function hydrateMessages(orgId: string, rows: MessageRow[]): Promise<ChatMessageDTO[]> {
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  const replyIds = Array.from(new Set(rows.map((r) => r.replyToId).filter((id): id is string => Boolean(id))));

  const noteMessageIds = rows.filter((r) => r.kind === "note").map((r) => r.id);
  const albumMeta = (r: MessageRow) => (r.kind === "album" && r.meta && typeof r.meta === "object" ? (r.meta as Partial<ChatAlbumCard>) : null);
  const albumIds = Array.from(new Set(rows.map((r) => albumMeta(r)?.albumId).filter((id): id is string => typeof id === "string")));
  const [reactionRows, replyRows, noteRows, albumRows] = await Promise.all([
    prisma.chatReaction.findMany({
      where: { orgId, messageId: { in: ids } },
      orderBy: { createdAt: "asc" },
      select: { messageId: true, userId: true, emoji: true },
    }),
    replyIds.length > 0
      ? prisma.chatMessage.findMany({
          where: { orgId, id: { in: replyIds } },
          select: { id: true, authorId: true, body: true, attachments: true, deletedAt: true },
        })
      : Promise.resolve([]),
    noteMessageIds.length > 0
      ? prisma.chatNote.findMany({
          where: { orgId, messageId: { in: noteMessageIds } },
          select: { id: true, body: true, attachments: true, messageId: true },
        })
      : Promise.resolve([]),
    // ชื่ออัลบั้มปัจจุบัน — ไม่เจอ = ถูกลบไปแล้ว (การ์ดขึ้น "อัลบั้มนี้ถูกลบแล้ว")
    albumIds.length > 0
      ? prisma.chatAlbum.findMany({ where: { orgId, id: { in: albumIds } }, select: { id: true, name: true } })
      : Promise.resolve([]),
  ]);
  const albumName = new Map(albumRows.map((a) => [a.id, a.name]));
  const albumCard = (row: MessageRow): ChatAlbumCard | null => {
    const m = albumMeta(row);
    const name = m?.albumId ? albumName.get(m.albumId) : undefined;
    if (!m?.albumId || name === undefined) return null;
    return {
      albumId: m.albumId,
      name,
      count: typeof m.count === "number" ? m.count : 0,
      created: m.created === true,
      items: Array.isArray(m.items) ? m.items.slice(0, 5) : [],
    };
  };
  const noteByMessage = new Map(noteRows.map((n) => [n.messageId!, notePreview(n)]));

  // การ์ดคำขอปรับ Google Ads — อ่านสถานะปัจจุบันจาก ads_change_proposals ทุกครั้ง (การ์ดคือหน้าต่างดูคำขอ)
  // การ์ดใบเดียวในกลุ่ม ทุกคนเห็นเหมือนกัน — ปุ่มขึ้นไหมคิดฝั่งหน้าจอจาก deciderIds (canDecideFor)
  const proposalIdOf = (r: MessageRow) =>
    r.kind === "ads_proposal" && r.meta && typeof r.meta === "object" && typeof (r.meta as { proposalId?: unknown }).proposalId === "string"
      ? (r.meta as { proposalId: string }).proposalId
      : null;
  const proposalIds = rows.map(proposalIdOf).filter((id): id is string => !!id);
  const proposals = proposalIds.length > 0 ? proposalViewer(orgId, proposalIds) : Promise.resolve(null);

  const reactions = groupReactions(reactionRows);

  // ไฟล์ที่บันทึกลงอัลบั้มแล้วไม่หมดอายุ — ไม่ต้องขึ้นป้ายเตือน
  const expiringUrls = rows.flatMap((r) =>
    ((r.attachments as ChatAttachment[] | null) ?? []).filter((a) => EXPIRING_KINDS.has(a.kind) && !a.expired).map((a) => a.url)
  );
  const keptRows =
    expiringUrls.length > 0
      ? prisma.chatAlbumItem.findMany({ where: { orgId, url: { in: expiringUrls } }, select: { url: true } }).then((items) => items.map((i) => i.url))
      : Promise.resolve<string[]>([]);
  // ห้อง Keep Memo ไม่หมดอายุ (media-retention.ts ข้าม) — ไม่ขึ้นป้ายเตือน
  const withExpiry = (row: MessageRow): ChatAttachment[] =>
    ((row.attachments as ChatAttachment[] | null) ?? []).map((a) =>
      EXPIRING_KINDS.has(a.kind) && !a.expired && !kept.has(a.url) && !isKeepChannelId(row.channelId)
        ? { ...a, expiresAt: mediaExpiresAt(row.createdAt).toISOString() }
        : a
    );
  const replies = new Map<string, ChatReplyPreview>(
    replyRows.map((r) => [
      r.id,
      {
        id: r.id,
        authorId: r.authorId,
        body: r.deletedAt ? null : (r.body?.slice(0, 200) ?? null),
        attachmentKind: r.deletedAt ? null : firstAttachmentKind(r.attachments),
        deleted: Boolean(r.deletedAt),
      },
    ])
  );

  // การ์ดคำขออนุมัติ: สถานะอ่านสดจากคำขอจริง (กดที่บอร์ด/หน้าใบงาน การ์ดก็เปลี่ยนตาม) — อ่านรวมครั้งเดียวต่อชุด
  const cards = new Map<string, ChatTaskCard>();
  for (const row of rows) {
    if (row.kind !== "task" || row.deletedAt) continue;
    const c = taskCard(row);
    if (c) cards.set(row.id, c);
  }
  // สามชุดนี้ไม่ขึ้นต่อกัน อ่านพร้อมกัน: ป้ายบนการ์ดแก้ title/dueDate/meeting/project · สถานะแก้ approval กับ review คนละช่อง
  const approvalCards = [...cards.values()].filter((c) => c.approval);
  const reviewCards = [...cards.values()].filter((c) => c.review);
  const [viewProposal, keptUrls] = await Promise.all([
    proposals,
    keptRows,
    // ชื่องาน/ใบงาน กำหนดส่ง และชื่อโปรเจกต์ อ่านสดจากของจริง — แก้ชื่อทีหลัง การ์ดเก่าทุกใบเปลี่ยนตาม (ผู้ใช้ 24/11/2569)
    cards.size ? refreshCardLabels(orgId, [...cards.values()]).catch(() => undefined) : undefined,
    approvalCards.length
      ? liveApprovalStatuses(orgId, approvalCards)
          .catch(() => new Map())
          .then((live) => {
            for (const c of approvalCards) {
              const s = live.get(`${c.approval!.source}:${c.approval!.requestId}`);
              if (s) c.approval = { ...c.approval!, ...s };
            }
          })
      : undefined,
    reviewCards.length
      ? liveReviewStatuses(orgId, reviewCards)
          .catch(() => new Map())
          .then((live) => {
            for (const c of reviewCards) {
              const s = live.get(`${c.review!.source}:${c.taskId}:${c.review!.submittedAt}`);
              if (s) c.review = { ...c.review!, ...s };
            }
          })
      : undefined,
  ]);
  const kept = new Set(keptUrls);

  return rows.map((row) => {
    const deleted = Boolean(row.deletedAt);
    return {
      id: row.id,
      seq: row.seq.toString(),
      channelId: row.channelId,
      authorId: row.authorId,
      kind: row.kind,
      ...(row.kind === "note" ? { note: deleted ? null : (noteByMessage.get(row.id) ?? null) } : {}),
      ...(row.kind === "album" ? { album: deleted ? null : albumCard(row) } : {}),
      ...(row.kind === "task" ? { task: deleted ? null : (cards.get(row.id) ?? null) } : {}),
      ...(row.kind === "ads_proposal"
        ? {
            adsProposal:
              deleted || !viewProposal
                ? null
                : viewProposal(proposalIdOf(row) ?? "", null),
          }
        : {}),
      body: deleted ? null : row.body,
      attachments: deleted ? [] : withExpiry(row),
      replyTo: deleted || !row.replyToId ? null : (replies.get(row.replyToId) ?? null),
      mentions: deleted ? [] : row.mentions,
      reactions: deleted ? [] : (reactions.get(row.id) ?? []),
      clientId: row.clientId,
      deleted,
      // ข้อความเดิมก่อนแก้เก็บไว้ในฐานข้อมูลเท่านั้น ไม่ส่งออกไปหน้าจอ (ผู้ใช้ 6/12: เหลือแค่ "แก้ไขแล้ว · เวลา")
      ...(row.editedAt && !deleted ? { editedAt: row.editedAt.toISOString() } : {}),
      createdAt: row.createdAt.toISOString(),
    };
  });
}
