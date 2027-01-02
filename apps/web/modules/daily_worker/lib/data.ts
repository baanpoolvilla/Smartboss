import "server-only";
import { prisma } from "@smartboss/database";

import { readStore, writeStore } from "@/modules/report_task/lib/db/org-store";
import { withWorkforceTenant } from "@/modules/report_task/lib/db/workforce-calendar";
import { outingNameOn, outingsInRange } from "@/modules/hr/lib/outing-days";
import { readPaymentsDb, readPayRatesDb, readSettingsDb, readTimeEditsDb } from "./db";
import { WORKER_ROLE_CODE } from "../permissions";
import {
  dayPay, otOnlyAllowed, otOnlyPay,
  daysInMonth,
  hmToMin,
  judgeDay,
  judgeTimes,
  minutesToHm,
  shiftOnDate,
  type DayCell,
  type DwSettings,
  type MonthData,
  DEFAULT_DAY_HOURS,
  type OtEntry,
  type OverrideEntry,
  type PayRateEntry,
  type PaymentEntry,
  type DayMoney,
  walkLedger,
  type TimeEditEntry,
  type WeekShift,
  type WorkerMonth,
} from "./types";

/**
 * ข้อมูลของโมดูลคนงานรายวัน — อ่านตรงจากตารางของ workforce ด้วย tenant context ของบริษัท (withWorkforceTenant)
 * เพื่อให้คนที่มีแค่สิทธิ์ "ดูคนงาน" (ไม่มีสิทธิ์ HR) เปิดตารางได้ · หน้าเว็บตรวจสิทธิ์ Smartboss ก่อนเรียกเสมอ
 *
 * กติกาของคนงาน (เฉพาะบทบาท WORKER — พนักงานประจำใช้กติกาเดิม) — ผู้ใช้กำหนดใหม่ 19/10/2569:
 *   - ลงเข้าหลังเวลาเข้ากะ (ระดับนาที ไม่มีผ่อนผัน) = สาย หักเงินตามนาที
 *   - ลงเข้าแต่ไม่ลงออกในวันนั้น = ขาด (ไม่ได้ค่าแรง) · ออกก่อนเลิกกะ = กลับก่อน หักตามนาทีเหมือนสาย
 *   - วันละ 8 ชม. (พักเที่ยง 12–13 ไม่นับ) · หักนาทีละ ค่าแรงวัน÷480 · OT = ชม. × ค่าแรง÷8 × % (ตั้งค่าได้)
 *   - ค่าแรงรายวันมาจากระบบบุคคล (เงินเดือนแบบรายวัน compensation_rates DAILY) ตามวันที่มีผล
 *   - ผู้ดูแลแก้เวลาเข้า/ออกได้พร้อมเหตุผล (ไปหน้างานมา สแกนไม่ทัน) — store daily-worker-time-edits
 *   - วันที่มี OT ที่ผู้ดูแลลงไว้ไม่ดูเวลาออก (ไม่ลงออก/ออกก่อนก็ไม่ขาด ไม่หัก)
 *   - ไม่ลงเวลาและไม่ได้ลงหยุด = ไม่มา · วันหยุดนักขัตฤกษ์ไม่มีสำหรับคนงาน (ถือเป็นวันทำงาน)
 *   - "แก้เป็นมา" แบบเดิม (store daily-worker-overrides) ยังมีผล = ไม่หักสาย / มาเต็มวัน
 */

export const OT_KEY = "daily-worker-ot";
export const OVERRIDE_KEY = "daily-worker-overrides";



export async function readPayments(orgId: string): Promise<PaymentEntry[]> {
  return readPaymentsDb(orgId);
}

export async function readPayRates(orgId: string): Promise<PayRateEntry[]> {
  return readPayRatesDb(orgId);
}

// เงิน/เวลาที่แก้/ค่าแรง อยู่ในตารางของ schema daily_worker (RLS ตามบริษัท) — ดู lib/db.ts
export async function readTimeEdits(orgId: string): Promise<TimeEditEntry[]> {
  return readTimeEditsDb(orgId);
}
export async function readDwSettings(orgId: string): Promise<DwSettings> {
  return readSettingsDb(orgId);
}

export async function readOt(orgId: string) {
  const { data, version } = await readStore<OtEntry[]>(orgId, OT_KEY);
  return { list: data ?? [], version };
}
export async function readOverrides(orgId: string) {
  const { data, version } = await readStore<OverrideEntry[]>(orgId, OVERRIDE_KEY);
  return { list: data ?? [], version };
}

/** เขียน store แบบกันชนกัน — อ่านใหม่แล้วลองซ้ำเมื่อ version ไม่ตรง */
export async function updateStoreList<T>(
  orgId: string,
  key: string,
  userId: string,
  change: (list: T[]) => T[],
): Promise<void> {
  for (let attempt = 0; attempt < 4; attempt++) {
    const { data, version } = await readStore<T[]>(orgId, key);
    const result = await writeStore(orgId, key, change(data ?? []), data === null ? null : version, userId);
    if (result.ok) return;
  }
  throw new Error("บันทึกไม่สำเร็จ มีคนแก้พร้อมกัน ลองใหม่อีกครั้ง");
}

export function bangkokToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(now);
}

interface WorkerIdentity {
  userId: string;
  name: string;
  email: string | null;
  departmentId: string | null;
  departmentName: string | null;
  managed: boolean;
  chat: boolean;
  leftOn: string | null;
}

/** leftSince = รวมคนที่เลิกจ้างตั้งแต่วันนั้น (ปุ่มเลิกจ้างของโมดูลนี้ 23/12/2569) — ค่าแรงที่ค้างต้องยังหาเจอ */
async function listWorkerUsers(orgId: string, leftSince?: string): Promise<WorkerIdentity[]> {
  const users = await prisma.user.findMany({
    where: {
      orgId,
      roles: { some: { role: { code: WORKER_ROLE_CODE } } },
      ...(leftSince ? { OR: [{ isActive: true }, { workerAccess: { is: { leftOn: { gte: new Date(`${leftSince}T00:00:00Z`) } } } }] } : { isActive: true }),
    },
    select: { id: true, name: true, email: true, departmentId: true, department: { select: { name: true } }, workerAccess: { select: { managed: true, chatEnabled: true, leftOn: true } } },
    orderBy: { name: "asc" },
  });
  return users.map((u) => ({
    userId: u.id,
    name: u.name,
    email: u.email,
    departmentId: u.departmentId,
    departmentName: u.department?.name ?? null,
    managed: !!u.workerAccess?.managed,
    chat: !!u.workerAccess?.chatEnabled,
    leftOn: u.workerAccess?.leftOn ? u.workerAccess.leftOn.toISOString().slice(0, 10) : null,
  }));
}

/** ก่อนมีโมดูลนี้ — "ทุกคนที่เคยเลิกจ้าง" */
const EVER = "2000-01-01";

interface EmploymentRow {
  subject: string;
  employment_id: string;
  employee_code: string;
  shift_id: string | null;
  shift_name: string | null;
  shift_start: number | null;
  shift_end: number | null;
  shift_from: string | null;
  /** กะของแต่ละวัน จันทร์ → อาทิตย์ (ตารางประจำ) */
  week: (string | null)[] | null;
  linked: boolean;
}
interface ResultRow {
  employment_id: string;
  day: string;
  in_hm: string | null;
  out_hm: string | null;
  late: boolean;
  early: boolean;
  rest_day: boolean;
  worked_minutes: number;
  has_shift: boolean;
  /** กะของวันนั้นจริง (นาทีจากเที่ยงคืน เวลาไทย) — เปลี่ยนกะกลางเดือนแล้ววันก่อนหน้ายังใช้กะเดิม */
  sched_in: number | null;
  /** ความยาวกะ (นาที) — ข้ามคืนได้ */
  sched_len: number | null;
}
interface ShiftDefRow {
  id: string;
  start_minutes: number;
  end_minutes: number;
}
interface WageRow {
  employment_id: string;
  amount: string;
  effective_from: string;
  effective_to: string | null;
}
interface LeaveRow {
  id: string;
  employment_id: string;
  starts_on: string;
  ends_on: string;
  type_name: string;
  is_day_off: boolean;
  by_name: string | null;
  created_at: Date;
}

/** ประเภทวันหยุดตามสิทธิ์ (Day-Off) — เกณฑ์เดียวกับหน้าพนักงาน (อนุมัติอัตโนมัติ ไม่ต้องส่งรายงาน ไม่ใช่ Holiday สะสม) */
const DAY_OFF_TYPE_SQL = `lt.auto_approve AND NOT lt.requires_reports AND NOT lt.accrues_from_holidays AND lt.archived_at IS NULL`;

export async function loadMonth(orgId: string, month: string, now: Date = new Date(), leftSince: string = `${month}-01`): Promise<MonthData> {
  const total = daysInMonth(month);
  const from = `${month}-01`;
  const to = `${month}-${String(total).padStart(2, "0")}`;
  const today = bangkokToday(now);
  const workers = await listWorkerUsers(orgId, leftSince);
  const subjects = workers.map((w) => w.userId);
  // วันหยุดพิเศษบริษัทที่ให้คนงานหยุดด้วย (เลือก "เฉพาะคนงาน"/"ทุกคน") — หยุดได้ค่าแรงเต็มวัน ไม่ขึ้นไม่มา
  const outings = await outingsInRange(orgId, from, to).catch(() => []);

  const wf =
    subjects.length === 0
      ? { employments: [] as EmploymentRow[], results: [] as ResultRow[], leaves: [] as LeaveRow[], dayOffTypeId: null as string | null, shifts: [] as { id: string; name: string; start_minutes: number; end_minutes: number }[], firstIn: [] as { employment_id: string; day: string }[], wages: [] as WageRow[], weekDefs: [] as ShiftDefRow[] }
      : await withWorkforceTenant(orgId, async (tx) => {
          // สัญญาจ้างที่ยังทำงานอยู่ของแต่ละคน + กะที่มีผลวันนี้ (ตารางประจำ — ทุกวันกะเดียวกัน ดู setRecurringPatternAction)
          // ผูกคนกับทะเบียนพนักงาน: principal.person_id (ที่ระบบบุคคลใช้ตอนลงเวลา) ก่อน ไม่มีค่อยเทียบอีเมล
          // (ผู้ใช้ที่ยังไม่เคย sync ไประบบบุคคล principal ยังไม่มี/ยังไม่ผูก person — เจอจริง 2026-10-15)
          const employments = await tx.$queryRawUnsafe<EmploymentRow[]>(
            `SELECT DISTINCT ON (u.subject) u.subject, e.id::text AS employment_id, e.employee_code,
                    s.id::text AS shift_id, s.name AS shift_name, s.start_minutes AS shift_start, s.end_minutes AS shift_end, pat.shift_from, pat.week,
                    COALESCE(pe.id = p.person_id, false) AS linked
               FROM unnest($1::text[], $3::text[]) AS u(subject, email)
               LEFT JOIN workforce.principals p ON p.subject = u.subject
               JOIN workforce.people pe
                 ON pe.id = p.person_id OR (u.email <> '' AND lower(pe.email) = lower(u.email))
               JOIN workforce.employments e ON e.person_id = pe.id AND (e.status <> 'TERMINATED' OR u.subject = ANY($4::text[]))
               LEFT JOIN LATERAL (
                 SELECT COALESCE(r.monday_shift_id, r.tuesday_shift_id, r.wednesday_shift_id, r.thursday_shift_id,
                                 r.friday_shift_id, r.saturday_shift_id, r.sunday_shift_id) AS shift_id,
                        to_char(r.effective_from, 'YYYY-MM-DD') AS shift_from,
                        ARRAY[r.monday_shift_id::text, r.tuesday_shift_id::text, r.wednesday_shift_id::text, r.thursday_shift_id::text,
                              r.friday_shift_id::text, r.saturday_shift_id::text, r.sunday_shift_id::text] AS week
                   FROM workforce.recurring_work_patterns r
                  WHERE r.employment_id = e.id AND (r.effective_to IS NULL OR r.effective_to >= $2::date)
                  -- ตัวที่มีผลวันนี้ก่อน ไม่มีค่อยเอาตัวที่จะเริ่มเร็วที่สุด (ผูกกะไว้ให้เริ่มพรุ่งนี้ ไม่ใช่ "ยังไม่ผูกกะ")
                  ORDER BY (r.effective_from <= $2::date) DESC,
                           CASE WHEN r.effective_from <= $2::date THEN r.effective_from END DESC NULLS LAST,
                           r.effective_from ASC
                  LIMIT 1
               ) pat ON true
               LEFT JOIN workforce.shift_definitions s ON s.id = pat.shift_id
              ORDER BY u.subject, (pe.id = p.person_id) DESC NULLS LAST, e.hired_on DESC`,
            subjects,
            today,
            workers.map((w) => w.email ?? ""),
            workers.filter((w) => w.leftOn).map((w) => w.userId),
          );
          const ids = employments.map((e) => e.employment_id);
          if (ids.length === 0) return { employments, results: [], leaves: [], dayOffTypeId: null, shifts: [], firstIn: [], wages: [] as WageRow[], weekDefs: [] as ShiftDefRow[] };
          // วันแรกที่ลงเวลาจริงของแต่ละคน (ทั้งประวัติ) — ก่อนวันนั้นไม่นับ "ไม่มา" (ยังไม่เริ่มใช้ระบบ/ยังไม่เริ่มงาน)
          const firstIn = await tx.$queryRawUnsafe<{ employment_id: string; day: string }[]>(
            `SELECT employment_id::text AS employment_id, to_char(min(work_date), 'YYYY-MM-DD') AS day
               FROM workforce.attendance_results
              WHERE is_current AND actual_in_at IS NOT NULL AND employment_id = ANY($1::uuid[])
              GROUP BY employment_id`,
            ids,
          );
          const results = await tx.$queryRawUnsafe<ResultRow[]>(
            `SELECT ar.employment_id::text AS employment_id, to_char(ar.work_date, 'YYYY-MM-DD') AS day,
                    to_char(ar.actual_in_at AT TIME ZONE 'Asia/Bangkok', 'HH24:MI') AS in_hm,
                    to_char(ar.actual_out_at AT TIME ZONE 'Asia/Bangkok', 'HH24:MI') AS out_hm,
                    (ar.actual_in_at IS NOT NULL AND ar.scheduled_in_at IS NOT NULL
                       AND date_trunc('minute', ar.actual_in_at) > ar.scheduled_in_at) AS late,
                    (ar.actual_out_at IS NOT NULL AND ar.scheduled_out_at IS NOT NULL
                       AND date_trunc('minute', ar.actual_out_at) < ar.scheduled_out_at) AS early,
                    ar.is_rest_day AS rest_day, ar.worked_minutes, (ar.shift_id IS NOT NULL) AS has_shift,
                    (EXTRACT(HOUR FROM ar.scheduled_in_at AT TIME ZONE 'Asia/Bangkok') * 60
                       + EXTRACT(MINUTE FROM ar.scheduled_in_at AT TIME ZONE 'Asia/Bangkok'))::int AS sched_in,
                    (EXTRACT(EPOCH FROM (ar.scheduled_out_at - ar.scheduled_in_at)) / 60)::int AS sched_len
               FROM workforce.attendance_results ar
              WHERE ar.is_current AND ar.employment_id = ANY($1::uuid[])
                AND ar.work_date BETWEEN $2::date AND $3::date`,
            ids,
            from,
            to,
          );
          const leaves = await tx.$queryRawUnsafe<LeaveRow[]>(
            `SELECT l.id::text AS id, l.employment_id::text AS employment_id,
                    to_char(l.starts_on, 'YYYY-MM-DD') AS starts_on, to_char(l.ends_on, 'YYYY-MM-DD') AS ends_on,
                    lt.name AS type_name, (${DAY_OFF_TYPE_SQL}) AS is_day_off,
                    pr.display_name AS by_name, l.created_at
               FROM workforce.leave_requests l
               JOIN workforce.leave_types lt ON lt.id = l.leave_type_id
               LEFT JOIN workforce.principals pr ON pr.id = l.created_by
              WHERE l.status = 'APPROVED' AND l.employment_id = ANY($1::uuid[])
                AND l.starts_on <= $3::date AND l.ends_on >= $2::date`,
            ids,
            from,
            to,
          );
          const types = await tx.$queryRawUnsafe<{ id: string }[]>(
            `SELECT lt.id::text AS id FROM workforce.leave_types lt WHERE ${DAY_OFF_TYPE_SQL}
              ORDER BY (lower(lt.name) LIKE '%day%off%') DESC, lt.created_at ASC LIMIT 1`,
          );
          const shifts = await tx.$queryRawUnsafe<{ id: string; name: string; start_minutes: number; end_minutes: number }[]>(
            `SELECT id::text AS id, name, start_minutes, end_minutes FROM workforce.shift_definitions
              WHERE status = 'ACTIVE' AND rest_day = false ORDER BY start_minutes, name`,
          );
          // ค่าแรงรายวันที่มีผลในเดือนนี้ (HR → พนักงาน → เงินเดือน แบบรายวัน) — ปรับกลางเดือนได้หลายช่วง
          const wages = await tx
            .$queryRawUnsafe<WageRow[]>(
              `SELECT employment_id::text AS employment_id, amount::text AS amount,
                      to_char(effective_from, 'YYYY-MM-DD') AS effective_from, to_char(effective_to, 'YYYY-MM-DD') AS effective_to
                 FROM workforce.compensation_rates
                WHERE pay_basis = 'DAILY' AND employment_id = ANY($1::uuid[])
                  AND effective_from <= $3::date AND (effective_to IS NULL OR effective_to >= $2::date)
                ORDER BY effective_from DESC`,
              ids,
              from,
              to,
            );
          // เวลาของกะที่ตารางประจำอ้างถึง (รวมกะที่ปิดใช้แล้ว) — ใช้หากะของแต่ละวันในสัปดาห์
          const weekIds = [...new Set(employments.flatMap((e) => e.week ?? []).filter((id): id is string => !!id))];
          const weekDefs =
            weekIds.length === 0
              ? []
              : await tx.$queryRawUnsafe<ShiftDefRow[]>(
                  `SELECT id::text AS id, start_minutes, end_minutes FROM workforce.shift_definitions WHERE id = ANY($1::uuid[])`,
                  weekIds,
                );
          return { employments, results, leaves, dayOffTypeId: types[0]?.id ?? null, shifts, firstIn, wages, weekDefs };
        });

  const [{ list: ot }, { list: overrides }, edits, settings, rates] = await Promise.all([
    readOt(orgId),
    readOverrides(orgId),
    readTimeEdits(orgId),
    readDwSettings(orgId),
    readPayRates(orgId),
  ]);
  // เรทที่ตั้งในโมดูลนี้ (ล่าสุดที่เริ่มก่อน/ตรงวันนั้น) — ไม่มีค่อยใช้เงินเดือนแบบรายวันในระบบบุคคล
  const rateOn = (employmentId: string, date: string): PayRateEntry | null =>
    rates
      .filter((r) => r.employmentId === employmentId && r.from <= date)
      .sort((a, b) => (a.from === b.from ? b.at.localeCompare(a.at) : b.from.localeCompare(a.from)))[0] ?? null;
  const wageOn = (employmentId: string, date: string): number | null => {
    const own = rateOn(employmentId, date);
    if (own) return own.dailyWage;
    const w = wf.wages.find((r) => r.employment_id === employmentId && r.effective_from <= date && (!r.effective_to || r.effective_to >= date));
    return w ? Number(w.amount) : null;
  };
  // ทุกคนเท่ากัน (otPerPerson ปิด) = ไม่สน % รายคน
  const ownPct = (p: number | null | undefined): number | null => (settings.otPerPerson ? (p ?? null) : null);
  // อัตราที่เลือกในใบ OT (ใบที่อนุมัติตอนยังไม่ตั้งค่าแรง) มาก่อนอัตราของคนงาน
  const withOtPercent = <T extends { otPercent: number; otFromCompany: boolean }>(r: T | undefined, pct?: number): T | undefined => (r && pct ? { ...r, otPercent: pct, otFromCompany: false } : r);
  const otPercentOn = (employmentId: string, date: string): number => ownPct(rateOn(employmentId, date)?.otPercent) ?? settings.otPercent;
  const dayHoursOn = (employmentId: string, date: string): number => rateOn(employmentId, date)?.dayHours ?? DEFAULT_DAY_HOURS;
  const rateSourceOn = (employmentId: string, date: string): DayCell["rate"] => {
    const own = rateOn(employmentId, date);
    if (own) {
      return { wage: own.dailyWage, otPercent: ownPct(own.otPercent) ?? settings.otPercent, dayHours: own.dayHours ?? DEFAULT_DAY_HOURS, origin: "module", byName: own.byName, from: own.from, otFromCompany: ownPct(own.otPercent) === null };
    }
    const w = wf.wages.find((r) => r.employment_id === employmentId && r.effective_from <= date && (!r.effective_to || r.effective_to >= date));
    return w ? { wage: Number(w.amount), otPercent: settings.otPercent, dayHours: DEFAULT_DAY_HOURS, origin: "hr", byName: null, from: w.effective_from, otFromCompany: true } : undefined;
  };
  const empBySubject = new Map(wf.employments.map((e) => [e.subject, e]));
  const defById = new Map(wf.weekDefs.map((d) => [d.id, d]));
  const weekOf = (e: EmploymentRow | null): WeekShift[] | null => {
    if (!e?.week || !e.shift_id) return null;
    return e.week.map((id) => {
      const d = id ? defById.get(id) : undefined;
      return d ? { id: d.id, start: d.start_minutes, end: d.end_minutes } : null;
    });
  };
  const firstInByEmp = new Map(wf.firstIn.map((f) => [f.employment_id, f.day]));

  // วันอ้างอิงของ "ค่าแรงตอนนี้" — เดือนนี้ = วันนี้ · เดือนก่อน = สิ้นเดือนนั้น · เดือนหน้า = วันที่ 1
  const refDay = today < from ? from : today > to ? to : today;
  const rows: WorkerMonth[] = workers.map((w) => {
    const emp = empBySubject.get(w.userId) ?? null;
    const week = weekOf(emp);
    const cells: Record<number, DayCell> = {};
    if (emp) {
      const res = new Map(wf.results.filter((r) => r.employment_id === emp.employment_id).map((r) => [r.day, r]));
      // ยังไม่เคยลงเวลาเลย = ยังไม่เริ่ม ไม่นับไม่มาสักวัน · เริ่มแล้ว = นับตั้งแต่วันแรกที่ลงเวลา
      const started = firstInByEmp.get(emp.employment_id) ?? null;
      for (let d = 1; d <= total; d++) {
        const date = `${month}-${String(d).padStart(2, "0")}`;
        const cell: DayCell = { s: "" };
        const r = res.get(date);
        const leave = wf.leaves.find((l) => l.employment_id === emp.employment_id && l.starts_on <= date && l.ends_on >= date);
        const otEntry = ot.find((o) => o.employmentId === emp.employment_id && o.date === date);
        const ov = overrides.find((o) => o.employmentId === emp.employment_id && o.date === date);
        const ed = edits.find((e) => e.employmentId === emp.employment_id && e.date === date);
        // เวลาที่ใช้คิด = ที่ผู้ดูแลแก้ (ถ้ามี) ไม่งั้นเวลาที่สแกนจริง
        const inAt = ed?.inAt ?? r?.in_hm ?? null;
        const outAt = ed?.outAt ?? r?.out_hm ?? null;
        if (ed) {
          cell.edit = { inAt: ed.inAt, outAt: ed.outAt, scannedIn: r?.in_hm ?? null, scannedOut: r?.out_hm ?? null, reason: ed.reason, byName: ed.byName, at: ed.at };
        }
        // กะของวันนั้น (จากผลลงเวลาของวันนั้น) ก่อน ไม่มีค่อยใช้กะปัจจุบัน — เปลี่ยนกะกลางเดือนแล้ววันเก่าไม่ถูกตัดสินด้วยกะใหม่
        // ไม่มีผลลงเวลาของวันนั้น = กะของวันนั้นตามตารางประจำ (แยกรายวันได้ เช่น อาทิตย์เข้า 09:00)
        const planned = shiftOnDate({ week, shiftStart: emp.shift_start, shiftEnd: emp.shift_end }, date);
        const dayStart = r?.sched_in ?? planned.start;
        const dayEnd = r?.sched_in != null && r.sched_len != null ? r.sched_in + r.sched_len : planned.end;
        if (inAt) {
          cell.inAt = inAt;
          if (outAt) cell.outAt = outAt;
          const j = judgeDay({
            date,
            today,
            inAt,
            outAt,
            shiftStart: dayStart,
            shiftEnd: dayEnd,
            otMinutes: otEntry?.minutes ?? null,
            otAmount: otEntry?.amount ?? null,
            legacyOverride: !!ov,
            wage: wageOn(emp.employment_id, date),
            otPercent: otEntry?.percent ?? otPercentOn(emp.employment_id, date),
            dayHours: dayHoursOn(emp.employment_id, date),
            otOnly: otOnlyAllowed(otEntry),
            otStart: otEntry?.start ?? null,
            otEnd: otEntry?.end ?? null,
            offDay: !!leave || !!r?.rest_day,
          });
          cell.s = j.s;
          if (j.lateMin > 0) cell.lateMin = j.lateMin;
          if (j.earlyMin > 0) {
            cell.early = true;
            cell.earlyMin = j.earlyMin;
          }
          if (j.s !== "x") cell.workedMin = j.workedMin;
          if (j.pay) {
            cell.pay = j.pay;
            cell.rate = withOtPercent(rateSourceOn(emp.employment_id, date), otEntry?.percent);
          }
          if (dayStart !== null && dayEnd !== null) cell.shift = { start: dayStart, end: dayEnd };
          if (ov && r?.late) cell.override = { reason: ov.reason, byName: ov.byName, at: ov.at };
        } else if (leave) {
          cell.s = leave.is_day_off ? "o" : "l";
        } else if (r?.rest_day) {
          cell.s = "r";
        } else if (outingNameOn(outings, emp.employment_id, date) !== undefined) {
          cell.s = "r";
          cell.special = outingNameOn(outings, emp.employment_id, date);
          const wage = wageOn(emp.employment_id, date);
          if (wage !== null) {
            // วันหยุดทั้งบริษัทได้ค่าแรงเต็ม — ถูกเรียกมาทำ OT ได้ค่า OT เพิ่ม
            const extra = otOnlyAllowed(otEntry) ? otEntry : undefined;
            cell.pay = dayPay(wage, 0, extra?.minutes ?? 0, extra?.percent ?? otPercentOn(emp.employment_id, date), extra?.amount ?? null, dayHoursOn(emp.employment_id, date));
            cell.rate = withOtPercent(rateSourceOn(emp.employment_id, date), extra?.percent);
          }
        } else if (ov) {
          // ไม่ได้ลงเวลา (ลืมลง/ลงไม่ติด) แต่ผู้ดูแลยืนยันว่ามา (แบบเดิม) = มาเต็มวัน
          cell.s = "m";
          cell.override = { reason: ov.reason, byName: ov.byName, at: ov.at };
          const wage = wageOn(emp.employment_id, date);
          if (wage !== null) {
            cell.pay = dayPay(wage, 0, otEntry?.minutes ?? 0, otEntry?.percent ?? otPercentOn(emp.employment_id, date), otEntry?.amount ?? null, dayHoursOn(emp.employment_id, date));
            cell.rate = withOtPercent(rateSourceOn(emp.employment_id, date), otEntry?.percent);
          }
        } else if (date < today) {
          // "ไม่มา" เฉพาะวันที่มีกะจริงในวันนั้น — ก่อนเริ่มกะ/ก่อนเริ่มงานไม่นับ (เจอจริง: 9–14 ต.ค. ขึ้นไม่มา ทั้งที่กะเริ่ม 15)
          cell.s = r?.has_shift && started !== null && date >= started && !(w.leftOn && date > w.leftOn) ? "n" : "";
        }
        // ไม่ได้ลงเวลาแต่มี OT = เข้ามาเฉพาะ OT: จ่ายค่า OT อย่างเดียว ไม่ขึ้น "ไม่มา"
        if (!inAt && !cell.pay && !ov && otEntry && otOnlyAllowed(otEntry)) {
          if (cell.s === "n") cell.s = "";
          const wage = wageOn(emp.employment_id, date);
          if (wage !== null) {
            cell.pay = otOnlyPay(wage, otEntry.minutes, otEntry.percent ?? otPercentOn(emp.employment_id, date), otEntry.amount ?? null, dayHoursOn(emp.employment_id, date));
            cell.rate = withOtPercent(rateSourceOn(emp.employment_id, date), otEntry.percent);
          }
        }
        if (leave) {
          cell.leave = { id: leave.id, name: leave.type_name, dayOff: leave.is_day_off, byName: leave.by_name, at: new Date(leave.created_at).toISOString() };
        }
        if (otEntry) cell.ot = { id: otEntry.id, start: otEntry.start, end: otEntry.end, minutes: otEntry.minutes, note: otEntry.note, byName: otEntry.byName, ...(otEntry.amount !== undefined ? { amount: otEntry.amount, amountByName: otEntry.amountByName, ...(otEntry.amountNote ? { amountNote: otEntry.amountNote } : {}) } : {}), ...(otEntry.percent ? { percent: otEntry.percent } : {}) };
        if (cell.s || cell.leave || cell.ot) cells[d] = cell;
      }
    }
    return {
      ...w,
      startedOn: emp ? (firstInByEmp.get(emp.employment_id) ?? null) : null,
      employmentId: emp?.employment_id ?? null,
      employeeCode: emp?.employee_code ?? null,
      shiftId: emp?.shift_id ?? null,
      shiftName: emp?.shift_name ?? null,
      shiftStart: emp?.shift_start ?? null,
      shiftEnd: emp?.shift_end ?? null,
      week,
      shiftFrom: emp?.shift_from && emp.shift_from > today ? emp.shift_from : null,
      // ค่าแรงที่มีผลวันนี้ (ดูเดือนก่อน = ณ สิ้นเดือนนั้น)
      dailyWage: emp ? wageOn(emp.employment_id, refDay) : null,
      dayHours: emp ? dayHoursOn(emp.employment_id, refDay) : DEFAULT_DAY_HOURS,
      otPercent: emp ? (rateOn(emp.employment_id, refDay)?.otPercent ?? null) : null,
      cells,
    };
  });

  const unlinkedUserIds = wf.employments.filter((e) => !e.linked).map((e) => e.subject);
  return { month, days: total, today, unlinkedUserIds, workers: rows, otPercent: settings.otPercent, otPerPerson: settings.otPerPerson, dayOffTypeId: wf.dayOffTypeId, shifts: wf.shifts.map((s) => ({ id: s.id, name: s.name, start: s.start_minutes, end: s.end_minutes })) };
}

/** สรุปของคนหนึ่งในเดือนนั้น — ใช้ทั้งตารางสรุป, Excel และหน้า "เดือนนี้ของฉัน" */
export function summarize(w: WorkerMonth) {
  let present = 0, late = 0, lateMin = 0, absent = 0, early = 0, earlyMin = 0, noShow = 0, off = 0, leave = 0, otMinutes = 0;
  let wage = 0, deduct = 0, otPay = 0, total = 0, paidDays = 0, unpaidDays = 0;
  for (const c of Object.values(w.cells)) {
    if (c.s === "m" || c.s === "s") present++;
    if (c.s === "s") late++;
    lateMin += c.lateMin ?? 0;
    if (c.s === "x") absent++;
    if (c.early) early++;
    earlyMin += c.earlyMin ?? 0;
    if (c.s === "n") noShow++;
    if (c.s === "o") off++;
    if (c.s === "l") leave++;
    if (c.ot) otMinutes += c.ot.minutes;
    if (c.pay) {
      if (c.pay.wage > 0) paidDays++; // วันมาเฉพาะ OT ไม่นับเป็นวันได้ค่าแรง
      wage += c.pay.wage;
      deduct += c.pay.deduct;
      otPay += c.pay.ot;
      total += c.pay.total;
    } else if (c.s === "m" || c.s === "s") {
      // มาแต่คิดเงินไม่ได้ (ยังไม่ตั้งค่าแรง / วันนี้ยังไม่ลงออก)
      unpaidDays++;
    }
  }
  const r2 = (n: number) => Math.round(n * 100) / 100;
  return {
    present, late, lateMin, absent, early, earlyMin, noShow, off, leave, otMinutes,
    pay: { wage: r2(wage), deduct: r2(deduct), ot: r2(otPay), total: r2(total), paidDays, unpaidDays },
  };
}

/** คนงานคนนี้ (ผู้ใช้ที่ล็อกอิน) — null ถ้าไม่ใช่คนงาน */
export async function loadMyMonth(orgId: string, userId: string, month: string) {
  const isWorker = await prisma.userRole.count({ where: { userId, role: { code: WORKER_ROLE_CODE } } });
  if (!isWorker) return null;
  const data = await loadMonth(orgId, month);
  const me = data.workers.find((w) => w.userId === userId);
  if (!me) return null;
  return { month, today: data.today, worker: me, summary: summarize(me) };
}

export interface DayRow {
  userId: string;
  name: string;
  employeeCode: string | null;
  employmentId: string | null;
  shift: string | null;
  inAt: string | null;
  outAt: string | null;
  /** วิธีลงเวลาครั้งแรก — MOBILE / DEVICE (สแกนนิ้ว) / อื่น ๆ */
  source: string | null;
  /** m=มาตรงเวลา s=สาย x=ขาด (ไม่ลงออก) n=ไม่มา o=หยุด l=ลา r=หยุดกะ w=ยังไม่มา (วันนี้ ยังไม่ถึงเลิกกะ) ns=ยังไม่ผูกกะ */
  status: "m" | "s" | "x" | "n" | "o" | "l" | "r" | "w" | "ns" | "none";
  early: boolean;
  lateMin: number;
  cell: DayCell | null;
}

/**
 * ลงเวลาของคนงานวันเดียว — เวลาเข้า/ออกอ่านจากการลงเวลาจริง (raw_time_events) ทันที ไม่ต้องรอระบบคำนวณผล
 * สถานะใช้กติกาเดียวกับตาราง (เข้าหลังเวลาเข้ากะ = สาย · ไม่ลงออก = ขาด · ออกก่อนเลิกกะ = กลับก่อน · OT ที่ลงไว้ไม่ดูเวลาออก)
 */
export async function loadDay(orgId: string, date: string, now: Date = new Date()) {
  const month = await loadMonth(orgId, date.slice(0, 7), now, date);
  const day = Number(date.slice(8, 10));
  const ids = month.workers.map((w) => w.employmentId).filter((x): x is string => !!x);
  const events =
    ids.length === 0
      ? []
      : await withWorkforceTenant(orgId, (tx) =>
          tx.$queryRawUnsafe<{ employment_id: string; hm: string; source_type: string }[]>(
            `SELECT employment_id::text AS employment_id, source_type,
                    to_char(captured_at AT TIME ZONE 'Asia/Bangkok', 'HH24:MI') AS hm
               FROM workforce.raw_time_events
              WHERE employment_id = ANY($1::uuid[]) AND status = 'ACCEPTED'
                AND (captured_at AT TIME ZONE 'Asia/Bangkok')::date = $2::date
              ORDER BY captured_at`,
            ids,
            date,
          ),
        ).catch(() => []);
  const nowHm = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Bangkok", hour: "2-digit", minute: "2-digit", hour12: false }).format(now);
  const toMin = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5));

  const rows: DayRow[] = month.workers.map((w) => {
    const cell = w.cells[day] ?? null;
    const mine = events.filter((e) => e.employment_id === w.employmentId);
    const inAt = cell?.inAt ?? mine[0]?.hm ?? null;
    const outAt = cell?.outAt ?? (mine.length > 1 ? mine[mine.length - 1]!.hm : null);
    // กะของวันที่ดู (แยกรายวันได้) — ผลลงเวลามีกะของวันนั้นแล้วใช้ตัวนั้นก่อน
    const planned = cell?.shift ?? shiftOnDate(w, date);
    const sStart = planned.start;
    const sEnd = planned.end;
    const shift = w.shiftId && sStart !== null ? `${minutesToHm(sStart)}–${minutesToHm(sEnd)}` : null;
    let status: DayRow["status"];
    if (cell?.s === "o" || cell?.s === "l" || cell?.s === "r") status = cell.s;
    else if (cell?.override) status = "m";
    // มาเฉพาะ OT: ไม่ใช่วันทำงาน ไม่ขึ้นมา/สาย/ไม่มา
    else if (cell && cell.s === "" && cell.ot && (cell.inAt || date < month.today || (sEnd !== null && toMin(nowHm) > sEnd % 1440))) status = "none";
    else if (inAt) {
      if (cell?.s === "m" || cell?.s === "s" || cell?.s === "x") status = cell.s;
      else if (sStart === null) status = "m";
      else status = toMin(inAt) > sStart % 1440 ? "s" : "m";
    } else if (!w.shiftId) status = "ns";
    // วันก่อนหน้า: ไม่มา เฉพาะวันที่มีกะจริง (ก่อนเริ่มกะ = ไม่มีกะวันนั้น)
    else if (date < month.today) status = cell?.s === "n" ? "n" : "none";
    else if (date > month.today) status = "w";
    // ยังไม่เคยลงเวลาเลย = ยังไม่เริ่ม — เลิกกะแล้วก็ยังไม่นับไม่มา
    else status = w.startedOn !== null && sEnd !== null && toMin(nowHm) > sEnd % 1440 ? "n" : "w";
    const early =
      !!cell?.early ||
      (!cell?.ot && !!outAt && sEnd !== null && sEnd < 1440 && toMin(outAt) < sEnd && (date < month.today || mine.length > 1));
    return {
      userId: w.userId,
      name: w.name,
      employeeCode: w.employeeCode,
      employmentId: w.employmentId,
      shift,
      inAt,
      outAt,
      source: mine[0]?.source_type ?? null,
      status,
      early,
      lateMin: cell?.lateMin ?? (status === "s" && inAt && sStart !== null ? judgeTimes(sStart, sEnd ?? sStart, toMin(inAt), null).lateMin : 0),
      cell,
    };
  });
  return { date, today: month.today, rows, unlinkedUserIds: month.unlinkedUserIds };
}

/**
 * employment ของคนงานทั้งหมดในบริษัท — ใช้ซ่อนคนงานจากหน้า HR → ภาพรวม (ไปดูที่ "คนงานรายวัน" แทน)
 * ผูกแบบเดียวกับตาราง: principal.person_id ก่อน ไม่มีค่อยเทียบอีเมล · อ่านไม่ได้ = ว่าง (หน้า HR แสดงทุกคนเหมือนเดิม)
 */
export async function workerEmploymentIds(orgId: string): Promise<Set<string>> {
  const workers = await listWorkerUsers(orgId, EVER);
  if (workers.length === 0) return new Set();
  const rows = await withWorkforceTenant(orgId, (tx) =>
    tx.$queryRawUnsafe<{ id: string }[]>(
      `SELECT DISTINCT e.id::text AS id
         FROM unnest($1::text[], $2::text[]) AS u(subject, email)
         LEFT JOIN workforce.principals p ON p.subject = u.subject
         JOIN workforce.people pe ON pe.id = p.person_id OR (u.email <> '' AND lower(pe.email) = lower(u.email))
         JOIN workforce.employments e ON e.person_id = pe.id`,
      workers.map((w) => w.userId),
      workers.map((w) => w.email ?? ""),
    ),
  ).catch(() => []);
  return new Set(rows.map((r) => r.id));
}

/* ───────────── บัญชีค้างจ่าย ───────────── */

export interface WorkerMoney {
  worker: WorkerMonth;
  /** ยกมาจากสิ้นเดือนก่อน */
  opening: number;
  days: DayMoney[];
  earned: number;
  paid: number;
  closing: number;
}

const monthOf = (date: string) => date.slice(0, 7);
function addMonths(month: string, n: number): string {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}
function monthDates(month: string, today: string): string[] {
  const total = daysInMonth(month);
  const out: string[] = [];
  for (let d = 1; d <= total; d++) {
    const date = `${month}-${String(d).padStart(2, "0")}`;
    if (date > today) break;
    out.push(date);
  }
  return out;
}
function earnMap(w: WorkerMonth, month: string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [d, c] of Object.entries(w.cells)) if (c.pay) out[`${month}-${String(d).padStart(2, "0")}`] = c.pay.total;
  return out;
}

/**
 * เงินของคนงานทุกคนในเดือน `month` — ยกมาคิดจากเดือนก่อนหน้าทีละเดือน (ย้อนไม่เกิน 12 เดือน
 * นับจากเดือนแรกที่มีการลงเวลาหรือการจ่าย) · ตัวเลขทุกหน้าที่เกี่ยวกับเงินมาจากฟังก์ชันนี้ที่เดียว
 */
export async function loadMoney(orgId: string, month: string, now: Date = new Date()) {
  const [data, payments, edits] = await Promise.all([loadMonth(orgId, month, now, EVER), readPayments(orgId), readTimeEdits(orgId)]);
  const today = data.today;
  const firstMonths = [
    ...payments.map((p) => monthOf(p.date)),
    // บริษัทที่ยังไม่มีเครื่องสแกน: วันแรกมาจากการติ๊กของหัวหน้า ไม่มีการลงเวลาจริงให้ดู
    ...edits.map((e) => monthOf(e.date)),
    ...data.workers.map((w) => (w.startedOn ? monthOf(w.startedOn) : null)).filter((x): x is string => !!x),
  ].filter((m) => m < month);
  let start = firstMonths.length ? firstMonths.sort()[0]! : month;
  if (start < addMonths(month, -12)) start = addMonths(month, -12);

  // ยกมา: เดินเดือนก่อนหน้าทีละเดือน
  const opening = new Map<string, number>();
  for (let m = start; m < month; m = addMonths(m, 1)) {
    const prev = await loadMonth(orgId, m, now, EVER);
    for (const w of prev.workers) {
      if (!w.employmentId) continue;
      const mine = payments.filter((p) => p.employmentId === w.employmentId && monthOf(p.date) === m);
      const days = walkLedger(opening.get(w.employmentId) ?? 0, monthDates(m, today), earnMap(w, m), mine);
      opening.set(w.employmentId, days.length ? days[days.length - 1]!.balance : (opening.get(w.employmentId) ?? 0));
    }
  }

  const r2 = (n: number) => Math.round(n * 100) / 100;
  const money = new Map<string, WorkerMoney>();
  for (const w of data.workers) {
    if (!w.employmentId) continue;
    const open = opening.get(w.employmentId) ?? 0;
    const mine = payments.filter((p) => p.employmentId === w.employmentId && monthOf(p.date) === month);
    const days = walkLedger(open, monthDates(month, today), earnMap(w, month), mine);
    money.set(w.employmentId, {
      worker: w,
      opening: open,
      days,
      earned: r2(days.reduce((s, d) => s + d.earned, 0)),
      paid: r2(days.reduce((s, d) => s + d.paid, 0)),
      closing: days.length ? days[days.length - 1]!.balance : open,
    });
  }
  // คนที่เลิกจ้างก่อนเดือนนี้ เหลือให้เห็นเฉพาะคนที่ยังมียอดค้างหรือเพิ่งจ่ายในเดือนนี้
  const gone = data.workers.filter((w) => {
    const m = w.employmentId ? money.get(w.employmentId) : undefined;
    return !!w.leftOn && w.leftOn < `${month}-01` && !(m && (Math.abs(m.closing) >= 0.01 || Math.abs(m.opening) >= 0.01 || m.paid > 0));
  });
  for (const w of gone) if (w.employmentId) money.delete(w.employmentId);
  data.workers = data.workers.filter((w) => !gone.includes(w));
  return { data, money, payments: payments.filter((p) => monthOf(p.date) === month) };
}
