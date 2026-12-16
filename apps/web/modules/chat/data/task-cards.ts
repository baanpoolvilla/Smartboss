import "server-only";
import { Prisma } from "@prisma/client";
import { prisma } from "@smartboss/database";

import type { ChatTaskCard } from "../types";
import { broadcastToChannel, getChannelAccess, getOrCreateDm, postSystemMessage } from "./channels";
import { hydrateMessages } from "./serialize";
import { readStore } from "@/modules/report_task/lib/db/org-store";
import { meetingWhen } from "@/modules/report_task/lib/meeting-when";

/**
 * การ์ด "งานใหม่" ลงแชทส่วนตัว คนมอบหมาย ↔ ผู้รับผิดชอบ (ผู้ใช้ 30/10/2569)
 * "เปิดสร้างงานจากที่ไหนก็ได้ … ให้เจ้าตัวรู้ · กดการ์ดในแชทแล้วไปหน้า task ที่เป็นรายละเอียด"
 *
 * เรียกจาก org-store (announceNewNotifications) ตอนมีแจ้งเตือน "มอบหมายงาน" ใหม่ — ทุกทางที่สร้าง/มอบหมายงาน
 * (บอร์ด, แชท, โปรเจกต์, เพิ่มผู้รับผิดชอบทีหลัง) วิ่งผ่านแจ้งเตือนนี้ที่เดียว
 *
 *  - ไม่เด้งแจ้งเตือนซ้ำ (แจ้งเตือนมอบหมายงานเด้งไปแล้ว) — นับเป็นยังไม่อ่านในแชทอย่างเดียว
 *  - กันซ้ำด้วย clientId = task-<taskId> ต่อห้องต่อคนมอบหมาย (มอบหมายงานเดิมซ้ำไม่โพสต์ใหม่)
 *  - ไม่ throw — การ์ดพลาดต้องไม่ทำให้การบันทึกงานพลาด
 */
export async function postTaskCard(
  orgId: string,
  input: { assignerId: string; assigneeId: string; taskId: string; title: string; link: string }
): Promise<void> {
  if (input.assignerId === input.assigneeId) return;
  try {
    // แจ้งเตือนกับตัวงานบันทึกคนละจังหวะ — งานใหม่อาจยังไม่ลงตาราง รอแป๊บแล้วอ่านอีกรอบ (ไม่เจอก็โพสต์โดยไม่มีวันส่ง)
    const readTask = () =>
      prisma.reportTask
        .findUnique({ where: { orgId_id: { orgId, id: input.taskId } }, select: { title: true, dueDate: true, code: true, parentId: true, data: true } })
        .catch(() => null);
    // ไม่เจองานเลยหลังรอ ~10 วิ = บันทึกงานพลาด (เช่น P2028 2/11/2569) หรือถูกลบไปแล้ว — ไม่โพสต์การ์ดของงานที่ไม่มีอยู่จริง
    let task = await readTask();
    for (let i = 0; i < 8 && !task; i++) {
      await new Promise((r) => setTimeout(r, 1250));
      task = await readTask();
    }
    if (!task) return;
    // งานในโปรเจกต์ไม่ลงแชท (ผู้ใช้ 13/11/2569 "ไม่ขึ้นบนบอร์ดก็ไม่ต้องขึ้นในแชท งั้นงง") — แจ้งเตือนกระดิ่งยังมีตามปกติ
    if (isProjectTask(task)) return;
    const card: ChatTaskCard = {
      taskId: input.taskId,
      title: task.title || input.title,
      dueDate: task.dueDate || null,
      link: input.link,
      ...(task.code ? { code: task.code } : {}),
      tags: taskTags(task),
      ...(await projectOf(orgId, task)),
    };
    await insertCard(orgId, {
      assignerId: input.assignerId,
      assigneeId: input.assigneeId,
      clientId: `task-${input.taskId}`,
      body: `มอบหมายงาน "${card.title}"`,
      card,
    });
  } catch (err) {
    // มอบหมายงานเดิมให้คนเดิมซ้ำ = การ์ดเดิมยังอยู่ในห้อง ไม่ต้องโพสต์ใหม่
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") return;
    console.error("[chat] task card failed", err);
  }
}

/**
 * การ์ดงานลงห้องแชทกลุ่มที่เปิดงานมา (ผู้ใช้ 8/11/2569 ตามที่ Os-Thanonchai ขอ: "ให้แสดงในหน้าที่สนทนาอยู่ เหมือน Microsoft")
 * ตอบกลับข้อความต้นทาง (replyToId) ให้เห็นว่างานนี้มาจากข้อความไหน · แชท 1:1 ไม่ต้อง (การ์ดลงแชทส่วนตัวอยู่แล้ว)
 * คนส่งต้องเป็นสมาชิกห้อง · กันซ้ำด้วย clientId = room-task-<taskId> · ไม่ throw ออกไปเป็น 500 ถ้าการ์ดซ้ำ
 */
export async function postTaskCardToRoom(
  orgId: string,
  input: { channelId: string; authorId: string; taskId: string; title: string; replyToId?: string | null; assigned?: boolean }
): Promise<{ posted: boolean }> {
  const access = await getChannelAccess({ orgId, userId: input.authorId, isChatAdmin: false }, input.channelId);
  if (access.type === "dm") return { posted: false };
  // งานใหม่บันทึกจากฝั่งเบราว์เซอร์ อาจยังไม่ลงตาราง — รอแป๊บแล้วอ่านอีกรอบ (แบบ postTaskCard)
  const readTask = () =>
    prisma.reportTask
      .findUnique({ where: { orgId_id: { orgId, id: input.taskId } }, select: { title: true, dueDate: true, code: true, parentId: true, data: true, assigneeIds: true } })
      .catch(() => null);
  let task = await readTask();
  if (!task) {
    await new Promise((r) => setTimeout(r, 2500));
    task = await readTask();
  }
  const card: ChatTaskCard = {
    taskId: input.taskId,
    title: task?.title ?? input.title.slice(0, 200),
    dueDate: task?.dueDate || null,
    link: `/report-task/tasks?task=${encodeURIComponent(input.taskId)}`,
    ...(task?.code ? { code: task.code } : {}),
    tags: taskTags(task),
    ...(await projectOf(orgId, task)),
    ...(await assigneeNames(orgId, task?.assigneeIds ?? [])),
  };
  const replyTo = input.replyToId
    ? await prisma.chatMessage.findFirst({ where: { orgId, channelId: input.channelId, id: input.replyToId }, select: { id: true } })
    : null;
  try {
    const row = await prisma.$transaction(async (tx) => {
      const created = await tx.chatMessage.create({
        data: {
          orgId,
          channelId: input.channelId,
          authorId: input.authorId,
          kind: "task",
          // "มอบหมายงาน" = หัวการ์ด "งานใหม่" (ห้องโปรเจกต์ — ผู้ใช้ 13/11/2569) · เปิดจากข้อความในห้อง = "เปิดงาน" เหมือนเดิม
          body: input.assigned ? `มอบหมายงาน "${card.title}"` : `เปิดงาน "${card.title}"`,
          meta: card as unknown as Prisma.InputJsonValue,
          clientId: `room-task-${input.taskId}`,
          ...(replyTo ? { replyToId: replyTo.id } : {}),
        },
      });
      await tx.chatReadState.upsert({
        where: { channelId_userId: { channelId: input.channelId, userId: input.authorId } },
        update: { lastReadSeq: created.seq, lastReadAt: created.createdAt },
        create: { channelId: input.channelId, userId: input.authorId, orgId, lastReadSeq: created.seq, lastReadAt: created.createdAt },
      });
      return created;
    });
    const [[message], author] = await Promise.all([
      hydrateMessages(orgId, [row]),
      prisma.user.findUnique({ where: { id: input.authorId }, select: { name: true } }),
    ]);
    await broadcastToChannel(orgId, input.channelId, { type: "chat.message", channelId: input.channelId, message: message!, authorName: author?.name, channelType: access.type });
    return { posted: true };
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") return { posted: false };
    throw err;
  }
}

/**
 * การ์ด "ใบแจ้งซ่อมใหม่" ลงแชทส่วนตัว คนสร้างใบงาน ↔ ผู้รับผิดชอบ (ผู้ใช้ 2/11/2569 "อยากให้ทำแบบของ task")
 * เรียกตอนคนสร้างใบงานและมอบหมายให้คนอื่น · ใบรอบ PM (แบบนับรอบ) ส่งในนามคนสร้างแผน PM — ใบ PM อัตโนมัติแบบเดิมไม่มีการ์ด
 * ไม่ throw — การ์ดพลาดต้องไม่ทำให้การสร้างใบงานพลาด
 */
export async function postWorkOrderCard(
  orgId: string,
  input: { assignerId: string; assigneeId: string; workOrderId: string; title: string; dueDate: Date | null }
): Promise<void> {
  if (input.assignerId === input.assigneeId) return;
  try {
    const wo = await prisma.workOrder
      .findFirst({
        where: { orgId, id: input.workOrderId },
        select: { code: true, pmScheduleId: true, pmScheduleIds: true, autoCreated: true, createdBy: true },
      })
      .catch(() => null);
    await insertCard(orgId, {
      assignerId: input.assignerId,
      assigneeId: input.assigneeId,
      clientId: `wo-${input.workOrderId}`,
      body: `มอบหมายใบแจ้งซ่อม "${input.title}"`,
      card: {
        taskId: input.workOrderId,
        title: input.title,
        dueDate: input.dueDate?.toISOString() ?? null,
        link: `/maintenance/work-orders/${input.workOrderId}`,
        target: "work_order",
        ...(wo?.code ? { code: wo.code } : {}),
        tags: workOrderTags(wo),
      },
    });
  } catch (err) {
    // สร้างซ้ำ = การ์ดเดิม (clientId ซ้ำ) ไม่ถือว่าพลาด
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") return;
    console.error("[chat] work order card failed", err);
  }
}

/**
 * การ์ด "นัดประชุม" ลงแชทส่วนตัว คนเชิญ ↔ คนถูกเชิญ (SB-Comment 13-15/12 "แจ้งเตือนไปยังแชตด้วยทั้งผู้เชิญและผู้ถูกเชิญ")
 * เรียกจาก org-store ตอนมีแจ้งเตือน "แท็กคุณในประชุม" ใหม่ — ครอบทั้งสร้างใหม่และเพิ่มคนทีหลัง
 * กันซ้ำด้วย clientId = meet-<meetingId> ต่อห้องต่อคนเชิญ · ไม่ throw
 */
export async function postMeetingCard(orgId: string, input: { inviterId: string; inviteeId: string; meetingId: string }): Promise<void> {
  if (input.inviterId === input.inviteeId) return;
  type M = { id?: string; title?: string; start?: string; end?: string; location?: string };
  try {
    const find = async () => {
      const { data } = await readStore<M[]>(orgId, "meetings");
      return Array.isArray(data) ? data.find((m) => m?.id === input.meetingId) : undefined;
    };
    // แจ้งเตือนกับตัวประชุมบันทึกคนละจังหวะ — รอไม่เกิน ~10 วิ ไม่เจอ = ไม่โพสต์การ์ดของประชุมที่ไม่มีอยู่จริง
    let meeting = await find();
    for (let i = 0; i < 8 && !meeting; i++) {
      await new Promise((r) => setTimeout(r, 1250));
      meeting = await find();
    }
    if (!meeting || typeof meeting.start !== "string") return;
    const title = meeting.title || "ประชุม";
    await insertCard(orgId, {
      assignerId: input.inviterId,
      assigneeId: input.inviteeId,
      clientId: `meet-${input.meetingId}`,
      body: `นัดประชุม "${title}" · ${meetingWhen(meeting.start)}`,
      card: {
        taskId: input.meetingId,
        title,
        dueDate: null,
        link: `/report-task/calendar?meeting=${encodeURIComponent(input.meetingId)}`,
        target: "meeting",
        meeting: { start: meeting.start, end: meeting.end ?? "", location: meeting.location ?? "" },
      },
    });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") return;
    console.error("[chat] meeting card failed", err);
  }
}

/** ลบ/ยกเลิกประชุมแล้ว การ์ดในแชทหายไปด้วย (แบบ removeTaskCards) */
export async function removeMeetingCards(orgId: string, meetingIds: string[]): Promise<void> {
  if (meetingIds.length === 0) return;
  try {
    const rows = await prisma.chatMessage.findMany({
      where: { orgId, kind: "task", deletedAt: null, clientId: { in: meetingIds.map((id) => `meet-${id}`) } },
      select: { id: true, channelId: true },
    });
    if (rows.length === 0) return;
    await prisma.chatMessage.updateMany({ where: { orgId, id: { in: rows.map((r) => r.id) } }, data: { deletedAt: new Date() } });
    for (const r of rows) {
      await broadcastToChannel(orgId, r.channelId, { type: "chat.message.deleted", channelId: r.channelId, messageId: r.id }).catch(() => {});
    }
  } catch (err) {
    console.error("[chat] remove meeting cards failed", err);
  }
}

/**
 * แก้ไขประชุมแล้ว การ์ดในแชทต้องตามด้วย
 *  - คนที่ถูกนำออก: การ์ดของคนนั้นหายไป · เปลี่ยน clientId ด้วย ไม่งั้นเชิญกลับมาทีหลังจะติดกันซ้ำแล้วไม่มีการ์ดใหม่
 *  - หัวข้อ/เวลา/สถานที่เปลี่ยน: แก้การ์ดเดิมให้เป็นค่าใหม่
 * ไม่ throw — การ์ดพลาดต้องไม่ทำให้การบันทึกประชุมพลาด
 */
export async function syncMeetingCards(orgId: string, before: unknown[], after: unknown[]): Promise<void> {
  type M = { id?: string; title?: string; start?: string; end?: string; location?: string; attendeeIds?: string[] };
  try {
    const old = new Map((before as M[]).map((m) => [m?.id, m]));
    for (const m of after as M[]) {
      const prev = m?.id ? old.get(m.id) : undefined;
      if (!m?.id || !prev || typeof m.start !== "string") continue;
      const now = new Set(m.attendeeIds ?? []);
      const removed = new Set((prev.attendeeIds ?? []).filter((id) => !now.has(id)));
      const changed =
        m.title !== prev.title || m.start !== prev.start || (m.end ?? "") !== (prev.end ?? "") || (m.location ?? "") !== (prev.location ?? "");
      if (removed.size === 0 && !changed) continue;

      const rows = await prisma.chatMessage.findMany({
        where: { orgId, kind: "task", deletedAt: null, clientId: `meet-${m.id}` },
        select: { id: true, channelId: true, authorId: true, meta: true },
      });
      for (const r of rows) {
        const members = await prisma.chatChannelMember.findMany({ where: { orgId, channelId: r.channelId }, select: { userId: true } });
        const invitee = members.find((x) => x.userId !== r.authorId)?.userId;
        if (invitee && removed.has(invitee)) {
          await prisma.chatMessage.updateMany({
            where: { orgId, id: r.id },
            data: { deletedAt: new Date(), clientId: `meet-${m.id}:removed:${r.id}` },
          });
          await broadcastToChannel(orgId, r.channelId, { type: "chat.message.deleted", channelId: r.channelId, messageId: r.id }).catch(() => {});
        } else if (changed) {
          const title = m.title || "ประชุม";
          const meta = {
            ...(r.meta as unknown as ChatTaskCard),
            title,
            meeting: { start: m.start, end: m.end ?? "", location: m.location ?? "" },
          };
          await prisma.chatMessage.updateMany({
            where: { orgId, id: r.id },
            data: { body: `นัดประชุม "${title}" · ${meetingWhen(m.start)}`, meta: meta as unknown as Prisma.InputJsonValue },
          });
          const row = await prisma.chatMessage.findFirst({ where: { orgId, id: r.id } });
          if (row) {
            const [message] = await hydrateMessages(orgId, [row]);
            await broadcastToChannel(orgId, r.channelId, { type: "chat.message.updated", channelId: r.channelId, message: message! }).catch(() => {});
          }
        }
      }
    }
  } catch (err) {
    console.error("[chat] sync meeting cards failed", err);
  }
}

async function insertCard(
  orgId: string,
  input: { assignerId: string; assigneeId: string; clientId: string; body: string; card: ChatTaskCard }
): Promise<void> {
  const channelId = await getOrCreateDm(orgId, input.assignerId, input.assigneeId);
  const row = await prisma.$transaction(async (tx) => {
    const created = await tx.chatMessage.create({
      data: {
        orgId,
        channelId,
        authorId: input.assignerId,
        kind: "task",
        body: input.body,
        meta: input.card as unknown as Prisma.InputJsonValue,
        clientId: input.clientId,
      },
    });
    // คนมอบหมายเห็นแล้วในตัว (ไม่ขึ้นยังไม่อ่านฝั่งตัวเอง)
    await tx.chatReadState.upsert({
      where: { channelId_userId: { channelId, userId: input.assignerId } },
      update: { lastReadSeq: created.seq, lastReadAt: created.createdAt },
      create: { channelId, userId: input.assignerId, orgId, lastReadSeq: created.seq, lastReadAt: created.createdAt },
    });
    return created;
  });
  const [[message], author] = await Promise.all([
    hydrateMessages(orgId, [row]),
    prisma.user.findUnique({ where: { id: input.assignerId }, select: { name: true } }),
  ]);
  await broadcastToChannel(
    orgId,
    channelId,
    { type: "chat.message", channelId, message: message!, authorName: author?.name, channelType: "dm" },
    [input.assignerId, input.assigneeId]
  );
}

/**
 * ป้ายประเภทบนการ์ด — ชุดคำเดียวกับป้ายบนบอร์ดงาน (PM / อัตโนมัติ) ให้รู้ว่าเป็นใบอะไรโดยไม่ต้องกดเข้าไป
 * ใบรอบ PM ที่ CEO รวบหลายรอบ = autoCreated แต่มีคนเปิด (CEO) ⇒ "CEO รวบ" ไม่ใช่ "อัตโนมัติ"
 */
export function workOrderTags(
  wo: { pmScheduleId: string | null; pmScheduleIds: string[]; autoCreated: boolean; createdBy: string | null } | null,
): string[] {
  if (!wo) return [];
  const tags: string[] = [];
  if (wo.pmScheduleId || wo.pmScheduleIds.length > 0) tags.push("PM");
  if (wo.autoCreated) tags.push(wo.createdBy ? "CEO รวบ" : "อัตโนมัติ");
  return tags;
}

/** ป้ายของการ์ดงาน: Task เสมอ · งานในโปรเจกต์ / งานย่อย บอกเพิ่ม */
/**
 * งานในโปรเจกต์ → ชื่อโปรเจกต์ + ช่วงงาน ใส่ในการ์ด · ตอนสร้างโปรเจกต์ ตัวโปรเจกต์กับงานบันทึกคนละจังหวะ
 * อ่านไม่เจอรอบแรกรอแป๊บแล้วอ่านอีกรอบ · ไม่เจอ/พลาด = การ์ดไม่มีบรรทัดโปรเจกต์ (ป้าย "โปรเจกต์" ยังอยู่)
 */
async function projectOf(orgId: string, task: { data: unknown } | null): Promise<{ project?: ChatTaskCard["project"] }> {
  const data = task?.data && typeof task.data === "object" ? (task.data as Record<string, unknown>) : null;
  const link = data?.project && typeof data.project === "object" ? (data.project as Record<string, unknown>) : null;
  const projectId = typeof link?.projectId === "string" ? link.projectId : "";
  if (!projectId) return {};
  type P = { id?: string; name?: string; sections?: { id?: string; name?: string }[] };
  const find = async () => {
    const { data: list } = await readStore<P[]>(orgId, "projects").catch(() => ({ data: null }));
    return Array.isArray(list) ? list.find((x) => x?.id === projectId) : undefined;
  };
  try {
    let p = await find();
    if (!p) {
      await new Promise((r) => setTimeout(r, 2500));
      p = await find();
    }
    if (!p || typeof p.name !== "string") return {};
    const section = p.sections?.find((s) => s?.id === link?.sectionId)?.name;
    return { project: { id: projectId, name: p.name, ...(typeof section === "string" && section ? { section } : {}) } };
  } catch {
    return {};
  }
}

/** สวิตช์ย้อนกลับ: false = กลับไปใช้แถบข้อความเทาแบบเดิม */
const CARD_IN_PROJECT_ROOM = true;

const TH_MON = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];

/**
 * งานใหม่ในโปรเจกต์ → การ์ด "งานใหม่" ในห้องโปรเจกต์ ป้าย Task + โปรเจกต์ + ชื่อโปรเจกต์ (ผู้ใช้ 24/11/2569
 * "ให้ขึ้นเป็นการ์ด ไม่เอาแบบนี้ … บอกว่าจาก task หรือโปรเจก หรือแจ้งซ่อม") — แทนแถบข้อความเทาเดิม (13/11/2569)
 * แถบเทาเก่าที่ส่งไปแล้วยังอยู่ตามเดิม · เดิม: แถบข้อความระบบเล็ก ๆ ในห้องโปรเจกต์ ("การ์ดเยอะไป ให้เตือนเบา ๆ ให้รู้")
 * เช่น "กาย เพิ่มงาน "เช็คแอร์ทุกห้อง" ให้ ต้น · ส่ง 13 พ.ย." — ข้อความระบบไม่เด้ง/ไม่นับยังไม่อ่าน กระดิ่งแจ้งรายงานอยู่แล้ว
 * คนส่งต้องอยู่ในห้อง · เฉพาะงานที่ผูกกับโปรเจกต์ · ไม่ throw ออกไปถ้างานยังไม่ลงตาราง
 */
export async function postProjectTaskNotice(
  orgId: string,
  input: { channelId: string; authorId: string; taskId: string }
): Promise<{ posted: boolean }> {
  const access = await getChannelAccess({ orgId, userId: input.authorId, isChatAdmin: false }, input.channelId);
  if (access.type === "dm") return { posted: false };
  const readTask = () =>
    prisma.reportTask
      .findUnique({ where: { orgId_id: { orgId, id: input.taskId } }, select: { title: true, dueDate: true, data: true, assigneeIds: true, parentId: true } })
      .catch(() => null);
  // เครื่องเรียกทันทีที่กดสร้าง (ผู้ใช้ 13/11/2569 "ให้ขึ้นเลย") — งานอาจยังบันทึกไม่เสร็จ เช็คถี่ ๆ ไม่เกิน ~6 วิ
  let task = await readTask();
  for (let i = 0; i < 15 && !task; i++) {
    await new Promise((r) => setTimeout(r, 400));
    task = await readTask();
  }
  if (!task || !isProjectTask(task)) return { posted: false };
  // การ์ดชุดเดียวกับเปิดงานจากห้อง (หัว "งานใหม่" + ป้าย Task/โปรเจกต์ + ชื่อโปรเจกต์ + มอบให้ใคร) — กันซ้ำด้วย room-task-<id>
  if (CARD_IN_PROJECT_ROOM) {
    return postTaskCardToRoom(orgId, { channelId: input.channelId, authorId: input.authorId, taskId: input.taskId, title: task.title, assigned: true });
  }
  const [{ assignees }, actor] = await Promise.all([
    assigneeNames(orgId, task.assigneeIds ?? []),
    prisma.user.findUnique({ where: { id: input.authorId }, select: { name: true } }),
  ]);
  const d = /^(\d{4})-(\d{2})-(\d{2})/.exec(task.dueDate || "");
  const due = d ? ` · ส่ง ${Number(d[3])} ${TH_MON[Number(d[2]) - 1]}` : "";
  const who = assignees?.length ? ` ให้ ${assignees.join(", ")}` : "";
  await postSystemMessage(orgId, input.channelId, input.authorId, `${actor?.name ?? "มีคน"} ${isSubtask(task) ? "เพิ่มงานย่อย" : "เพิ่มงาน"} "${task.title.slice(0, 120)}"${who}${due}`);
  return { posted: true };
}

async function assigneeNames(orgId: string, ids: string[]): Promise<{ assignees?: string[] }> {
  if (!ids.length) return {};
  const rows = await prisma.user.findMany({ where: { orgId, id: { in: ids } }, select: { id: true, name: true } }).catch(() => []);
  const byId = new Map(rows.map((r) => [r.id, r.name]));
  const names = ids.map((id) => byId.get(id)).filter((n): n is string => !!n);
  return names.length ? { assignees: names } : {};
}

/** งานย่อย — ตัวลิงก์อยู่ใน data.parentId (คอลัมน์ parent_id ไม่ได้ถูกเขียนจาก task-repo) */
function isSubtask(task: { parentId?: string | null; data: unknown }): boolean {
  const data = task.data && typeof task.data === "object" ? (task.data as Record<string, unknown>) : null;
  return !!task.parentId || (typeof data?.parentId === "string" && !!data.parentId);
}

function isProjectTask(task: { data: unknown } | null): boolean {
  const data = task?.data && typeof task.data === "object" ? (task.data as Record<string, unknown>) : null;
  const link = data?.project && typeof data.project === "object" ? (data.project as Record<string, unknown>) : null;
  return typeof link?.projectId === "string" && !!link.projectId;
}

export function taskTags(task: { parentId: string | null; data: unknown } | null): string[] {
  const tags = ["Task"];
  const data = task?.data && typeof task.data === "object" ? (task.data as Record<string, unknown>) : null;
  const project = data?.project && typeof data.project === "object" ? (data.project as Record<string, unknown>) : null;
  if (project && typeof project.projectId === "string" && project.projectId) tags.push("โปรเจกต์");
  if (task && isSubtask(task)) tags.push("งานย่อย");
  return tags;
}

/**
 * ลบงานแล้ว การ์ดของงานนั้นในแชทหายไปด้วย (ผู้ใช้ 24/11/2569 "ต้องหายไปด้วยสิ") — การ์ดงานใหม่ใน DM (task-<id>),
 * การ์ดในห้องกลุ่ม (room-task-<id>), การ์ดรอตรวจ (rev-task-<id>-…) และการ์ดขอเลื่อนกำหนดส่งของงานนั้น (meta.taskId)
 * ใช้ยกเลิกแบบเดียวกับ unsend (deletedAt + broadcast chat.message.deleted) · การ์ดใบแจ้งซ่อม (target work_order) ไม่แตะ
 * ไม่ throw — การลบงานสำเร็จไปแล้ว
 */
export async function removeTaskCards(orgId: string, taskIds: string[]): Promise<void> {
  const ids = [...new Set(taskIds.filter(Boolean))];
  if (ids.length === 0) return;
  try {
    const rows = await prisma.chatMessage.findMany({
      where: {
        orgId,
        kind: "task",
        deletedAt: null,
        OR: [
          { clientId: { in: ids.flatMap((id) => [`task-${id}`, `room-task-${id}`]) } },
          ...ids.map((id) => ({ clientId: { startsWith: `rev-task-${id}-` } })),
          ...ids.map((id) => ({ meta: { path: ["taskId"], equals: id } })),
        ],
      },
      select: { id: true, channelId: true, meta: true },
    });
    const targets = rows.filter((r) => {
      const meta = r.meta && typeof r.meta === "object" ? (r.meta as Record<string, unknown>) : {};
      return meta.target !== "work_order";
    });
    if (targets.length === 0) return;
    await prisma.chatMessage.updateMany({ where: { orgId, id: { in: targets.map((r) => r.id) } }, data: { deletedAt: new Date() } });
    for (const r of targets) {
      await broadcastToChannel(orgId, r.channelId, { type: "chat.message.deleted", channelId: r.channelId, messageId: r.id }).catch(() => {});
    }
  } catch (err) {
    console.error("[chat] remove task cards failed", err);
  }
}
