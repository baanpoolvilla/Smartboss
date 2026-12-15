import type { NextRequest } from "next/server";
import { requireOrg } from "@smartboss/auth";
import { loadDayOffOverrides, loadWeeklyDayOff, overrideDaysFor } from "@/lib/day-off-quota";
import { wfFetch, wfTry, type HolidayAllowance, type Me, type LeaveType, type LeaveRequest, type Paged, type YearlyLeaveBalance } from "@/modules/hr/lib/api";

export const dynamic = "force-dynamic";

/** ช่วงกว้างพอครอบคลุมวันลาที่ยังขอสลับได้จริง — ไม่ผูกกับเดือนที่ปฏิทิน
 * กำลังดูอยู่ตอนนี้ เพื่อไม่ต้องยิงซ้ำทุกครั้งที่เปลี่ยนเดือน */
function defaultRange(): { from: string; to: string } {
  const now = new Date();
  const from = new Date(now);
  from.setMonth(from.getMonth() - 3);
  const to = new Date(now);
  to.setMonth(to.getMonth() + 6);
  return { from: from.toISOString().slice(0, 10), to: to.toISOString().slice(0, 10) };
}

/**
 * ข้อมูลที่ต้องใช้ยื่น/สลับวันลาจากปฏิทินของโมดูลรายงานและงาน — employment id
 * ของผู้ใช้ปัจจุบัน, รายชื่อประเภทการลาจริง, และคำขอของตัวเองที่ยังมีผล (เอา
 * leave_type_id จริงไว้ให้ swapLeaveAction ยื่นสลับด้วยประเภทเดิม) ทั้งหมดดึง
 * จากฝ่ายบุคคล (workforce) ให้ตรงกับที่หน้า /hr?tab=calendar ใช้เป๊ะ ๆ ไม่ใช่
 * ทะเบียนแยกของโมดูลนี้เอง (ดู
 * modules/report_task/components/calendar/submit-leave-dialog.tsx และ
 * leave-sidebar.tsx's ปุ่ม "สลับ")
 */
export async function GET(request: NextRequest) {
  try {
    const session = await requireOrg();
    const { searchParams } = new URL(request.url);
    const { from, to } = defaultRange();

    // ยอด Holiday รายเดือน ครอบช่วงเดียวกับที่ยื่น/สลับได้ — ฟอร์มเลือกวันข้ามเดือนได้ จึงต้องมีทุกเดือน
    const monthFrom = (searchParams.get("from") ?? from).slice(0, 7);
    const monthTo = (searchParams.get("to") ?? to).slice(0, 7);

    const [me, types, myRequests, allowances] = await Promise.all([
      wfFetch<Me>("/me"),
      wfTry<Paged<LeaveType>>("/leave-types"),
      wfTry<{ items: LeaveRequest[] }>(
        `/me/leave-requests?from=${searchParams.get("from") ?? from}&to=${searchParams.get("to") ?? to}`
      ),
      wfTry<{ items: HolidayAllowance[] }>(`/me/holiday-allowances?from=${monthFrom}&to=${monthTo}`),
    ]);
    // สิทธิ์รายปี (ลาพักร้อน) ของตัวเอง ทุกปีที่อยู่ในช่วงที่ยื่นได้ — เห็นแค่ของตัวเอง
    const years = [...new Set([monthFrom.slice(0, 4), monthTo.slice(0, 4)])];
    const yearlyRows = (
      await Promise.all(years.map((y) => wfTry<{ items: YearlyLeaveBalance[] }>(`/me/yearly-leave-balances?year=${y}`)))
    ).flatMap((r) => r?.items ?? []);
    const yearlyByType = new Map<string, Record<string, { entitled: number; used: number; available: number }>>();
    for (const r of yearlyRows) {
      if (!r.leave_type_id) continue;
      const byYear = yearlyByType.get(r.leave_type_id) ?? {};
      byYear[String(r.year)] = { entitled: r.entitled_days, used: r.used_days + r.pending_days, available: r.available_days };
      yearlyByType.set(r.leave_type_id, byYear);
    }
    const availableByType = new Map(
      (allowances?.items ?? []).map((a) => [
        a.leave_type_id,
        Object.fromEntries(a.months.map((m) => [m.month, m.available_days])),
      ]),
    );

    // วันหยุดตามสิทธิ์ (Day-Off) ของตัวเองในเดือนนี้ — ตัวเลขเดียวกับที่ใช้ตัดสินตอนกดลง (ดู lib/day-off-quota.ts)
    const thisMonth = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date()).slice(0, 7);
    const myOverrides = me.employment_id ? await loadDayOffOverrides(session.orgId, me.employment_id, thisMonth) : null;

    // เด็กฝึกงาน: คุมรายสัปดาห์ ไม่โชว์จำนวนวันต่อเดือน
    const myWeekly = me.employment_id ? await loadWeeklyDayOff(session.orgId, me.employment_id) : null;

    return Response.json({
      employmentId: me.employment_id,
      myName: me.display_name,
      // เด็กฝึกงานไม่มีสิทธิ์ Holiday มีแต่วันหยุดตามสิทธิ์ (Day-Off) สัปดาห์ละ 2 วัน (ผู้ใช้ 15/12/2569)
      leaveTypes: (types?.items ?? []).filter((t) => myWeekly === null || !t.accrues_from_holidays).map((t) => ({
        id: t.id,
        label: `${t.name}${t.paid ? "" : " (ไม่ได้ค่าจ้าง)"}`,
        weeklyDays: t.auto_approve && !t.requires_reports && !t.accrues_from_holidays ? myWeekly : null,
        autoApprove: t.auto_approve,
        monthlyQuotaDays: myWeekly !== null && t.auto_approve && !t.requires_reports && !t.accrues_from_holidays ? 0 :
          (myOverrides !== null && t.auto_approve && !t.requires_reports && !t.accrues_from_holidays
            ? overrideDaysFor(myOverrides, t.id)
            : null) ?? t.monthly_quota_days,
        // มีเฉพาะ Holiday ที่ทบยอด — เดือนที่ไม่มีในนี้ = ลงไม่ได้
        ...(t.accrues_from_holidays ? { availableByMonth: availableByType.get(t.id) ?? {} } : {}),
        ...(t.yearly_entitlement ? { yearlyByYear: yearlyByType.get(t.id) ?? {} } : {}),
      })),
      myRequests: (myRequests?.items ?? [])
        .filter((r) => r.status === "SUBMITTED" || r.status === "APPROVED")
        .map((r) => ({
          id: r.id,
          leaveTypeId: r.leave_type_id,
          startsOn: r.starts_on,
          displayLabel: r.display_label,
          forfeitsSwap: !!types?.items.find((t) => t.id === r.leave_type_id)?.forfeit_swap_since,
        })),
    });
  } catch (err) {
    const status = (err as Error & { status?: number })?.status ?? 500;
    const message = err instanceof Error ? err.message : "เชื่อมต่อระบบบุคคลไม่ได้";
    if (status === 500) console.error("[report-task/hr/leave-context GET]", err);
    return Response.json({ error: message }, { status });
  }
}
