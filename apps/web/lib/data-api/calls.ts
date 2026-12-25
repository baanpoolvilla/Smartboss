import "server-only";
import { moreCalls } from "./more-calls";
import type { OrgSession } from "@smartboss/auth";
import { prisma } from "@smartboss/database";

import { loadFirstScreen } from "@/modules/report_task/lib/server/first-screen-load";
import { isDirectoryOwner } from "@/modules/report_task/lib/db/employee-directory";
import { listDepartmentsWithOverlay } from "@/modules/report_task/lib/db/departments";
import { listOrgUsers } from "@/modules/admin/data/users";
import { workerEmploymentIds } from "@/modules/daily_worker/lib/data";
import { listPeople, workerCompanyOtPercent, workerRateOn } from "@/modules/requests/lib/data";
import { otScanNote } from "@/modules/requests/lib/ot-scan";
import { staffOtEditState } from "@/modules/requests/lib/ot-edit";
import { listPettyHolders } from "@/modules/requests/lib/holders";
import { loadRequests, pettyBalances, readSettings, withRequestsTenant, type RequestView } from "@/modules/requests/lib/db";
import { payPrivacy, usesSalaryModule } from "@/modules/requests/lib/pay-privacy";
import { readSettings as readSalarySettings, withSalaryTenant } from "@/modules/salary/lib/db";
import { periodDates, periodOfDate } from "@/modules/salary/lib/types";
import { toPetty, toPettyTopup } from "@/modules/requests/lib/db";
import { usersWithPermission } from "@/modules/maintenance/data/notify";
import { pettyMonth } from "@/modules/requests/lib/petty-report";
import { WORKER_ROLE_CODE } from "@/modules/daily_worker/permissions";
import { assessmentsFromDb, duplicateTapDays } from "@/modules/hr/data/checkin-review";
import { salaryAccess } from "@/modules/salary/lib/access";
import { withWorkforceTenant } from "@/modules/report_task/lib/db/workforce-calendar";
import { buildPeriodScorecards, buildUserMonthlyScores, listUserEvents, listUserPeriodEvents, loadPerformanceSettings } from "@/lib/performance";
import { loadScorePeriodConfig, loadScorePeriodReadyAt } from "@/lib/score-period-config";
import { bangkokDay } from "@/lib/offboarding";

type Period = Parameters<typeof buildPeriodScorecards>[1];

const addYears = (ymd: string, years: number) => `${Number(ymd.slice(0, 4)) + years}${ymd.slice(4)}`;

/**
 * ฟังก์ชันอ่านข้อมูลทีละตัวที่หน้าเว็บเรียกผ่าน API กลาง (callData) — TOR แถว 8, 63, 69
 * ตัวแรกคือ session ของผู้เรียก (ระบบใส่ให้เอง) ที่เหลือคืออาร์กิวเมนต์จากหน้าเว็บ
 */
const moduleEnabled = async (orgId: string, code: string) =>
  (await prisma.orgModule.count({ where: { orgId, isEnabled: true, module: { code } } })) > 0;

export const calls = {
  ...moreCalls,
  /** ใบเบิก 1 ใบ + ประวัติ + ตั้งค่า + ยอดเงินสดย่อย + ไฟล์ซ้ำกับใบอื่น */
  requestDetail: (s: OrgSession, id: string) =>
    withRequestsTenant(s.orgId, async (tx) => {
      const orgId = s.orgId;
      const [r] = await loadRequests(tx, orgId, { id }, 1);
      if (!r) return null;
      const events = await tx.moneyRequestEvent.findMany({ where: { orgId, requestId: id }, orderBy: { at: "asc" } });
      const settings = await readSettings(tx, orgId);
      const balances = await pettyBalances(tx, orgId);
      // ไฟล์ซ้ำกับใบอื่น (ไม่นับใบนี้เอง)
      const hashes = r.attachments.map((a) => a.sha256);
      const dupRows = hashes.length
        ? await tx.$queryRawUnsafe<{ code: string; sha: string }[]>(
            `SELECT r.code, a->>'sha256' AS sha FROM requests.requests r, jsonb_array_elements(r.attachments) a
              WHERE r.org_id = $1 AND r.id <> $2 AND r.status NOT IN ('rejected','cancelled') AND a->>'sha256' = ANY($3::text[])`,
            orgId,
            id,
            hashes,
          )
        : [];
      return { r, events, settings, balances, dups: new Map(dupRows.map((d) => [d.sha, d.code])) };
    }),
  payPrivacy: (s: OrgSession) => payPrivacy(s),
  /** หน้าเงินสดย่อย: ยอดคงเหลือ · คำขอเติม · รายการซื้อเองรอตรวจ · ตั้งค่า */
  pettyCashOverview: (s: OrgSession) =>
    withRequestsTenant(s.orgId, async (tx) => ({
      reqSettings: await readSettings(tx, s.orgId),
      balances: await pettyBalances(tx, s.orgId),
      pending: (await tx.moneyPettyTopup.findMany({ where: { orgId: s.orgId, status: "pending" }, orderBy: { createdAt: "asc" } })).map(toPettyTopup),
      // "ซื้อของเอง" ที่จ่ายไปก่อน: รอตรวจ + ไม่ผ่านที่ยังไม่ได้เงินคืน (ทุกเดือน ไม่ใช่แค่เดือนที่เลือก)
      toReview: (await tx.moneyPettyCashEntry.findMany({ where: { orgId: s.orgId, voidedAt: null, reviewStatus: { in: ["pending", "rejected"] } }, orderBy: { createdAt: "asc" } })).map(toPetty),
    })),
  pettyMonth: (s: OrgSession, month: string, monthHolders: { userId: string; name: string }[], holder: string | undefined, limit?: number) => pettyMonth(s.orgId, month, monthHolders, holder, limit),
  /** รายชื่อให้ติ๊กตั้งคนถือเงิน = ทุกคนที่ยังใช้งานอยู่ ยกเว้นคนงานรายวัน */
  holderCandidates: (s: OrgSession) =>
    prisma.user.findMany({
      where: { orgId: s.orgId, isActive: true, roles: { none: { role: { code: WORKER_ROLE_CODE } } } },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
  /** ใบเบิกที่อนุมัติแล้วรอจ่าย */
  approvedRequests: (s: OrgSession) => withRequestsTenant(s.orgId, (tx) => loadRequests(tx, s.orgId, { status: "approved" }, 200)),
  usersWithPermission: (s: OrgSession, permission: string) => usersWithPermission(s.orgId, permission),
  usesSalaryModule: (s: OrgSession) => usesSalaryModule(s.orgId),
  /** รอบเงินเดือนของวันที่เบิก (วันหลังวันตัดรอบ = รอบถัดไป) */
  salaryPeriodOf: (s: OrgSession, workDate: string) =>
    withSalaryTenant(s.orgId, async (db) => {
      const { cutoffDay, payDay } = await readSalarySettings(db, s.orgId);
      const p = periodOfDate(workDate, cutoffDay);
      const d = periodDates(p, cutoffDay, payDay);
      return { p, startsOn: d.startsOn, endsOn: d.endsOn };
    }),
  otScanNote: (s: OrgSession, r: RequestView) => otScanNote(s.orgId, r),
  pettyHolders: (s: OrgSession) => listPettyHolders(s.orgId),
  requestPeople: (s: OrgSession) => listPeople(s.orgId),
  requestRepayments: async (s: OrgSession, requestId: string) =>
    (await withRequestsTenant(s.orgId, (tx) => tx.moneyRepayment.findMany({ where: { orgId: s.orgId, requestId, voidedAt: null }, orderBy: { repaidOn: "asc" } }))).map((x) => ({
      id: x.id,
      amount: Number(x.amount),
      repaidOn: x.repaidOn.toISOString().slice(0, 10),
      note: x.note,
      byName: x.byName,
    })),
  staffOtEditState: (s: OrgSession, r: RequestView) => staffOtEditState(s, r),
  workerRateOn: (s: OrgSession, employmentId: string, workDate: string) => workerRateOn(s.orgId, employmentId, workDate),
  requestVendor: (s: OrgSession, vendorId: string) => withRequestsTenant(s.orgId, (tx) => tx.moneyVendor.findFirst({ where: { orgId: s.orgId, id: vendorId } })),
  workerCompanyOtPercent: (s: OrgSession) => workerCompanyOtPercent(s.orgId),
  /** โพสต์ชุดแรกของห้องรายงาน เฉพาะที่คนนี้เห็น (FEED_FIRST_SCREEN) */
  reportFirstScreen: (s: OrgSession, topicId: string, bare: boolean) => loadFirstScreen(s, topicId, bare),
  /** ผู้ใช้ปัจจุบัน + บทบาท (เลย์เอาต์รายงานและงาน) */
  reportTaskMe: (s: OrgSession) =>
    prisma.user.findUniqueOrThrow({
      where: { id: s.userId },
      select: { id: true, name: true, email: true, roles: { select: { role: { select: { code: true, name: true } } } } },
    }),
  /** Boss หรือหัวหน้าแผนก (กติกาเดียวกับ canManage ฝั่ง client) — แดชบอร์ดรู้ตั้งแต่ HTML ว่าต้องมีการ์ด KPI รวม */
  dashboardIsManager: async (s: OrgSession) =>
    s.roles.includes("SUPER_ADMIN") ||
    (await isDirectoryOwner(s.orgId, s.userId)) ||
    (await listDepartmentsWithOverlay(s.orgId)).some((d) => d.headId === s.userId),
  /** บริษัทเปิดใช้โมดูลนี้หรือไม่ */
  moduleEnabled: (s: OrgSession, code: string) => moduleEnabled(s.orgId, code),
  /** ข้อมูลบริษัทของผู้ใช้สำหรับหน้าแรก */
  homeOrg: (s: OrgSession) => prisma.organization.findUnique({ where: { id: s.orgId }, select: { code: true, slug: true, signupSource: true } }),
  orgUsers: (s: OrgSession) => listOrgUsers(s.orgId),
  userName: async (s: OrgSession) => (await prisma.user.findUnique({ where: { id: s.userId }, select: { name: true } }))?.name ?? "",
  scorePeriodConfig: (s: OrgSession) => loadScorePeriodConfig(s.orgId),
  performanceSettings: (s: OrgSession) => loadPerformanceSettings(s.orgId),
  scorePeriodReadyAt: (s: OrgSession, period: Period, month: string) => loadScorePeriodReadyAt(s.orgId, period, month),
  periodScorecards: (s: OrgSession, period: Period, month: string) => buildPeriodScorecards(s.orgId, period, month),
  myMonthlyScores: (s: OrgSession, history: string[], period: Period) => buildUserMonthlyScores(s.orgId, s.userId, history, period),
  myPeriodEvents: (s: OrgSession, period: Period, month: string) => listUserPeriodEvents(s.orgId, s.userId, period, month),
  userEvents: (s: OrgSession, userId: string, opts: Parameters<typeof listUserEvents>[2]) => listUserEvents(s.orgId, userId, opts),
  userPeriodEvents: (s: OrgSession, userId: string, period: Period, month: string) => listUserPeriodEvents(s.orgId, userId, period, month),
  workerEmploymentIds: (s: OrgSession) => workerEmploymentIds(s.orgId),
  salaryCanEdit: async (s: OrgSession) => (await salaryAccess(s)).canEdit,
  duplicateTapDays: (s: OrgSession) => duplicateTapDays(s.orgId),
  assessmentsFromDb: (s: OrgSession, decision: string, unreviewedOnly: boolean) => assessmentsFromDb(s.orgId, decision, unreviewedOnly),
  shiftUsage: (s: OrgSession) =>
    withWorkforceTenant(s.orgId, (tx) =>
      tx.$queryRaw<{ shift_id: string | null; people: number }[]>`
        SELECT shift_id::text AS shift_id, count(DISTINCT employment_id)::int AS people
        FROM workforce.attendance_results
        WHERE is_current AND work_date >= current_date - 30
        GROUP BY shift_id
      `,
    ).catch(() => [] as { shift_id: string | null; people: number }[]),
  retentionData: async (s: OrgSession) => {
    const today = bangkokDay();
    const twoYearsAgo = addYears(today, -2);
    return withWorkforceTenant(s.orgId, async (tx) => {
      const leavers = await tx.$queryRawUnsafe<{ id: string; code: string; terminated_on: string; name: string; fingers: number }[]>(
        `SELECT e.id::text AS id, e.employee_code AS code, e.terminated_on::text AS terminated_on,
                trim(coalesce(nullif(p.preferred_name, ''), p.first_name || ' ' || coalesce(p.last_name, ''))) AS name,
                (SELECT count(*)::int FROM workforce.biometric_enrollments b
                  WHERE b.employment_id = e.id AND b.status IN ('PENDING', 'ACTIVE') AND b.deleted_at IS NULL) AS fingers
           FROM workforce.employments e JOIN workforce.people p ON p.id = e.person_id
          WHERE e.terminated_on IS NOT NULL
          ORDER BY e.terminated_on`,
      );
      const [att] = await tx.$queryRawUnsafe<{ oldest: string | null; due: number }[]>(
        `SELECT min(work_date)::text AS oldest, count(*) FILTER (WHERE work_date < $1::date)::int AS due
           FROM workforce.attendance_results`,
        twoYearsAgo,
      );
      const [leave] = await tx.$queryRawUnsafe<{ oldest: string | null; due: number }[]>(
        `SELECT min(ends_on)::text AS oldest, count(*) FILTER (WHERE ends_on < $1::date)::int AS due
           FROM workforce.leave_requests`,
        twoYearsAgo,
      );
      return { leavers, att: att!, leave: leave! };
    });
  },
};

export type Calls = typeof calls;
