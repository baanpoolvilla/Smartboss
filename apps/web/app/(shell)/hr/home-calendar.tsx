import { callData } from "@/lib/data-api/call";
import { loadDayOffOverrides, loadWeeklyDayOff, loadOtMarks, outingsInRange, loadLeaveHistory, loadLeaveUsage, loadLeaveScope } from "@/lib/data-api/remote";
import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { requireOrg, hasPermission } from "@smartboss/auth";
import { HR_PERMS } from "@/modules/hr/permissions";
import { overrideDaysFor } from "@/lib/day-off-quota";
import { Button } from "@smartboss/ui/components/button";
import { currentMonth, todayIso } from "@/modules/hr/lib/date";
import { formatBuddhistYear } from "@/modules/hr/lib/labels";
import { HelpPopover } from "@/modules/hr/components/design-kit-client";
import {
  wfFetch,
  wfTry,
  type Employment,
  type HolidayAllowance,
  type LeaveCalendarEntry,
  type LeaveRequest,
  type LeaveType,
  type Me,
  type Paged,
  type YearlyLeaveBalance,
} from "@/modules/hr/lib/api";
import {
  DataTable,
  EmptyState,
  NotProvisioned,
  Pill,
  SectionCard,
  Td,
} from "@/modules/hr/components/ui";
import { decideLeaveAction } from "./actions";
import { RestoreDayOffButton } from "./restore-day-off-button";
import { RejectLeaveButton } from "./reject-leave-button";
import { canSeeYearlyEntitlements } from "@/modules/hr/lib/yearly-entitlement-access";
import { fmtDays, yearlyText } from "@/modules/hr/lib/leave-type-choice";
import { type LeaveHistoryRow, type LeaveUsage } from "@/modules/hr/lib/leave-history";
import { ScrollToElement } from "./scroll-to-element";
import { LeaveHistoryTable } from "./leave-history-table";
import { TeamMeetingsProvider } from "./leave/team-meetings";
import {
  LeaveCalendar,
  type DayEntry,
  type PersonLegend,
} from "./leave/leave-calendar";
import { getTx } from "@/lib/i18n-server";

const EN_MONTH = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const EN_SHORT_MONTH = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const THAI_MONTH = [
  "มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน",
  "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม",
];

function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y!, m! - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** ทุกวันที่คำขอใบหนึ่งครอบคลุม — คำขอเก็บเป็นช่วง แต่ปฏิทินวางเป็นรายวัน */
function datesBetween(startsOn: string, endsOn: string): string[] {
  const out: string[] = [];
  const end = new Date(`${endsOn}T00:00:00Z`).getTime();
  for (let t = new Date(`${startsOn}T00:00:00Z`).getTime(); t <= end; t += 86_400_000) {
    out.push(new Date(t).toISOString().slice(0, 10));
    if (out.length > 400) break; // กันช่วงเพี้ยนจนวนยาว
  }
  return out;
}

/** เนื้อหาแท็บ "ปฏิทินทีม" ของหน้าหลัก — เดิมคือหน้า /hr/leave */
export async function renderCalendarTab(
  monthParam: string | undefined,
  /** id ใบลาจากแจ้งเตือน "มีคำขอลาใหม่รออนุมัติ" — เปิดเดือนของใบนั้นและเลื่อนไปที่แถวอนุมัติ */
  focusLeaveId?: string,
): Promise<React.ReactNode> {
  const tx = await getTx("hr");
  const en = tx.raw("lang") === "en";
  // ไม่ได้เลือกเดือนเอง → ไปเดือนของใบที่กดมาจากแจ้งเตือน (ใบอนุมัติไปแล้ว/หาไม่เจอ = เดือนนี้เหมือนเดิม)
  let focusMonth: string | undefined;
  if (focusLeaveId && !monthParam) {
    const allPending = await wfTry<Paged<LeaveRequest>>("/leave-requests?status=SUBMITTED");
    focusMonth = allPending?.items.find((r) => r.id === focusLeaveId)?.starts_on.slice(0, 7);
  }
  const month = /^\d{4}-\d{2}$/.test(monthParam ?? "") ? monthParam! : (focusMonth ?? currentMonth());

  const daysInMonth = new Date(
    Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0),
  ).getUTCDate();
  const from = `${month}-01`;
  const to = `${month}-${String(daysInMonth).padStart(2, "0")}`;

  const [me, employments, types, calendar, requests, mine, everyone, allowances, myYearly] = await Promise.all([
    wfFetch<Me>("/me"),
    // พนักงานทั่วไปอ่าน /employments ไม่ได้ (ต้องมี people.read) — ปฏิทิน
    // จึงพึ่งชื่อจาก /leave-calendar แทน อันนี้ใช้แค่ตารางอนุมัติ
    wfTry<Paged<Employment>>("/employments"),
    wfTry<Paged<LeaveType>>("/leave-types"),
    // ตัวนี้ทุกคนเรียกได้ — เป็นแหล่งข้อมูลหลักของปฏิทิน
    wfTry<{ items: LeaveCalendarEntry[] }>(`/leave-calendar?from=${from}&to=${to}`),
    // ใบที่รออนุมัติมีสถานะ SUBMITTED ไม่ใช่ PENDING — ชื่อนี้มาจาก API โดยตรง
    wfTry<Paged<LeaveRequest>>(`/leave-requests?from=${from}&to=${to}&status=SUBMITTED`),
    // ใบของตัวเอง — เอา id มาผูกกับปุ่มยกเลิก ปฏิทินรวม (/leave-calendar)
    // ไม่คืน id ให้เพราะทุกคนอ่านได้ (จะเห็น id ใบของคนอื่นไม่ควรเกิดขึ้น)
    wfTry<{ items: LeaveRequest[] }>(`/me/leave-requests?from=${from}&to=${to}`),
    // ใบของทุกคน — อ่านได้เฉพาะคนที่จัดการการลาได้ (คนอื่นได้ null) ใช้ผูกปุ่ม "ยกเลิกให้" ของผู้อนุมัติ
    wfTry<Paged<LeaveRequest>>(`/leave-requests?from=${from}&to=${to}`),
    // ยอด Holiday ที่ตัวเองยังลงได้ในเดือนนี้ (เฉพาะประเภทที่ทบยอด) — หมดแล้วไม่ขึ้นให้เลือก
    wfTry<{ items: HolidayAllowance[] }>(`/me/holiday-allowances?from=${month}&to=${month}`),
    // สิทธิ์รายปี (ลาพักร้อน) ของตัวเอง — เห็นแค่ของตัวเอง
    wfTry<{ items: YearlyLeaveBalance[] }>(`/me/yearly-leave-balances?year=${month.slice(0, 4)}`),
  ]);
  const myYearlyByType = new Map(
    (myYearly?.items ?? []).map((r) => [
      r.leave_type_id,
      { entitled: r.entitled_days, used: r.used_days + r.pending_days, available: r.available_days },
    ]),
  );
  const availableByType = new Map(
    (allowances?.items ?? []).map((a) => [a.leave_type_id, a.months[0]?.available_days ?? 0]),
  );
  // วันหยุดตามสิทธิ์ (Day-Off) ของ "ตัวเองในเดือนที่ดูอยู่" — ตั้งรายคน/รายเดือนได้ที่หน้าพนักงาน
  // ตัวเลขที่โชว์ต้องเป็นตัวเดียวกับที่ใช้ตัดสินตอนกดลง (submitLeaveAction) ไม่ใช่โควตากลางของประเภท
  const session = await requireOrg();
  // เด็กฝึกงาน (myWeekly): วันหยุดตามสิทธิ์คุมรายสัปดาห์ ไม่โชว์จำนวนวันต่อเดือน
  const [myOverrides, myWeekly] = me.employment_id
    ? await Promise.all([loadDayOffOverrides(session.orgId, me.employment_id, month), loadWeeklyDayOff(session.orgId, me.employment_id)])
    : [null, null];
  const isDayOff = (t: LeaveType) => t.auto_approve && !t.requires_reports && !t.accrues_from_holidays;
  const quotaDaysOf = (t: LeaveType): number => {
    const isDayOffType = isDayOff(t);
    if (myWeekly !== null && isDayOffType) return 0;
    const mine = myOverrides !== null && isDayOffType ? overrideDaysFor(myOverrides, t.id) : null;
    return mine ?? t.monthly_quota_days;
  };
  // วันที่ตัวเองลงไปแล้วในเดือนนี้ต่อประเภท — ช่องเลือกประเภทขึ้น "ใช้ 4/6 วัน" (คำขอสลับที่รออนุมัติยังไม่นับ เหมือนฝั่ง workforce)
  const usedDaysByType = new Map<string, number>();
  for (const r of mine?.items ?? []) {
    // FORFEITED = วันหยุดที่ถูกตัด ยังนับว่าใช้สิทธิ์ไปแล้ว (ตรงกับฝั่ง workforce)
    if (r.status !== "SUBMITTED" && r.status !== "APPROVED" && r.status !== "FORFEITED") continue;
    if (r.swap_from_date && r.status === "SUBMITTED") continue;
    const days =
      r.starts_on === r.ends_on
        ? r.total_minutes / 480
        : datesBetween(r.starts_on, r.ends_on).filter((d) => d >= from && d <= to).length;
    usedDaysByType.set(r.leave_type_id, (usedDaysByType.get(r.leave_type_id) ?? 0) + days);
  }
  // ยอด Holiday ของตัวเองในเดือนที่ดูอยู่ — ขึ้นข้างชื่อเดือน (ส่วนที่ต้องใช้ภายในเดือนนี้บอกแยก)
  const holidayBalances = (allowances?.items ?? []).map((a) => ({
    id: a.leave_type_id,
    name: types?.items.find((t) => t.id === a.leave_type_id)?.name ?? "Holiday",
    available: a.months[0]?.available_days ?? 0,
    expiring: (a.months[0]?.buckets ?? [])
      .filter((b) => b.expires_month === month)
      .reduce((sum, b) => sum + b.remaining_days, 0),
  }));

  /*
   * พนักงานทั่วไปอ่าน /companies ไม่ได้ (ต้องมี people.read) — ห้ามใช้
   * ค่านั้นตัดสินว่าระบบตั้งต้นเสร็จหรือยัง ไม่งั้นคนที่ควรใช้หน้านี้ที่สุด
   * จะโดนบล็อกทั้งที่ระบบพร้อมแล้ว · ตัวชี้ขาดคือปฏิทินซึ่งทุกคนเรียกได้
   */
  if (calendar === null) {
    return <NotProvisioned what={tx.raw("k152")} />;
  }

  const nameOf = new Map(
    (employments?.items ?? []).map((e) => [e.id, e.display_name || e.full_name]),
  );
  // ต้องมีทั้งบทบาทอนุมัติลาในระบบบุคคล และติ๊ก "อนุมัติใบลา/วันหยุด" ที่บทบาทในหลังบ้าน (ผู้ใช้ 8/11/2569)
  const canApprove = me.permissions.includes("workforce.leave.approve") && hasPermission(session, HR_PERMS.leaveApprove);
  const canManageTypes = me.permissions.includes("workforce.scheduling.manage");

  // สามอย่างนี้ไม่ขึ้นกับกันและกัน — เริ่มถามพร้อมกันตรงนี้ แล้วค่อยรอผลตอนใช้ (เดิมรอทีละอย่าง ปฏิทินเลยช้า)
  // OT ที่อนุมัติแล้ว — ใครมาทำ OT วันไหน (คนลง Day-Off แต่มาทำก็เห็น) · ชื่อแบบเดียวกับแถบวันหยุด
  const calendarName = new Map((calendar?.items ?? []).map((e) => [e.employment_id, e.display_name]));
  const otPending = loadOtMarks(session.orgId, from, to, (id, fallback) =>
    calendarName.get(id) ?? nameOf.get(id) ?? (fallback || tx.raw("k153")),
  );
  otPending.catch(() => {}); // ผิดพลาดยังโยนตอน await เหมือนเดิม — กันแค่ error ลอยระหว่างรอ
  const outingsPending = outingsInRange(session.orgId, from, to).catch(() => []);
  const meetingPending = loadMeetingUser().catch(() => null);
  // หัวหน้าแผนกเห็นใบรออนุมัติ/ปุ่มจัดการ/ประวัติเฉพาะคนในแผนกตัวเอง · ปฏิทินรวมยังเห็นทุกคนเหมือนเดิม
  const scope = canApprove ? await loadLeaveScope(session) : null;
  const inScope = (employmentId: string) => scope === null || scope.all || scope.employmentIds.includes(employmentId);
  // ประวัติใครลง/ยกเลิก/สลับ — เห็นเฉพาะคนอนุมัติการลา (อ่านไม่ได้ = ไม่โชว์ ไม่ทำให้ทั้งหน้าพัง)
  const history = canApprove
    ? await loadLeaveHistory(session.orgId, from, to).catch((error: unknown) => {
        console.error("[hr] leave history failed", error);
        return null;
      }).then((rows) => rows?.filter((h) => inScope(h.employmentId)) ?? null)
    : null;

  // ใบของตัวเองที่ "ยังมีผล" (ไม่ใช่ REJECTED/CANCELLED) — ใช้ starts_on
  // เป็นคีย์ตรง ๆ ได้ เพราะ submitLeaveAction ส่งทีละวัน (starts_on = ends_on
  // เสมอ) ถ้าวันไหนมีมากกว่าหนึ่งใบ (ไม่ควรเกิด) ใช้ใบล่าสุดพอ
  const myActiveRequests = (mine?.items ?? []).filter(
    (r) => r.status === "SUBMITTED" || r.status === "APPROVED",
  );
  const myRequestIdByDate = new Map(myActiveRequests.map((r) => [r.starts_on, r.id]));
  // ใช้ตอนสลับวันหยุด — ต้องรู้ว่าวันเดิมเป็นประเภทการลาอะไรถึงจะยื่นสลับแทนที่ถูกใบ
  const myLeaveTypeIdByDate = new Map(myActiveRequests.map((r) => [r.starts_on, r.leave_type_id]));
  // ผู้อนุมัติ: id ใบที่ยังมีผลของทุกคน คีย์ "employment:วัน" — ทุกวันในช่วงของใบชี้ไปใบเดียวกัน
  // ยกเลิกแทนคนอื่น = สิทธิ์เดียวกับอนุมัติ (ต้องติ๊ก "อนุมัติใบลา/วันหยุด" ด้วย) — เดิมดูแค่บทบาทฝั่งระบบบุคคล
  // ซึ่งได้มาจากสิทธิ์อื่น (เช่นจัดการพนักงาน/คนงานรายวัน) ปุ่ม "ยกเลิกให้" เลยโผล่ให้คนที่ไม่ได้ติ๊ก
  const canCancelFor = canApprove;
  const requestIdByPersonDate = new Map<string, string>();
  if (canCancelFor) {
    for (const r of (everyone?.items ?? []).filter((x) => inScope(x.employment_id))) {
      if (r.status !== "SUBMITTED" && r.status !== "APPROVED") continue;
      for (const d of datesBetween(r.starts_on, r.ends_on)) requestIdByPersonDate.set(`${r.employment_id}:${d}`, r.id);
    }
  }

  const forfeitTypeIds = new Set((types?.items ?? []).filter((t) => t.forfeit_swap_since).map((t) => t.id));
  const myForfeited = (mine?.items ?? []).filter((r) => r.status === "FORFEITED");
  const teamForfeited = canApprove ? (everyone?.items ?? []).filter((r) => r.status === "FORFEITED" && inScope(r.employment_id)) : [];

  // คำขอสลับวันหยุดที่ยังรออนุมัติยังไม่มีผล — ไม่ขึ้นที่วันใหม่ (วันเดิมยังเป็นวันหยุดอยู่
  // จนกว่าจะอนุมัติ) แต่ผูกไว้กับวันเดิมแทน คีย์ "employment:วันเดิม"
  const isPendingSwap = (e: { swap_from_date: string | null; status: string }) =>
    e.swap_from_date !== null && e.status === "PENDING";
  const pendingSwapByOldDay = new Map(
    (calendar?.items ?? []).filter(isPendingSwap).map((e) => [`${e.employment_id}:${e.swap_from_date}`, e]),
  );

  // วางคำขอลงปฏิทินรายวัน — endpoint คืนเฉพาะใบที่ยังมีผล (PENDING/APPROVED)
  const entriesByDate: Record<string, DayEntry[]> = {};
  for (const entry of calendar?.items ?? []) {
    if (isPendingSwap(entry)) continue;
    for (const date of datesBetween(entry.starts_on, entry.ends_on)) {
      if (date < from || date > to) continue;
      const isMine = entry.employment_id === me.employment_id;
      const swap = pendingSwapByOldDay.get(`${entry.employment_id}:${date}`);
      (entriesByDate[date] ??= []).push({
        employmentId: entry.employment_id,
        name: entry.display_name,
        leaveTypeName: entry.leave_type_name,
        displayLabel: entry.display_label,
        status: entry.status,
        mine: isMine,
        requestId: isMine ? myRequestIdByDate.get(date) : requestIdByPersonDate.get(`${entry.employment_id}:${date}`),
        leaveTypeId: isMine ? myLeaveTypeIdByDate.get(date) : undefined,
        // สิทธิ์ (เช่น "วันหยุดประจำเดือน") ไม่ใช่การลา — ให้ปฏิทินแยกมันออก
        // จากลาจริงแทนที่จะปนกันเป็น "ลา" เหมือนเดิม
        autoApprove: entry.leave_type_auto_approve === true,
        pendingSwapTo: swap?.starts_on,
        // ถึงวันที่ขอหยุดแล้ว ประเภทที่เปิดกติกาตัดวันหยุด ยกเลิกเองไม่ได้ — ไม่ขึ้นปุ่ม
        pendingSwapRequestId: swap && isMine && !(swap.starts_on <= todayIso() && forfeitTypeIds.has(swap.leave_type_id ?? "")) ? myRequestIdByDate.get(swap.starts_on) : undefined,
      });
    }
  }

  // รายชื่อในแถบซ้าย — เอาจากคนที่มีวันหยุดเดือนนี้ เรียงตามชื่อให้หาเจอง่าย
  const legend: PersonLegend[] = [
    ...new Map(
      (calendar?.items ?? []).filter((e) => !isPendingSwap(e)).map((e) => [
        e.employment_id,
        { id: e.employment_id, name: e.display_name },
      ]),
    ).values(),
  ].sort((a, b) => a.name.localeCompare(b.name, "th"));

  const otByDate = await otPending;

  // วันหยุดพิเศษบริษัท (ระบบบุคคล › ตั้งค่า › วันหยุดพิเศษบริษัท) — แถบม่วงบนสุดของวัน ทุกคนเห็น · อ่านไม่ได้ = ไม่ขึ้น ไม่ทำให้หน้าพัง
  const specialByDate: Record<string, string> = {};
  const WHO = { staff: tx.raw("k154"), worker: tx.raw("k155"), all: "" } as const;
  for (const o of await outingsPending) {
    for (const date of datesBetween(o.startsOn, o.endsOn)) {
      if (date < from || date > to) continue;
      const label = tx("k156", { p0: o.name, p1: WHO[o.appliesTo] ?? "" });
      specialByDate[date] = specialByDate[date] ? `${specialByDate[date]} / ${label}` : label;
    }
  }

  const pending = (requests?.items ?? []).filter((r) => inScope(r.employment_id));
  const typeNameOf = new Map((types?.items ?? []).map((t) => [t.id, t.name]));
  // ประเภทที่ปกติอนุมัติทันที (Day-Off) — ใบที่ยังรออยู่และไม่ใช่คำขอสลับ = ลงกระชั้นชิด (approval_notice_days)
  const autoApproveTypeIds = new Set((types?.items ?? []).filter((t) => t.auto_approve).map((t) => t.id));
  // ฝ่ายบุคคล/CEO: เห็นยอดสิทธิ์รายปีของคนที่ยื่นตอนอนุมัติ — ผู้อนุมัติคนอื่นเห็นแค่ประเภท ไม่รู้ว่าใครได้กี่วัน
  const yearlyTypeIds = new Set((types?.items ?? []).filter((t) => t.yearly_entitlement).map((t) => t.id));
  const yearlyLookups = canSeeYearlyEntitlements(session)
    ? [...new Set(pending.filter((r) => yearlyTypeIds.has(r.leave_type_id)).map((r) => `${r.leave_type_id}|${r.starts_on.slice(0, 4)}`))]
    : [];
  const pendingYearly = new Map<string, YearlyLeaveBalance>();
  await Promise.all(
    yearlyLookups.map(async (key) => {
      const [typeId, year] = key.split("|");
      const rows = await wfTry<{ items: YearlyLeaveBalance[] }>(`/leave-types/${typeId}/yearly-entitlements?year=${year}`);
      for (const row of rows?.items ?? []) pendingYearly.set(`${row.employment_id}|${key}`, row);
    }),
  );
  // ประวัติ: ใบนี้เป็นวันที่เท่าไหร่ของสิทธิ์ ("ลาพักร้อน · วันที่ 2/3") — อ่านไม่ได้ = ไม่โชว์เลข ไม่ทำให้หน้าพัง
  const usage: Map<string, LeaveUsage> = history?.length
    ? await loadLeaveUsage(history).catch((error: unknown) => {
        console.error("[hr] leave usage failed", error);
        return new Map<string, LeaveUsage>();
      })
    : new Map();
  const [y, m] = month.split("-").map(Number);
  // ประชุมในปฏิทินทีม — เฉพาะบริษัทที่เปิดโมดูลงาน · อ่านไม่ได้ = ปฏิทินแบบเดิม
  const meetingUser = await meetingPending;
  const withMeetings = (node: React.ReactNode) =>
    meetingUser ? <TeamMeetingsProvider currentUser={meetingUser}>{node}</TeamMeetingsProvider> : node;

  return (
    <div className="flex flex-col gap-4">
      <SectionCard className="p-3! sm:p-3.5!">
        {withMeetings(<LeaveCalendar
          key={month}
          month={month}
          today={todayIso()}
          employmentId={me.employment_id}
          myName={me.display_name}
          leaveTypes={(types?.items ?? []).map((t) => ({
            id: t.id,
            label: `${t.name}${t.paid ? "" : tx.raw("k157")}`,
            weeklyDays: isDayOff(t) ? myWeekly : null,
            autoApprove: t.auto_approve,
            monthlyQuotaDays: quotaDaysOf(t),
            availableDays: t.accrues_from_holidays ? (availableByType.get(t.id) ?? 0) : null,
            yearly: t.yearly_entitlement ? (myYearlyByType.get(t.id) ?? { entitled: 0, used: 0, available: 0 }) : null,
            usedDays: me.employment_id ? (usedDaysByType.get(t.id) ?? 0) : null,
            approvalNoticeDays: t.approval_notice_days ?? 0,
            forfeitsSwap: !!t.forfeit_swap_since,
          }))}
          entriesByDate={entriesByDate}
          otByDate={otByDate}
          specialByDate={specialByDate}
          people={legend}
          // แถบเครื่องมือแถวเดียวแบบ Google Calendar / Teams: วันนี้ ‹ › ชื่อเดือน ทางซ้าย · ตัวกรอง/พิมพ์ ทางขวา (ใน LeaveCalendar)
          toolbarStart={
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <div className="flex items-center gap-1">
                <Link prefetch={false} href="/hr?tab=calendar">
                  {/* ไม่ปิดปุ่มตอนอยู่เดือนนี้ — ปุ่มที่ปิดจางจนมองไม่เห็นในธีมมืด (ผู้ใช้ 26/11/2569) · กดแล้วก็อยู่เดือนเดิม */}
                  <Button size="sm" variant="outline" className="h-8 px-3 font-semibold text-(--ink)">{tx.raw("k158")}</Button>
                </Link>
                <Link prefetch={false} href={`/hr?tab=calendar&month=${shiftMonth(month, -1)}`} aria-label={tx.raw("k159")} title={tx.raw("k160")}>
                  <Button size="sm" variant="ghost" className="h-8 w-8 p-0">
                    <ChevronLeft className="h-4 w-4" />
                  </Button>
                </Link>
                <Link prefetch={false} href={`/hr?tab=calendar&month=${shiftMonth(month, 1)}`} aria-label={tx.raw("k161")} title={tx.raw("k162")}>
                  <Button size="sm" variant="ghost" className="h-8 w-8 p-0">
                    <ChevronRight className="h-4 w-4" />
                  </Button>
                </Link>
              </div>
              <h2 className="flex items-center gap-1.5 text-base font-semibold text-(--ink)">
                {en ? `${EN_MONTH[m! - 1]} ${y}` : `${THAI_MONTH[m! - 1]} ${formatBuddhistYear(y!)}`}
                <HelpPopover label={tx.raw("k163")}>{tx.raw("k164")}</HelpPopover>
              </h2>
              {holidayBalances.map((b) => (
                <Pill key={b.id} tone={b.available > 0 ? "var(--app-strong)" : "var(--tone-muted)"}>
                  {b.name}{tx.raw("k165")}{b.available}{tx.raw("k166")}{b.expiring > 0 ? tx("k167", { p0: b.expiring }) : ""}
                </Pill>
              ))}
              {(types?.items ?? [])
                .filter((t) => t.yearly_entitlement && me.employment_id)
                .map((t) => {
                  const mineYearly = myYearlyByType.get(t.id) ?? { entitled: 0, used: 0, available: 0 };
                  return (
                    <Pill key={t.id} tone={mineYearly.available > 0 ? "var(--app-strong)" : "var(--tone-muted)"}>
                      {t.name}{tx.raw("k168")}{en ? y! : y! + 543}: {yearlyText(mineYearly, en)}
                    </Pill>
                  );
                })}
            </div>
          }
        />)}
      </SectionCard>

      {myForfeited.length > 0 && (
        <SectionCard title={tx.raw("k169")} description={tx.raw("k170")}>
          <ul className="flex flex-col gap-1 text-sm text-(--ink)" data-testid="my-forfeited">
            {myForfeited.map((r) => (
              <li key={r.id}>
                <span className="font-semibold">{shortThaiDate(r.starts_on, en)}</span> · {typeNameOf.get(r.leave_type_id) ?? tx.raw("k171")}
              </li>
            ))}
          </ul>
        </SectionCard>
      )}

      {teamForfeited.length > 0 && (
        <SectionCard
          title={tx("k172", { p0: teamForfeited.length })}
          description={tx.raw("k173")}
        >
          <ul className="flex flex-col gap-2 text-sm text-(--ink)" data-testid="team-forfeited">
            {teamForfeited.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  <span className="font-semibold">{nameOf.get(r.employment_id) ?? tx.raw("k174")}</span> · {typeNameOf.get(r.leave_type_id) ?? tx.raw("k175")} ·{" "}
                  {shortThaiDate(r.starts_on, en)}
                </span>
                {r.employment_id !== me.employment_id && (
                  <RestoreDayOffButton requestId={r.id} name={nameOf.get(r.employment_id) ?? tx.raw("k176")} dateLabel={shortThaiDate(r.starts_on, en)} />
                )}
              </li>
            ))}
          </ul>
        </SectionCard>
      )}

      {canApprove && scope && !scope.all && (
        <p className="rounded-(--radius) border border-(--line) bg-(--bg-soft) px-3 py-2 text-sm text-(--ink-soft)" data-testid="leave-scope-note">
          {scope.employmentIds.length > 0
            ? en ? "You see requests from the departments you head only." : "คุณเห็นและอนุมัติเฉพาะคนในแผนกที่คุณเป็นหัวหน้า"
            : en ? "No team in your scope yet — ask an admin to set you as head of a department." : "ยังไม่มีคนในแผนกที่คุณเป็นหัวหน้า จึงไม่มีใบให้อนุมัติ — ให้ผู้ดูแลตั้งหัวหน้าแผนกที่ หลังบ้าน › แผนก"}
        </p>
      )}

      {canApprove && (
        <SectionCard
          title={tx("k177", { p0: pending.length })}
          description={tx.raw("k178")}
        >
          {pending.length === 0 ? (
            <EmptyState>{tx.raw("k179")}</EmptyState>
          ) : (
            <DataTable stackOnMobile head={[tx.raw("k180"), tx.raw("k181"), tx.raw("k182"), tx.raw("k183"), tx.raw("k184")]}>
              {pending.map((r) => (
                <tr
                  key={r.id}
                  id={`leave-request-${r.id}`}
                  data-testid="pending-leave-row"
                  className={`max-sm:flex max-sm:flex-col max-sm:gap-1.5 max-sm:p-3 ${r.id === focusLeaveId ? "scroll-mt-24 bg-(--bg-soft) outline-2 outline-(--brand-navy)" : "hover:bg-(--bg-soft)"}`}
                >
                  <Td className="font-medium max-sm:p-0">
                    {nameOf.get(r.employment_id) ?? "—"}
                  </Td>
                  {/* ประเภทจากระบบ ไม่ใช่จากหมายเหตุที่พนักงานพิมพ์ — ยอดรายปีเห็นเฉพาะฝ่ายบุคคล/CEO (ผู้ใช้ 5/11/2569) */}
                  <Td className="max-sm:p-0">
                    <span className="font-medium text-(--ink)">{typeNameOf.get(r.leave_type_id) ?? tx.raw("k185")}</span>
                    {(() => {
                      const bal = pendingYearly.get(`${r.employment_id}|${r.leave_type_id}|${r.starts_on.slice(0, 4)}`);
                      if (!bal) return null;
                      if (bal.entitled_days <= 0) return <span className="block text-[11px] text-(--danger)">{tx.raw("k186")}</span>;
                      const total = bal.used_days + bal.pending_days;
                      // ย้ายวันในปีเดียวกัน = ไม่ใช้วันลาเพิ่ม — บอกตรง ๆ ไม่งั้นเห็นสิทธิ์เต็มแล้วนึกว่าเกิน (ผู้ใช้ 3/12/2569)
                      const moveOnly = r.swap_from_date?.slice(0, 4) === r.starts_on.slice(0, 4);
                      return (
                        <span className={`block text-[11px] ${bal.available_days < 0 ? "text-(--danger)" : "text-(--ink-soft)"}`} data-testid="pending-leave-yearly">
                          {moveOnly && <span className="block">{tx.raw("k187")}</span>}{tx.raw("k188")}{fmtDays(total)}{tx.raw("k189")}{fmtDays(bal.entitled_days)}{tx.raw("k190")}{bal.available_days < 0 ? tx("k191", { p0: fmtDays(-bal.available_days) }) : tx("k192", { p0: fmtDays(bal.available_days) })}
                        </span>
                      );
                    })()}
                  </Td>
                  <Td className="font-mono text-xs max-sm:p-0 max-sm:font-sans max-sm:text-sm">
                    {/* มือถือเป็นการ์ด ไม่มีหัวคอลัมน์ — บอกเป็นวันที่แบบไทยให้อ่านได้ทันที */}
                    <span className="sm:hidden">
                      {r.starts_on === r.ends_on ? shortThaiDate(r.starts_on, en) : tx("k193", { p0: shortThaiDate(r.starts_on, en), p1: shortThaiDate(r.ends_on, en) })}
                    </span>
                    <span className="max-sm:hidden">
                      {r.starts_on === r.ends_on
                        ? r.starts_on
                        : `${r.starts_on} → ${r.ends_on}`}
                    </span>
                    {/*
                      คำขอสลับต้องบอกให้ผู้อนุมัติเห็น — อนุมัติแล้ววันเดิมจะถูก
                      ยกเลิกให้อัตโนมัติ (leave.service decideRequest) ซึ่งเป็น
                      ผลที่ต่างจากการอนุมัติคำขอวันหยุดธรรมดาโดยสิ้นเชิง
                    */}
                    {r.swap_from_date && (
                      <span className="ml-1 block font-sans text-[11px] text-(--ink-soft)">{tx.raw("k194")}{shortThaiDate(r.swap_from_date, en)}
                        {r.swap_outcome !== "FORFEITED" && !r.swap_original_gone && tx("k195", { p0: shortThaiDate(r.swap_from_date, en) })}
                      </span>
                    )}
                    {r.swap_original_gone && (
                      <span className="ml-1 block font-sans text-[11px] font-medium text-(--danger)" data-testid="pending-swap-gone">{tx.raw("k196")}{shortThaiDate(r.swap_from_date!, en)}{tx.raw("k197")}</span>
                    )}
                    {r.swap_from_date && !r.swap_original_gone && forfeitTypeIds.has(r.leave_type_id) && (
                      <span
                        className={`ml-1 block font-sans text-[11px] ${r.swap_outcome === "FORFEITED" ? "text-(--danger)" : "text-(--ink-soft)"}`}
                        data-testid="pending-swap-forfeit"
                      >
                        {r.swap_outcome === "FORFEITED"
                          ? tx("k198", { p0: shortThaiDate(r.swap_from_date, en) })
                          : r.swap_outcome === "REVIEW"
                            ? tx.raw("k199")
                            : r.swap_outcome === "RESTORED"
                              ? tx("k200", { p0: shortThaiDate(r.swap_from_date, en) })
                              : tx("k201", { p0: shortThaiDate(r.swap_from_date, en) })}
                      </span>
                    )}
                    {!r.swap_from_date && autoApproveTypeIds.has(r.leave_type_id) && (
                      <span className="ml-1 block font-sans text-[11px] font-medium text-(--ink)" data-testid="pending-leave-late">{tx.raw("k202")}</span>
                    )}
                  </Td>
                  <Td className={`text-(--ink-soft) max-sm:p-0 ${r.reason ? "" : "max-sm:hidden"}`}>
                    <span className="sm:hidden">{tx.raw("k203")}</span>
                    {r.reason || "—"}
                  </Td>
                  <Td className="max-sm:p-0 max-sm:pt-1.5">
                    <div className="flex gap-2">
                      {!r.swap_original_gone && (
                        <form action={decideLeaveAction} className="max-sm:flex-1">
                          <input type="hidden" name="requestId" value={r.id} />
                          <input type="hidden" name="outcome" value="APPROVED" />
                          <Button type="submit" size="sm" className="max-sm:h-11 pointer-coarse:h-11 max-sm:w-full">{tx.raw("k204")}</Button>
                        </form>
                      )}
                      <div className="max-sm:flex-1">
                        <RejectLeaveButton
                          requestId={r.id}
                          name={nameOf.get(r.employment_id) ?? tx.raw("k205")}
                          typeName={typeNameOf.get(r.leave_type_id) ?? tx.raw("k206")}
                          dateLabel={r.starts_on === r.ends_on ? shortThaiDate(r.starts_on, en) : tx("k207", { p0: shortThaiDate(r.starts_on, en), p1: shortThaiDate(r.ends_on, en) })}
                        />
                      </div>
                    </div>
                  </Td>
                </tr>
              ))}
            </DataTable>
          )}
        </SectionCard>
      )}
      {canApprove && focusLeaveId && pending.some((r) => r.id === focusLeaveId) && (
        <ScrollToElement id={`leave-request-${focusLeaveId}`} />
      )}

      {history && (
        <SectionCard
          title={tx("k208", { p0: (en ? EN_MONTH : THAI_MONTH)[Number(month.slice(5, 7)) - 1]!, p1: en ? month.slice(0, 4) : formatBuddhistYear(Number(month.slice(0, 4))) })}
          description={tx.raw("k209")}
        >
          {history.length === 0 ? (
            <EmptyState>{tx.raw("k210")}</EmptyState>
          ) : (
            <LeaveHistoryTable head={[tx.raw("k211"), tx.raw("k212"), tx.raw("k213"), tx.raw("k214"), tx.raw("k215"), tx.raw("k216")]}>
              {history.map((h) => {
                const late = h.action === "cancel" && h.occurredOn >= h.startsOn;
                const backdated = h.action === "submit" && h.occurredOn > h.startsOn;
                return (
                  <tr key={h.id} className={late ? "bg-red-50" : "hover:bg-(--bg-soft)"}>
                    <Td className="whitespace-nowrap text-xs tabular-nums">{bangkokDateTime(h.occurredAt, en)}</Td>
                    <Td className="whitespace-nowrap">{h.actorName}</Td>
                    <Td className="whitespace-nowrap">
                      <span className={`font-medium ${late ? "text-(--danger)" : ""}`}>{historyVerb(h, en)}</span>
                      {late && <span className="ml-1 text-xs text-(--danger)">{tx.raw("k217")}</span>}
                      {backdated && <span className="ml-1 text-xs text-amber-700">{tx.raw("k218")}</span>}
                      <UsageLine h={h} u={usage.get(h.requestId)} />
                    </Td>
                    <Td className="whitespace-nowrap font-medium">{nameOf.get(h.employmentId) || h.ownerName || "—"}</Td>
                    <Td className="whitespace-nowrap text-xs">
                      {shortThaiDate(h.startsOn, en)}
                      {h.endsOn !== h.startsOn && ` → ${shortThaiDate(h.endsOn, en)}`}
                      {h.typeName && <span className="text-(--ink-soft)"> · {h.typeName}</span>}
                      {h.swapFromDate && <span className="block text-[11px] text-(--ink-soft)">{tx.raw("k219")}{shortThaiDate(h.swapFromDate, en)}</span>}
                    </Td>
                    <Td className="text-xs text-(--ink-soft)">{historyNote(h, en) || "—"}</Td>
                  </tr>
                );
              })}
            </LeaveHistoryTable>
          )}
        </SectionCard>
      )}

      {/*
        ฟอร์มแก้ประเภทการลาย้ายไป /hr/settings/leave-types แล้ว — ที่นี่เหลือแค่สรุปว่า
        ตอนนี้มีประเภทอะไรและอันไหนหยุดได้ทันที เพราะเป็นคำถามที่คนอนุมัติ
        ต้องตอบทุกวัน ส่วนการตั้งค่าทำครั้งเดียวแล้วไม่กลับมาอีก
      */}
      {canManageTypes && (
        <SectionCard
          title={tx.raw("k220")}
          description={tx.raw("k221")}
        >
          <div className="mb-3 flex flex-wrap gap-1.5">
            {(types?.items ?? []).length === 0 ? (
              <p className="text-sm text-(--ink-soft)">{tx.raw("k222")}</p>
            ) : (
              (types?.items ?? []).map((t) => (
                <Pill
                  key={t.id}
                  tone={t.auto_approve ? "var(--app-strong)" : "var(--tone-ok)"}
                >
                  {t.name}
                  {t.auto_approve
                    ? tx("k224", { p0: quotaDaysOf(t) > 0 ? tx("k223", { p0: quotaDaysOf(t) }) : "" })
                    : tx.raw("k225")}
                </Pill>
              ))
            )}
          </div>
          <Link prefetch={false}
            href="/hr/settings/leave-types"
            className="text-sm text-(--app-strong) hover:underline"
          >{tx.raw("k226")}</Link>
        </SectionCard>
      )}
    </div>
  );
}

const SHORT_MONTH = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];

/** "12 ต.ค." จาก YYYY-MM-DD — ไม่พึ่ง timezone ของเครื่อง */
function shortThaiDate(ymd: string, en = false): string {
  return `${Number(ymd.slice(8, 10))} ${(en ? EN_SHORT_MONTH : SHORT_MONTH)[Number(ymd.slice(5, 7)) - 1]}`;
}

/** เวลาไทยเสมอ (เครื่องจริงอาจตั้งเป็น UTC) */
function bangkokDateTime(iso: string, en = false): string {
  const d = new Date(new Date(iso).getTime() + 7 * 3_600_000).toISOString();
  return `${shortThaiDate(d.slice(0, 10), en)} ${d.slice(11, 16)}`;
}

/**
 * บรรทัดเล็กใต้ "ทำอะไร" — เขียนให้อ่านเป็นประโยค ไม่ใช้ตัวย่อ/เครื่องหมาย (ผู้ใช้ 12/11/2569 "คำพูดให้เข้าใจง่าย ไม่งง")
 *   ลาพักร้อน วันที่ 29 พ.ย.
 *   ใช้สิทธิ์ไปแล้ว 2 จาก 3 วัน (ปี 2569)       ← นับรวมใบนี้กับใบก่อนหน้า
 *   ใช้สิทธิ์ไปแล้ว 7 จาก 6 วัน (พ.ย.) · เกินสิทธิ์ 1 วัน
 *   ลาไปแล้ว 3 วันใน พ.ย. (ประเภทนี้ไม่จำกัดจำนวน)
 *   ใบนี้ถูกยกเลิกหรือไม่อนุมัติแล้ว จึงไม่นับเป็นวันลา
 */
async function UsageLine({ h, u }: { h: LeaveHistoryRow; u: LeaveUsage | undefined }) {
  const tx = await getTx("hr");
  const en = tx.raw("lang") === "en";
  const dates = `${shortThaiDate(h.startsOn, en)}${h.endsOn !== h.startsOn ? tx("k227", { p0: shortThaiDate(h.endsOn, en) }) : ""}`;
  const used = u ? Number(u.nth.split("–").pop()) : 0;
  const where = u?.period === "year" ? tx("k228", { p0: en ? h.startsOn.slice(0, 4) : formatBuddhistYear(Number(h.startsOn.slice(0, 4))) }) : (en ? EN_SHORT_MONTH : SHORT_MONTH)[Number(h.startsOn.slice(5, 7)) - 1]!;
  const over = !!u?.counted && u.quota !== null && used > u.quota;
  let count: string | null = null;
  if (u && !u.counted) count = tx.raw("k229");
  else if (u && u.quota !== null) count = tx("k230", { p0: fmtDays(used), p1: fmtDays(u.quota), p2: where });
  else if (u) count = tx("k232", { p0: fmtDays(used), p1: u.period === "year" ? where : tx("k231", { p0: where }) });
  return (
    <span className="mt-0.5 block text-[11px] leading-snug text-(--ink-soft)" data-testid="leave-history-usage">
      <span className="block">
        {h.typeName || tx.raw("k233")}{tx.raw("k234")}{dates}
      </span>
      {count && (
        <span
          className={`block ${over ? "font-medium text-(--danger)" : u?.counted ? "text-(--ink)" : ""}`}
          title={u?.counted ? tx.raw("k235") : undefined}
        >
          {count}
          {over && tx("k236", { p0: fmtDays(used - u!.quota!) })}
        </span>
      )}
    </span>
  );
}

function historyVerb(h: LeaveHistoryRow, en = false): string {
  switch (h.action) {
    case "submit":
      return h.swapFromDate ? (en ? "Swap request" : "ขอสลับวันหยุด") : (en ? "Added day off" : "ลงวันหยุด");
    case "decide":
      return h.after?.status === "APPROVED" ? (en ? "Approved" : "อนุมัติ") : h.after?.status === "REJECTED" ? (en ? "Rejected" : "ไม่อนุมัติ") : (en ? "Decided" : "ตัดสินใบลา");
    case "cancel":
      return h.byOwner ? (en ? "Cancelled own" : "ยกเลิกเอง") : (en ? "Cancelled for them" : "ยกเลิกให้");
    case "forfeit":
      return (en ? "Day off forfeited" : "ตัดวันหยุด");
    case "restore":
      return (en ? "Day off restored" : "คืนวันหยุด");
    case "relabel":
      return (en ? "Renamed on calendar" : "เปลี่ยนชื่อบนปฏิทิน");
    default:
      return (en ? "Edited" : "แก้ไข");
  }
}

function historyNote(h: LeaveHistoryRow, en = false): string {
  if (h.action === "relabel") {
    const before = String(h.before?.display_label ?? "") || (en ? "(automatic name)" : "(ชื่ออัตโนมัติ)");
    const after = String(h.after?.display_label ?? "") || (en ? "(automatic name)" : "(ชื่ออัตโนมัติ)");
    return `${before} → ${after}`;
  }
  // วันเดิมของคำขอสลับที่อนุมัติแล้ว — workforce ใส่เหตุผลเป็นภาษาอังกฤษ (leave.service decideRequest)
  const swapped = h.reason?.match(/^swapped to (\d{4}-\d{2}-\d{2})$/);
  if (swapped) return en ? `swapped to ${shortThaiDate(swapped[1]!, en)}` : `สลับไปวันที่ ${shortThaiDate(swapped[1]!)}`;
  if (h.reason === "came to work on the requested day") return en ? "Worked on the requested day; the original day off stays" : "มาทำงานในวันที่ขอหยุด วันหยุดเดิมยังอยู่";
  if (h.reason === "the day off to swap from was forfeited") return en ? "The original day off was forfeited" : "วันหยุดเดิมถูกตัดแล้ว";
  if (h.action === "forfeit" && h.after?.swap_day) return en ? `Move to ${shortThaiDate(String(h.after.swap_day), en)} not approved and did not work` : `ขอย้ายไป ${shortThaiDate(String(h.after.swap_day))} ไม่ได้รับอนุมัติ และไม่มาทำงาน`;
  return h.reason ?? "";
}

/** คนที่ล็อกอิน ในรูปแบบที่ store ของโมดูลงานใช้ — null = บริษัทไม่ได้เปิดโมดูลงาน */
async function loadMeetingUser() {
  const tx = await getTx("hr");
  const { enabled, user: me } = await callData("meetingUser");
  if (!enabled || !me) return null;
  const parts = me.name.trim().split(/\s+/).filter(Boolean);
  return {
    id: me.id,
    name: me.name,
    email: me.email,
    ...(me.roles.some((r) => r.role.code === "SUPER_ADMIN") ? { isOwner: true as const } : {}),
    avatar: parts.length > 1 ? `${parts[0]![0]}${parts[1]![0]}` : (parts[0] ?? "?").slice(0, 2),
    role: me.roles[0]?.role.name ?? tx.raw("k237"),
    departmentId: "",
  };
}
