import "server-only";
import { prisma } from "@smartboss/database";

import type { CalendarEvent } from "../../types";

/**
 * ปฏิทินการลาและวันหยุด — อ่านจาก workforce ซึ่งเป็นเจ้าของข้อมูลจริง
 *
 * ทำไม: เดิมโมดูลนี้เก็บการลาของตัวเองใน store `leaves` ทำให้มีข้อมูลการลาสองชุด
 * และ **เงินเดือนคำนวณจากชุดของ workforce เท่านั้น** ⇒ ถ้าใครกรอกลาผิดที่
 * ปฏิทินกับสลิปเงินเดือนจะไม่ตรงกัน โดยไม่มีอะไรเตือน
 *
 * ตอนนี้ปฏิทินอ่านจากแหล่งเดียวกับที่ใช้คิดเงิน — การยื่นลายังทำที่โมดูลบุคคล
 * (/hr) เพราะที่นั่นมีสายอนุมัติและสมุดสิทธิ์การลาที่นี่ไม่มี
 *
 * ── การเข้าถึงข้อมูล ──
 * tenant ของ workforce ใช้ id เดียวกับ core.organizations (ดู wf:sync)
 * จึงตั้ง tenant context ได้ตรง ๆ แล้วให้ RLS ทำงานตามปกติ — ไม่ใช้ทางลัด
 * ข้าม RLS เพราะที่นี่รู้ว่าเป็นบริษัทไหน (ต่างจาก cron ที่ต้องวิ่งข้ามบริษัท)
 */

interface LeaveRow {
  id: string;
  user_id: string | null;
  starts_on: Date;
  ends_on: Date;
  status: string;
  leave_type_name: string | null;
  display_label: string | null;
  half_day_start: boolean | null;
  half_day_end: boolean | null;
  auto_approve: boolean | null;
  requires_reports: boolean | null;
}

interface HolidayRow {
  id: string;
  holiday_date: Date;
  name: string;
}

interface OvertimeRow {
  id: string;
  user_id: string | null;
  work_date: Date;
  ot_category: string;
  approved_minutes: number;
}

/** client ภายใน transaction ของ Prisma — ตัดเมธอดที่เรียกในนั้นไม่ได้ออก */
type PrismaTx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

/** อ่านโดยตั้ง tenant context ให้ RLS บังคับตามปกติ */
export async function withWorkforceTenant<T>(
  orgId: string,
  run: (tx: PrismaTx) => Promise<T>
): Promise<T> {
  return prisma.$transaction(async (tx) => {
    // SET LOCAL ผูกกับ transaction จึงหมดผลเองเมื่อจบ ไม่รั่วไปคำขออื่น
    await tx.$executeRawUnsafe("SET LOCAL ROLE workforce_app");
    await tx.$executeRaw`SELECT set_config('workforce.tenant_id', ${orgId}, true)`;
    return run(tx);
  });
}

const iso = (d: Date) => new Date(d).toISOString().slice(0, 10);

/**
 * วันถัดจากวันสุดท้าย — `CalendarEvent.end` ของโมดูลนี้เป็นแบบ **ไม่รวมวันนั้น**
 * (เหมือน FullCalendar) ทุกที่: วันหยุดในตัวของไทย (data/thai-holidays.ts),
 * ตัวนับวันลา (leave-summary-panel) และตัวยกเว้นการส่งรายงาน
 * (report-feed-exemptions) คิดแบบนั้นหมด
 *
 * ของ workforce เก็บเป็นวันสุดท้ายจริง ๆ (รวมวันนั้น) — เดิมส่งต่อมาดื้อ ๆ
 * ผลคือใบลาวันเดียว (ซึ่งตอนนี้คือทุกใบ เพราะ submitLeaveAction ยิงทีละวัน)
 * ได้ start = end ⇒ ช่วง [start, end) ว่างเปล่า ⇒ **คนที่ลายังถูกนับว่าไม่ส่ง
 * รายงานในวันที่ลา** และวันหยุดบริษัทก็ไม่ยกเว้นให้ใคร ส่วนใบที่กินหลายวัน
 * ก็หายไปวันสุดท้ายบนปฏิทิน
 */
function endExclusive(d: Date): string {
  const next = new Date(d);
  next.setUTCDate(next.getUTCDate() + 1);
  return iso(next);
}

/**
 * การลาที่อนุมัติแล้วในช่วงวันที่กำหนด
 *
 * เอาเฉพาะที่อนุมัติแล้ว — คำขอที่ยังรออนุมัติไม่ควรขึ้นปฏิทินทีมเหมือนเป็นเรื่องแน่นอน
 */
export async function listLeaveEvents(
  orgId: string,
  from: string,
  to: string
): Promise<CalendarEvent[]> {
  const rows = await withWorkforceTenant(orgId, (tx) =>
    tx.$queryRaw<LeaveRow[]>`
      SELECT lr.id,
             p.subject        AS user_id,
             lr.starts_on,
             lr.ends_on,
             lr.status,
             lt.name          AS leave_type_name,
             lr.display_label,
             lr.half_day_start,
             lr.half_day_end,
             lt.auto_approve  AS auto_approve,
             lt.requires_reports AS requires_reports
      FROM workforce.leave_requests lr
      LEFT JOIN workforce.employments e ON e.id = lr.employment_id
      LEFT JOIN workforce.principals  p ON p.person_id = e.person_id
      LEFT JOIN workforce.leave_types lt ON lt.id = lr.leave_type_id
      WHERE lr.status = 'APPROVED'
        AND lr.starts_on <= ${to}::date
        AND lr.ends_on   >= ${from}::date
      ORDER BY lr.starts_on
      LIMIT 1000
    `
  );

  return rows.map((r) => {
    const half = r.half_day_start || r.half_day_end;
    /*
     * ชื่อที่เจ้าของใบตั้งเองมาก่อนเสมอ ("Bee-Off" · "Aui-V3/6" · "Parguy-Off-OT")
     * — ตั้งได้ที่ปฏิทินของโมดูลบุคคล และเป็นภาษาที่ทีมนี้ใช้กันมาตั้งแต่อยู่บน
     * Teams · ว่าง = ยังไม่ได้ตั้ง ใช้ชื่อประเภทแล้วให้ปฏิทินเติมชื่อคนให้เอง
     */
    // ชื่อที่ฟอร์มเติมให้เอง ("<ชื่อ>-<ประเภท>") ไม่นับเป็นชื่อที่เจ้าตัวตั้ง — แต่ละหน้าเติมชื่อคนคนละแบบ
    // ("Nok-Day-Off" / "Waratta-Nok-Day-Off") คนเดียวกันเลยขึ้นไม่เหมือนกัน ⇒ ลงท้ายด้วยชื่อประเภทพอดี
    // = ปล่อยให้ปฏิทินประกอบชื่อ + ประเภทเองแบบเดียวกันทุกใบ (เกณฑ์เดียวกับ hr/leave/leave-calendar.tsx)
    const rawLabel = (r.display_label ?? "").trim();
    const normLabel = (v: string) => v.toLowerCase().replace(/[\s_–—-]+/g, "");
    const typeKey = normLabel(r.leave_type_name ?? "");
    const authored = typeKey !== "" && normLabel(rawLabel).endsWith(typeKey) ? "" : rawLabel;
    // A leave type flagged `autoApprove` in HR is an entitlement someone
    // gets automatically (the standing example: "วันหยุดประจำเดือน"), not a
    // real request needing a decision — see the column's own comment in
    // packages/workforce/db/src/schema/workflow.ts. It doesn't belong in the
    // "ประเภทลา"/leave bucket at all: showing it there read as "this also
    // needs approval like ลาป่วย/ลาพักร้อน" when it never did
    // ("day off มันจะไม่ต้องอนุมัติสิ...จะเป็นหมวดของมันเองเลย"). Routed to
    // "dayoff" instead — the calendar's own leave-type chip builder
    // (calendar-view.tsx) already only scans `type === "leave"`, so this
    // alone is what drops it out of that filter row and into "วันหยุดประจำ".
    // report-feed-exemptions.ts's `leaves` param doesn't branch on `.type`
    // at all (just start/end/userId), so compliance exemption keeps working
    // unchanged either way.
    // WFH-style types (requires_reports) are workdays, not days off — keep
    // them in the "ลา" bucket with their own type chip rather than "วันหยุดประจำ".
    const isDayOff = r.auto_approve === true && r.requires_reports !== true;
    return {
      id: `wf-leave-${r.id}`,
      title: authored !== "" ? authored : (r.leave_type_name ?? "ลา"),
      ...(authored !== "" ? { authoredTitle: true } : {}),
      type: isDayOff ? "dayoff" : "leave",
      // The HR module owns the actual set of leave types (admins add/rename
      // them in /hr/settings) — using its name as-is here, instead of
      // guessing at a fixed local list, is what lets the calendar's
      // "ประเภทลา" filter and per-type coloring track whatever HR actually
      // has without this module having to mirror HR's config by hand.
      // Left unset for a dayoff row — it's not a "leave type" chip anymore.
      ...(isDayOff ? {} : { leaveType: r.leave_type_name ?? undefined }),
      // ชื่อประเภทจริงของทั้งสองกลุ่ม (Day-Off ด้วย) — ปฏิทินรวมงาน+วันหยุดใช้แยกประเภท/ลงสี
      // แบบเดียวกับปฏิทินทีม · `leaveType` ข้างบนยังว่างสำหรับ dayoff เหมือนเดิม
      ...(r.leave_type_name ? { typeName: r.leave_type_name } : {}),
      start: iso(r.starts_on),
      end: endExclusive(r.ends_on),
      allDay: !half,
      ...(r.user_id ? { userId: r.user_id } : {}),
      ...(r.requires_reports ? { requiresReports: true } : {}),
      description: half ? "ลาครึ่งวัน" : undefined,
    } satisfies CalendarEvent;
  });
}

interface LeaveTypeNameRow {
  name: string;
}

/**
 * ชื่อประเภทลาทั้งหมด (ไม่รวมที่ auto_approve — อันนั้นคือ "วันหยุดประจำ" ไม่ใช่ "ลา")
 *
 * ต่างจาก listLeaveEvents ตรงที่ไม่สนใจว่าช่วงวันที่ที่ขอมามีใครลาจริงไหม —
 * เอาไว้ให้แถบ "ประเภทลา" ของปฏิทินโชว์ครบทุกประเภทที่ HR ตั้งไว้เสมอ ไม่ใช่
 * แค่ประเภทที่บังเอิญมีคนลาในเดือนที่กำลังดูอยู่
 */
export async function listLeaveTypeCatalog(orgId: string): Promise<string[]> {
  const rows = await withWorkforceTenant(orgId, (tx) =>
    tx.$queryRaw<LeaveTypeNameRow[]>`
      SELECT name
      FROM workforce.leave_types
      WHERE auto_approve IS NOT TRUE
        -- ประเภทที่ลบออกจากรายการแล้ว (migration 0018) ไม่ขึ้นเป็นตัวกรอง
        AND archived_at IS NULL
      ORDER BY name
    `
  );
  return rows.map((r) => r.name);
}

/**
 * บริษัทแปลงวันหยุดนักขัตฤกษ์เป็นสิทธิ์ Holiday สะสม (ประเภทลา accrues_from_holidays) หรือไม่
 *
 * ถ้าใช่ วันหยุดราชการไม่ใช่วันที่ทุกคนหยุดพร้อมกัน — แต่ละคนลง Holiday เองวันไหนก็ได้
 * ⇒ ห้ามยกเว้นการส่งรายงานให้ทุกคนตามวันในปฏิทินวันหยุด (ยกเว้นเฉพาะคนที่ลงลาจริง)
 * กติกาเดียวกับ findHoliday ของระบบลงเวลา (apps/workforce-api attendance.repository.ts)
 */
async function holidaysAreLeaveCreditTx(tx: PrismaTx): Promise<boolean> {
  const rows = await tx.$queryRaw<{ n: number }[]>`
    SELECT 1 AS n
    FROM workforce.leave_types
    WHERE accrues_from_holidays IS TRUE
      AND archived_at IS NULL
    LIMIT 1
  `;
  return rows.length > 0;
}

export async function orgHolidaysAreLeaveCredit(orgId: string): Promise<boolean> {
  return withWorkforceTenant(orgId, holidaysAreLeaveCreditTx);
}

/** วันหยุดของบริษัทตามปฏิทินวันหยุดที่ตั้งไว้ในโมดูลบุคคล */
export async function listHolidayEvents(
  orgId: string,
  from: string,
  to: string
): Promise<CalendarEvent[]> {
  return withWorkforceTenant(orgId, (tx) => holidayEventsTx(tx, from, to));
}

/**
 * วันหยุด + ธง holidaysAreLeaveCredit ใน transaction เดียว — store "holidays" ถูกดึงซ้ำทุกนาที
 * จากทุกแท็บที่เปิดอยู่ แยกสองครั้งจะเปิด transaction เพิ่มเป็นเท่าตัวโดยไม่จำเป็น
 */
export async function listHolidayCalendar(
  orgId: string,
  from: string,
  to: string
): Promise<{ holidays: CalendarEvent[]; holidaysAreLeaveCredit: boolean; outings: CalendarEvent[] }> {
  return withWorkforceTenant(orgId, async (tx) => ({
    holidays: await holidayEventsTx(tx, from, to),
    holidaysAreLeaveCredit: await holidaysAreLeaveCreditTx(tx),
    outings: await outingEventsTx(tx, from, to),
  }));
}

/** วันหยุดพิเศษ ทั้งบริษัท (workforce.outing_days) ที่คาบช่วงวันที่ — ดู outingEventsTx */
export async function listOutingEvents(orgId: string, from: string, to: string): Promise<CalendarEvent[]> {
  return withWorkforceTenant(orgId, (tx) => outingEventsTx(tx, from, to));
}

interface OutingRow {
  id: string;
  starts_on: Date;
  ends_on: Date;
  name: string;
  user_ids: string[] | null;
}

/** ตาราง outing_days มาจาก migration 0026 — ยังไม่ได้รัน wf:migrate = ไม่มีวันหยุดพิเศษ (ไม่ทำให้ทั้ง transaction พัง) */
let outingTableSeen = false;

/**
 * วันหยุดพิเศษ ทั้งบริษัท — หยุดจริง ไม่ต้องส่งรายงาน แม้บริษัทใช้ Holiday สะสม
 *
 * แยกจาก holidayEventsTx เพราะตัวนับสิทธิ์ Holiday (hr/holiday-balance) นับจากรายการนั้น — outing ไม่เพิ่มสิทธิ์
 * attendeeIds = คนที่ได้หยุด (user id) · ไม่มี = ทุกคน
 */
async function outingEventsTx(tx: PrismaTx, from: string, to: string): Promise<CalendarEvent[]> {
  if (!outingTableSeen) {
    const [reg] = await tx.$queryRaw<{ t: string | null }[]>`SELECT to_regclass('workforce.outing_days')::text AS t`;
    if (!reg?.t) return [];
    outingTableSeen = true;
  }
  const rows = await tx.$queryRaw<OutingRow[]>`
    SELECT o.id::text AS id, o.starts_on, o.ends_on, o.name, o.user_ids
    FROM workforce.outing_days o
    WHERE o.ends_on >= ${from}::date AND o.starts_on <= ${to}::date
    ORDER BY o.starts_on
    LIMIT 200
  `;
  return rows.map((r) => ({
    id: `wf-outing-${r.id}`,
    title: `หยุดพิเศษ · ${r.name}`,
    type: "holiday",
    start: iso(r.starts_on),
    end: endExclusive(r.ends_on),
    allDay: true,
    ...(r.user_ids ? { attendeeIds: r.user_ids } : {}),
  }));
}

async function holidayEventsTx(tx: PrismaTx, from: string, to: string): Promise<CalendarEvent[]> {
  const rows = await tx.$queryRaw<HolidayRow[]>`
    SELECT hd.id, hd.holiday_date, hd.name
    FROM workforce.holiday_dates hd
    WHERE hd.holiday_date BETWEEN ${from}::date AND ${to}::date
    ORDER BY hd.holiday_date
    LIMIT 1000
  `;

  return rows.map((r) => ({
    id: `wf-holiday-${r.id}`,
    title: r.name,
    type: "holiday",
    start: iso(r.holiday_date),
    end: endExclusive(r.holiday_date),
    allDay: true,
  }));
}

const OT_CATEGORY_TH: Record<string, string> = {
  WORKDAY: "วันทำงานปกติ",
  REST_DAY: "วันหยุดประจำสัปดาห์",
  PUBLIC_HOLIDAY: "วันหยุดนักขัตฤกษ์",
};

/** ชม./นาที อ่านง่าย — ปัดนาทีทิ้งถ้าลงตัวพอดีชั่วโมง ("OT 2 ชม." ไม่ใช่ "OT 2 ชม. 0 นาที") */
function formatOtDuration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m} นาที`;
  if (m === 0) return `${h} ชม.`;
  return `${h} ชม. ${m} นาที`;
}

/**
 * OT ที่อนุมัติครบแล้ว (FINAL_APPROVED) ในช่วงวันที่กำหนด — เหมือน listLeaveEvents
 * เอาเฉพาะที่ตัดสินใจเสร็จแล้ว ไม่เอา OT ที่ตรวจจับได้จาก attendance แต่ยังไม่
 * ผ่านการอนุมัติขึ้นปฏิทิน (นั่นเป็นแค่ตัวเลขดิบรอการตัดสินใจ ไม่ใช่ "เหตุการณ์"
 * จริงที่ควรขึ้นเป็นรายการบนปฏิทินทีม — ดูได้ที่ /hr เอง)
 */
export async function listOvertimeEvents(
  orgId: string,
  from: string,
  to: string
): Promise<CalendarEvent[]> {
  const rows = await withWorkforceTenant(orgId, (tx) =>
    tx.$queryRaw<OvertimeRow[]>`
      SELECT ot.id,
             p.subject           AS user_id,
             ot.work_date,
             ot.ot_category,
             ot.approved_minutes
      FROM workforce.overtime_requests ot
      LEFT JOIN workforce.employments e ON e.id = ot.employment_id
      LEFT JOIN workforce.principals  p ON p.person_id = e.person_id
      WHERE ot.status = 'FINAL_APPROVED'
        AND ot.work_date BETWEEN ${from}::date AND ${to}::date
      ORDER BY ot.work_date
      LIMIT 1000
    `
  );

  return rows.map((r) => ({
    id: `wf-ot-${r.id}`,
    title: `OT ${formatOtDuration(r.approved_minutes)}`,
    type: "ot",
    start: iso(r.work_date),
    end: endExclusive(r.work_date),
    allDay: true,
    ...(r.user_id ? { userId: r.user_id } : {}),
    description: OT_CATEGORY_TH[r.ot_category] ?? r.ot_category,
  }));
}
