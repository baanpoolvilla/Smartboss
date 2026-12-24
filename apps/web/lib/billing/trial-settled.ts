import "server-only";
import { prisma } from "@smartboss/database";

/** จ่ายแล้ว หรือส่งสลิปรอตรวจอยู่ = ไม่ต้องเตือน (การ์ดหน้าหลักใช้ตัวเดียวกัน) */
export async function trialSettled(orgId: string): Promise<boolean> {
  return (await prisma.billingPayment.count({ where: { orgId, status: { in: ["approved", "pending"] } } })) > 0;
}
