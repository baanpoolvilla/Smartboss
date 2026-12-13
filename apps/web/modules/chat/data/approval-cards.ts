import "server-only";
import { Prisma } from "@prisma/client";
import { prisma } from "@smartboss/database";

import { APPROVE_CHANNEL_NAME, APPROVE_CHANNEL_PREFIX, type ChatApprovalInfo, type ChatReviewInfo, type ChatTaskCard } from "../types";
import { broadcastToChannel } from "./channels";
import { hydrateMessages } from "./serialize";
import { taskTags, workOrderTags } from "./task-cards";

/**
 * ห้อง "คำขออนุมัติ" ส่วนตัวของแต่ละคน (ผู้ใช้ 18/11/2569 "เป็นแชทระบบเหมือนพวกลงเวลา กดอนุมัติได้เลย")
 * spec: docs/superpowers/specs/2026-11-18-due-request-approval-chat-design.md
 *
 *  - ห้อง id คงที่ approve-<userId> (แบบห้องระบบลงเวลา clock-<userId>) — ขึ้นเมื่อมีคำขอแรก
 *  - การ์ด = ข้อความ kind "task" + meta.approval ⇒ นับยังไม่อ่าน ไม่เด้ง ไม่ส่งมือถือ (กระดิ่งเดิมยังแจ้งอยู่)
 *  - ผู้เขียน = คนขอ (เห็นรูป/ชื่อคนขอ) · ส่งถึงคนเดียวกับที่ได้กระดิ่งเรื่องนั้น (คนเรียกเป็นคนเลือก)
 *  - สถานะบนการ์ดอ่านสดจากคำขอจริงตอนโหลดข้อความ (liveApprovalStatuses) — กดที่บอร์ด/หน้าใบงานการ์ดก็เปลี่ยนตาม
 *  - ไม่ throw — การ์ดพลาดต้องไม่ทำให้การขอเลื่อนพลาด
 */

export function approveChannelId(userId: string): string {
  return `${APPROVE_CHANNEL_PREFIX}${userId}`;
}

async function ensureApprovalChannel(orgId: string, userId: string): Promise<string> {
  const id = approveChannelId(userId);
  // ไม่จำไว้ในหน่วยความจำ (ต่างจากห้องลงเวลา) — คำขอมีไม่บ่อย และห้องที่ถูกลบ/ซ่อนไปต้องกลับมาทุกครั้งที่มีคำขอใหม่
  // (เจอตอนทดสอบ 18/11/2569: จำว่าสร้างแล้วแต่ห้องหายไป → ใส่สมาชิกพัง การ์ดไม่ขึ้น)
  await prisma.chatChannel.upsert({
    where: { id },
    update: { archived: false },
    create: { id, orgId, type: "group", name: APPROVE_CHANNEL_NAME, createdById: userId },
  });
  // กดออกจากห้องไปแล้ว คำขอถัดไปก็กลับเข้าห้องเอง (แบบห้องระบบลงเวลา)
  await prisma.chatChannelMember.createMany({ data: [{ channelId: id, userId, orgId, role: "member" }], skipDuplicates: true });
  return id;
}

async function postCard(
  orgId: string,
  approverId: string,
  input: { authorId: string; body: string; card: ChatTaskCard; clientId?: string }
): Promise<void> {
  try {
    const channelId = await ensureApprovalChannel(orgId, approverId);
    const row = await prisma.chatMessage.create({
      data: {
        orgId,
        channelId,
        authorId: input.authorId,
        kind: "task",
        body: input.body,
        meta: input.card as unknown as Prisma.InputJsonValue,
        clientId: input.clientId ?? `appr-${input.card.approval!.source}-${input.card.approval!.requestId}`,
      },
    });
    const [[message], author] = await Promise.all([
      hydrateMessages(orgId, [row]),
      prisma.user.findUnique({ where: { id: input.authorId }, select: { name: true } }),
    ]);
    await broadcastToChannel(orgId, channelId, { type: "chat.message", channelId, message: message!, authorName: author?.name, channelType: "group" }, [approverId]);
  } catch (err) {
    // คำขอเดิมโพสต์ไปแล้ว (clientId ซ้ำ) — ปกติ
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") return;
    console.error("[chat] approval card failed", err);
  }
}

async function namesOf(orgId: string, ids: string[]): Promise<Map<string, string>> {
  if (!ids.length) return new Map();
  const rows = await prisma.user.findMany({ where: { orgId, id: { in: ids } }, select: { id: true, name: true } }).catch(() => []);
  return new Map(rows.map((r) => [r.id, r.name]));
}

const ymd = (d: Date | null) => (d ? new Date(d.getTime() + 7 * 3600e3).toISOString().slice(0, 10) : null);

/**
 * ขอเลื่อนงานบนบอร์ด — เรียกจากแจ้งเตือน task_due_request (org-store) ที่ส่งถึงคนอนุมัติ
 * คำขอบันทึกจากฝั่งเครื่อง อาจยังไม่ลงตาราง: อ่านซ้ำได้ ~6 วิ · ไม่เจอคำขอที่รออยู่ = ไม่โพสต์
 */
export async function postTaskDueRequestCard(orgId: string, input: { taskId: string; requesterId: string; approverId: string }): Promise<void> {
  if (input.requesterId === input.approverId) return;
  try {
    const read = () =>
      prisma.reportTask
        .findUnique({
          where: { orgId_id: { orgId, id: input.taskId } },
          select: { title: true, code: true, parentId: true, data: true, assigneeIds: true },
        })
        .catch(() => null);
    type Req = { id: string; requestedBy: string; requestedAt?: string; newDate: string; previousDate: string; reason: string; status: string; forUserIds?: string[] };
    const pendingOf = (data: unknown): Req | undefined => {
      const list = data && typeof data === "object" ? (data as { dueDateRequests?: unknown }).dueDateRequests : null;
      if (!Array.isArray(list)) return undefined;
      return (list as Req[])
        .filter((r) => r && r.status === "pending" && r.requestedBy === input.requesterId && typeof r.id === "string")
        .sort((a, b) => (b.requestedAt ?? "").localeCompare(a.requestedAt ?? ""))[0];
    };
    let task = await read();
    let req = pendingOf(task?.data);
    for (let i = 0; i < 15 && !req; i++) {
      await new Promise((r) => setTimeout(r, 400));
      task = await read();
      req = pendingOf(task?.data);
    }
    if (!task || !req) return;
    const forIds = (req.forUserIds ?? []).filter((id) => typeof id === "string");
    const names = await namesOf(orgId, [input.requesterId, ...forIds]);
    const isGroup = (task.data as { taskMode?: unknown } | null)?.taskMode === "group";
    const approval: ChatApprovalInfo = {
      source: "task",
      requestId: req.id,
      requesterId: input.requesterId,
      ...(names.get(input.requesterId) ? { requesterName: names.get(input.requesterId) } : {}),
      previousDate: req.previousDate || null,
      newDate: req.newDate,
      reason: String(req.reason ?? "").slice(0, 500),
      ...(isGroup && forIds.length > 1 ? { forNames: forIds.map((id) => names.get(id) ?? "?"), memberCount: task.assigneeIds.length } : {}),
      status: "pending",
    };
    await postCard(orgId, input.approverId, {
      authorId: input.requesterId,
      body: `ขอเลื่อนกำหนดส่งงาน "${task.title.slice(0, 120)}"`,
      card: {
        taskId: input.taskId,
        title: task.title.slice(0, 200),
        dueDate: req.previousDate || null,
        link: `/report-task/tasks?task=${encodeURIComponent(input.taskId)}`,
        ...(task.code ? { code: task.code } : {}),
        tags: taskTags(task),
        approval,
      },
    });
  } catch (err) {
    console.error("[chat] task approval card failed", err);
  }
}

/** ขอเลื่อนส่งใบแจ้งซ่อม / ขอเลื่อนบันทึกค่าใช้จ่าย — เรียกหลังสร้างคำขอ ส่งถึงคนเดียวกับที่ได้กระดิ่ง "รออนุมัติ" */
export async function postWorkOrderDueRequestCards(orgId: string, input: { requestId: string; approverIds: string[] }): Promise<void> {
  try {
    const r = await prisma.workOrderDueRequest.findFirst({ where: { orgId, id: input.requestId } });
    if (!r) return;
    const wo = await prisma.workOrder.findFirst({
      where: { orgId, id: r.workOrderId },
      select: { id: true, title: true, code: true, groupMemberIds: true, pmScheduleId: true, pmScheduleIds: true, autoCreated: true, createdBy: true },
    });
    if (!wo) return;
    const source: ChatApprovalInfo["source"] = r.kind === "expense" ? "expense" : "work_order";
    const names = await namesOf(orgId, [r.requestedBy, ...r.forUserIds]);
    const approval: ChatApprovalInfo = {
      source,
      requestId: r.id,
      requesterId: r.requestedBy,
      ...(names.get(r.requestedBy) ? { requesterName: names.get(r.requestedBy) } : {}),
      previousDate: ymd(r.previousDate),
      newDate: ymd(r.newDate)!,
      reason: r.reason.slice(0, 500),
      ...(r.forUserIds.length > 1 ? { forNames: r.forUserIds.map((id) => names.get(id) ?? "?"), memberCount: wo.groupMemberIds.length } : {}),
      status: "pending",
    };
    const card: ChatTaskCard = {
      taskId: wo.id,
      title: wo.title.slice(0, 200),
      dueDate: ymd(r.previousDate),
      link: `/maintenance/work-orders/${wo.id}`,
      target: "work_order",
      ...(wo.code ? { code: wo.code } : {}),
      tags: workOrderTags(wo),
      approval,
    };
    const body = source === "expense" ? `ขอเลื่อนบันทึกค่าใช้จ่าย "${wo.title.slice(0, 120)}"` : `ขอเลื่อนกำหนดส่งใบแจ้งซ่อม "${wo.title.slice(0, 120)}"`;
    for (const approverId of new Set(input.approverIds)) {
      if (approverId === r.requestedBy) continue;
      await postCard(orgId, approverId, { authorId: r.requestedBy, body, card });
    }
  } catch (err) {
    console.error("[chat] work order approval card failed", err);
  }
}

/** ขอเลื่อนกำหนดส่ง PR/PO (13/12/2569 "ทำให้เหมือนใบงาน") — เรียกหลังบันทึกคำขอ ส่งถึงคนเดียวกับที่ได้กระดิ่ง */
export async function postPoDueRequestCards(orgId: string, input: { poId: string; approverIds: string[] }): Promise<void> {
  try {
    const po = await prisma.purchaseOrder.findFirst({ where: { orgId, id: input.poId }, select: { id: true, code: true, title: true, dueRequest: true } });
    const r = po?.dueRequest && typeof po.dueRequest === "object" ? (po.dueRequest as { at?: unknown; by?: unknown; date?: unknown; from?: unknown; reason?: unknown }) : null;
    if (!po || !r || typeof r.at !== "string" || typeof r.by !== "string" || typeof r.date !== "string") return;
    const requesterId = r.by;
    const names = await namesOf(orgId, [requesterId]);
    const from = typeof r.from === "string" ? r.from : null;
    const approval: ChatApprovalInfo = {
      source: "purchase_order",
      requestId: `${po.id}:${r.at}`,
      requesterId,
      ...(names.get(requesterId) ? { requesterName: names.get(requesterId) } : {}),
      previousDate: from,
      newDate: r.date,
      reason: String(r.reason ?? "").slice(0, 500),
      status: "pending",
    };
    const card: ChatTaskCard = {
      taskId: po.id,
      title: po.title.slice(0, 200),
      dueDate: from,
      link: `/maintenance/purchase-orders/${po.id}`,
      target: "purchase_order",
      ...(po.code ? { code: po.code } : {}),
      approval,
    };
    for (const approverId of new Set(input.approverIds)) {
      if (approverId === requesterId) continue;
      await postCard(orgId, approverId, { authorId: requesterId, body: `ขอเลื่อนกำหนดส่ง PR/PO "${po.title.slice(0, 120)}"`, card });
    }
  } catch (err) {
    console.error("[chat] purchase order approval card failed", err);
  }
}

/**
 * งานบนบอร์ดส่งแล้ว รอตรวจ (ผู้ใช้ 19/11/2569) — เรียกจากแจ้งเตือน "ส่งงาน … แล้ว รอคุณตรวจ" (org-store)
 * ⇒ ส่งถึงคนเดียวกับที่ได้กระดิ่ง (notifyReviewReady ใน task-store เป็นคนเลือก)
 * งานบันทึกจากเครื่องคนละจังหวะกับแจ้งเตือน: อ่านซ้ำได้ ~6 วิ จนเห็นสถานะเสร็จ · ไม่เห็น = ไม่โพสต์
 * รอบส่ง = completedAt — ไม่ผ่านแล้วส่งใหม่ได้การ์ดใหม่ (clientId ต่างกัน) การ์ดเก่าปิดเอง
 */
export async function postTaskReviewCard(orgId: string, input: { taskId: string; submitterId: string; reviewerId: string }): Promise<void> {
  if (input.submitterId === input.reviewerId) return;
  try {
    const read = () =>
      prisma.reportTask
        .findUnique({
          where: { orgId_id: { orgId, id: input.taskId } },
          select: { title: true, code: true, parentId: true, data: true, status: true, completedAt: true, dueDate: true },
        })
        .catch(() => null);
    const ready = (t: Awaited<ReturnType<typeof read>>) =>
      !!t && t.status === "done" && !!t.completedAt && !(t.data as { reviewedBy?: unknown } | null)?.reviewedBy;
    let task = await read();
    for (let i = 0; i < 15 && !ready(task); i++) {
      await new Promise((r) => setTimeout(r, 400));
      task = await read();
    }
    if (!task || !ready(task)) return;
    const names = await namesOf(orgId, [input.submitterId]);
    const review: ChatReviewInfo = {
      source: "task",
      submitterId: input.submitterId,
      ...(names.get(input.submitterId) ? { submitterName: names.get(input.submitterId) } : {}),
      submittedAt: task.completedAt!,
      status: "pending",
    };
    await postCard(orgId, input.reviewerId, {
      authorId: input.submitterId,
      body: `ส่งงาน "${task.title.slice(0, 120)}" แล้ว รอตรวจ`,
      clientId: `rev-task-${input.taskId}-${task.completedAt}`,
      card: {
        taskId: input.taskId,
        title: task.title.slice(0, 200),
        dueDate: task.dueDate || null,
        link: `/report-task/tasks?task=${encodeURIComponent(input.taskId)}`,
        ...(task.code ? { code: task.code } : {}),
        tags: taskTags(task),
        review,
      },
    });
  } catch (err) {
    console.error("[chat] task review card failed", err);
  }
}

/** ใบแจ้งซ่อมส่งงานแล้ว รอคนเปิดใบตรวจ — เรียกจาก submitForReview ส่งถึงคนเดียวกับที่ได้แจ้งเตือน "รอคุณตรวจ" */
export async function postWorkOrderReviewCard(orgId: string, input: { workOrderId: string; submitterId: string; reviewerId: string }): Promise<void> {
  if (input.submitterId === input.reviewerId) return;
  try {
    const wo = await prisma.workOrder.findFirst({
      where: { orgId, id: input.workOrderId },
      select: {
        id: true,
        title: true,
        code: true,
        dueDate: true,
        reviewSubmittedAt: true,
        reviewState: true,
        pmScheduleId: true,
        pmScheduleIds: true,
        autoCreated: true,
        createdBy: true,
      },
    });
    if (!wo || wo.reviewState !== "pending" || !wo.reviewSubmittedAt) return;
    const submittedAt = wo.reviewSubmittedAt.toISOString();
    const names = await namesOf(orgId, [input.submitterId]);
    const review: ChatReviewInfo = {
      source: "work_order",
      submitterId: input.submitterId,
      ...(names.get(input.submitterId) ? { submitterName: names.get(input.submitterId) } : {}),
      submittedAt,
      status: "pending",
    };
    await postCard(orgId, input.reviewerId, {
      authorId: input.submitterId,
      body: `ส่งงานใบแจ้งซ่อม "${wo.title.slice(0, 120)}" แล้ว รอตรวจ`,
      clientId: `rev-wo-${wo.id}-${submittedAt}`,
      card: {
        taskId: wo.id,
        title: wo.title.slice(0, 200),
        dueDate: ymd(wo.dueDate),
        link: `/maintenance/work-orders/${wo.id}`,
        target: "work_order",
        ...(wo.code ? { code: wo.code } : {}),
        tags: workOrderTags(wo),
        review,
      },
    });
  } catch (err) {
    console.error("[chat] work order review card failed", err);
  }
}
