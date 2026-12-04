import type { WorkOrderScoreChip } from "@/modules/maintenance/data/work-order-score-chips";
import { presetRange } from "@/modules/report_task/lib/date-filter";
import { getUser } from "@/modules/report_task/lib/directory";
import { dueUrgency, effectiveDueDate } from "@/modules/report_task/lib/task-flags";
import { taskPriorityOrder } from "@/modules/report_task/lib/task-meta";
import type { TaskFilterState } from "@/modules/report_task/lib/task-filter";
import type { Task, TaskPriority } from "@/modules/report_task/types";

/**
 * ใบงานซ่อม บนหน้างาน (บอร์ด/ตาราง/ภาระงาน) — แสดงอย่างเดียว กดแล้วไปหน้านั้นในแจ้งซ่อม
 * ("ให้งานแจ้งซ่อมมาแสดงใน task/kanban แค่ไปแสดงอย่างเดียว ให้รู้ว่ามีงานนี้วันนี้")
 * สั่งซื้ออุปกรณ์เคยแสดงด้วย เอาออกแล้ว — ไม่มีกำหนดส่ง ไม่หักคะแนน ให้ไปดูในโมดูลแจ้งซ่อมแบบเดิม
 * ("สั่งซื้ออุปกรณ์ ไม่หักไม่ต้องเอามาแสดงใน task/kanban ... task แสดงแค่งานและก็ใบงานซ่อมก็พอ")
 *
 * ข้อมูลมาจาก GET /api/report-task/maintenance-board (lib/db/maintenance-board.ts) — การ์ดเหล่านี้ไม่ใช่ Task
 * ไม่นับในตัวเลขสรุปด้านบนของบอร์ด/คะแนน/สถิติงาน ตัวกรองเดิมของบอร์ดใช้กับมันผ่าน matchesMaintenanceFilters
 */
export type MaintenanceKind = "wo" | "po";
/** "project" = งานในโปรเจกต์ (ยังเป็น Task) — แยกช่องติ๊กจากงานทั่วไปให้เห็นชัด (ผู้ใช้ 23/11/2569) */
export type BoardKind = "task" | "project" | MaintenanceKind;
export type MaintenanceColumn = "todo" | "in_progress" | "review" | "done";

/**
 * ประเภทย่อยของใบงานซ่อม — ตัวกรอง "ประเภทใบงานซ่อม" + ป้ายบนการ์ด (ผู้ใช้ขอ 20/10/2569 "จะได้ดูได้ถูกจุด")
 * ใบหนึ่งมีได้หลายแบบ: ใบอัตโนมัติ (ระบบเปิดตามรอบ PM) เป็น PM ด้วยเสมอ · มี PO ซ้อนกับแบบไหนก็ได้
 *   normal = ไม่ผูกแผน PM และไม่ใช่ใบอัตโนมัติ · pm = ผูกแผน PM · auto = ระบบเปิดให้เอง · po = มีใบขอซื้อ/สั่งซื้อ (ไม่นับที่ยกเลิก)
 */
export type WoType = "normal" | "pm" | "auto" | "po";
export const WO_TYPES: { id: WoType; label: string; tag: string | null }[] = [
  { id: "normal", label: "ซ่อมทั่วไป", tag: null },
  { id: "pm", label: "PM ตามแผน", tag: "PM" },
  { id: "auto", label: "ใบอัตโนมัติ", tag: "อัตโนมัติ" },
  { id: "po", label: "มี PO", tag: "PO" },
];
/** สีป้ายประเภท (ตัวกรอง + การ์ด ใช้ชุดเดียวกัน) · ซ่อมทั่วไปไม่มีป้าย */
export const WO_TYPE_TAG_BG: Record<WoType, string> = { normal: "", pm: "#7c3aed", auto: "#475569", po: "#c2410c" };
/** ข้อมูลเก่าที่ยังไม่มี woTypes = ซ่อมทั่วไป */
export function woTypesOf(item: MaintenanceBoardItem): WoType[] {
  return item.woTypes && item.woTypes.length > 0 ? item.woTypes : ["normal"];
}

export interface MaintenanceBoardItem {
  kind: MaintenanceKind;
  id: string;
  /** WO-2569-0276 */
  code: string;
  title: string;
  /** คอลัมน์บนบอร์ดแบบจัดกลุ่มตามสถานะ */
  column: MaintenanceColumn;
  /** สถานะจริงของใบ อ่านเป็นภาษาคน — "กำลังซ่อม" */
  statusLabel: string;
  /** ความสำคัญของใบ (ด่วน = ด่วนมาก) */
  priority: TaskPriority;
  /** กำหนดเสร็จ (ISO) · ไม่ได้ตั้ง = null */
  dueDate: string | null;
  createdAt: string;
  /** ใบงานที่เลยกำหนดเสร็จแล้วยังไม่ปิด */
  overdue: boolean;
  /** คนรับผิดชอบหลัก (ยังไม่มี = คนเปิดใบ) · ใช้กับตัวกรองแผนก/รูปบนการ์ด/แถบภาระงาน */
  responsibleId: string | null;
  /** ผู้รับผิดชอบจริงของใบงาน (ยังไม่มอบหมาย = null) — คนที่ได้/โดนคะแนนจากสติกเกอร์ */
  assigneeId: string | null;
  /** ใบกลุ่ม: จำนวนคนที่เหลือ */
  assigneeMore?: number;
  /** ใบกลุ่ม: สมาชิกที่เหลือ — ตัวกรองคนบนบอร์ดงานต้องเจอใบนี้ด้วย */
  groupMemberIds?: string[];
  /** ทุกคนที่เกี่ยวกับใบนี้ (รับผิดชอบ/เปิดใบ/CC) */
  involvedIds: string[];
  /** คนเปิดใบ — ตัวกรอง "ที่ฉันมอบหมาย" จับคนนี้ (ใบงานไม่ได้เก็บว่าใครกดมอบหมาย คนเปิดใบคือคนสั่งงาน) */
  createdById?: string | null;
  /** ชื่อบ้าน */
  place: string | null;
  /** หน้าในแจ้งซ่อม */
  href: string;
  /** สติกเกอร์ที่หัวหน้าติดบนการ์ด (มีผลกับคะแนนผู้รับผิดชอบ) — ดู lib/db/work-order-reactions.ts */
  reactions: WorkOrderReaction[];
  /** ประเภทย่อย (ดู WoType) — อ่านผ่าน woTypesOf() */
  woTypes?: WoType[];
  /** การ์ดแบบการ์ดงาน (maintenance/components/wo-card.tsx) — ข้อมูลเก่าที่ยังไม่มี = 0 */
  commentCount?: number;
  photoCount?: number;
  pendingDue?: number;
  /** ขอเลื่อนล่าสุดเมื่อไหร่ (ISO) — การ์ดเด้งขึ้นบนเหมือนงาน */
  pendingDueAt?: string | null;
  /** ขอเลื่อนเป็นวันไหน (YYYY-MM-DD) เมื่อมีคำขอเดียว */
  pendingDueTo?: string | null;
  /** คนที่ดูอยู่คือคนเปิดใบที่ต้องอนุมัติ — แถบแดงค้างจนกว่าจะตัดสิน (กติกาเดียวกับ dueRequestWaitsFor ของงาน) */
  pendingDueWaitsMe?: boolean;
  /** ป้ายคะแนนแบบการ์ดงาน */
  score?: WorkOrderScoreChip;
  isPrivate?: boolean;
  /** สถานะจริง open | in_progress | completed */
  status?: string;
  autoCreated?: boolean;
  /**
   * งานบันทึกค่าใช้จ่ายของผู้บันทึก (ใบปิดแล้ว รอบันทึก) — dueDate = กำหนดบันทึก · responsibleId = ผู้บันทึกที่ดูอยู่
   * อยู่คอลัมน์รอดำเนินการ เรียงบนสุด (ผู้ใช้ 3/11/2569 "ต้องขึ้นมาอยู่บนเลย") ดู lib/db/maintenance-board.ts
   */
  expensePending?: boolean;
  /** ผู้บันทึก: ใบที่บันทึกแล้วภายใน 7 วัน อยู่คอลัมน์เสร็จ บอกยอดรวม ให้กลับมาแก้ได้ */
  expenseRecordedTotal?: number;
  /**
   * คนอื่น (Boss/ผู้ดูแลสูงสุด) กรองดูผู้บันทึกค่าใช้จ่าย → ใบนี้ขึ้นเป็นงานรอบันทึกของคนนั้น (applyRecorderView)
   * ไม่กรองชื่อผู้บันทึก = การ์ดเหมือนเดิม (ผู้ใช้ 27/11/2569 "อยากให้การ์ดที่ต้องบันทึกค่าใช้จ่ายมาแสดงใน task งาน")
   */
  expenseTask?: { recorderIds: string[]; dueDate: string; overdue: boolean };
  /** ใบรอบันทึกที่ปกติไม่อยู่บนบอร์ด (ปิดเกิน 7 วัน) — ขึ้นเฉพาะตอนกรองชื่อผู้บันทึก */
  expenseTaskOnly?: boolean;
  /** kind = "po": ใบสั่งซื้อที่ยังค้าง (lib/po-board.ts) — ขั้นปัจจุบัน/ค้างกี่วัน/ใครซื้อ-รับ */
  po?: {
    status: "pending" | "approved" | "ordered";
    waitingDays: number;
    total: number;
    itemCount: number;
    buyerId: string | null;
    receiverId: string | null;
    emergency: boolean;
    workOrderCode: string | null;
  };
  /** ส่งงานแล้ว รอคนเปิดใบตรวจ (ตรวจงาน 10/11/2569) */
  awaitingReview?: boolean;
  /** คนที่ดูอยู่คือคนเปิดใบ — แถบแดง "รอคุณตรวจ" บนการ์ด */
  reviewWaitsMe?: boolean;
}

/** สติกเกอร์ 1 ครั้งบนใบงานซ่อม — ชุดสติกเกอร์เดียวกับงาน คะแนนเข้า targetUserId (ผู้รับผิดชอบตอนที่ติด) */
export interface WorkOrderReaction {
  id: string;
  workOrderId: string;
  stickerId: string;
  byUserId: string;
  targetUserId: string;
  createdAt: string;
}

/** วันที่ใช้กับตัวกรองช่วงเวลาและการเรียง — กำหนดเสร็จ ถ้าไม่มีใช้วันที่เปิดใบ */
export function maintenanceDate(item: MaintenanceBoardItem): string {
  return item.dueDate ?? item.createdAt;
}

/** ตัวกรองเดิมของบอร์ด แปลมาใช้กับใบงานซ่อม (ตารางที่ตกลงกันไว้) */
/** กรองชื่อผู้บันทึกค่าใช้จ่าย → ใบรอบันทึกกลายเป็นงานของคนนั้น (คอลัมน์รอดำเนินการ · กำหนด = กำหนดบันทึก) */
export function applyRecorderView(item: MaintenanceBoardItem, filters: TaskFilterState): MaintenanceBoardItem {
  const t = item.expenseTask;
  if (!t || filters.assigneeId === "all" || !t.recorderIds.includes(filters.assigneeId)) return item;
  return { ...item, column: "todo", dueDate: t.dueDate, overdue: t.overdue, expensePending: true, responsibleId: filters.assigneeId, statusLabel: "รอบันทึกค่าใช้จ่าย", expenseTaskOnly: false };
}

export function matchesMaintenanceFilters(item: MaintenanceBoardItem, filters: TaskFilterState): boolean {
  if (item.expenseTaskOnly) return false;
  // "งานของฉัน"/เลือกผู้รับผิดชอบ = ใบที่คนนั้น **ได้รับมอบหมาย** · "ที่ฉันมอบหมาย" = ใบที่คนนั้นเปิด
  // (ผู้ใช้ขอ 20/10/2569 — เดิม "งานของฉัน" จับทุกคนที่เกี่ยว รวมคนเปิดใบ/CC และ "ที่ฉันมอบหมาย" ไม่ขึ้นใบงานเลย)
  if (filters.assigneeId !== "all" && item.assigneeId !== filters.assigneeId && !item.groupMemberIds?.includes(filters.assigneeId) && !((item.expensePending || item.expenseRecordedTotal !== undefined) && item.responsibleId === filters.assigneeId)) return false;
  if (filters.assignedById !== "all" && (item.createdById ?? null) !== filters.assignedById) return false;
  if (filters.departmentId !== "all") {
    const dept = item.responsibleId ? getUser(item.responsibleId)?.departmentId : undefined;
    if (dept !== filters.departmentId) return false;
  }
  if (filters.priority !== "all" && item.priority !== filters.priority) return false;
  // ใบซ่อมไม่อยู่ในโปรเจกต์ — เลือกดูโปรเจกต์ไหนก็ไม่ขึ้น (ส่วน "ไม่รวมงานโปรเจกต์" ยังขึ้นตามเดิม)
  if (filters.projectId && filters.projectId !== "all" && filters.projectId !== "none") return false;
  if (filters.penalty !== "all") {
    // หักคะแนน/รอหักเป็นเรื่องของงาน — ใบซ่อมมีแค่ "เลยกำหนด"
    if (filters.penalty !== "overdue" || !item.overdue) return false;
  }
  const range = presetRange(filters.preset, filters.customFrom, filters.customTo);
  if (range) {
    const at = new Date(maintenanceDate(item)).getTime();
    if (at < range.from.getTime() || at > range.to.getTime()) return false;
  }
  if (filters.quickView !== "all") {
    if (filters.quickView === "todo" && item.column !== "todo") return false;
    if (filters.quickView === "inProgress" && item.column !== "in_progress") return false;
    if (filters.quickView === "overdue" && !item.overdue) return false;
    if (filters.quickView === "review" && item.column !== "review") return false;
    if (filters.quickView === "done" && item.column !== "done") return false;
  }
  return true;
}

/** ใบสั่งซื้อค้างกี่วันถึงขึ้นบนคอลัมน์ (เหมือนเลยกำหนด) — ตรงกับสีแดงของป้ายวันค้างบนการ์ด */
export const PO_STALE_DAYS = 7;

export type BoardEntry = { type: "task"; task: Task } | { type: "mx"; item: MaintenanceBoardItem };

/**
 * เรียงงานกับใบซ่อมปนกันด้วยกติกาเดียวกับ sortTasksByDueForBoard (task-flags.ts): ยังไม่เสร็จก่อน → เลยกำหนดก่อน
 * → (ในกลุ่มเสร็จ: รอตรวจก่อนตรวจแล้ว) → วันครบใกล้ก่อน (ใบไม่มีวันครบไปท้าย) → ความสำคัญสูงก่อน → สร้างก่อน
 */
export function sortBoardEntries(entries: BoardEntry[]): BoardEntry[] {
  // วันครบกำหนดใกล้สุดขึ้นก่อน งานกับใบงานซ่อมปนกัน (ผู้ใช้ขอ 20/10/2569) — กติกาเดียวกับ sortTasksByDueForBoard
  // ใบงานซ่อมที่ "ไม่ได้ตั้งวันครบกำหนด" ไปต่อท้ายใบ/งานที่มีวันครบ (เดิมใช้วันเปิดใบแทน ทำให้ดูเหมือนใกล้ครบ)
  const key = (e: BoardEntry) => {
    if (e.type === "task") {
      const t = e.task;
      const done = t.status === "done" ? 1 : 0;
      return {
        pin: 1,
        expenseFirst: 1,
        done,
        overdue: !done && dueUrgency(t) === "overdue" ? 0 : 1,
        reviewed: t.reviewedBy ? 1 : 0,
        pri: taskPriorityOrder.indexOf(t.priority),
        due: new Date(effectiveDueDate(t)).getTime(),
        created: new Date(t.createdAt).getTime(),
      };
    }
    const i = e.item;
    const done = i.column === "done" ? 1 : 0;
    // ใบสั่งซื้อค้างไม่มีกำหนดส่ง — ถ้าไม่ปรับ จะจมท้ายคอลัมน์ทุกครั้ง · ค้างตั้งแต่ 7 วันขึ้นไปนับเหมือนเลยกำหนด (ขึ้นบน)
    // ที่เหลือเรียงเหมือนมีกำหนด = วันเข้าขั้น + 7 วัน (ไม่โชว์วันนี้บนการ์ด ใช้เรียงอย่างเดียว)
    if (i.kind === "po") {
      return {
        pin: 1,
        expenseFirst: 1,
        done,
        overdue: (i.po?.waitingDays ?? 0) >= PO_STALE_DAYS ? 0 : 1,
        reviewed: done,
        pri: taskPriorityOrder.indexOf(i.priority),
        due: new Date(i.createdAt).getTime() + PO_STALE_DAYS * 86_400_000,
        created: new Date(i.createdAt).getTime(),
      };
    }
    return {
      // เดิมปักการ์ดรอบันทึกค่าใช้จ่ายไว้บนสุดเสมอ (3/11/2569) — ใบค้าง 50+ ใบดันงานด่วนจมลงไป
      // ผู้ใช้ 27/11/2569 "นับตามวันใกล้ถึงละกันจะได้เหมือนกับของงาน" ⇒ เรียงตามวันครบกำหนดรวมกับงาน · วันเดียวกันการ์ดลงบิลขึ้นก่อน (tie ด้านล่าง)
      pin: 1,
      expenseFirst: i.expensePending ? 0 : 1,
      done,
      overdue: i.overdue ? 0 : 1,
      reviewed: done,
      pri: taskPriorityOrder.indexOf(i.priority),
      due: i.dueDate ? new Date(i.dueDate).getTime() : Number.POSITIVE_INFINITY,
      created: new Date(i.createdAt).getTime(),
    };
  };
  return entries
    .map((e) => ({ e, k: key(e) }))
    .sort((a, b) => {
      if (a.k.pin !== b.k.pin) return a.k.pin - b.k.pin;
      if (a.k.done !== b.k.done) return a.k.done - b.k.done;
      if (a.k.overdue !== b.k.overdue) return a.k.overdue - b.k.overdue;
      if (a.k.done === 1 && a.k.reviewed !== b.k.reviewed) return a.k.reviewed - b.k.reviewed;
      // วันเดียวกัน (ตามวันไทย) การ์ดลงบิลขึ้นก่อน — การ์ดลงบิลครบ 23:59 ส่วนงานครบเวลาอื่นในวันเดียวกัน
      const dayA = Number.isFinite(a.k.due) ? Math.floor((a.k.due + 7 * 3_600_000) / 86_400_000) : Infinity;
      const dayB = Number.isFinite(b.k.due) ? Math.floor((b.k.due + 7 * 3_600_000) / 86_400_000) : Infinity;
      if (dayA !== dayB) return dayA - dayB;
      if (a.k.expenseFirst !== b.k.expenseFirst) return a.k.expenseFirst - b.k.expenseFirst;
      if (a.k.due !== b.k.due) return a.k.due - b.k.due;
      if (a.k.pri !== b.k.pri) return a.k.pri - b.k.pri;
      return a.k.created - b.k.created;
    })
    .map((x) => x.e);
}
