import "server-only";
/**
 * ตัวแทนของฟังก์ชันอ่านข้อมูล สำหรับหน้าเว็บ (TOR แถว 8, 63, 69) — ชื่อและรูปแบบเหมือนตัวจริง หน้าเว็บเปลี่ยนแค่ที่ import
 * อาร์กิวเมนต์บริษัท/ผู้ใช้ไม่ถูกส่งไป: ฝั่ง API ใช้จาก session เสมอ
 */
import { redirect } from "next/navigation";
import { requireOrg } from "@smartboss/auth";

import { toAttendanceReport } from "@/modules/hr/lib/attendance-export-data";
import { callAccount, callData, shellBoot } from "./call";
import type { moreCalls } from "./more-calls";

type M = typeof moreCalls;
type R<K extends keyof M> = Promise<Awaited<ReturnType<M[K]>>>;

export const ceoTitle = (_orgId?: string | null) => callAccount("ceoTitle");
export const loadSecurityGuards = async () => (await shellBoot()).guards;
export const applyPlatformSettings = () => callAccount("platformSettings");
export const salaryAccess = (_session: unknown) => callAccount("salaryAccess");
export const listForReview = () => callAccount("billingReview");
export const listCustomers = () => callAccount("billingCustomers");
export const loadCustomer = (orgId: string) => callAccount("billingCustomer", orgId);
export const loadReceipt = (id: string) => callAccount("billingReceipt", id);

export const billingStatus = (_orgId: string): R<"billingStatus"> => callData("billingStatus");
export const mySlips = (_orgId: string, _userId: string): R<"mySlips"> => callData("mySlips");
export const mySavings = (_orgId: string, _userId: string): R<"mySavings"> => callData("mySavings");
export const buildMyWorkOverview = (_orgId: string, _userId: string): R<"myWorkOverview"> => callData("myWorkOverview");
export const listExampleItems = (_orgId: string): R<"exampleItems"> => callData("exampleItems");
export const loadOnboarding = (_orgId: string): R<"onboarding"> => callData("onboarding");
export const loadPayCutoffDay = (_orgId: string): R<"payCutoffDay"> => callData("payCutoffDay");
export const loadAttendanceReport = async (_orgId: string, from: string, to: string) => toAttendanceReport(await callData("attendanceReport", from, to));
export const loadCommissionMonth = (_orgId: string, month: string): R<"commissionMonth"> => callData("commissionMonth", month);
export const readPeriodClose = (_orgId: string, month: string): R<"periodClose"> => callData("periodClose", month);
export const loadGradeCommissionColumn = (_orgId: string, grades: Parameters<M["gradeCommissionColumn"]>[1]): R<"gradeCommissionColumn"> => callData("gradeCommissionColumn", grades);
export const loadDayOffOverrides = (_orgId: string, employmentId: string, month: string): R<"dayOffOverrides"> => callData("dayOffOverrides", employmentId, month);
export const loadWeeklyDayOff = (_orgId: string, employmentId: string): R<"weeklyDayOff"> => callData("weeklyDayOff", employmentId);
export const accountOfEmployment = (_orgId: string, employmentId: string): R<"accountOfEmployment"> => callData("accountOfEmployment", employmentId);
export const loadChangeLog = (_orgId: string, q: Parameters<M["changeLog"]>[1]): R<"changeLog"> => callData("changeLog", q);
export const buildMyEventDetails = (_orgId: string, events: Parameters<M["myEventDetails"]>[1]): R<"myEventDetails"> => callData("myEventDetails", events);
export const buildRowActions = (_orgId: string, _userId: string, events: Parameters<M["rowActions"]>[1], period: Parameters<M["rowActions"]>[2]): R<"rowActions"> => callData("rowActions", events, period);
export const buildScoreQueue = (_session: unknown): R<"scoreQueue"> => callData("scoreQueue");
export const listOutings = (_orgId: string): R<"outings"> => callData("outings");
export const outingTableReady = (_orgId: string): R<"outingTableReady"> => callData("outingTableReady");
export const outingsInRange = (_orgId: string, from: string, to: string): R<"outingsInRange"> => callData("outingsInRange", from, to);
export const loadLeaveHistory = (_orgId: string, from: string, to: string): R<"leaveHistory"> => callData("leaveHistory", from, to);
export const loadLeaveScope = (_session: unknown): R<"leaveScope"> => callData("leaveScope");
export const loadLeaveUsage = (history: Parameters<M["leaveUsage"]>[1]): R<"leaveUsage"> => callData("leaveUsage", history);
export const loadOtMarks = async (_orgId: string, from: string, to: string, nameOf: (employmentId: string, fallback: string) => string): R<"otMarks"> => {
  const marks = await callData("otMarks", from, to);
  return Object.fromEntries(Object.entries(marks).map(([day, rows]) => [day, rows.map((r) => ({ ...r, name: nameOf(r.employmentId, r.name) }))]));
};
export const getOrgQuotaBytes = (_orgId: string): R<"orgQuotaBytes"> => callData("orgQuotaBytes");
export const getOrgStorageUsage = (_orgId: string): R<"orgStorageUsage"> => callData("orgStorageUsage");
export const loadInternPeriod = (_orgId: string, period: string): R<"internPeriod"> => callData("internPeriod", period);
export const loadInterns = (_orgId: string, upTo: Parameters<M["interns"]>[1]): R<"interns"> => callData("interns", upTo);
export const unlinkedPeople = (_orgId: string): R<"unlinkedPeople"> => callData("unlinkedPeople");

/** เหมือน requestsPage() เดิม: ไม่มีสิทธิ์ = เด้งออก */
export async function requestsPage(extra?: string) {
  const session = await requireOrg();
  const gate = await callData("requestsGate", extra);
  if ("redirect" in gate) redirect(gate.redirect);
  return { session, viewer: gate.viewer };
}
