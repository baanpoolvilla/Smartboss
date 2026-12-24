import "server-only";
import { appendEditHistory } from "@/lib/edit-history";
import { prisma, Prisma } from "@smartboss/database";
import { withActor } from "@/lib/audit-actor";

import { nextWorkOrderCode } from "@/lib/document-code";
import { rankWoTags } from "@/modules/maintenance/lib/wo-tags";
import {
  workOrderVisibilityWhere,
  type WorkOrderAccess,
} from "@/modules/maintenance/data/work-order-access";

export interface WorkOrderFilters {
  /** เฉพาะใบเหล่านี้ */
  ids?: string[];
  status?: string;
  statuses?: string[];
  propertyId?: string;
  assignedTo?: string;
  priority?: string;
  createdToday?: boolean;
  /**
   * จำกัดให้เห็นเฉพาะงานที่คนคนนี้เกี่ยวข้องจริง — ได้รับมอบหมาย / สร้างเอง /
   * ถูก CC / เป็นผู้ดูแลบ้านของงานนั้น (ดู data/work-order-access.ts)
   * ไม่ส่งมา = ไม่กรอง ⇒ ทุกที่ที่แสดงใบงานให้คนดู **ต้องส่งค่านี้เสมอ**
   */
  access?: WorkOrderAccess;
}

function buildWhere(orgId: string, f: WorkOrderFilters): Prisma.WorkOrderWhereInput {
  const and: Prisma.WorkOrderWhereInput[] = [{ orgId }];

  if (f.ids) and.push({ id: { in: f.ids } });
  if (f.status) and.push({ status: f.status });
  if (f.statuses) and.push({ status: { in: f.statuses } });
  if (f.priority) and.push({ priority: f.priority });
  if (f.assignedTo) and.push({ OR: [{ assignedTo: f.assignedTo }, { groupMemberIds: { has: f.assignedTo } }] });

  if (f.propertyId) {
    and.push({
      OR: [
        { propertyId: f.propertyId },
        { additionalPropertyIds: { has: f.propertyId } },
      ],
    });
  }

  if (f.createdToday) {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const end = new Date(start);
    end.setDate(end.getDate() + 1);
    and.push({ createdAt: { gte: start, lt: end } });
  }

  const visibility = f.access ? workOrderVisibilityWhere(f.access) : null;
  if (visibility) and.push(visibility);
  // ไม่ได้ส่งสิทธิ์คนดูมา (หน้าค่าใช้จ่าย/ส่งออก ใช้เป็นตัวเลือก/ชื่อใบ) ⇒ ไม่เอาใบส่วนตัว (กันลืมของคนเปิด ไม่ใช่งานบริษัท)
  if (!f.access) and.push({ isPrivate: false });

  return { AND: and };
}

export function listWorkOrders(orgId: string, f: WorkOrderFilters = {}) {
  return prisma.workOrder.findMany({
    where: buildWhere(orgId, f),
    orderBy: { createdAt: "desc" },
  });
}

/** แถวเบาของบอร์ด — พอสำหรับนับจำนวนและกรองคน/บ้าน โดยไม่ต้องโหลดข้อมูลการ์ดทุกใบ */
export function listWorkOrderStubs(orgId: string, f: WorkOrderFilters = {}) {
  return prisma.workOrder.findMany({
    where: buildWhere(orgId, f),
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      // ค้นหาบนบอร์ด (ชื่อหัวข้อ / เลขใบ) ต้องรวมคอลัมน์เสร็จแล้วที่ส่งมาแค่แถวเบาด้วย
      code: true,
      title: true,
      tags: true,
      status: true,
      reviewState: true,
      requiresExpense: true,
      propertyId: true,
      additionalPropertyIds: true,
      assignedTo: true,
      groupMemberIds: true,
      createdBy: true,
      createdAt: true,
      completedAt: true,
      pmScheduleId: true,
      pmScheduleIds: true,
    },
  });
}

/** แท็กที่บริษัทเคยใช้ (แนะนำในฟอร์ม) — ไม่เอาจากใบส่วนตัว คนอื่นต้องไม่เห็น */
export async function listWorkOrderTags(orgId: string): Promise<string[]> {
  const rows = await prisma.workOrder.findMany({
    where: { orgId, isPrivate: false, tags: { isEmpty: false } },
    select: { tags: true },
    orderBy: { createdAt: "desc" },
    take: 500,
  });
  return rankWoTags(rows);
}

export function getWorkOrder(orgId: string, id: string) {
  return prisma.workOrder.findFirst({ where: { orgId, id } });
}

/** id → "WO-2569-0001 · หัวข้องาน" สำหรับแสดงใบงานต้นทางบนหน้า PR/PO */
export async function workOrderCodeMap(
  orgId: string,
  ids: (string | null | undefined)[]
): Promise<Record<string, { code: string; title: string }>> {
  const want = Array.from(new Set(ids.filter((x): x is string => !!x)));
  if (want.length === 0) return {};
  const rows = await prisma.workOrder.findMany({
    where: { orgId, id: { in: want } },
    select: { id: true, code: true, title: true },
  });
  return Object.fromEntries(
    rows.map((r) => [r.id, { code: r.code, title: r.title }])
  );
}

/** set ของ workOrderId ที่มีค่าใช้จ่ายแล้ว (ใช้แยกคอลัมน์ "ยังไม่บันทึกค่าใช้จ่าย") */
export async function workOrderIdsWithExpenses(
  orgId: string
): Promise<Set<string>> {
  const rows = await prisma.expense.findMany({
    where: { orgId, workOrderId: { not: null } },
    select: { workOrderId: true },
  });
  return new Set(rows.map((r) => r.workOrderId).filter((x): x is string => !!x));
}

/**
 * ใบงานที่ค่าใช้จ่าย PM ก้อนนี้ควรผูกด้วย — บันทึกค่าใช้จ่ายแบบ "PM" จากหน้าค่าใช้จ่าย (ไม่ได้กดจากหน้าใบงาน)
 * เดิมผูกแค่ PM ใบงานที่ระบบเปิดจาก PM นั้นเลยค้าง "ยังไม่บันทึกค่าใช้จ่าย" คนเห็นแล้วไปบันทึกซ้ำ
 * ("รอบหน้าให้กดบันทึกแล้วลิ้งเลยนะ ไม่ต้องมาทำแบบนี้")
 *
 * หาใบในบ้านเดียวกันที่มาจาก PM นี้ (pmScheduleId / pmScheduleIds) หรือใช้อุปกรณ์เดียวกัน ยังไม่ยกเลิก
 * ต้องกรอกค่าใช้จ่าย และยังไม่มีค่าใช้จ่ายผูกเลย — เอาใบที่ปิดแล้วล่าสุดก่อน ไม่มีค่อยเอาใบที่ยังเปิดล่าสุด
 * ไม่เจอ = null (บันทึกเป็นค่าใช้จ่าย PM อย่างเดียวเหมือนเดิม)
 */
export async function findWorkOrderForPmExpense(
  orgId: string,
  pm: { id: string; propertyId: string; assetId: string | null }
): Promise<{ id: string } | null> {
  const candidates = await prisma.workOrder.findMany({
    where: {
      orgId,
      status: { not: "cancelled" },
      requiresExpense: true,
      AND: [
        { OR: [{ propertyId: pm.propertyId }, { additionalPropertyIds: { has: pm.propertyId } }] },
        {
          OR: [
            { pmScheduleId: pm.id },
            { pmScheduleIds: { has: pm.id } },
            ...(pm.assetId ? [{ assetId: pm.assetId }] : []),
          ],
        },
      ],
    },
    select: { id: true, status: true },
    orderBy: [{ completedAt: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
    take: 20,
  });
  if (candidates.length === 0) return null;
  const withExpense = new Set(
    (
      await prisma.expense.findMany({
        where: { orgId, workOrderId: { in: candidates.map((c) => c.id) } },
        select: { workOrderId: true },
      })
    ).map((r) => r.workOrderId)
  );
  const open = candidates.filter((c) => !withExpense.has(c.id));
  return open.find((c) => c.status === "completed") ?? open[0] ?? null;
}

export interface WorkOrderInput {
  propertyId: string;
  assetId?: string | null;
  assignedTo?: string | null;
  createdBy?: string | null;
  title: string;
  description?: string | null;
  priority?: string;
  dueDate?: Date | null;
  ccUserIds?: string[];
  groupMemberIds?: string[];
  completionRule?: string | null;
  memberDueDates?: Record<string, string>;
  /** เช็กลิสต์ (ไม่บังคับ) — ว่าง = ไม่มี */
  checklist?: { id: string; text: string; done: boolean; ownerId: string | null }[];
  /** ผ่าน cleanWoTags แล้ว */
  tags?: string[];
  additionalPropertyIds?: string[];
  pmScheduleId?: string | null;
  pmScheduleIds?: string[];
  autoCreated?: boolean;
  /** false = งานนี้ไม่มีค่าใช้จ่าย (ไม่ถามตอนปิดงาน ไม่ถูกทวงในรายงาน) */
  requiresExpense?: boolean;
  photoUrls?: string[];
  afterPhotoUrls?: string[];
  sourceLabel?: string | null;
  sourceLink?: string | null;
  /** ใบส่วนตัว — เห็นแค่คนเปิดกับ CEO ไม่นับคะแนน (data/work-order-access.ts) */
  isPrivate?: boolean;
}

/** ส่งฟอร์มเดิมซ้ำภายในช่วงนี้ (คนเดิม หัวข้อเดิม บ้านเดิม) = กดเบิ้ล ไม่ใช่งานใหม่ */
const DUPLICATE_WINDOW_MS = 2 * 60 * 1000;

/**
 * จองเลขที่ใบงานกับสร้างใบงานใน transaction เดียวกัน
 *
 * ถ้าแยกกัน แล้วการสร้างล้มทีหลัง เลขจะถูกกินไปเปล่า ๆ เกิดช่องว่าง
 * (WO-0001 แล้วข้ามไป WO-0003) ซึ่งคนอ่านจะนึกว่าใบงานหาย
 *
 * ── กันใบงานเบิ้ล ── คืน `duplicate: true` พร้อมใบเดิมแทนการสร้างใหม่ เมื่อ
 *   1. กดบันทึกซ้ำ: คนเดิมเพิ่งสร้างหัวข้อเดิมให้บ้านเดิมภายใน 2 นาที (อัปโหลดรูปช้า
 *      บนมือถือ คนนึกว่าไม่ติดเลยกดอีก — ทุกครั้งที่กดคือส่งฟอร์มใหม่)
 *   2. PM รอบนี้มีใบงานที่คนเปิดเองค้างอยู่แล้ว (สองคนกดเปิดจากปฏิทิน/หน้าอุปกรณ์
 *      พร้อมกัน หรือหน้าที่เปิดค้างไว้ยังโชว์ปุ่มอยู่) — ใบอัตโนมัติไม่นับ ตัวเรียก
 *      จะยกเลิกให้เอง (closeAutoWorkOrdersOfPm "replaced")
 * ล็อกก่อนเช็ค ไม่งั้นสองคำขอที่มาพร้อมกันเห็น "ยังไม่มี" ทั้งคู่ · ล็อก PM ใช้คีย์
 * เดียวกับ cron (generateWorkOrdersForDuePms) ⇒ คนเปิดเองกับ cron ก็ไม่ชนกันด้วย
 */
export function createWorkOrder(orgId: string, data: WorkOrderInput) {
  return prisma.$transaction(async (tx) => {
    const pmIds = [...new Set([...(data.pmScheduleId ? [data.pmScheduleId] : []), ...(data.pmScheduleIds ?? [])])].sort();
    for (const pmId of pmIds) {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`pm-auto-wo:${pmId}`}))`;
    }
    if (pmIds.length > 0) {
      const openForPm = await tx.workOrder.findFirst({
        where: {
          orgId,
          autoCreated: false,
          status: { in: ["open", "in_progress"] },
          OR: [{ pmScheduleId: { in: pmIds } }, { pmScheduleIds: { hasSome: pmIds } }],
        },
      });
      if (openForPm) return { workOrder: openForPm, duplicate: true as const };
    }

    if (data.createdBy) {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`wo-create:${orgId}:${data.createdBy}`}))`;
      const recent = await tx.workOrder.findFirst({
        where: {
          orgId,
          createdBy: data.createdBy,
          title: data.title,
          propertyId: data.propertyId,
          status: { not: "cancelled" },
          createdAt: { gte: new Date(Date.now() - DUPLICATE_WINDOW_MS) },
        },
        orderBy: { createdAt: "desc" },
      });
      if (recent) return { workOrder: recent, duplicate: true as const };
    }

    const code = await nextWorkOrderCode(tx, orgId);
    const workOrder = await tx.workOrder.create({
      data: {
        orgId,
        code,
        propertyId: data.propertyId,
        assetId: data.assetId ?? null,
        assignedTo: data.assignedTo ?? null,
        createdBy: data.createdBy ?? null,
        title: data.title,
        description: data.description ?? null,
        sourceLabel: data.sourceLabel ?? null,
        sourceLink: data.sourceLink ?? null,
        isPrivate: data.isPrivate ?? false,
        priority: data.priority ?? "medium",
        dueDate: data.dueDate ?? null,
        ccUserIds: data.ccUserIds ?? [],
        groupMemberIds: data.groupMemberIds ?? [],
        completionRule: data.completionRule ?? null,
        ...(data.memberDueDates && Object.keys(data.memberDueDates).length > 0 ? { memberDueDates: data.memberDueDates } : {}),
        ...(data.checklist && data.checklist.length > 0 ? { checklist: data.checklist } : {}),
        tags: data.tags ?? [],
        additionalPropertyIds: data.additionalPropertyIds ?? [],
        pmScheduleId: data.pmScheduleId ?? null,
        pmScheduleIds: data.pmScheduleIds ?? [],
        autoCreated: data.autoCreated ?? false,
        requiresExpense: data.requiresExpense ?? true,
        photoUrls: data.photoUrls ?? [],
      },
    });
    return { workOrder, duplicate: false as const };
  });
}

export async function updateWorkOrder(
  orgId: string,
  id: string,
  data: Partial<WorkOrderInput> & { completionNotes?: string | null; expenseDueDate?: Date | null; expenseDraft?: Prisma.InputJsonValue }
) {
  await prisma.workOrder.updateMany({ where: { orgId, id }, data });
}

/**
 * เปลี่ยนสถานะ — คืน true เฉพาะเมื่อสถานะเปลี่ยนจริง
 *
 * ตัวเรียกใช้ค่านี้ตัดสินว่าจะเดิน/ข้ามรอบ PM หรือไม่ ห้ามใช้สถานะที่อ่านไว้ก่อนหน้า:
 * กด "ยืนยันเสร็จ" สองทีติดกัน (หรือสองคนกดพร้อมกัน) ทั้งสองคำขออ่านได้ "กำลังทำ"
 * แล้วต่างคนต่างเดิน PM ⇒ รอบกระโดดข้ามไปหนึ่งช่วงเต็ม ๆ · เงื่อนไขอยู่ใน WHERE
 * Postgres จึงให้แค่คำขอเดียวที่เปลี่ยนได้
 */
export async function updateWorkOrderStatus(
  orgId: string,
  id: string,
  status: string
): Promise<boolean> {
  const data: Prisma.WorkOrderUpdateManyMutationInput = { status };
  if (status === "completed") data.completedAt = new Date();
  const res = await prisma.workOrder.updateMany({ where: { orgId, id, status: { not: status } }, data });
  return res.count > 0;
}

export async function deleteWorkOrder(orgId: string, id: string) {
  await withActor(prisma.workOrder.deleteMany({ where: { orgId, id } }));
}

// ─── Comments ─────────────────────────────────────────
export function listWorkOrderComments(orgId: string, workOrderId: string) {
  return prisma.workOrderComment.findMany({
    where: { orgId, workOrderId },
    orderBy: { createdAt: "asc" },
  });
}

/**
 * แก้ข้อความคอมเมนต์ — **เจ้าของคอมเมนต์เท่านั้น**
 *
 * ต่างจากการลบที่คนจัดการใบงานทำแทนได้ (ดูข้างล่าง) การแก้คือการเปลี่ยน
 * "คำพูดของคนอื่น" ให้กลายเป็นอย่างอื่นโดยไม่มีร่องรอย ซึ่งไม่ควรมีใครทำได้
 * นอกจากคนพูดเอง · เช็คสิทธิ์ในเงื่อนไข where ไม่ใช่มาเทียบทีหลัง (กติกา
 * เดียวกับ deletePoComment) — คืน true เมื่อแก้ได้จริง
 */
export async function updateWorkOrderComment(
  orgId: string,
  commentId: string,
  userId: string,
  content: string
): Promise<boolean> {
  const row = await prisma.workOrderComment.findFirst({
    where: { id: commentId, orgId, userId, kind: null },
    select: { content: true, editHistory: true },
  });
  if (!row || row.content === content) return false;
  // เก็บข้อความเดิมไว้ — ป้าย "แก้ไขแล้ว" บอกว่าแก้เมื่อไร เดิมเขียนว่าอะไร ("📷" = เดิมมีแต่รูป)
  const now = new Date();
  const res = await prisma.workOrderComment.updateMany({
    where: { id: commentId, orgId, userId, kind: null },
    data: {
      content,
      editedAt: now,
      editHistory: appendEditHistory(row.editHistory, row.content === "📷" ? null : row.content, now),
    },
  });
  return res.count > 0;
}

/**
 * ลบคอมเมนต์ใบงาน — คืน url รูปที่ต้องเก็บกวาดใน storage ต่อ
 *
 * เจ้าของลบของตัวเองได้ คนที่จัดการใบงานได้ลบของใครก็ได้ (คอมเมนต์ที่พิมพ์ผิด
 * หรือแนบรูปผิดใบ ปล่อยไว้แล้วคนอ่านสับสนกว่า) — กติกาเดียวกับคอมเมนต์ PO
 */
export async function deleteWorkOrderComment(
  orgId: string,
  commentId: string,
  userId: string,
  canManageAll: boolean
): Promise<string[]> {
  const row = await prisma.workOrderComment.findFirst({
    where: { id: commentId, orgId, ...(canManageAll ? {} : { userId }) },
    select: { id: true, imageUrl: true },
  });
  if (!row) return [];
  await withActor(prisma.workOrderComment.delete({ where: { id: row.id } }));
  return row.imageUrl ? [row.imageUrl] : [];
}

/** รูปทั้งหมดของความคิดเห็น — แถวเก่าเก็บรูปเดียวใน imageUrl, แถวใหม่เก็บใน imageUrls */
export function commentImages(c: { imageUrl: string | null; imageUrls: string[] }): string[] {
  return [...(c.imageUrl ? [c.imageUrl] : []), ...c.imageUrls];
}

/**
 * ลบความคิดเห็น/รูปในความคิดเห็นแบบมีบันทึก (แทน deleteWorkOrderComment ในหน้าใบงาน)
 * - `imageUrl` = ลบเฉพาะรูปนั้น (ความคิดเห็นที่เหลือแต่ 📷 และไม่มีรูปแล้ว = ลบทั้งแถว) · ไม่ใส่ = ลบทั้งความคิดเห็น
 * - เจ้าของลบของตัวเอง คนจัดการใบงานลบของใครก็ได้ (กติกาเดิม) · แถว log ลบไม่ได้
 * - เขียนแถว log (kind "log") ว่าใครลบอะไรของใคร และเก็บ url รูปที่ลบไว้ในแถวนั้น — ไฟล์ไม่ถูกลบจาก storage
 * คืนแถวที่ถูกแตะ (null = ไม่มีสิทธิ์/ไม่พบ)
 */
export async function removeWorkOrderCommentLogged(
  orgId: string,
  commentId: string,
  actorId: string,
  canManageAll: boolean,
  logText: (row: { userId: string | null; content: string; createdAt: Date }, removed: string[], whole: boolean) => Promise<string>,
  imageUrl?: string
): Promise<{ workOrderId: string } | null> {
  return prisma.$transaction(async (tx) => {
    const row = await tx.workOrderComment.findFirst({
      where: { id: commentId, orgId, kind: null, ...(canManageAll ? {} : { userId: actorId }) },
    });
    if (!row) return null;
    const images = commentImages(row);
    let removed: string[];
    let whole: boolean;
    if (imageUrl) {
      if (!images.includes(imageUrl)) return null;
      removed = [imageUrl];
      const rest = images.filter((u) => u !== imageUrl);
      whole = rest.length === 0 && row.content === "📷";
      if (whole) await tx.workOrderComment.delete({ where: { id: row.id } });
      else await tx.workOrderComment.update({ where: { id: row.id }, data: { imageUrl: null, imageUrls: rest } });
    } else {
      removed = images;
      whole = true;
      await tx.workOrderComment.delete({ where: { id: row.id } });
    }
    await tx.workOrderComment.create({
      data: {
        orgId,
        workOrderId: row.workOrderId,
        userId: actorId,
        content: await logText(row, removed, whole),
        imageUrls: removed,
        kind: "log",
      },
    });
    return { workOrderId: row.workOrderId };
  });
}

export function addWorkOrderComment(
  orgId: string,
  workOrderId: string,
  userId: string | null,
  content: string,
  imageUrl?: string | null,
  extra?: { imageUrls?: string[]; kind?: "log" }
) {
  return prisma.workOrderComment.create({
    data: {
      orgId,
      workOrderId,
      userId,
      content,
      imageUrl: imageUrl ?? null,
      imageUrls: extra?.imageUrls ?? [],
      kind: extra?.kind ?? null,
    },
  });
}

/**
 * เปลี่ยนบ้านของใบงาน (เลือกผิดตอนเปิดใบ) + ย้ายของที่ผูกใบงานนี้ไปบ้านใหม่ด้วยในก้าวเดียว:
 * ใบสั่งซื้อ (PR/PO) ของใบนี้, รายการคืนของของใบสั่งซื้อพวกนั้น, ประวัติผู้รับเหมาของใบนี้
 * — เฉพาะแถวที่ชี้บ้านที่ไม่อยู่ในรายการใหม่แล้ว ย้ายไปบ้านหลัก · ที่ไม่ได้ระบุบ้าน/ยังอยู่บ้านที่ยังเลือกอยู่ = คงเดิม
 * รูป ความคิดเห็น ลิงก์ช่างนอก ผูกกับใบงาน (ไม่ใช่บ้าน) จึงตามไปเอง · ค่าใช้จ่ายตัวเรียกห้ามไว้ก่อนแล้ว
 */
export async function moveWorkOrderProperties(
  orgId: string,
  id: string,
  propertyIds: string[],
  assetId: string | null
) {
  const [primary, ...additional] = propertyIds;
  const stale = { notIn: propertyIds };
  await prisma.$transaction(async (tx) => {
    await tx.workOrder.updateMany({
      where: { orgId, id },
      data: { propertyId: primary!, additionalPropertyIds: additional, assetId },
    });
    const pos = await tx.purchaseOrder.findMany({ where: { orgId, workOrderId: id }, select: { id: true } });
    await tx.purchaseOrder.updateMany({ where: { orgId, workOrderId: id, propertyId: stale }, data: { propertyId: primary! } });
    if (pos.length > 0) {
      await tx.equipmentReturn.updateMany({
        where: { orgId, purchaseOrderId: { in: pos.map((p) => p.id) }, propertyId: stale },
        data: { propertyId: primary! },
      });
    }
    await tx.contractorHistory.updateMany({ where: { orgId, workOrderId: id, propertyId: stale }, data: { propertyId: primary! } });
  });
}

/**
 * "คนเปิดใบ" ในแง่ใครอนุมัติ/แก้กำหนดส่ง — ใบที่คนเปิด = คนนั้น · ใบ PM ที่ระบบเปิดเอง = คนสร้างแผน PM
 * (ผู้ใช้ 3/11/2569 "คุณสุจิตาสร้างแผน PM เป็นคนเปิดไม่ใช่หรอ") เดิมใบอัตโนมัติไม่มีคนเปิด คำขอเลื่อนทุกใบไปกองที่ CEO
 * แผนเก่าที่ไม่มีคนสร้าง (ย้ายมาจากระบบเดิม) = null → CEO เหมือนเดิม
 */
export async function workOrderOwnerId(
  orgId: string,
  wo: { createdBy: string | null; autoCreated: boolean; pmScheduleId: string | null },
): Promise<string | null> {
  if (wo.createdBy) return wo.createdBy;
  if (!wo.autoCreated || !wo.pmScheduleId) return null;
  const pm = await prisma.pmSchedule.findFirst({ where: { orgId, id: wo.pmScheduleId }, select: { createdBy: true } });
  return pm?.createdBy ?? null;
}
