import "server-only";
import { prisma } from "@smartboss/database";
import { workOrderOwnerId } from "./work-orders";
import type { PmReviewCtx } from "../lib/work-order-review";

/**
 * บริษัทนี้ให้ตรวจใบแจ้งซ่อมก่อนบันทึกค่าใช้จ่ายไหม (ตั้งค่าโมดูลแจ้งซ่อม) — ไม่มีแถวตั้งค่า = เปิด
 * (ผู้ใช้ 10/11/2569 "ให้เปิดตรวจสอบเป็นค่าตั้งต้น เหมือน task") · กติกาอยู่ที่ lib/work-order-review.ts
 */
export async function loadWoReviewEnabled(orgId: string): Promise<boolean> {
  const row = await prisma.performanceSetting.findUnique({ where: { orgId }, select: { woReviewEnabled: true } });
  return row?.woReviewEnabled ?? true;
}

/** ใบ PM ส่งตรวจไหม (ตั้งค่าโมดูลแจ้งซ่อม) — ไม่มีแถวตั้งค่า = ปิด (แบบเดิม) */
export async function loadPmReviewEnabled(orgId: string): Promise<boolean> {
  const row = await prisma.performanceSetting.findUnique({ where: { orgId }, select: { pmReviewEnabled: true } });
  return row?.pmReviewEnabled ?? false;
}

/** ข้อมูลตรวจของใบ PM (สวิตช์ + คนสร้างแผน) — ใบที่ไม่ใช่ PM ไม่ต้องถามฐานข้อมูลเพิ่ม */
export async function pmReviewCtx(
  orgId: string,
  wo: { createdBy: string | null; autoCreated: boolean; pmScheduleId: string | null; pmRoundDate: Date | null },
): Promise<PmReviewCtx | undefined> {
  if (!wo.autoCreated && !wo.pmRoundDate) return undefined;
  const [enabled, owner] = await Promise.all([loadPmReviewEnabled(orgId), workOrderOwnerId(orgId, wo)]);
  return { enabled, owner };
}
