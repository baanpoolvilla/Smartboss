import "server-only";
import { prisma, Prisma } from "@smartboss/database";
import { withActor } from "@/lib/audit-actor";
import {
  nextDueAfterCompletion,
  toDateOnly,
} from "@/modules/maintenance/lib/pm-schedule";
import { pmIsRoundMode } from "@/modules/maintenance/data/pm-rounds";

export interface PmInput {
  propertyId: string;
  assetId?: string | null;
  title: string;
  description?: string | null;
  frequency: string;
  nextDueDate: Date;
  anchorDate?: Date | null;
  roundsPerYear?: number | null;
  fixedDates?: string[];
  totalRounds?: number | null;
  assignedTo?: string | null;
  /** แผนแบบกลุ่ม: คนที่เหลือนอกจาก assignedTo · ว่าง = เดี่ยว */
  groupMemberIds?: string[];
  completionRule?: string | null;
  /** แม่แบบเช็กลิสต์ [{ text, ownerId }] — null = ไม่มี */
  checklist?: { text: string; ownerId: string | null }[] | null;
  ccUserIds?: string[];
  /** false = แผนนี้ไม่มีค่าใช้จ่าย — ใบงานที่สร้างตามรอบจะรับค่านี้ไปด้วย */
  requiresExpense?: boolean;
  createdBy?: string | null;
}

/**
 * สร้างแผน PM — ถ้ามีแผนที่ยังใช้งานอยู่ของบ้าน/อุปกรณ์เดียวกัน ชื่อเดียวกันแล้ว คืนแผนเดิม
 * ไม่สร้างซ้ำ (กดบันทึกสองทีบนมือถือที่เน็ตช้า หรือสร้างซ้ำโดยไม่รู้ว่ามีแล้ว ⇒ ได้สองแผน
 * แต่ละแผนเปิดใบงานอัตโนมัติของตัวเอง กลายเป็นใบงานหน้าตาเหมือนกันโผล่ซ้ำ ๆ)
 */
export async function createPmSchedule(orgId: string, data: PmInput) {
  // เช็คซ้ำแล้วค่อยสร้าง ต้องล็อกก่อน — ไม่งั้นกดบันทึกสองทีพร้อมกันผ่านการเช็คทั้งคู่
  // แล้วได้แผนซ้ำ ⇒ cron เปิดใบงานเบิ้ลให้ทุกรอบตลอดไป (แยกไม่ออกว่าแผนไหนตัวจริง)
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`pm-create:${orgId}:${data.propertyId}:${data.assetId ?? ""}:${data.title.trim().toLowerCase()}`}))`;
    const existing = await tx.pmSchedule.findFirst({
      where: {
        orgId,
        isActive: true,
        propertyId: data.propertyId,
        assetId: data.assetId ?? null,
        title: { equals: data.title.trim(), mode: "insensitive" },
      },
    });
    if (existing) return existing;
    return tx.pmSchedule.create({
      data: {
        orgId,
        propertyId: data.propertyId,
        assetId: data.assetId ?? null,
        title: data.title,
        description: data.description ?? null,
        frequency: data.frequency,
        nextDueDate: toDateOnly(data.nextDueDate),
        anchorDate: toDateOnly(data.anchorDate ?? data.nextDueDate),
        roundsPerYear: data.roundsPerYear ?? null,
        // เลือกวันเองตั้งแต่สร้าง (MM-DD ซ้ำทุกปี) — ไม่ส่ง = แผนตามความถี่เหมือนเดิม
        ...(data.fixedDates && data.fixedDates.length > 0 ? { fixedDates: data.fixedDates } : {}),
        totalRounds: data.totalRounds ?? null,
        assignedTo: data.assignedTo ?? null,
        groupMemberIds: data.groupMemberIds ?? [],
        completionRule: data.completionRule ?? null,
        ...(data.checklist && data.checklist.length > 0 ? { checklist: data.checklist } : {}),
        ccUserIds: data.ccUserIds ?? [],
        requiresExpense: data.requiresExpense ?? true,
        createdBy: data.createdBy ?? null,
      },
    });
  });
}

export async function updatePmSchedule(
  orgId: string,
  id: string,
  data: Partial<PmInput>
) {
  const { checklist, ...rest } = data;
  await prisma.pmSchedule.updateMany({
    where: { orgId, id },
    data: { ...rest, ...(checklist === undefined ? {} : { checklist: checklist && checklist.length > 0 ? checklist : Prisma.DbNull }) },
  });
}

/**
 * ปิดใบงานอัตโนมัติที่ระบบเปิดไว้ให้รอบของ PM นี้ แต่รอบนั้นจบไปทางอื่นแล้ว
 *
 * กด "ทำแล้ว" ที่หน้าแผน PM เดินรอบไปข้างหน้า แต่ไม่แตะใบงานที่ cron เปิดไว้ ⇒ ใบเก่า
 * ค้าง open ตลอด โผล่ในรายการใบงานซ้ำ ๆ และ cron เห็นว่า "มีใบค้างอยู่" เลยไม่เปิดใบ
 * ให้รอบถัดไปด้วย ลบแผน PM ก็ทิ้งใบอัตโนมัติไว้เป็นใบกำพร้าแบบเดียวกัน
 *
 * แตะเฉพาะใบที่ระบบสร้างเอง (autoCreated) ของ PM ตัวเดียว — ใบที่คนเปิดเอง/ใบรวม
 * หลาย PM มีคนถืออยู่ ให้คนปิดเอง · done = ปิดเป็นเสร็จ (ไม่ทวงค่าใช้จ่าย เพราะปิดรอบ
 * ที่หน้า PM ก็ไม่ทวงอยู่แล้ว) · ไม่งั้นยกเลิก
 */
export async function closeAutoWorkOrdersOfPm(
  orgId: string,
  pmIds: string | string[],
  outcome: "done" | "cancelled" | "replaced",
  exceptWorkOrderId?: string,
) {
  const ids = Array.isArray(pmIds) ? pmIds : [pmIds];
  if (ids.length === 0) return;
  await prisma.workOrder.updateMany({
    where: {
      orgId,
      pmScheduleId: { in: ids },
      autoCreated: true,
      status: { in: ["open", "in_progress"] },
      // ใบรอบ (PM แบบนับรอบ) แต่ละใบคือคนละรอบ — ปิด/แทนรอบหนึ่งไม่ปิดรอบอื่น · ลบแผนเท่านั้นที่ยกเลิกทุกใบ
      ...(outcome === "cancelled" ? {} : { pmRoundDate: null }),
      ...(exceptWorkOrderId ? { id: { not: exceptWorkOrderId } } : {}),
    },
    data:
      outcome === "done"
        ? {
            status: "completed",
            completedAt: new Date(),
            completionNotes: "ปิดอัตโนมัติ — รอบนี้ปิดไปแล้ว (ที่หน้าแผน PM หรือจากใบงานอื่น)",
            requiresExpense: false,
          }
        : outcome === "replaced"
          ? { status: "cancelled", completionNotes: "ยกเลิกอัตโนมัติ — มีใบงานที่เปิดเองทำรอบนี้แทน" }
          : { status: "cancelled", completionNotes: "ยกเลิกอัตโนมัติ — แผน PM ถูกลบ" },
  });
}

export async function deletePmSchedule(orgId: string, id: string) {
  await withActor(prisma.pmSchedule.deleteMany({ where: { orgId, id } }));
}

/**
 * PM เสร็จ 1 รอบ → เลื่อน/นับ/ปิด ตามโหมด (port จาก completePmScheduleById)
 */
export async function completePmSchedule(orgId: string, id: string) {
  const pm = await prisma.pmSchedule.findFirst({ where: { orgId, id } });
  if (!pm) return;
  const now = new Date();

  // PM แบบนับรอบ: รอบถัดไปตามแผน ไม่ขึ้นกับวันปิดงาน (cron เดินแผนเองตอนเปิดใบ) — จดแค่วันที่ทำล่าสุด
  if (await pmIsRoundMode(orgId, pm)) {
    await prisma.pmSchedule.update({ where: { id: pm.id }, data: { lastCompletedDate: toDateOnly(now) } });
    return;
  }

  // limitedCount: นับครั้ง → รอนัดวันถัดไป / ครบแล้วปิด
  if (pm.totalRounds != null) {
    const done = (pm.roundsDone ?? 0) + 1;
    const finished = done >= pm.totalRounds;
    await prisma.pmSchedule.update({
      where: { id: pm.id },
      data: {
        lastCompletedDate: toDateOnly(now),
        roundsDone: done,
        awaitingSchedule: !finished,
        isActive: !finished,
      },
    });
    return;
  }

  // continuous / yearlyRounds: เลื่อนวันกำหนดถัดไป
  // กติกาการนับ (ยึดวันที่ตั้งไว้ ปิดวันไหนรอบไม่ขยับ)
  // อยู่ใน nextDueAfterCompletion พร้อมเหตุผลของแต่ละข้อ
  const { nextDue, anchor } = nextDueAfterCompletion(pm, now);
  await prisma.pmSchedule.update({
    where: { id: pm.id },
    data: {
      lastCompletedDate: toDateOnly(now),
      nextDueDate: toDateOnly(nextDue),
      anchorDate: toDateOnly(anchor),
    },
  });
}

/**
 * ข้ามรอบ PM นี้ (ไม่นับว่าทำเสร็จ) — เรียกเมื่อใบงานที่ผูก PM ถูกยกเลิกหรือลบ
 *
 * เดิมมีแค่ "ปิดงาน" ที่เดิน PM ไปรอบถัดไป ยกเลิก/ลบใบงานไม่แตะ PM ⇒ PM ยังค้างที่วันเดิม
 * เช้าวันถัดมา cron (generateWorkOrdersForDuePms) เห็นว่าไม่มีใบงานเปิดอยู่ ก็สร้างใบงาน
 * อัตโนมัติใบเดิมขึ้นมาใหม่ ยกเลิกอีกก็มาอีกทุกวัน ("ดึงข้อมูลเก่ามาแสดงซ้ำ ๆ พวกใบงาน PM
 * อัตโนมัติ") — ข้ามรอบ = เลื่อนไปรอบถัดไปที่ยังไม่ถึง (ไม่บันทึก lastCompletedDate)
 *
 * แบบนับครั้ง (limitedCount): ไม่นับรอบ แต่กลับไป "รอนัดวัน" ให้คนตั้งวันใหม่เอง
 */
export async function skipPmSchedule(orgId: string, id: string) {
  const pm = await prisma.pmSchedule.findFirst({ where: { orgId, id } });
  if (!pm || !pm.isActive) return;
  // PM แบบนับรอบ: ยกเลิกใบรอบหนึ่งไม่กระทบแผน (รอบมีใบของตัวเอง cron ไม่เปิดซ้ำ)
  if (await pmIsRoundMode(orgId, pm)) return;

  if (pm.totalRounds != null) {
    await prisma.pmSchedule.update({ where: { id: pm.id }, data: { awaitingSchedule: true } });
    return;
  }

  // เดินไปทีละรอบจากวันกำหนดเดิม จนได้รอบที่ยังไม่ผ่าน (วันนี้หรืออนาคต)
  const today = toDateOnly(new Date());
  let cursor = { ...pm };
  let next = nextDueAfterCompletion(cursor, cursor.nextDueDate);
  for (let guard = 0; next.nextDue < today && guard < 400; guard++) {
    cursor = { ...cursor, nextDueDate: next.nextDue, anchorDate: next.anchor };
    next = nextDueAfterCompletion(cursor, cursor.nextDueDate);
  }
  await prisma.pmSchedule.update({
    where: { id: pm.id },
    data: { nextDueDate: toDateOnly(next.nextDue), anchorDate: toDateOnly(next.anchor) },
  });
}

export async function skipPmSchedulesByIds(orgId: string, ids: string[]) {
  for (const id of ids) await skipPmSchedule(orgId, id);
}

/** ปิดหลาย PM พร้อมกัน (ใบงานรวมหลาย PM — port จาก completePmSchedulesByIds) */
export async function completePmSchedulesByIds(orgId: string, ids: string[]) {
  for (const id of ids) await completePmSchedule(orgId, id);
}

/** PM แรกของอุปกรณ์ — ใช้เติม pmScheduleId ให้ฟอร์มค่าใช้จ่ายอัตโนมัติ */
export async function getPmScheduleIdForAsset(
  orgId: string,
  assetId: string
): Promise<string | null> {
  const pm = await prisma.pmSchedule.findFirst({
    where: { orgId, assetId, isActive: true },
    select: { id: true },
    orderBy: { nextDueDate: "asc" },
  });
  return pm?.id ?? null;
}

/** นัดวันครั้งถัดไปของ PM แบบจำกัดจำนวนครั้ง (ปลด awaiting) */
export async function schedulePmNextVisit(
  orgId: string,
  id: string,
  date: Date
) {
  await prisma.pmSchedule.updateMany({
    where: { orgId, id },
    data: { nextDueDate: toDateOnly(date), awaitingSchedule: false },
  });
}

export function listPmSchedules(
  orgId: string,
  filter: { propertyId?: string; assetId?: string } = {}
) {
  return prisma.pmSchedule.findMany({
    where: {
      orgId,
      isActive: true,
      ...(filter.propertyId ? { propertyId: filter.propertyId } : {}),
      ...(filter.assetId ? { assetId: filter.assetId } : {}),
    },
    orderBy: { nextDueDate: "asc" },
  });
}

/** PM schedules ของอุปกรณ์ (ใช้แสดงในหน้า asset detail) — M4 จะขยายส่วนจัดการเต็ม */
export function listPmForAsset(orgId: string, assetId: string) {
  return prisma.pmSchedule.findMany({
    where: { orgId, assetId, isActive: true },
    orderBy: { nextDueDate: "asc" },
  });
}

export function listPmForProperty(orgId: string, propertyId: string) {
  return prisma.pmSchedule.findMany({
    where: { orgId, propertyId, isActive: true },
    orderBy: { nextDueDate: "asc" },
  });
}

export function getPmSchedule(orgId: string, id: string) {
  return prisma.pmSchedule.findFirst({ where: { orgId, id } });
}

/** PM ที่ยังใช้งาน (สำหรับ dropdown ในฟอร์มค่าใช้จ่าย) */
/** ชื่อแผน PM ตาม id — รวมแผนที่ปิดใช้งานแล้ว (รายงานย้อนหลังต้องอ้างอิงแผนเก่าได้) */
export function listPmTitles(orgId: string, ids: string[]) {
  return prisma.pmSchedule.findMany({ where: { orgId, id: { in: ids } }, select: { id: true, title: true } });
}

export function listActivePmSchedules(orgId: string) {
  return prisma.pmSchedule.findMany({
    where: { orgId, isActive: true },
    orderBy: { nextDueDate: "asc" },
  });
}

/**
 * สร้างใบงานจาก PM (ปุ่มบนปฏิทิน PM) — แผนที่ส่งมาทุกแผนตั้ง "ไม่มีค่าใช้จ่าย" ไว้ ⇒ ฟอร์มเลือก "ไม่มีค่าใช้จ่าย" ให้ก่อน
 * (เดิมฟอร์มตั้ง "มีค่าใช้จ่าย" เสมอ ใบ PM วัดค่าน้ำเลยโดนถามค่าใช้จ่ายตอนปิดงาน — ผู้ใช้ 3/11/2569)
 * ไม่มีแผน / มีแผนใดแผนหนึ่งต้องกรอก = false (แบบเดิม)
 */
export async function pmPlansSkipExpense(orgId: string, ids: string[]): Promise<boolean> {
  if (ids.length === 0) return false;
  const rows = await prisma.pmSchedule.findMany({ where: { orgId, id: { in: ids } }, select: { requiresExpense: true } });
  return rows.length > 0 && rows.every((r) => !r.requiresExpense);
}
