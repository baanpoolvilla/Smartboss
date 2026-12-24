import "server-only";
import type { OrgSession } from "@smartboss/auth";
import { prisma } from "@smartboss/database";

import { ceoTitle } from "@/lib/ceo-title";
import { loadSecurityGuards } from "@/lib/security-guards";
import { applyPlatformSettings } from "@/lib/platform-settings";
import { billingStatus, listCustomers, listForReview, loadCustomer, loadReceipt } from "@/lib/billing/data";
import { hasPermission } from "@smartboss/auth";
import { ADMIN_PERMS } from "@/modules/admin/permissions";
import { loadShellNavData } from "@/lib/nav-data";
import { salaryAccess } from "@/modules/salary/lib/access";
import { mySlips } from "@/modules/salary/lib/views";
import { mySavings } from "@/modules/salary/lib/savings";
import { buildMyWorkOverview } from "@/modules/report_task/lib/server/my-work-overview";
import { listExampleItems } from "@/modules/example/data";
import { loadHomeStep, loadStepAfter } from "@/lib/onboarding/next-step";
import { loadOnboarding } from "@/lib/onboarding/progress";
import { loadAttendanceReportRaw, loadPayCutoffDay } from "@/modules/hr/lib/attendance-export-data";
import { loadCommissionMonth, loadGradeCommissionColumn } from "@/modules/hr/lib/commission-data";
import { readPeriodClose } from "@/modules/hr/lib/period-close";
import { loadDayOffOverrides, loadWeeklyDayOff, overrideDaysFor } from "@/lib/day-off-quota";
import { accountOfEmployment } from "@/lib/offboarding";
import { loadChangeLog } from "@/modules/hr/lib/change-log";
import { buildMyEventDetails } from "@/lib/performance-details";
import { buildRowActions } from "@/app/(shell)/hr/my-score/row-actions";
import { buildScoreQueue } from "@/lib/score-request-views";
import { listOutings, outingTableReady, outingsInRange } from "@/modules/hr/lib/outing-days";
import { clockFree, startingLater } from "@/lib/onboarding/team-register";
import { loadLeaveHistory, loadLeaveUsage, type LeaveHistoryRow } from "@/modules/hr/lib/leave-history";
import { leaveScope } from "@/modules/hr/lib/leave-scope";
import { loadOtMarks } from "@/app/(shell)/hr/calendar-ot";
import { canSeeYearlyEntitlements } from "@/modules/hr/lib/yearly-entitlement-access";
import { getOrgQuotaBytes, getOrgStorageUsage } from "@/modules/company-files/lib/quota";
import { loadInternPeriod, loadInterns } from "@/modules/requests/lib/intern-pay";
import { unlinkedPeople } from "@/modules/requests/lib/people-summary";
import { requestsGate } from "@/modules/requests/lib/page";
import { withRequestsTenant } from "@/modules/requests/lib/db";

/** ใช้ได้แม้ผู้ใช้ยังไม่มีบริษัท (ตรวจแค่ว่าล็อกอินแล้ว) — เรียกเป็น account.call.<ชื่อ> */
export const authCalls = {
  /** แยกจาก shellBoot: กดเปลี่ยนหน้าแล้วโครงหน้าไม่โหลดใหม่ หน้าที่ต้องการแค่ชื่อตำแหน่งต้องไม่ลากเมนูทั้งชุดมาด้วย */
  ceoTitle: (s: OrgSession) => ceoTitle(s.orgId),
  /**
   * ของที่โครงหน้าต้องใช้ทุกหน้า รวมเป็นคำขอเดียว (เดิมแยก 3 คำขอ — ตอนเปิดสวิตช์ API ทุกหน้าช้าลง)
   * ตัวเลขแจ้งเตือนข้างเมนู (badge) เป็นชิ้นส่วนหน้าจอ ส่งผ่าน API ไม่ได้ — หน้าเว็บใส่กลับเอง (lib/nav.ts)
   */
  shellBoot: async (s: OrgSession) => {
    const [title, guards, nav] = await Promise.all([ceoTitle(s.orgId), loadSecurityGuards(), loadShellNavData()]);
    return {
      title,
      guards,
      nav: nav && { ...nav, modules: nav.modules.map((m) => ({ ...m, menus: m.menus.map(({ badge: _badge, ...menu }) => menu) })) },
    };
  },
  platformSettings: (s: OrgSession) => (s.roles.includes("SUPER_ADMIN") ? applyPlatformSettings() : Promise.resolve(new Map<string, string>())),
  salaryAccess: (s: OrgSession) => salaryAccess(s),
  /** ใบเสร็จ: ทีมแพลตฟอร์มดูได้ทุกบริษัท · ผู้ดูแลบริษัทดูได้เฉพาะของบริษัทตัวเอง */
  billingReceipt: async (s: OrgSession, id: string) => {
    if (s.roles.includes("SUPER_ADMIN")) return loadReceipt(id, "any");
    if (!s.orgId || !hasPermission(s, ADMIN_PERMS.orgManage)) return null;
    return loadReceipt(id, { orgId: s.orgId });
  },
  billingCustomers: (s: OrgSession) => (s.roles.includes("SUPER_ADMIN") ? listCustomers() : Promise.resolve([] as Awaited<ReturnType<typeof listCustomers>>)),
  billingCustomer: (s: OrgSession, orgId: string) => (s.roles.includes("SUPER_ADMIN") ? loadCustomer(orgId) : Promise.resolve(null)),
  billingReview: (s: OrgSession) => (s.roles.includes("SUPER_ADMIN") ? listForReview() : Promise.resolve([] as Awaited<ReturnType<typeof listForReview>>)),
};

/** ต้องมีบริษัท — บริษัท/ผู้ใช้มาจาก session เสมอ ไม่รับจากอาร์กิวเมนต์ */
export const moreCalls = {
  billingStatus: (s: OrgSession) => billingStatus(s.orgId),
  mySlips: (s: OrgSession) => mySlips(s.orgId, s.userId),
  mySavings: (s: OrgSession) => mySavings(s.orgId, s.userId),
  myWorkOverview: (s: OrgSession) => buildMyWorkOverview(s.orgId, s.userId),
  exampleItems: (s: OrgSession) => listExampleItems(s.orgId),
  onboarding: (s: OrgSession) => loadOnboarding(s.orgId),
  /** การ์ด "ขั้นต่อไป" บนหน้าหลัก — บริษัทที่สมัครเอง */
  homeStep: (s: OrgSession) => loadHomeStep(s),
  stepAfter: (s: OrgSession, from: string) => loadStepAfter(s, from),
  payCutoffDay: (s: OrgSession) => loadPayCutoffDay(s.orgId),
  attendanceReport: (s: OrgSession, from: string, to: string) => loadAttendanceReportRaw(s.orgId, from, to),
  commissionMonth: (s: OrgSession, month: string) => loadCommissionMonth(s.orgId, month),
  periodClose: (s: OrgSession, month: string) => readPeriodClose(s.orgId, month),
  gradeCommissionColumn: (s: OrgSession, grades: Parameters<typeof loadGradeCommissionColumn>[1]) => loadGradeCommissionColumn(s.orgId, grades),
  commissionTierScores: async (s: OrgSession, month: string) =>
    (await prisma.commissionPool.findUnique({ where: { orgId_month: { orgId: s.orgId, month } }, select: { tierScores: true } }))?.tierScores ?? null,
  dayOffOverrides: (s: OrgSession, employmentId: string, month: string) => loadDayOffOverrides(s.orgId, employmentId, month),
  weeklyDayOff: (s: OrgSession, employmentId: string) => loadWeeklyDayOff(s.orgId, employmentId),
  accountOfEmployment: (s: OrgSession, employmentId: string) => accountOfEmployment(s.orgId, employmentId),
  changeLog: (s: OrgSession, q: Parameters<typeof loadChangeLog>[1]) => loadChangeLog(s.orgId, q),
  myEventDetails: (s: OrgSession, events: Parameters<typeof buildMyEventDetails>[1]) => buildMyEventDetails(s.orgId, events),
  rowActions: (s: OrgSession, events: Parameters<typeof buildRowActions>[2], period: Parameters<typeof buildRowActions>[3]) => buildRowActions(s.orgId, s.userId, events, period),
  scoreQueue: (s: OrgSession) => buildScoreQueue(s),
  outings: (s: OrgSession) => listOutings(s.orgId),
  outingTableReady: (s: OrgSession) => outingTableReady(s.orgId),
  outingsInRange: (s: OrgSession, from: string, to: string) => outingsInRange(s.orgId, from, to),
  clockFree: (s: OrgSession) => clockFree(s.orgId),
  startingLater: (s: OrgSession, day: string) => startingLater(s.orgId, day),
  leaveHistory: (s: OrgSession, from: string, to: string) => loadLeaveHistory(s.orgId, from, to),
  leaveScope: (s: OrgSession) => leaveScope(s),
  /** โควตา Day-Off รายคน/รายเดือน — ตัวเดียวกับที่ปฏิทินทีมใช้เดิม */
  leaveUsage: (s: OrgSession, history: LeaveHistoryRow[]) => {
    const overrides = new Map<string, ReturnType<typeof loadDayOffOverrides>>();
    return loadLeaveUsage(s.orgId, history, {
      showYearly: canSeeYearlyEntitlements(s),
      monthlyQuotaFor: async (employmentId, leaveTypeId, month, typeDefault, isDayOff) => {
        if (!isDayOff) return typeDefault;
        if ((await loadWeeklyDayOff(s.orgId, employmentId)) !== null) return 0;
        const key = `${employmentId}|${month}`;
        if (!overrides.has(key)) overrides.set(key, loadDayOffOverrides(s.orgId, employmentId, month));
        return overrideDaysFor(await overrides.get(key)!, leaveTypeId) ?? typeDefault;
      },
    });
  },
  /** ชื่อคนส่งกลับเป็นชื่อสำรอง หน้าเว็บเลือกชื่อแสดงเอง */
  otMarks: (s: OrgSession, from: string, to: string) => loadOtMarks(s.orgId, from, to, (_id, fallback) => fallback),
  orgQuotaBytes: (s: OrgSession) => getOrgQuotaBytes(s.orgId),
  orgStorageUsage: (s: OrgSession) => getOrgStorageUsage(s.orgId),
  internPeriod: (s: OrgSession, period: string) => loadInternPeriod(s.orgId, period),
  interns: (s: OrgSession, upTo: Parameters<typeof loadInterns>[1]) => loadInterns(s.orgId, upTo),
  unlinkedPeople: (s: OrgSession) => unlinkedPeople(s.orgId),
  requestsGate: (s: OrgSession, extra?: string) => requestsGate(s, extra),
  /** เด็กใหม่ของบริษัท — การ์ด "วันแรกของคุณ" บนหน้าแรก */
  myCreatedAt: async (s: OrgSession) => (await prisma.user.findFirst({ where: { orgId: s.orgId, id: s.userId }, select: { createdAt: true } }))?.createdAt ?? null,
  firstScoreEvent: async (s: OrgSession) => (await prisma.performanceEvent.aggregate({ where: { orgId: s.orgId }, _min: { occurredAt: true } }))._min.occurredAt,
  userCreatedDates: (s: OrgSession) => prisma.user.findMany({ where: { orgId: s.orgId }, select: { id: true, createdAt: true } }),
  /** ประชุมในปฏิทินทีม — เฉพาะบริษัทที่เปิดโมดูลงาน */
  meetingUser: async (s: OrgSession) => {
    const [enabled, user] = await Promise.all([
      prisma.orgModule.count({ where: { orgId: s.orgId, isEnabled: true, module: { code: "report_task" } } }),
      prisma.user.findFirst({ where: { orgId: s.orgId, id: s.userId }, select: { id: true, name: true, email: true, roles: { select: { role: { select: { code: true, name: true } } } } } }),
    ]);
    return { enabled, user };
  },
  userNamesByIds: (s: OrgSession, ids: string[]) => prisma.user.findMany({ where: { orgId: s.orgId, id: { in: ids }, isActive: true }, select: { name: true }, orderBy: { name: "asc" } }),
  otRequestLinks: (s: OrgSession, overtimeIds: string[]) =>
    withRequestsTenant(s.orgId, (tx) =>
      tx.moneyRequest.findMany({
        where: { orgId: s.orgId, hrOvertimeRequestId: { in: overtimeIds } },
        select: { id: true, code: true, hrOvertimeRequestId: true },
        orderBy: { code: "asc" },
      }),
    ),
};
