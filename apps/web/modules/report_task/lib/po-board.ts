import type { MaintenanceBoardItem } from "@/modules/report_task/lib/maintenance-board";

/**
 * ใบสั่งซื้อ (PR/PO) ที่ยังค้างอยู่ 3 ขั้น — รอ Boss อนุมัติ / PO ที่ได้รับ (รอเริ่มซื้อ) / กำลังดำเนินการ (กำลังซื้อของ)
 * ขึ้นบนบอร์ดงานเป็นการ์ดของคนที่ต้องตาม (ผู้ใช้ 4/12/2569 "ค้างกันเพียบต้องให้ตาม")
 * แสดงอย่างเดียว ไม่มีกำหนดส่ง ไม่หักคะแนน · เรียงใบที่ค้างนานสุดขึ้นก่อน (createdAt = วันที่เข้าขั้นปัจจุบัน)
 * (เดิมเอาออกจากบอร์ดเมื่อ 2569 เพราะ "ไม่หัก ไม่ต้องมาแสดง" — ตอนนี้กลับมาเพราะต้องการตามงานค้าง)
 */
export const PO_OPEN_STATUSES = ["pending", "approved", "ordered"] as const;
export type PoOpenStatus = (typeof PO_OPEN_STATUSES)[number];

export interface PoBoardRow {
  id: string;
  code: string;
  title: string;
  status: string;
  createdAt: Date;
  poCreatedAt: Date | null;
  orderedAt: Date | null;
  createdBy: string | null;
  poCreatedBy: string | null;
  poAssignedTo: string | null;
  receiverAssignedTo: string | null;
  orderedBy: string | null;
  isEmergencyPurchase: boolean;
  totalPrice: unknown;
  items: unknown;
  propertyId: string | null;
  workOrderId: string | null;
}

/** ผู้ที่ "เกี่ยวกับใบนี้" — ใช้คัดว่าคนทั่วไปเห็นใบไหนบนบอร์ดงาน (CEO/ผู้ดูแลสูงสุดเห็นทุกใบ) */
export function poInvolvedIds(o: Pick<PoBoardRow, "createdBy" | "poCreatedBy" | "poAssignedTo" | "receiverAssignedTo" | "orderedBy">): string[] {
  return [...new Set([o.createdBy, o.poCreatedBy, o.poAssignedTo, o.receiverAssignedTo, o.orderedBy].filter((x): x is string => !!x))];
}

/** คนที่ต้องตามใบนี้ในขั้นนี้ — รอ Boss = คนเปิด PR · รอเริ่มซื้อ/กำลังซื้อ = ผู้ซื้อ (ไม่มี = คนที่เปิด) */
export function poResponsibleId(o: PoBoardRow): string | null {
  if (o.status === "pending") return o.createdBy;
  return o.poAssignedTo ?? o.poCreatedBy ?? o.createdBy;
}

/** วันที่เข้าขั้นปัจจุบัน — ไม่มีบันทึกเวลาของขั้นนั้น ใช้วันที่เปิดใบ */
export function poStageSince(o: Pick<PoBoardRow, "status" | "createdAt" | "poCreatedAt" | "orderedAt">): Date {
  if (o.status === "ordered") return o.orderedAt ?? o.poCreatedAt ?? o.createdAt;
  if (o.status === "approved") return o.poCreatedAt ?? o.createdAt;
  return o.createdAt;
}

/** จำนวนวัน (ตามวันไทย) ที่ค้างอยู่ในขั้นนี้ — วันเดียวกัน = 0 */
export function poWaitingDays(since: Date, now: Date): number {
  const day = (d: Date) => Math.floor((d.getTime() + 7 * 3_600_000) / 86_400_000);
  return Math.max(0, day(now) - day(since));
}

const STAGE: Record<PoOpenStatus, { label: string; column: "todo" | "in_progress" }> = {
  pending: { label: "รอ Boss อนุมัติ", column: "todo" },
  approved: { label: "PO ที่ได้รับ · รอเริ่มซื้อ", column: "todo" },
  ordered: { label: "กำลังดำเนินการซื้อ", column: "in_progress" },
};

export function poToBoardItem(
  o: PoBoardRow,
  ctx: { now: Date; placeName: string | null; workOrderCode: string | null; itemCount: number },
): MaintenanceBoardItem | null {
  if (!(PO_OPEN_STATUSES as readonly string[]).includes(o.status)) return null;
  const stage = STAGE[o.status as PoOpenStatus];
  const since = poStageSince(o);
  const responsible = poResponsibleId(o);
  return {
    kind: "po",
    id: o.id,
    code: o.code,
    title: o.title,
    column: stage.column,
    statusLabel: stage.label,
    priority: o.isEmergencyPurchase ? "critical" : "medium",
    dueDate: null,
    createdAt: since.toISOString(),
    overdue: false,
    responsibleId: responsible,
    assigneeId: responsible,
    // ผู้ไปรับของ: กรองชื่อเขาบนบอร์ดแล้วต้องเจอใบนี้ด้วย (ต้องตามว่าของมาหรือยัง)
    groupMemberIds: o.receiverAssignedTo && o.receiverAssignedTo !== responsible ? [o.receiverAssignedTo] : [],
    createdById: o.createdBy,
    involvedIds: poInvolvedIds(o),
    place: ctx.placeName,
    href: `/maintenance/purchase-orders/${o.id}`,
    reactions: [],
    po: {
      status: o.status as PoOpenStatus,
      waitingDays: poWaitingDays(since, ctx.now),
      total: Number(o.totalPrice ?? 0),
      itemCount: ctx.itemCount,
      buyerId: o.poAssignedTo,
      receiverId: o.receiverAssignedTo,
      emergency: o.isEmergencyPurchase,
      workOrderCode: ctx.workOrderCode,
    },
  };
}
