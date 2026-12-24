import "server-only";
import { prisma } from "@smartboss/database";
import { requestCache } from "@/lib/request-cache";
import { hasRole, isSuperAdmin, type OrgSession, type Session } from "@smartboss/auth";
import { mayRecordWoExpense, type ExpenseTracking } from "@/modules/maintenance/lib/expense-deadline";
import { settleBlockReason } from "@/modules/maintenance/lib/closer-settle";
import { realExpenseTotal } from "@/modules/maintenance/lib/expense-batches";
import { deleteActionNotifications, usersWithPermission } from "@/modules/maintenance/data/notify";
import { MAINT_PERMS } from "@/modules/maintenance/permissions";
import { REQ_PERMS } from "@/modules/requests/permissions";
import { withRequestsTenant } from "@/modules/requests/lib/db";

/** การตั้งค่าของบริษัท — ดู lib/expense-deadline.ts */
export const loadExpenseTracking = requestCache(async (orgId: string): Promise<ExpenseTracking> => {
  const row = await prisma.performanceSetting.findUnique({
    where: { orgId },
    select: { expenseTrackFrom: true, expenseTrackDays: true, expenseRecorderIds: true, expenseRecorderOnly: true },
  });
  return {
    from: row?.expenseTrackFrom ?? null,
    days: row?.expenseTrackDays ?? 14,
    recorderIds: row?.expenseRecorderIds ?? [],
    recorderOnly: row?.expenseRecorderOnly ?? false,
  };
});

/**
 * ฟอร์มเพิ่มค่าใช้จ่ายแบบย่อ (ผู้ใช้ 30/11/2569) — ไม่มีแนบใบเสร็จ/รายละเอียดใบเสร็จ, "ค่าอะไร" รวมเป็น
 * อย่างเดียว ไม่คิดภาษี และไม่บังคับแนบใบเสร็จแม้เปิดเตือนลงบิล · ปิด (ค่าเริ่มต้น) = ฟอร์มเดิม
 */
export const loadExpenseSimpleForm = requestCache(async (orgId: string): Promise<boolean> => {
  const row = await prisma.performanceSetting.findUnique({ where: { orgId }, select: { expenseSimpleForm: true } });
  return row?.expenseSimpleForm ?? false;
});

/** ผู้ปิดงานจบใบเองได้ไหม (lib/closer-settle.ts) — ค่าตั้งต้นปิด */
export const loadCloserSettle = requestCache(async (orgId: string): Promise<boolean> => {
  const row = await prisma.performanceSetting.findUnique({ where: { orgId }, select: { closerSettle: true } });
  return row?.closerSettle ?? false;
});

/** ใบนี้ให้ยอดของผู้ปิดงานลงเองได้ไหม — คืนเหตุผลที่ไม่ได้ (เช็กตอนปิด และเช็กซ้ำตอนตรวจผ่าน) */
export async function settleBlockFor(orgId: string, wo: { id: string; isPrivate: boolean }): Promise<string | null> {
  const [count, links] = await Promise.all([
    prisma.expense.count({ where: { orgId, workOrderId: wo.id } }),
    expenseLinks(orgId, [wo.id]),
  ]);
  return settleBlockReason({ isPrivate: wo.isPrivate, hasExpense: count > 0, hold: !!links.get(wo.id)?.hold });
}

/** null = บริษัทปิดสวิตช์ · reason = ใบนี้ต้องไปทางเดิมเพราะอะไร */
export async function closerSettleFor(orgId: string, wo: { id: string; isPrivate: boolean }): Promise<{ reason: string | null } | null> {
  if (!(await loadCloserSettle(orgId))) return null;
  return { reason: await settleBlockFor(orgId, wo) };
}

/** Boss / ผู้ดูแลระบบสูงสุด — ลงค่าใช้จ่ายของใบงานได้เสมอ (ไม่ได้รับแจ้งเตือน) */
export function isExpenseBoss(session: Session): boolean {
  return hasRole(session, "CEO") || isSuperAdmin(session);
}

/** session นี้ลง/แก้ค่าใช้จ่ายของใบงานนี้ได้ไหม — กติกาอยู่ที่ lib/expense-deadline.ts mayRecordWoExpense */
export async function sessionMayRecordWoExpense(
  session: OrgSession,
  wo: { requiresExpense: boolean; isPrivate?: boolean | null }
): Promise<boolean> {
  return mayRecordWoExpense({ userId: session.userId, isBoss: isExpenseBoss(session) }, wo, await loadExpenseTracking(session.orgId));
}

/** PR/PO ที่ยังไม่จบ — จบแล้วระบบลงยอดให้เอง */
const PO_OPEN = ["pending", "approved", "ordered"];
/** ใบเบิกที่จ่ายแล้วลงยอดเข้าใบงานเอง (modules/requests/actions.ts linkMaintenanceExpense) · เบิกล่วงหน้าไม่ลง */
const REQUEST_POSTING_KINDS = ["expense", "contractor"];
const REQUEST_OPEN = ["pending", "approved"];

export interface ExpenseLink {
  /** มี PR/PO หรือใบเบิกยังไม่จบ — ถ้า HR ลงเองตอนนี้ ยอดจะเบิ้ลตอนต้นทางจบ จึงยังไม่เป็นงานและไม่นับเวลา */
  hold: boolean;
  /** ต้นทางจบล่าสุดเมื่อไร (ยกเลิก/ไม่อนุมัติ/รับของแต่ไม่มียอด) — เริ่มนับเวลาจากวันนี้ */
  clockFrom: Date | null;
}

/**
 * สถานะ PR/PO และใบเบิกที่ผูกใบงาน (ผู้ใช้ 3/11/2569 เลือก "เริ่มนับเมื่อต้นทางจบ")
 * ใบเบิกอ่านอย่างเดียว ไม่แก้อะไรของโมดูลเบิกจ่าย · อ่านไม่ได้ให้ throw — ตัวหักคะแนนต้องไม่หักทั้งที่ไม่รู้สถานะ
 */
export async function expenseLinks(orgId: string, workOrderIds: string[]): Promise<Map<string, ExpenseLink>> {
  const out = new Map<string, ExpenseLink>();
  if (workOrderIds.length === 0) return out;
  const touch = (id: string, hold: boolean, at: Date | null) => {
    const cur = out.get(id) ?? { hold: false, clockFrom: null };
    out.set(id, { hold: cur.hold || hold, clockFrom: at && (!cur.clockFrom || at > cur.clockFrom) ? at : cur.clockFrom });
  };
  const pos = await prisma.purchaseOrder.findMany({
    where: { orgId, workOrderId: { in: workOrderIds } },
    select: { workOrderId: true, status: true, updatedAt: true },
  });
  for (const po of pos) touch(po.workOrderId!, PO_OPEN.includes(po.status), PO_OPEN.includes(po.status) ? null : po.updatedAt);
  const reqs = await withRequestsTenant(orgId, (tx) =>
    tx.moneyRequest.findMany({
      where: { orgId, workOrderId: { in: workOrderIds }, kind: { in: REQUEST_POSTING_KINDS } },
      select: { workOrderId: true, status: true, updatedAt: true },
    }),
  );
  for (const r of reqs) touch(r.workOrderId!, REQUEST_OPEN.includes(r.status), REQUEST_OPEN.includes(r.status) ? null : r.updatedAt);
  return out;
}

/** ใบค้างบันทึกของบริษัท เก่าสุดก่อน (ไม่นับใบที่รอต้นทาง) — ใช้ใน cron ได้ ไม่ผูก cache ต่อคำขอ */
export async function queryPendingExpenseOrders(orgId: string) {
  const rows = await prisma.expense.findMany({ where: { orgId, workOrderId: { not: null } }, select: { workOrderId: true }, distinct: ["workOrderId"] });
  const withExpense = rows.map((r) => r.workOrderId).filter((x): x is string => !!x);
  const orders = await prisma.workOrder.findMany({
    where: {
      orgId,
      status: "completed",
      reviewState: { not: "pending" }, // รอคนเปิดใบตรวจ — ยังไม่เป็นงานของผู้บันทึก (ตรวจงาน 10/11/2569)
      requiresExpense: true,
      isPrivate: false,
      ...(withExpense.length > 0 ? { id: { notIn: withExpense } } : {}),
    },
    select: { id: true, code: true, title: true, completedAt: true, expenseDueDate: true },
    orderBy: { completedAt: "asc" },
  });
  const links = await expenseLinks(orgId, orders.map((o) => o.id));
  return orders.filter((o) => !links.get(o.id)?.hold).map((o) => ({ ...o, clockFrom: links.get(o.id)?.clockFrom ?? null }));
}

/** ตัวเดียวกันแบบ cache ต่อคำขอ สำหรับหน้าเว็บ — อ่านสถานะต้นทางไม่ได้ ไม่ให้ทุกหน้าของผู้บันทึกล่ม */
export const pendingExpenseWorkOrders = requestCache(async (orgId: string) => {
  try {
    return await queryPendingExpenseOrders(orgId);
  } catch (error) {
    console.error("[expense-tracking] pending", error);
    return [];
  }
});

/** ผู้บันทึกกลับมาตรวจ/แก้ใบที่บันทึกแล้วได้กี่วัน นับจากวันบันทึก — เก่ากว่านี้ไปที่หน้าค่าใช้จ่าย */
export const EXPENSE_RECORDED_VISIBLE_DAYS = 30;

/**
 * ใบที่ปิดแล้วและบันทึกค่าใช้จ่ายภายใน 30 วัน พร้อมยอดจ่ายจริงและวันบันทึกล่าสุด
 * (ผู้ใช้ 3/11/2569 "ต้องขึ้นบอกเราว่าใบไหนบันทึกเสร็จ เพื่อเค้ามาแก้")
 */
export const recordedExpenseWorkOrders = requestCache(async (orgId: string) => {
  const since = new Date(Date.now() - EXPENSE_RECORDED_VISIBLE_DAYS * 86_400_000);
  const recent = await prisma.expense.findMany({
    where: { orgId, workOrderId: { not: null }, createdAt: { gte: since } },
    select: { workOrderId: true },
    distinct: ["workOrderId"],
  });
  const ids = recent.map((r) => r.workOrderId!);
  if (ids.length === 0) return [];
  const done = await prisma.workOrder.findMany({
    where: { orgId, id: { in: ids }, status: "completed", reviewState: { not: "pending" }, isPrivate: false },
    select: { id: true },
  });
  const rows = await prisma.expense.findMany({
    where: { orgId, workOrderId: { in: done.map((w) => w.id) } },
    select: { workOrderId: true, createdBy: true, amount: true, description: true, createdAt: true },
  });
  return done.map((w) => {
    const mine = rows.filter((r) => r.workOrderId === w.id);
    return {
      id: w.id,
      total: realExpenseTotal(mine),
      at: mine.reduce((max, r) => (r.createdAt > max ? r.createdAt : max), new Date(0)),
    };
  });
});

/** ผู้มีบทบาท CEO ที่ยังใช้งานอยู่ — คนอนุมัติขอเลื่อนบันทึกค่าใช้จ่าย */
export async function ceoUserIds(orgId: string): Promise<string[]> {
  const rows = await prisma.user.findMany({
    where: { orgId, isActive: true, roles: { some: { role: { code: "CEO" } } } },
    select: { id: true },
  });
  return rows.map((r) => r.id);
}

/** คำขอเลื่อนบันทึกค่าใช้จ่ายของใบนี้ ล่าสุดก่อน */
export function listExpenseDueRequests(orgId: string, workOrderId: string) {
  return prisma.workOrderDueRequest.findMany({
    where: { orgId, workOrderId, kind: "expense" },
    orderBy: { createdAt: "desc" },
  });
}

/** ผู้บันทึกที่ทำงานได้จริง: บัญชียังใช้งานและยังมีสิทธิ์บันทึก — คนถูกถอนสิทธิ์ทำไม่ได้ จึงต้องไม่โดนหัก */
export async function workingRecorders(orgId: string, recorderIds: string[]): Promise<string[]> {
  if (recorderIds.length === 0) return [];
  const can = new Set(await usersWithPermission(orgId, MAINT_PERMS.expenseManage));
  return recorderIds.filter((id) => can.has(id));
}

/** ต้นทางไม่ขยับกี่วันถึงเริ่มทวงคนที่ถืองาน */
export const EXPENSE_STUCK_DAYS = 7;

const PO_STUCK_LABEL: Record<string, string> = { pending: "รออนุมัติ", approved: "รอสั่งซื้อ", ordered: "รอรับของ" };

export interface StuckExpenseSource {
  kind: "po" | "request";
  text: string;
  days: number;
  /** คนที่ต้องจัดการ · ceoFallback = ไม่มีคนอื่นแล้ว เลยถึง CEO */
  holders: string[];
  ceoFallback: boolean;
  workOrderId: string;
  since: Date;
  /** มีคนรับผิดชอบชัดเจน — PR รออนุมัติอยู่ที่ผู้อนุมัติ ไม่หักคนอื่นแทน */
  dockable: boolean;
}

/**
 * ใบงานปิดแล้วที่รอ PR/PO หรือใบเบิกไม่ขยับเกินกำหนด — ใบพวกนี้ไม่ขึ้นงานผู้บันทึก จึงต้องทวงคนที่ถืออยู่ให้จบ
 * ใบเบิกรออนุมัติไม่อยู่ในนี้ เพราะ remindRequests เตือนผู้อนุมัติทุกวันอยู่แล้ว
 */
export async function stuckExpenseSources(orgId: string, now = new Date()): Promise<StuckExpenseSource[]> {
  const before = new Date(now.getTime() - EXPENSE_STUCK_DAYS * 86_400_000);
  const age = (at: Date) => Math.floor((now.getTime() - at.getTime()) / 86_400_000);
  const closed = { status: "completed", reviewState: { not: "pending" }, requiresExpense: true, isPrivate: false };
  const pos = await prisma.purchaseOrder.findMany({
    where: { orgId, status: { in: PO_OPEN }, updatedAt: { lt: before }, workOrder: closed },
    select: { code: true, status: true, updatedAt: true, poAssignedTo: true, receiverAssignedTo: true, workOrderId: true },
  });
  const reqs = await withRequestsTenant(orgId, (tx) =>
    tx.moneyRequest.findMany({
      where: { orgId, status: "approved", kind: { in: REQUEST_POSTING_KINDS }, workOrderId: { not: null }, updatedAt: { lt: before } },
      select: { code: true, updatedAt: true, workOrderId: true },
    }),
  );
  const ids = [...new Set([...pos, ...reqs].map((x) => x.workOrderId!))];
  if (ids.length === 0) return [];
  const orders = await prisma.workOrder.findMany({ where: { orgId, id: { in: ids }, ...closed }, select: { id: true, code: true } });
  const posted = new Set((await prisma.expense.findMany({ where: { orgId, workOrderId: { in: ids } }, select: { workOrderId: true }, distinct: ["workOrderId"] })).map((e) => e.workOrderId));
  const codeOf = new Map(orders.filter((o) => !posted.has(o.id)).map((o) => [o.id, o.code]));
  const ceos = await ceoUserIds(orgId);
  const notCeo = (list: string[]) => list.filter((id) => !ceos.includes(id));
  const approvers = notCeo(await usersWithPermission(orgId, MAINT_PERMS.poApprove));
  const payers = notCeo(await usersWithPermission(orgId, REQ_PERMS.pay));
  const assigned = [...new Set(pos.flatMap((p) => [p.poAssignedTo, p.receiverAssignedTo]).filter((x): x is string => !!x))];
  const active = new Set((await prisma.user.findMany({ where: { orgId, id: { in: assigned }, isActive: true }, select: { id: true } })).map((u) => u.id));
  const out: StuckExpenseSource[] = [];
  const add = (kind: StuckExpenseSource["kind"], workOrderId: string, text: string, at: Date, holders: string[], dockable: boolean) =>
    out.push({ kind, workOrderId, text, since: at, days: age(at), holders: holders.length > 0 ? holders : ceos, ceoFallback: holders.length === 0, dockable: dockable && holders.length > 0 });
  for (const po of pos) {
    const wo = codeOf.get(po.workOrderId!);
    if (!wo) continue;
    const owner = po.status === "pending" ? null : po.status === "ordered" ? (po.receiverAssignedTo ?? po.poAssignedTo) : po.poAssignedTo;
    const named = !!owner && active.has(owner);
    add("po", po.workOrderId!, `${wo} · ${po.code} ${PO_STUCK_LABEL[po.status]}`, po.updatedAt, named ? [owner] : approvers, named);
  }
  for (const r of reqs) {
    const wo = codeOf.get(r.workOrderId!);
    if (wo) add("request", r.workOrderId!, `${wo} · ${r.code} อนุมัติแล้ว รอจ่าย`, r.updatedAt, payers, true);
  }
  return out;
}

const EXPENSE_REQUEST_TITLE = "ขอเลื่อนบันทึกค่าใช้จ่าย รออนุมัติ";

/** ปิดคำขอเลื่อนที่ค้าง + ลบ "รออนุมัติ" ออกจากกระดิ่ง CEO — ใบนี้ไม่มีอะไรให้อนุมัติแล้ว */
export async function closeExpenseRequests(orgId: string, workOrderId: string, note: string): Promise<number> {
  const pending = await prisma.workOrderDueRequest.findMany({ where: { orgId, workOrderId, kind: "expense", status: "pending" } });
  for (const r of pending) {
    await prisma.workOrderDueRequest.updateMany({ where: { orgId, id: r.id, status: "pending" }, data: { status: "cancelled", decidedAt: new Date(), decisionNote: note } });
    await deleteActionNotifications(workOrderId, "work_order", [EXPENSE_REQUEST_TITLE], r.createdAt);
  }
  return pending.length;
}

/** กวาดคำขอของใบที่ไม่รอบันทึกแล้ว — ใบที่ PR/PO หรือใบเบิกลงยอดให้ ไม่ได้ผ่านหน้าบันทึกของแจ้งซ่อม */
export async function closeStaleExpenseRequests(orgId: string, pendingWorkOrderIds: string[]): Promise<number> {
  const stale = await prisma.workOrderDueRequest.findMany({
    where: { orgId, kind: "expense", status: "pending", workOrderId: { notIn: pendingWorkOrderIds } },
    select: { workOrderId: true },
    distinct: ["workOrderId"],
  });
  let closed = 0;
  for (const s of stale) closed += await closeExpenseRequests(orgId, s.workOrderId, "ใบนี้ไม่รอบันทึกแล้ว");
  return closed;
}

/** ใบเบิกที่ลงรายการค่าใช้จ่ายเหล่านี้ — รายการจากใบเบิกแก้ที่ต้นทาง ไม่แก้ที่แจ้งซ่อม */
export async function requestsOfExpenses(orgId: string, expenseIds: string[]): Promise<Map<string, { id: string; code: string }>> {
  if (expenseIds.length === 0) return new Map();
  const rows = await withRequestsTenant(orgId, (tx) =>
    tx.moneyRequest.findMany({ where: { orgId, maintenanceExpenseId: { in: expenseIds } }, select: { id: true, code: true, maintenanceExpenseId: true } }),
  ).catch((error: unknown) => {
    console.error("[expense-tracking] requestsOfExpenses", error);
    return [];
  });
  return new Map(rows.map((r) => [r.maintenanceExpenseId!, { id: r.id, code: r.code }]));
}

/** รายการนี้ลงมาจาก PR/PO หรือใบเบิก — แก้ที่แจ้งซ่อมแล้วยอดจะไม่ตรงต้นทาง */
export function expenseHasSource(e: { purchaseOrderId: string | null; category: string | null }): boolean {
  return !!e.purchaseOrderId || e.category === "เบิกจ่าย";
}

/**
 * รูปนี้เคยใช้ที่อื่นไหม — เตือนอย่างเดียว ไม่บล็อก (บิลใบเดียวครอบหลายงานได้จริง)
 * ดูทั้งค่าใช้จ่ายใบงานอื่น และใบเบิก (อ่านอย่างเดียว ลายนิ้วมือแบบเดียวกับ modules/requests/actions.ts usedHashes)
 */
export async function receiptUsedElsewhere(orgId: string, sha: string, exceptWorkOrderId: string | null): Promise<string | null> {
  const exp = await prisma.expense.findFirst({
    where: { orgId, receiptSha256: sha, ...(exceptWorkOrderId ? { NOT: { workOrderId: exceptWorkOrderId } } : {}) },
    select: { workOrderId: true, description: true },
  });
  if (exp) {
    const wo = exp.workOrderId ? await prisma.workOrder.findFirst({ where: { orgId, id: exp.workOrderId }, select: { code: true } }) : null;
    return wo?.code ?? exp.description ?? "ค่าใช้จ่ายอื่น";
  }
  const draft = await prisma.workOrder.findFirst({
    where: { orgId, expenseDraft: { path: ["receiptSha256"], equals: sha }, ...(exceptWorkOrderId ? { NOT: { id: exceptWorkOrderId } } : {}) },
    select: { code: true },
  });
  if (draft) return draft.code;
  try {
    const rows = await withRequestsTenant(orgId, (tx) =>
      tx.$queryRawUnsafe<{ code: string }[]>(
        `SELECT r.code FROM requests.requests r, jsonb_array_elements(r.attachments) a
          WHERE r.org_id = $1 AND r.status NOT IN ('rejected', 'cancelled') AND a->>'sha256' = $2 LIMIT 1`,
        orgId,
        sha,
      ),
    );
    return rows[0]?.code ?? null;
  } catch (error) {
    console.error("[expense-tracking] receiptUsedElsewhere", error);
    return null;
  }
}
