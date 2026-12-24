import "server-only";
import { cached } from "@/lib/cache";
import { prisma } from "@smartboss/database";
import { maintChangedAt } from "@smartboss/database/change-stamp";
import {
  workOrderVisibilityWhere,
  type WorkOrderAccess,
} from "@/modules/maintenance/data/work-order-access";

/**
 * ตัวเลขบนแดชบอร์ดต้องนับเฉพาะใบที่คนดูเปิดเข้าไปดูได้จริง — ไม่งั้นช่างจะเห็น
 * "งานด่วน 12 ใบ" แล้วกดเข้าไปเจอลิสต์ว่างเปล่า (หรือแย่กว่านั้นคือรู้ปริมาณงาน
 * ของบ้านที่ตัวเองไม่เกี่ยวข้อง) ตัวกรองมาจากที่เดียวกับหน้ารายการ
 */
function visible(access: WorkOrderAccess) {
  const w = workOrderVisibilityWhere(access);
  // ใบส่วนตัวไม่นับในแดชบอร์ด (ผู้ใช้ 2/11/2569 "ไม่ถูกเอาไปนับอะไร")
  return w ? [w, { isPrivate: false }] : [{ isPrivate: false }];
}

/**
 * ตัวเลขบนแดชบอร์ดแคชได้ (TOR แถว 13, 150 · CACHE_TTL_SECONDS ปิดอยู่เป็นค่าเริ่มต้น)
 * คีย์รวมขอบเขตการมองเห็นทั้งก้อน — คนที่เห็นคนละชุดไม่มีทางได้ตัวเลขของกัน · เก็บเฉพาะตัวเลขล้วน
 * คีย์มีเวลาที่ข้อมูลถูกแก้ล่าสุดด้วย ⇒ แก้ใบงาน/ค่าใช้จ่าย/PR/PM แล้วตัวเลขเปลี่ยนทันที ไม่ต้องรอหมดอายุ
 */
const cacheKey = (name: string, orgId: string, access: WorkOrderAccess, changedAt: number) => `${name}:${orgId}:${changedAt}:${JSON.stringify(access)}`;

/** เพิ่งมีคนแก้ — อ่านสดไปก่อน เพราะรายการที่แก้ใน transaction อาจยังไม่ commit ตอนจดเวลา */
const SETTLE_MS = 10_000;

function fresh<T>(name: string, orgId: string, access: WorkOrderAccess, load: () => Promise<T>): Promise<T> {
  const changedAt = maintChangedAt(orgId);
  return Date.now() - changedAt < SETTLE_MS ? load() : cached(cacheKey(name, orgId, access, changedAt), load);
}

export function dashboardStats(orgId: string, access: WorkOrderAccess) {
  return fresh("maint-stats", orgId, access, () => loadDashboardStats(orgId, access));
}

async function loadDashboardStats(orgId: string, access: WorkOrderAccess) {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setDate(end.getDate() + 1);
  const soon = new Date();
  soon.setDate(soon.getDate() + 7);

  const [urgent, todayCount, pendingPr, pmDueSoon, openWo, inProgress] =
    await Promise.all([
      prisma.workOrder.count({
        where: {
          orgId,
          priority: "urgent",
          status: { in: ["open", "in_progress"] },
          AND: visible(access),
        },
      }),
      prisma.workOrder.count({
        where: { orgId, createdAt: { gte: start, lt: end }, AND: visible(access) },
      }),
      prisma.purchaseOrder.count({ where: { orgId, status: "pending" } }),
      prisma.pmSchedule.count({
        where: { orgId, isActive: true, awaitingSchedule: false, nextDueDate: { lte: soon } },
      }),
      prisma.workOrder.count({ where: { orgId, status: "open", AND: visible(access) } }),
      prisma.workOrder.count({
        where: { orgId, status: "in_progress", AND: visible(access) },
      }),
    ]);

  return { urgent, todayCount, pendingPr, pmDueSoon, openWo, inProgress };
}

/** ใบงานที่ปิดแล้วแต่ยังไม่ได้บันทึกค่าใช้จ่าย (การ์ดสรุปบนแดชบอร์ด) */
export function noExpenseWorkOrderCount(orgId: string, access: WorkOrderAccess): Promise<number> {
  return fresh("maint-no-expense", orgId, access, () => loadNoExpenseWorkOrderCount(orgId, access));
}

async function loadNoExpenseWorkOrderCount(
  orgId: string,
  access: WorkOrderAccess
): Promise<number> {
  const rows = await prisma.expense.findMany({
    where: { orgId, workOrderId: { not: null } },
    select: { workOrderId: true },
  });
  const withExpense = rows
    .map((r) => r.workOrderId)
    .filter((x): x is string => !!x);
  return prisma.workOrder.count({
    where: {
      orgId,
      status: "completed",
      reviewState: { not: "pending" }, // รอตรวจ ยังไม่ถึงขั้นค่าใช้จ่าย
      AND: visible(access),
      // ใบที่ตั้งไว้ว่าไม่ต้องกรอกค่าใช้จ่ายไม่ใช่งานค้าง — ถ้านับด้วย ตัวเลขแดง
      // บนแดชบอร์ดจะไม่มีวันลงถึงศูนย์ (กติกาเดียวกับ notifyMissingExpenses)
      requiresExpense: true,
      ...(withExpense.length > 0 ? { id: { notIn: withExpense } } : {}),
    },
  });
}

/** ใบงานล่าสุด 5 รายการ */
export function recentWorkOrders(
  orgId: string,
  access: WorkOrderAccess,
  limit = 5
) {
  return prisma.workOrder.findMany({
    where: { orgId, AND: visible(access) },
    orderBy: { createdAt: "desc" },
    take: limit,
  });
}
