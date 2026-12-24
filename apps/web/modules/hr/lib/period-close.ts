import "server-only";
import { prisma } from "@smartboss/database";
import { withWorkforceTenant } from "@/modules/report_task/lib/db/workforce-calendar";
import { commissionForUser, loadCommissionMonth } from "./commission-data";

/**
 * ยอดปิดรอบ: HR กดปุ่มในหน้าค่าคอมให้คำนวณเกรดและคอมมิชชันของรอบที่ปิดแล้วเก็บไว้ — TOR แถว 25–26, 81
 * เปิด QUEUE_BULL=1 = คำนวณในเบื้องหลังผ่านคิว Bull (lib/queue.ts) · ปิดอยู่ = คำนวณทันที
 * ผลเป็น "ยอดตอนปิดรอบ" เก็บไว้ดูย้อนหลัง หน้าค่าคอมและงวดเงินเดือนยังคำนวณสดเหมือนเดิม
 * คีย์นี้ไม่อยู่ใน store-registry ⇒ เบราว์เซอร์อ่านผ่าน /api/report-task/store ไม่ได้ (มียอดเงินรายคน)
 */
const keyOf = (month: string) => `period-close:${month}`;

export interface PeriodClose {
  computedAt: string;
  month: string;
  method: string;
  totalSatang: number;
  members: { userId: string; grade: string; score: number; satang: number | null; percent: number | null }[];
}

/** งานเบื้องหลังไม่มีคนล็อกอิน ⇒ อ่านทะเบียนพนักงานจากฐานระบบบุคคลตรง ๆ (ผลเหมือน employedEmails ที่อ่านผ่าน API) */
async function employedFromDb(orgId: string, first: string, last: string): Promise<Map<string, string>> {
  const rows = await withWorkforceTenant(orgId, (tx) =>
    tx.$queryRaw<{ email: string; hired: string }[]>`
      SELECT lower(p.email) AS email, max(e.hired_on)::text AS hired
      FROM workforce.employments e
      JOIN workforce.people p ON p.id = e.person_id AND p.tenant_id = e.tenant_id
      WHERE e.tenant_id = ${orgId}::uuid AND p.email IS NOT NULL
        AND e.hired_on <= ${last}::date AND (e.terminated_on IS NULL OR e.terminated_on >= ${first}::date)
      GROUP BY 1`,
  );
  return new Map(rows.map((r) => [r.email, r.hired]));
}

export async function computePeriodClose(orgId: string, month: string): Promise<PeriodClose> {
  const data = await loadCommissionMonth(orgId, month, (first, last) => employedFromDb(orgId, first, last));
  const members = data.members.map((m) => {
    const c = commissionForUser(data, m.userId, month);
    return {
      userId: m.userId,
      grade: m.grade,
      score: m.score,
      satang: c?.kind === "amount" ? c.satang : null,
      percent: c?.kind === "percent" ? c.percent : null,
    };
  });
  const result: PeriodClose = {
    computedAt: new Date().toISOString(),
    month,
    method: data.method,
    totalSatang: members.reduce((sum, m) => sum + (m.satang ?? 0), 0),
    members,
  };
  const json = result as unknown as object;
  await prisma.reportTaskStore.upsert({
    where: { orgId_key: { orgId, key: keyOf(month) } },
    create: { orgId, key: keyOf(month), data: json },
    update: { data: json, version: { increment: 1 } },
  });
  return result;
}

export async function readPeriodClose(orgId: string, month: string): Promise<PeriodClose | null> {
  const row = await prisma.reportTaskStore.findUnique({ where: { orgId_key: { orgId, key: keyOf(month) } }, select: { data: true } });
  return (row?.data as unknown as PeriodClose | undefined) ?? null;
}
