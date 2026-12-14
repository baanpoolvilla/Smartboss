import "server-only";
import { prisma } from "@smartboss/database";

import { internEmploymentIds, loadInternDailyRate } from "@/lib/day-off-quota";
import { withWorkforceTenant } from "@/modules/report_task/lib/db/workforce-calendar";
import { readSettings, withSalaryTenant } from "@/modules/salary/lib/db";
import { PERIOD_RE, bangkokToday, periodDates, periodOfDate } from "@/modules/salary/lib/types";
import { sumDays, unpaidDays, type InternDay } from "./intern-pay-calc";

/**
 * ค่าแรงเด็กฝึกงาน (ผู้ใช้ 14/12/2569): จ่ายเป็นรายสัปดาห์ตามแต่คนจ่ายจะสะดวก ไม่ล็อกรอบ ไม่ต้องอนุมัติ
 * เงิน = วันที่มีลงเวลาเข้า × ค่าแรงรายวัน (ค่าแรงรายวันของคนนั้นในระบบบุคคล ไม่มี = ค่าตั้งต้นของบริษัท)
 * ไม่หักสาย ไม่มี OT วันหยุดไม่ได้เงิน · เด็กฝึกงานรายวันไม่อยู่ในรอบเงินเดือนรายเดือนอยู่แล้ว (ข้ามคนรายวัน)
 */

export interface InternPaymentView {
  id: string;
  days: InternDay[];
  computed: number;
  amount: number;
  note: string;
  paidByName: string;
  createdAt: Date;
  voidedAt: Date | null;
  voidedByName: string | null;
}

export interface InternRow {
  employmentId: string;
  name: string;
  code: string;
  unpaid: InternDay[];
  total: number;
  payments: InternPaymentView[];
  /** ตั้งเงินเดือนรายเดือนไว้ = จ่ายในรอบเงินเดือนแล้ว ไม่จ่ายที่นี่ (กันจ่ายซ้ำ) */
  monthly: boolean;
}

export async function loadInterns(orgId: string, upTo: string): Promise<{ rows: InternRow[]; defaultRate: number }> {
  const [ids, defaultRate] = await Promise.all([internEmploymentIds(orgId), loadInternDailyRate(orgId)]);
  if (ids.length === 0) return { rows: [], defaultRate };
  const wf = await withWorkforceTenant(orgId, async (tx) => {
    const people = await tx.$queryRawUnsafe<{ id: string; code: string; name: string; monthly: boolean }[]>(
      `SELECT e.id::text AS id, e.employee_code AS code, trim(pe.first_name || ' ' || pe.last_name) AS name,
              EXISTS (SELECT 1 FROM workforce.compensation_rates c
                       WHERE c.employment_id = e.id AND c.pay_basis = 'MONTHLY'
                         AND c.effective_from <= $2::date AND (c.effective_to IS NULL OR c.effective_to >= $2::date)) AS monthly
         FROM workforce.employments e
         JOIN workforce.people pe ON pe.id = e.person_id
        WHERE e.id = ANY($1::uuid[])
        ORDER BY name`,
      ids,
      upTo,
    );
    const came = await tx.$queryRawUnsafe<{ id: string; date: string; rate: string | null }[]>(
      `SELECT ar.employment_id::text AS id, to_char(ar.work_date, 'YYYY-MM-DD') AS date, r.amount::text AS rate
         FROM workforce.attendance_results ar
         LEFT JOIN LATERAL (
           SELECT c.amount FROM workforce.compensation_rates c
            WHERE c.employment_id = ar.employment_id AND c.pay_basis = 'DAILY'
              AND c.effective_from <= ar.work_date AND (c.effective_to IS NULL OR c.effective_to >= ar.work_date)
            ORDER BY c.effective_from DESC LIMIT 1
         ) r ON true
        WHERE ar.is_current AND ar.actual_in_at IS NOT NULL
          AND ar.employment_id = ANY($1::uuid[]) AND ar.work_date <= $2::date`,
      ids,
      upTo,
    );
    return { people, came };
  });
  const payments = await prisma.internPayment.findMany({ where: { orgId, employmentId: { in: ids } }, orderBy: { createdAt: "desc" } });
  const rows = wf.people.map((p) => {
    const mine = payments
      .filter((x) => x.employmentId === p.id)
      .map((x) => ({ ...x, days: x.days as unknown as InternDay[], computed: Number(x.computed), amount: Number(x.amount) }));
    const paid = new Set(mine.filter((x) => !x.voidedAt).flatMap((x) => x.days.map((d) => d.date)));
    const attended = wf.came.filter((c) => c.id === p.id).map((c) => ({ date: c.date, rate: c.rate === null ? defaultRate : Number(c.rate) }));
    const unpaid = p.monthly ? [] : unpaidDays(attended, paid, upTo);
    return { employmentId: p.id, name: p.name, code: p.code, unpaid, total: sumDays(unpaid), payments: mine, monthly: p.monthly };
  });
  return { rows, defaultRate };
}

export interface InternRound {
  /** วันที่กดจ่าย (เวลาไทย) */
  paidOn: string;
  amount: number;
  days: InternDay[];
  note: string;
  paidByName: string;
}

export interface InternPeriod {
  /** งวดแบบเดียวกับเงินเดือน "YYYY-MM" = เดือนที่วันตัดรอบอยู่ */
  period: string;
  startsOn: string;
  endsOn: string;
  total: number;
  people: { name: string; total: number; rounds: InternRound[] }[];
}

const bangkokDate = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "Asia/Bangkok" });

/**
 * ใบสรุปต่อรอบ — ตัดรอบวันเดียวกับเงินเดือน (ปกติ 26–25) · นับตามวันที่กดจ่าย ใบที่ยกเลิกไม่นับ
 * นับทุกใบของบริษัท — คนที่เลิกติ๊กเด็กฝึกงาน/ออกไปแล้ว ยอดที่เคยจ่ายยังอยู่
 * อ่านจากตั้งค่าเงินเดือนแค่วันตัดรอบ ไม่แตะข้อมูลเงินเดือนของใคร
 */
export async function loadInternPeriod(orgId: string, wanted: string | null): Promise<InternPeriod> {
  const settings = await withSalaryTenant(orgId, (tx) => readSettings(tx, orgId));
  const period = wanted && PERIOD_RE.test(wanted) ? wanted : periodOfDate(bangkokToday(), settings.cutoffDay);
  const { startsOn, endsOn } = periodDates(period, settings.cutoffDay, settings.payDay);
  const payments = await prisma.internPayment.findMany({
    where: { orgId, voidedAt: null, createdAt: { gte: new Date(`${startsOn}T00:00:00+07:00`), lte: new Date(`${endsOn}T23:59:59.999+07:00`) } },
    orderBy: { createdAt: "asc" },
  });
  const empty = { period, startsOn, endsOn, total: 0, people: [] };
  if (payments.length === 0) return empty;
  const ids = [...new Set(payments.map((p) => p.employmentId))];
  const names = await withWorkforceTenant(orgId, (tx) =>
    tx.$queryRawUnsafe<{ id: string; name: string }[]>(
      `SELECT e.id::text AS id, trim(pe.first_name || ' ' || pe.last_name) AS name
         FROM workforce.employments e JOIN workforce.people pe ON pe.id = e.person_id
        WHERE e.id = ANY($1::uuid[])`,
      ids,
    ),
  );
  const nameOf = new Map(names.map((n) => [n.id, n.name]));
  const sum = (list: { amount: number }[]) => list.reduce((s, p) => s + Math.round(p.amount * 100), 0) / 100;
  const people = ids
    .map((id) => {
      const rounds = payments
        .filter((p) => p.employmentId === id)
        .map((p) => ({ paidOn: bangkokDate(p.createdAt), amount: Number(p.amount), days: p.days as unknown as InternDay[], note: p.note, paidByName: p.paidByName }));
      return { name: nameOf.get(id) ?? "พนักงานที่ถูกลบ", total: sum(rounds), rounds };
    })
    .sort((a, b) => a.name.localeCompare(b.name, "th"));
  return { ...empty, total: sum(people.map((p) => ({ amount: p.total }))), people };
}

/** ยอดจ่ายเด็กฝึกงานของแต่ละรอบเงินเดือน (ตามวันที่กดจ่าย) — คืนตามลำดับของรอบที่ส่งมา · null = บริษัทนี้ไม่เคยจ่าย */
export async function internTotalsFor(orgId: string, periods: { startsOn: string; endsOn: string }[]): Promise<number[] | null> {
  const payments = await prisma.internPayment.findMany({ where: { orgId, voidedAt: null }, select: { amount: true, createdAt: true } });
  if (payments.length === 0) return null;
  const rows = payments.map((p) => ({ day: bangkokDate(p.createdAt), satang: Math.round(Number(p.amount) * 100) }));
  return periods.map((p) => rows.filter((r) => r.day >= p.startsOn && r.day <= p.endsOn).reduce((s, r) => s + r.satang, 0) / 100);
}
