import "server-only";

import { dateOnly, ymd, type Tx } from "./db";
import { addDays, thaiDate, timesOverlap } from "./types";

/** ช่วงเวลาเป็นนาทีนับจากเที่ยงคืนของวันงาน (ข้ามคืน = เกิน 1440) */
function span(start: string, end: string): [number, number] {
  const min = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const from = min(start);
  const to = min(end);
  return [from, to <= from ? to + 1440 : to];
}

/**
 * ใบ OT ที่ยังมีผลของคนเดียวกันที่เวลาทับช่วงนี้ — ดูวันก่อนและวันถัดไปด้วย
 * (22:00–02:00 ของเมื่อวาน ทับ 01:00–03:00 ของวันนี้) · วันเดียวกันใช้กติกาเดิม (timesOverlap)
 */
export async function findOtClash(
  tx: Tx,
  orgId: string,
  q: { userId: string; date: string; start: string; end: string; exceptId?: string; sameDayOnly?: boolean },
): Promise<{ code: string; text: string } | null> {
  const rows = await tx.moneyRequest.findMany({
    where: {
      orgId,
      kind: "ot",
      beneficiaryUserId: q.userId,
      workDate: q.sameDayOnly ? dateOnly(q.date) : { gte: dateOnly(addDays(q.date, -1)), lte: dateOnly(addDays(q.date, 1)) },
      status: { in: ["pending", "approved", "paid"] },
      ...(q.exceptId ? { id: { not: q.exceptId } } : {}),
    },
    select: { code: true, workDate: true, otStart: true, otEnd: true },
  });
  const [a1, a2] = span(q.start, q.end);
  for (const o of rows) {
    if (!o.otStart || !o.otEnd) continue;
    const day = ymd(o.workDate);
    let hit: boolean;
    if (day === q.date) hit = timesOverlap(q.start, q.end, o.otStart, o.otEnd);
    else {
      const shift = day < q.date ? -1440 : 1440;
      const [b1, b2] = span(o.otStart, o.otEnd);
      hit = a1 < b2 + shift && b1 + shift < a2;
    }
    if (hit) return { code: o.code, text: `เวลาทับกับ ${o.code} (${day === q.date ? "" : `${thaiDate(day)} `}${o.otStart}–${o.otEnd}) — ลงซ้ำไม่ได้` };
  }
  return null;
}

/** ล็อกการลง OT ของคนเดียวกัน (จนจบ transaction) — กดส่งสองครั้งพร้อมกัน ใบที่สองเห็นใบแรกก่อนตรวจเวลาทับ */
export async function lockOtPerson(tx: Tx, orgId: string, userId: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`req-ot:${orgId}:${userId}`}))`;
}

/** ใช้ใน transaction ที่กำลังบันทึกใบ: ล็อกแล้วตรวจซ้ำ — ทับ = โยน error (ไม่มีใบไหนถูกสร้าง) */
export async function assertNoOtClash(tx: Tx, orgId: string, f: { beneficiaryUserId: string | null; beneficiaryName: string; workDate: Date; otStart: string | null; otEnd: string | null }, exceptId?: string): Promise<void> {
  if (!f.beneficiaryUserId || !f.otStart || !f.otEnd) return;
  await lockOtPerson(tx, orgId, f.beneficiaryUserId);
  const clash = await findOtClash(tx, orgId, { userId: f.beneficiaryUserId, date: ymd(f.workDate), start: f.otStart, end: f.otEnd, exceptId });
  if (clash) throw new Error(`${f.beneficiaryName}: ${clash.text}`);
}
