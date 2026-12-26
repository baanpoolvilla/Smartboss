import { loadCommissionMonth, loadDayOffOverrides, loadWeeklyDayOff, accountOfEmployment } from "@/lib/data-api/remote";
import { callData } from "@/lib/data-api/call";
import { readData } from "@/lib/data-api/read";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireOrg, hasPermission } from "@smartboss/auth";
import { Button } from "@smartboss/ui/components/button";
import { HrPage } from "@/modules/hr/components/hr-page";
import { HR_PERMS } from "@/modules/hr/permissions";
import {
  wfFetch,
  wfTry,
  WorkforceError,
  type BiometricAccess,
  type BiometricEnrollment,
  type Company,
  type Device,
  type Employment,
  type Paged,
  type LeaveRequest,
  type LeaveType,
  type Person,
  type RecurringPattern,
  type SyncJob,
} from "@/modules/hr/lib/api";
import {
  DataTable,
  EmptyState,
  Field,
  NoPermission,
  Pill,
  SectionCard,
  StatCard,
  StatusBadge,
  Td,
  inputClass,
} from "@/modules/hr/components/ui";
import {
  employmentTypeLabel,
  formatDate,
  formatMoney,
} from "@/modules/hr/lib/labels";
import {
  addCompensationRateAction,
  closeTerminatedAccountAction,
  deleteEnrollmentsAction,
  resyncBiometricAction,
  saveBiometricAccessAction,
  terminateEmploymentAction,
  updateEmploymentTypeAction,
  updateEmployeeNameAction,
} from "../../actions";
import { AssignShiftForm, type CurrentPattern } from "../../settings/assign-shift-form";
import { EmployeeDayOffCalendar } from "./employee-day-off-calendar";
import { EnrollFingerprintForm } from "../../settings/devices/enroll-fingerprint-form";
import { SYNC_STATUS } from "../../settings/devices/biometric-sync-panel";
import { DayOffQuotaForm, InternWeeklyForm, LegacyStandingNotice } from "./day-off-quota-form";
import { eventDay, PERFORMANCE_CATEGORIES, withoutSupersededLateReports } from "@/lib/performance";
import { monthDisplay } from "@/lib/performance-month";
import { formatSatang } from "@/modules/hr/lib/commission";
import { INTERN_DAYS_PER_WEEK, resolveDayOffDays } from "@/lib/day-off-quota";
import { ScoreBreakdown } from "@/components/performance/score-breakdown";
import { resolveScorePeriodParam, scorePeriodOf } from "@/lib/score-period";
import { bangkokDay } from "@/lib/offboarding";
import { hasNoEmail } from "@/lib/no-email";
import { LineLinkCard } from "@/modules/admin/components/line-link-card";
import { ADMIN_PERMS } from "@/modules/admin/permissions";
import { getAreaTx } from "@/lib/area-tx/server";
import type { AreaTx } from "@/lib/area-tx/core";

interface CompensationRate {
  id: string;
  employment_id: string;
  pay_basis: string;
  amount: string;
  currency: string;
  effective_from: string;
  effective_to: string | null;
  note: string;
}

/** ชื่อคอลัมน์วันในตารางกะ — ใช้ไล่หาว่ากะที่ผูกไว้คือใบไหน */
const DAY_FIELDS = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
] as const;

/** 480 → "08:00" · เกิน 1440 = ข้ามวัน */
function minutesToClock(minutes: number): string {
  const day = Math.floor(minutes / 1440);
  const within = minutes - day * 1440;
  const text = `${String(Math.floor(within / 60)).padStart(2, "0")}:${String(within % 60).padStart(2, "0")}`;
  return day > 0 ? `${text} (+${day})` : text;
}

function deviceCodeOf(tx: AreaTx, devices: Device[], deviceId: string): string {
  return devices.find((d) => d.id === deviceId)?.device_code ?? tx.raw("k98");
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-4 py-1.5 text-sm">
      <span className="text-(--ink-soft)">{label}</span>
      <span className="text-right font-medium text-(--ink)">{value}</span>
    </div>
  );
}

const TABS = [
  { id: "info", label: "ข้อมูล" },
  { id: "shift", label: "กะและวันหยุด" },
  { id: "wage", label: "ค่าจ้าง" },
  { id: "attendance", label: "การลงเวลา" },
  { id: "score", label: "คะแนน" },
] as const;
type TabId = (typeof TABS)[number]["id"];

export default async function EmployeeDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ month?: string; tab?: string }>;
}) {
  const tx = await getAreaTx("hr-page");
  const { id } = await params;
  const sp = await searchParams;
  // เดือนที่กำลังลงวันหยุด — เดือนนี้เป็นค่าตั้งต้น เปลี่ยนได้ด้วยปุ่มเลื่อนเดือน
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.month ?? "")
    ? sp.month!
    : new Date().toISOString().slice(0, 7);
  const session = await requireOrg();
  const _data = await readData("hr.employeesId", { id });
  const { canManageSalary, wageLog } = _data as Exclude<typeof _data, { redirect: unknown } | { notFound: unknown }>;

  const canManage = hasPermission(session, HR_PERMS.employeeManage);
  const canSeeCommission = canManageSalary;
  const tabs = TABS.filter((t) => t.id !== "wage" || canManageSalary);
  const tab: TabId = tabs.some((t) => t.id === sp.tab) ? (sp.tab as TabId) : "info";

  return (
    <HrPage
      title={tx.raw("k296")}
      permission={HR_PERMS.employeeView}
      backHref="/hr/employees"
      width="max-w-none"
      load={async () => {
        let employment: Employment;
        try {
          employment = await wfFetch<Employment>(`/employments/${id}`);
        } catch (error) {
          if (error instanceof WorkforceError && error.status === 404) notFound();
          throw error;
        }

        /*
         * รวมทุกอย่างของคนนี้ไว้หน้าเดียว — เดิมกระจายอยู่ 4 หน้า (ค่าจ้างที่นี่,
         * ตารางกะที่ /hr/settings, วันหยุดที่ /hr/settings/holidays, ลายนิ้วมือที่
         * /hr/settings/devices)
         * ทำให้ตั้งค่าคนหนึ่งคนต้องเดินสี่หน้าและจำได้ยากว่าตั้งครบหรือยัง
         *
         * ทุกตัวเป็น wfTry — คนที่ดูทะเบียนพนักงานได้อาจไม่มีสิทธิ์ดูค่าจ้าง
         * หรือจัดการกะ ไม่ควรให้ 403 ตัวเดียวล้มทั้งหน้า
         */
        const daysInMonth = new Date(
          Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0),
        ).getUTCDate();
        const monthFrom = `${month}-01`;
        const monthTo = `${month}-${String(daysInMonth).padStart(2, "0")}`;

        const [
          rates,
          companies,
          shifts,
          devices,
          enrollments,
          person,
          patterns,
          assigned,
          dayOffOverrides,
          leaveTypes,
          leaveRequests,
        ] = await Promise.all([
            // อัตราค่าจ้างเป็นข้อมูลอ่อนไหว — ไม่ใช่ CEO/คนที่ CEO เลือก ไม่ขอเลย (API ก็ปฏิเสธอยู่แล้ว)
            canManageSalary ? wfTry<Paged<CompensationRate>>(`/compensation-rates?employment_id=${id}`) : Promise.resolve(null),
            wfTry<Paged<Company>>("/companies"),
            wfTry<Paged<{ id: string; code: string; name: string; rest_day: boolean; start_minutes: number; end_minutes: number }>>(
              "/shifts",
            ),
            wfTry<Paged<Device>>("/devices"),
            wfTry<Paged<BiometricEnrollment>>(`/biometric-enrollments?employment_id=${id}`),
            /*
             * คนนี้คนเดียว — ดึงตรง ไม่ไล่หาจากหน้าแรกของ /people ซึ่งแบ่งหน้า:
             * บริษัทที่คนมากกว่าหนึ่งหน้า คนท้าย ๆ จะหาไม่เจอ แล้วหน้านี้จะเงียบ ๆ
             * หายทั้งช่องแก้ชื่อและคะแนนผลงาน โดยไม่มีอะไรบอกว่าทำไม
             */
            wfTry<Person>(`/people/${employment.person_id}`),
            /*
             * ตารางกะที่ผูกไว้จริง — ต้องอ่านกลับมาแสดง ไม่งั้นฟอร์มด้านล่างเป็น
             * แค่ช่องเปล่าที่เติมค่าเดาไว้ แล้วคนที่ตั้งใจมาแก้แค่วันเสาร์จะกด
             * ทับทั้งสัปดาห์โดยไม่รู้ตัว
             */
            wfTry<{ items: RecurringPattern[] }>(
              `/recurring-work-patterns?employment_id=${id}`,
            ),
            wfTry<{ items: { work_date: string; shift_id: string | null }[] }>(
              `/shift-assignments?from=${monthFrom}&to=${monthTo}&employment_id=${id}`,
            ),
            loadDayOffOverrides(session.orgId, id, month),
            // วันหยุดตามสิทธิ์ (Day-Off) ของคนนี้ในเดือนที่ดู — ชุดเดียวกับที่พนักงานลงเองในปฏิทินทีม
            wfTry<Paged<LeaveType>>("/leave-types"),
            wfTry<Paged<LeaveRequest>>(`/leave-requests?employment_id=${id}&from=${monthFrom}&to=${monthTo}`),
          ]);

        const weeklyDayOff = await loadWeeklyDayOff(session.orgId, id);
        const typeOf = new Map((leaveTypes?.items ?? []).map((t) => [t.id, t]));
        // "วันหยุดตามสิทธิ์" = อนุมัติอัตโนมัติ ไม่ต้องส่งรายงาน — เกณฑ์เดียวกับที่ workforce ใช้จำนวนวัน
        // รายคนของเดือน (leave.service submitRequest) Holiday แบบสะสมมีกติกาของตัวเอง ไม่นับที่นี่
        const isDayOffType = (t: LeaveType | undefined): t is LeaveType =>
          t !== undefined && t.auto_approve && !t.requires_reports && !t.accrues_from_holidays;
        const dayOffEntries = (leaveRequests?.items ?? [])
          .filter((r) => r.status === "APPROVED" || r.status === "SUBMITTED")
          .map((r) => ({
            id: r.id,
            date: r.starts_on,
            typeName: typeOf.get(r.leave_type_id)?.name ?? tx.raw("k335"),
            leaveTypeId: r.leave_type_id,
            isDayOff: isDayOffType(typeOf.get(r.leave_type_id)),
            pending: r.status === "SUBMITTED",
          }));
        // หนึ่งแถวต่อประเภทวันหยุดตามสิทธิ์ของบริษัท — จำนวนของเดือนนี้ (แก้รายคน > วัน/เดือน ของประเภท) กับที่ลงไปแล้ว
        const dayOffTypes = (leaveTypes?.items ?? []).filter(isDayOffType).map((t) => {
          const resolved = resolveDayOffDays(dayOffOverrides, t.id, t.monthly_quota_days);
          return {
            id: t.id,
            name: t.name,
            typeDefault: t.monthly_quota_days,
            ...resolved,
            // 0 จากค่าของประเภท = ไม่จำกัด · 0 ที่ HR ตั้งให้คนนี้ = ไม่ให้หยุดเลย
            limit: resolved.source === "type" && t.monthly_quota_days === 0 ? null : resolved.days,
            // วันที่ถูกตัดยังนับว่าใช้สิทธิ์ไปแล้ว
            used:
              dayOffEntries.filter((e) => e.leaveTypeId === t.id).length +
              (leaveRequests?.items ?? []).filter((r) => r.leave_type_id === t.id && r.status === "FORFEITED").length,
          };
        });

        const companyId = companies?.items[0]?.id;
        const shiftItems = shifts?.items ?? [];

        /*
         * ตัวเลือกกะชุดเดียวใช้ทั้งฟอร์มผูกกะและปฏิทินวันหยุด — สองที่ต้องเรียก
         * กะเดียวกันด้วยชื่อเดียวกัน ไม่งั้นคนเทียบกันเองไม่ออกว่าอันไหนคืออันไหน
         */
        const shiftOptions = shiftItems.map((sh) => {
          const base = sh.rest_day
            ? tx("k336", { p0: String(sh.name) })
            : `${sh.name} ${minutesToClock(sh.start_minutes)}-${minutesToClock(sh.end_minutes)}`;
          /*
           * บริษัทที่เผลอสร้างกะชื่อเวลาเดียวกันสองใบจะได้ตัวเลือกหน้าตาเหมือนกัน
           * เป๊ะ เลือกไม่ถูกว่าอันไหนคืออันไหน — ต่อรหัสกะให้เฉพาะตอนที่ชื่อชนกันจริง
           * จะได้ไม่รกกับบริษัทที่ตั้งชื่อดีอยู่แล้ว
           */
          const duplicated =
            shiftItems.filter(
              (other) =>
                other.name === sh.name &&
                other.start_minutes === sh.start_minutes &&
                other.end_minutes === sh.end_minutes,
            ).length > 1;
          return {
            id: sh.id,
            label: duplicated ? `${base} · ${sh.code}` : base,
            restDay: sh.rest_day,
          };
        });

        /*
         * ใบที่ยังไม่ปิด (effective_to = null) คือตารางที่ใช้อยู่ — API เรียงจาก
         * วันเริ่มล่าสุดมาก่อน จึงหยิบใบแรกที่ยังเปิดอยู่
         *
         * `undefined` แปลว่าอ่านไม่ได้ (ไม่มีสิทธิ์/API ล่ม) ซึ่งต่างจาก `null`
         * ที่แปลว่าอ่านได้แล้วและยังไม่เคยผูกกะ — ฟอร์มบอกคนละเรื่องกัน
         */
        const openPattern = patterns?.items.find((p) => p.effective_to === null);
        /*
         * เข้าถึงผ่าน `?.` ทุกจุด — `patterns` มาจาก wfTry ที่ผ่าน JSON.parse ตรง ๆ
         * ไม่มีการตรวจ shape รันไทม์ ถ้า workforce-api เวอร์ชันที่รันอยู่จริงตอบ
         * โครงสร้างต่างจากที่ประกาศไว้ (เช่นยังไม่ได้ deploy โค้ดล่าสุด) การเข้าถึง
         * แบบ `.monday.id` ตรง ๆ จะโยน TypeError กลางการ render ทำให้ทั้งหน้าพัง
         * เป็นจอขาว — ที่นี่ต้องพังแบบนุ่มนวลกว่านั้น: ถือว่าอ่านตารางไม่ได้แทน
         */
        const currentPattern: CurrentPattern | null | undefined =
          patterns === null
            ? undefined
            : openPattern === undefined
              ? null
              : {
                  effectiveFrom: openPattern.effective_from,
                  effectiveTo: openPattern.effective_to,
                  days: {
                    monday: openPattern.monday?.id ?? null,
                    tuesday: openPattern.tuesday?.id ?? null,
                    wednesday: openPattern.wednesday?.id ?? null,
                    thursday: openPattern.thursday?.id ?? null,
                    friday: openPattern.friday?.id ?? null,
                    saturday: openPattern.saturday?.id ?? null,
                    sunday: openPattern.sunday?.id ?? null,
                  },
                };

        const restShiftId = shiftItems.find((sh) => sh.rest_day)?.id ?? null;
        // กะที่ผูกไว้จริง — ปฏิทินวันหยุดต้องเขียนวันทำงานด้วยกะเดียวกันนี้
        const boundShiftId =
          openPattern === undefined
            ? null
            : (DAY_FIELDS.map((field) => openPattern[field]?.id ?? null).find(
                (id) => id !== null && id !== restShiftId,
              ) ?? null);
        const initialOff = (assigned?.items ?? [])
          .filter((a) => a.shift_id !== null && a.shift_id === restShiftId)
          .map((a) => a.work_date);
        const prevMonth = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 2, 1))
          .toISOString()
          .slice(0, 7);
        const nextMonth = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 1))
          .toISOString()
          .slice(0, 7);

        const liveEnrollments = (enrollments?.items ?? []).filter(
          (en) => en.status !== "DELETED",
        );
        const activeDevices = (devices?.items ?? []).filter((d) => d.status === "ACTIVE");

        // ลายนิ้วมือกลาง: สิทธิ์ใช้เครื่อง + สถานะ sync รายเครื่องของคนนี้ (wfTry — ฟีเจอร์ปิด/ไม่มีสิทธิ์ต้องไม่ทำให้หน้าพัง)
        const [bioAccess, bioJobs] = await Promise.all([
          wfTry<BiometricAccess>(`/employments/${id}/biometric-access`),
          wfTry<{ items: SyncJob[] }>(`/biometric-sync/jobs?employment_id=${id}`),
        ]);

        // พ้นสภาพแล้ว: บัญชีเข้าสู่ระบบ/ลายนิ้วมือยังค้างอยู่ไหม — แสดงให้คนจัดการพนักงานเห็นและปิดได้จากหน้านี้
        const offboard = canManage && employment.terminated_on ? await accountOfEmployment(session.orgId, id).catch(() => null) : null;
        const lastDayPassed = !!employment.terminated_on && employment.terminated_on < bangkokDay();

        /*
         * คะแนนผลงานอยู่ใน core.performance_events ซึ่งผูกกับ core.users.id
         * ส่วนทะเบียนจ้างงานอยู่ฝั่ง workforce — จับคู่ด้วยอีเมล ค่าเดียวที่ทั้งสอง
         * ระบบมีและไม่ซ้ำ (ตัวเดียวกับที่ provisionPrincipal และหน้านำเข้าใช้)
         */
        const email = person?.email?.toLowerCase();
        const now = new Date();
        // รอบเกรดปัจจุบัน (ตัดวันที่ 25 — score-period.ts)
        const period = await callData("scorePeriodConfig");
        const scorecard =
          email === undefined
            ? null
            : await callData("periodScorecards", period, scorePeriodOf(period, now))
                .then((r) => r.cards.find((c) => c.email.toLowerCase() === email) ?? null)
                .catch(() => null);

        const wageIncomplete = canManageSalary && (rates === null || rates.items.length === 0);

        /*
         * รายการหักคะแนนแยกทีละครั้งพร้อมวันที่ — เดิมเห็นแค่ยอดรวมตามหมวด
         * ("ขาดงาน 9 ครั้ง -45") ซึ่งพนักงานโต้แย้งไม่ได้ว่าครั้งไหนผิดพลาด
         * (สเปคข้อ 4.5) ดึงเฉพาะตอนเปิดแท็บคะแนน ไม่ต้องกวนฐานข้อมูลทุกแท็บ
         */
        const scoreEvents =
          tab === "score" && scorecard !== null
            ? withoutSupersededLateReports(await callData("userEvents", scorecard.userId, { limit: 15 }))
            : [];
        // ทุกเหตุการณ์ของเดือนนี้ — ให้กดขยายแต่ละหมวดใน "เสียคะแนนเพราะ" แล้วเห็นครบทุกวัน
        const monthEvents =
          tab === "score" && scorecard !== null
            ? withoutSupersededLateReports(await callData("userPeriodEvents", scorecard.userId, period, scorePeriodOf(period, now)))
            : [];

        // ค่าคอมเดือนนี้ของคนนี้ — คิดจากชุดเดียวกับแท็บค่าคอม ยอดจึงตรงกันเสมอ
        const commissionMonth = resolveScorePeriodParam(period, undefined);
        const commission =
          tab === "score" && canSeeCommission && scorecard !== null
            ? await loadCommissionMonth(session.orgId, commissionMonth).catch(() => null)
            : null;
        const commissionShare =
          commission?.pool == null
            ? null
            : (commission.split.shares.find((s) => s.userId === scorecard?.userId) ?? null);

        return (
          <div className="flex flex-col gap-4">
            <div className="flex items-center gap-3 border-b border-(--line) pb-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-(--app-pale,var(--bg-soft)) text-sm font-bold text-(--app-strong,var(--ink))">
                {employment.display_name.trim().slice(0, 2).toUpperCase()}
              </div>
              <div className="min-w-0">
                <p className="truncate text-base font-bold text-(--ink)">
                  {employment.full_name}
                  {employment.display_name !== employment.full_name && (
                    <span className="ml-1.5 font-normal text-(--ink-soft)">
                      ({employment.display_name})
                    </span>
                  )}
                </p>
                <p className="truncate text-xs text-(--ink-soft)">
                  {employment.employee_code} · {tx.label(employmentTypeLabel(employment.employment_type))}
                  {" · "}{tx.raw("k337")}{formatDate(employment.hired_on, tx.en)}
                </p>
              </div>
              <div className="ml-auto shrink-0">
                <StatusBadge value={employment.status} />
              </div>
            </div>

            <div className="flex gap-1 overflow-x-auto border-b border-(--line)">
              {tabs.map((t) => (
                <Link
                  key={t.id}
                  href={t.id === "info" ? `/hr/employees/${id}` : `/hr/employees/${id}?tab=${t.id}`}
                  className={`shrink-0 border-b-2 px-3 py-2 text-sm font-medium ${
                    tab === t.id
                      ? "border-(--app-strong,var(--ink)) text-(--ink)"
                      : "border-transparent text-(--ink-soft) hover:text-(--ink)"
                  }`}
                >
                  {tx.label(t.label)}
                  {t.id === "wage" && wageIncomplete && (
                    <span
                      className="ml-1.5 inline-block h-1.5 w-1.5 rounded-full align-middle"
                      style={{ backgroundColor: "var(--tone-warn)" }}
                      title={tx.raw("k338")}
                    />
                  )}
                </Link>
              ))}
            </div>

            {tab === "info" && (
              <>
            {hasPermission(session, ADMIN_PERMS.userManage) && employment.status !== "TERMINATED" && <LineLinkCard employmentId={id} />}
            <SectionCard title={tx.raw("k339")}>
              <div className="mb-3 flex flex-wrap items-center gap-2">
                <span className="font-mono text-sm text-(--ink-soft)">
                  {employment.employee_code}
                </span>
                <StatusBadge value={employment.status} />
              </div>
              <Row label={tx.raw("k340")} value={employment.full_name} />
              <Row label={tx.raw("k341")} value={employment.display_name} />
              {canManage ? (
                // แก้ได้ที่นี่ (เดิมตั้งได้ตอนเพิ่มพนักงานเท่านั้น) — อัตราค่าจ้างตั้งแยกที่แท็บค่าจ้าง
                <form action={updateEmploymentTypeAction} className="flex flex-wrap items-center gap-2 py-1.5">
                  <input type="hidden" name="employment_id" value={employment.id} />
                  <span className="w-32 shrink-0 text-sm text-(--ink-soft)">{tx.raw("k342")}</span>
                  <select
                    id="employment-type"
                    name="employment_type"
                    defaultValue={employment.employment_type}
                    className={`${inputClass} w-40`}
                    aria-label={tx.raw("k342")}
                  >
                    <option value="MONTHLY">{tx.raw("k343")}</option>
                    <option value="DAILY">{tx.raw("k344")}</option>
                    <option value="HOURLY">{tx.raw("k345")}</option>
                  </select>
                  <Button type="submit" size="sm" variant="outline">{tx.raw("k153")}</Button>
                </form>
              ) : (
                <Row
                  label={tx.raw("k342")}
                  value={tx.label(employmentTypeLabel(employment.employment_type))}
                />
              )}
              <Row label={tx.raw("k346")} value={formatDate(employment.hired_on, tx.en)} />
              {employment.terminated_on && (
                <Row
                  label={tx.raw("k347")}
                  value={formatDate(employment.terminated_on, tx.en)}
                />
              )}
              <Row label={tx.raw("k348")} value={employment.time_zone} />
              {offboard && (
                <div className="mt-2 border-t border-(--line) pt-2">
                  <Row
                    label={tx.raw("k349")}
                    value={
                      !offboard.user
                        ? tx.raw("k350")
                        : !offboard.user.isActive
                          ? tx.raw("k351")
                          : offboard.user.disableOn
                            ? tx("k352", { p0: String(formatDate(offboard.user.disableOn, tx.en)) })
                            : tx.raw("k353")
                    }
                  />
                  {offboard.user?.isActive && !offboard.user.disableOn && (
                    <div role="alert" className="mt-2 rounded-(--radius) border border-(--tone-warn) p-3">
                      <p className="text-sm font-semibold text-(--ink)">{tx.raw("k354")}</p>
                      {offboard.user.protectedRole ? (
                        <p className="mt-1 text-xs text-(--ink-soft)">{tx.raw("k355")}</p>
                      ) : offboard.user.id === session.userId ? (
                        <p className="mt-1 text-xs text-(--ink-soft)">{tx.raw("k356")}</p>
                      ) : (
                        <form action={closeTerminatedAccountAction} className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                          <input type="hidden" name="employment_id" value={id} />
                          <p className="text-xs text-(--ink-soft)">
                            {lastDayPassed
                              ? tx.raw("k357")
                              : tx.raw("k358")}
                          </p>
                          <Button type="submit" size="sm" variant="danger" className="h-10 shrink-0">
                            {lastDayPassed ? tx.raw("k359") : tx.raw("k360")}
                          </Button>
                        </form>
                      )}
                    </div>
                  )}
                  {lastDayPassed && liveEnrollments.length > 0 && (
                    <p role="alert" className="mt-2 rounded-(--radius) border border-(--tone-warn) p-3 text-xs text-(--ink)">{tx.raw("k361")}{liveEnrollments.length}{tx.raw("k362")}</p>
                  )}
                </div>
              )}
            </SectionCard>

            {canManage && (
              <SectionCard
                title={tx.raw("k363")}
                description={tx.raw("k364")}
              >
                {person === null ? (
                  <EmptyState>{tx.raw("k365")}</EmptyState>
                ) : (
                  <form
                    action={updateEmployeeNameAction}
                    className="grid grid-cols-1 gap-3 sm:grid-cols-3"
                  >
                    <input type="hidden" name="employment_id" value={employment.id} />
                    <input type="hidden" name="person_id" value={person.id} />
                    <Field label={tx.raw("k366")}>
                      <input
                        name="first_name"
                        required
                        maxLength={100}
                        defaultValue={person.first_name}
                        className={inputClass}
                      />
                    </Field>
                    <Field label={tx.raw("k367")}>
                      <input
                        name="last_name"
                        required
                        maxLength={100}
                        defaultValue={person.last_name}
                        className={inputClass}
                      />
                    </Field>
                    <Field label={tx.raw("k368")}>
                      <input
                        name="preferred_name"
                        maxLength={100}
                        defaultValue={person.preferred_name}
                        className={inputClass}
                      />
                    </Field>
                    <div className="sm:col-span-3">
                      <Button type="submit" size="sm">{tx.raw("k185")}</Button>
                    </div>
                  </form>
                )}
              </SectionCard>
            )}
              </>
            )}

            {tab === "score" && scorecard !== null && (
              <SectionCard
                title={tx.raw("k369")}
                description={tx.raw("k370")}
                action={
                  <Link href="/admin/performance">
                    <Button size="sm" variant="outline">{tx.raw("k371")}</Button>
                  </Link>
                }
              >
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  <StatCard
                    label={tx.raw("k372")}
                    value={scorecard.grade}
                    tone={
                      scorecard.grade === "F" ? "var(--danger)" : "var(--app-strong)"
                    }
                  />
                  <StatCard label={tx.raw("k373")} value={String(scorecard.score)} />
                  <StatCard
                    label={tx.raw("k374")}
                    value={String(scorecard.eventCount)}
                    hint={scorecard.eventCount === 0 ? tx.raw("k375") : tx.raw("k376")}
                  />
                  {commission !== null && (
                    <StatCard
                      label={tx("k377", { p0: String(monthDisplay(commissionMonth, tx.en)) })}
                      value={commissionShare === null ? "—" : formatSatang(commissionShare.amountSatang)}
                      hint={
                        commission.pool === null
                          ? tx.raw("k378")
                          : commissionShare === null
                            ? tx.raw("k379")
                            : tx("k380", { p0: String(commissionShare.weight) })
                      }
                      href="/salary/commission"
                    />
                  )}
                </div>

                {scorecard.byCategory.length > 0 && (
                  <div className="mt-3">
                    <ScoreBreakdown
                      rows={scorecard.byCategory}
                      events={monthEvents}
                      attendanceHref={(d) => `/hr?date=${d}`}
                    />
                  </div>
                )}
              </SectionCard>
            )}
            {tab === "score" && scorecard !== null && scoreEvents.length > 0 && (
              <SectionCard
                title={tx.raw("k381")}
                description={tx.raw("k382")}
              >
                <DataTable head={[tx.raw("k331"), tx.raw("k113"), tx.raw("k383"), ""]}>
                  {scoreEvents.map((ev) => {
                    const label =
                      PERFORMANCE_CATEGORIES[ev.category as keyof typeof PERFORMANCE_CATEGORIES] ??
                      ev.category;
                    const workDate = eventDay(ev.occurredAt);
                    return (
                      <tr key={ev.id} className="hover:bg-(--bg-soft)">
                        <Td>{formatDate(workDate, tx.en)}</Td>
                        <Td>
                          {label}
                          {ev.note && (
                            <span className="ml-1.5 text-xs text-(--ink-soft)">({ev.note})</span>
                          )}
                        </Td>
                        <Td align="right" className="font-medium">
                          <span style={{ color: Number(ev.points) < 0 ? "var(--danger)" : "var(--tone-ok)" }}>
                            {Number(ev.points) > 0 ? `+${ev.points}` : String(ev.points)}
                          </span>
                        </Td>
                        <Td>
                          {ev.source === "workforce" && (
                            <Link
                              href={`/hr?date=${workDate}`}
                              className="text-xs text-(--app-strong,var(--ink)) hover:underline"
                            >{tx.raw("k384")}</Link>
                          )}
                        </Td>
                      </tr>
                    );
                  })}
                </DataTable>
              </SectionCard>
            )}
            {tab === "score" && scorecard === null && (
              <EmptyState>{tx.raw("k385")}</EmptyState>
            )}

            {tab === "wage" && (
            <SectionCard
              title={tx.raw("k386")}
              description={tx.raw("k387")}
            >
              {rates === null ? (
                <NoPermission what={tx.raw("k386")} />
              ) : rates.items.length === 0 ? (
                <p className="text-sm text-(--ink-soft)">{tx.raw("k338")}</p>
              ) : (
                <DataTable head={[tx.raw("k388"), tx.raw("k389"), tx.raw("k390"), tx.raw("k391"), tx.raw("k392")]}>
                  {rates.items.map((rate) => (
                    <tr key={rate.id} className="hover:bg-(--bg-soft)">
                      <Td>{tx.label(employmentTypeLabel(rate.pay_basis))}</Td>
                      <Td align="right" className="font-medium">
                        {formatMoney(rate.amount)} {rate.currency}
                      </Td>
                      <Td>{formatDate(rate.effective_from, tx.en)}</Td>
                      <Td>
                        {rate.effective_to ? formatDate(rate.effective_to, tx.en) : tx.raw("k393")}
                      </Td>
                      <Td className="text-(--ink-soft)">{rate.note || "—"}</Td>
                    </tr>
                  ))}
                </DataTable>
              )}

              {canManageSalary && (
                <details className="mt-3">
                  <summary className="cursor-pointer text-sm text-(--app-strong)">{tx.raw("k394")}</summary>
                  <form
                    action={addCompensationRateAction}
                    className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-4"
                  >
                    <input type="hidden" name="employment_id" value={employment.id} />
                    <Field label={tx.raw("k395")}>
                      <select
                        name="pay_basis"
                        defaultValue={employment.employment_type}
                        className={inputClass}
                      >
                        <option value="MONTHLY">{tx.raw("k343")}</option>
                        <option value="DAILY">{tx.raw("k344")}</option>
                        <option value="HOURLY">{tx.raw("k345")}</option>
                      </select>
                    </Field>
                    <Field label={tx.raw("k396")}>
                      <input
                        name="amount"
                        required
                        inputMode="decimal"
                        placeholder="0.00"
                        className={inputClass}
                      />
                    </Field>
                    <Field label={tx.raw("k397")}>
                      <input
                        type="date"
                        name="effective_from"
                        required
                        defaultValue={new Date().toISOString().slice(0, 10)}
                        className={inputClass}
                      />
                    </Field>
                    <div className="flex items-end">
                      <Button type="submit">{tx.raw("k153")}</Button>
                    </div>
                    <Field label={tx.raw("k392")}>
                      <input name="note" maxLength={500} className={inputClass} />
                    </Field>
                  </form>
                  <p className="mt-2 text-xs text-(--ink-soft)">{tx.raw("k398")}<b>{tx.raw("k399")}</b>{tx.raw("k400")}</p>
                </details>
              )}

              {wageLog.length > 0 && (
                <div className="mt-4" data-testid="wage-log">
                  <p className="mb-1.5 text-sm font-semibold text-(--ink)">{tx.raw("k401")}</p>
                  <ul className="flex flex-col gap-1.5 text-sm">
                    {wageLog.map((l, i) => (
                      <li key={i} className="flex flex-wrap gap-x-3 gap-y-0.5 border-b border-(--line)/60 pb-1.5 last:border-b-0">
                        <span className="tabular-nums text-(--ink-soft)">
                          {new Date(l.at).toLocaleString(tx.en ? "en-GB" : "th-TH", { timeZone: "Asia/Bangkok", dateStyle: "medium", timeStyle: "short" })}
                        </span>
                        <span className="font-medium text-(--ink)">{l.byName}</span>
                        <span className="text-(--ink)">{l.summary}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </SectionCard>
            )}

            {tab === "shift" && (
              <>
            {/*
              ชื่อการ์ดต้องมีคำว่า "ผูกกะ" — หน้าลงเวลาเรียกสิ่งนี้ว่า "ยังไม่ผูกกะ"
              แล้วส่งคนมาที่นี่ แต่ทั้งหน้าไม่เคยมีคำนั้นโผล่สักที่ (หัวข้อเดิมคือ
              "ตารางกะประจำสัปดาห์" ปุ่มคือ "บันทึกตาราง") คนจึงกวาดตาหาไม่เจอ
              ทั้งที่ยืนอยู่บนมันแล้ว — ศัพท์สองหน้าจอต้องเป็นคำเดียวกัน
            */}
            <SectionCard
              title={tx.raw("k402")}
              description={tx.raw("k403")}
            >
              {canManage ? (
                <AssignShiftForm
                  employments={[]}
                  lockedTo={id}
                  shifts={shiftOptions}
                  current={currentPattern}
                  today={new Date().toISOString().slice(0, 10)}
                />
              ) : (
                <p className="text-sm text-(--ink-soft)">{tx.raw("k404")}</p>
              )}
            </SectionCard>

            {/* วันหยุดรายคน — ย้ายมาจาก /hr/holidays เดิม ที่นี่เป็นเจ้าของแหล่งเดียว */}
            <SectionCard
              title={tx.raw("k405")}
              description={tx.raw("k406")}
              action={
                <div className="flex items-center gap-1">
                  <Link href={`/hr/employees/${id}?tab=${tab}&month=${prevMonth}`} scroll={false}>
                    <Button size="sm" variant="outline">
                      ◀
                    </Button>
                  </Link>
                  <span className="px-1 font-mono text-sm">{month}</span>
                  <Link href={`/hr/employees/${id}?tab=${tab}&month=${nextMonth}`} scroll={false}>
                    <Button size="sm" variant="outline">
                      ▶
                    </Button>
                  </Link>
                </div>
              }
            >
              {canManage ? (
                <div className="flex flex-col gap-4">
                  <InternWeeklyForm employmentId={id} weekly={weeklyDayOff} daysPerWeek={INTERN_DAYS_PER_WEEK} />
                  {weeklyDayOff === null && dayOffTypes.map((t) => (
                    <DayOffQuotaForm
                      key={t.id}
                      employmentId={id}
                      month={month}
                      leaveTypeId={t.id}
                      typeName={t.name}
                      days={t.days}
                      source={t.source}
                      typeDefault={t.typeDefault}
                      used={t.used}
                      note={t.note}
                      fromMonth={t.fromMonth}
                    />
                  ))}
                  {weeklyDayOff === null && dayOffOverrides.legacyStanding !== null && (
                    <LegacyStandingNotice employmentId={id} standing={dayOffOverrides.legacyStanding} />
                  )}
                  {companyId === undefined ? (
                    <p className="text-sm text-(--ink-soft)">{tx.raw("k407")}</p>
                  ) : (
                    <EmployeeDayOffCalendar
                      // เปลี่ยนเดือน/ข้อมูล = เริ่มสถานะใหม่ (ข้อความ error ของเดือนก่อนไม่ค้าง)
                      key={month}
                      employmentId={id}
                      month={month}
                      dayOffTypes={dayOffTypes.map((t) => ({ id: t.id, name: t.name, days: weeklyDayOff === null ? t.limit : null }))}
                      weeklyDays={weeklyDayOff}
                      entries={dayOffEntries}
                      legacyOff={initialOff}
                      legacyClear={
                        restShiftId !== null && boundShiftId !== null
                          ? { companyId, restShiftId, workShiftId: boundShiftId }
                          : null
                      }
                    />
                  )}
                </div>
              ) : (
                <p className="text-sm text-(--ink-soft)">{tx.raw("k408")}</p>
              )}
            </SectionCard>
              </>
            )}

            {tab === "attendance" && (
            <SectionCard
              title={tx.raw("k409")}
              description={tx.raw("k410")}
            >
              {liveEnrollments.length > 0 && (
                <div className="mb-3 flex flex-wrap items-center gap-2">
                  {liveEnrollments.map((en) => (
                    <Pill
                      key={en.id}
                      tone={en.status === "ACTIVE" ? "var(--tone-ok)" : "var(--tone-warn)"}
                    >
                      {deviceCodeOf(tx, devices?.items ?? [], en.device_id)} · slot {en.template_slot} ·{" "}
                      {en.status === "ACTIVE"
                        ? tx.raw("k411")
                        : en.status === "DELETE_PENDING"
                          ? tx.raw("k412")
                          : en.status === "SUSPENDED"
                            ? tx.raw("k413")
                            : tx.raw("k414")}
                    </Pill>
                  ))}
                  {canManage && (
                    <form action={deleteEnrollmentsAction}>
                      <input type="hidden" name="employmentId" value={id} />
                      <Button type="submit" size="sm" variant="danger">{tx.raw("k415")}</Button>
                    </form>
                  )}
                </div>
              )}

              {(bioJobs?.items.length ?? 0) > 0 && (
                <div className="mb-3">
                  <p className="mb-1.5 text-xs font-medium text-(--ink-soft)">{tx.raw("k416")}</p>
                  <div className="flex flex-wrap items-center gap-2">
                    {bioJobs?.items.map((j) => {
                      const meta = SYNC_STATUS[j.status];
                      return (
                        <Pill key={j.id} tone={meta.tone}>
                          {deviceCodeOf(tx, devices?.items ?? [], j.device_id)}
                          {j.is_source ? tx.raw("k417") : ""} · {tx.label(meta.label)}
                        </Pill>
                      );
                    })}
                    {canManage && (
                      <form action={resyncBiometricAction}>
                        <input type="hidden" name="employmentId" value={id} />
                        <Button type="submit" size="sm" variant="outline">{tx.raw("k418")}</Button>
                      </form>
                    )}
                  </div>
                </div>
              )}

              {bioAccess && canManage && (
                <form action={saveBiometricAccessAction} className="mb-4 rounded-(--radius) border border-(--line) p-3">
                  <input type="hidden" name="employmentId" value={id} />
                  <p className="text-sm font-medium">{tx.raw("k419")}</p>
                  <p className="mb-2 text-xs text-(--ink-soft)">{tx.raw("k420")}</p>
                  <select name="mode" defaultValue={bioAccess.mode} className="mb-2 h-10 rounded-(--radius) border border-(--line) bg-(--bg) px-2 text-sm">
                    <option value="ALL_DEVICES">{tx.raw("k421")}</option>
                    <option value="SELECTED">{tx.raw("k422")}</option>
                  </select>
                  <div className="mb-2 flex flex-wrap gap-x-4 gap-y-1.5">
                    {activeDevices.map((d) => (
                      <label key={d.id} className="flex items-center gap-1.5 text-sm">
                        <input
                          type="checkbox"
                          name="device_ids"
                          value={d.id}
                          defaultChecked={bioAccess.device_ids.includes(d.id)}
                        />
                        <span className="font-mono text-xs">{d.device_code}</span>
                      </label>
                    ))}
                  </div>
                  <Button type="submit" size="sm">{tx.raw("k423")}</Button>
                </form>
              )}

              {canManage ? (
                <EnrollFingerprintForm
                  employments={[]}
                  lockedTo={id}
                  devices={activeDevices.map((d) => ({
                    id: d.id,
                    label: `${d.device_code}${d.name ? ` · ${d.name}` : ""}`,
                  }))}
                />
              ) : liveEnrollments.length === 0 ? (
                <EmptyState>{tx.raw("k424")}</EmptyState>
              ) : null}
            </SectionCard>
            )}

            {tab === "info" && canManage && employment.status === "ACTIVE" && (
              <SectionCard
                title={tx.raw("k425")}
                description={tx.raw("k426")}
              >
                <form
                  action={terminateEmploymentAction}
                  className="grid grid-cols-1 gap-3 sm:grid-cols-3"
                >
                  <input type="hidden" name="employment_id" value={employment.id} />
                  <Field label={tx.raw("k427")}>
                    <input
                      type="date"
                      name="terminated_on"
                      required
                      className={inputClass}
                    />
                  </Field>
                  <Field label={tx.raw("k43")}>
                    <input name="reason" maxLength={200} className={inputClass} />
                  </Field>
                  {hasNoEmail(person?.email) ? (
                    <p className="m-0 rounded-lg border border-(--line) p-3 text-sm text-(--ink) sm:col-span-3">{tx.raw("k428")}</p>
                  ) : (
                  <label className="flex items-start gap-3 rounded-lg border border-(--line) p-3 text-sm text-(--ink) sm:col-span-3">
                    <input type="checkbox" name="disable_account" defaultChecked className="mt-0.5 h-5 w-5 shrink-0 accent-(--brand-navy)" />
                    <span>
                      <span className="block font-medium">{tx.raw("k429")}</span>
                      <span className="block text-xs text-(--ink-soft)">{tx.raw("k430")}</span>
                    </span>
                  </label>
                  )}
                  <div className="flex items-end sm:col-span-3">
                    <Button type="submit" variant="danger">{tx.raw("k425")}</Button>
                  </div>
                </form>
              </SectionCard>
            )}
          </div>
        );
      }}
    />
  );
}
