import "server-only";
import { prisma, type Prisma } from "@smartboss/database";

/**
 * แก้ค่าใน report_task.stores แบบจองก่อนทำ — สองคำขอพร้อมกันได้คนละรอบ (เทียบ version)
 * คีย์ของหน้าช่วยเหลือไม่อยู่ใน whitelist ของ API store หน้าเว็บจึงเขียนเองไม่ได้
 * change คืน null = ไม่เขียน (เช่น เกินเพดาน)
 */
export async function claim<T>(orgId: string, key: string, change: (current: T | null) => T | null): Promise<boolean> {
  for (let i = 0; i < 8; i++) {
    const row = await prisma.reportTaskStore.findUnique({ where: { orgId_key: { orgId, key } }, select: { data: true, version: true } });
    const next = change((row?.data as T | undefined) ?? null);
    if (next === null) return false;
    const data = next as Prisma.InputJsonValue;
    const written = row
      ? await prisma.reportTaskStore.updateMany({ where: { orgId, key, version: row.version }, data: { data, version: row.version + 1 } })
      : await prisma.reportTaskStore.createMany({ data: [{ orgId, key, data }], skipDuplicates: true });
    if (written.count === 1) return true;
  }
  return false;
}
