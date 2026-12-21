import "server-only";
import { type OrgSession } from "@smartboss/auth";
import { prisma } from "@smartboss/database";
import { redirect } from "next/navigation";
import { salaryAccess } from "@/modules/salary/lib/access";
import { type SlipData } from "@/modules/salary/lib/views";
import { companyKey } from "@/modules/salary/lib/companies";
import { internTotalsFor } from "@/modules/requests/lib/intern-pay";
import { listRuns } from "@/modules/salary/lib/views";
import { salaryGate } from "@/modules/salary/lib/page";
import { ensureDefaultItems } from "@/modules/salary/lib/items";
import { readRates } from "@/modules/salary/lib/db";
import { approvalSummary, loadRun } from "@/modules/salary/lib/views";
import { loadRequests, withRequestsTenant } from "@/modules/requests/lib/db";
import { legalNameOf, loadSlip, maskedNationalIdOf, positionOf, slipHeaders } from "@/modules/salary/lib/views";
import { notFound } from "next/navigation";
import { audit } from "@smartboss/auth";
import { readSettings, withSalaryTenant } from "@/modules/salary/lib/db";
import { lastPaidDiligence } from "@/modules/salary/lib/views";
import { savingsForEmployee } from "@/modules/salary/lib/savings";
import { rateLog } from "@/modules/salary/lib/rate-save";
import { listStaff, loadPayCompanies } from "@/modules/salary/lib/views";
import { resolveScorePeriodParam } from "@/lib/score-period";
import { loadScorePeriodConfig } from "@/lib/score-period-config";

/**
 * ข้อมูลของหน้าเว็บ — หน้าเรียกผ่าน lib/data-api (TOR แถว 8, 63, 69)
 * ทุกฟังก์ชันตรวจสิทธิ์เอง และคืน redirect/notFound ให้หน้าเว็บจัดการ
 */
type Params = Record<string, string | undefined>;

async function commission(session: OrgSession, params: Params) {
  const _gate = await salaryGate(session, { edit: true });
  if ("redirect" in _gate) return _gate;
  const { access } = _gate;
  const sp = params;
  const month = resolveScorePeriodParam(await loadScorePeriodConfig(session.orgId), sp.month);
  return { access, month };
}

async function employees(session: OrgSession, params: Params) {
  const _gate = await salaryGate(session, { edit: true });
  if ("redirect" in _gate) return _gate;
  const {  } = _gate;
  const [staff, companies] = await Promise.all([listStaff(session.orgId), loadPayCompanies(session.orgId)]);
  return { staff, companies };
}

async function employeeDetail(session: OrgSession, params: Params) {
  const _gate = await salaryGate(session, { edit: true });
  if ("redirect" in _gate) return _gate;
  const { access } = _gate;
  const id = params.id ?? "";
  const orgId = session.orgId;
  const [row] = await listStaff(orgId, id);
  if (!row) return { notFound: true as const };
  await audit({ userId: session.userId, action: "SALARY_PROFILE_VIEWED", targetId: row.userId ?? null, detail: { employmentId: row.employmentId, name: row.name } });
  const { items, settings } = await withSalaryTenant(orgId, async (tx) => ({
    items: await tx.salaryItem.findMany({ where: { orgId, active: true }, orderBy: [{ kind: "asc" }, { sort: "asc" }, { name: "asc" }] }),
    settings: await readSettings(tx, orgId),
  }));
  const lastDiligence = settings.diligenceEnabled ? await lastPaidDiligence(orgId, row.employmentId) : null;
  const savings = await savingsForEmployee(orgId, row.employmentId);
  const salaryLog = await rateLog(orgId, row.employmentId);
  const companies = await loadPayCompanies(orgId);
  return { access, row, items, settings, lastDiligence, savings, salaryLog, companies };
}

async function guide(session: OrgSession, params: Params) {
  const _gate = await salaryGate(session, { edit: true });
  if ("redirect" in _gate) return _gate;
  const {  } = _gate;
  const settings = await withSalaryTenant(session.orgId, (tx) => readSettings(tx, session.orgId));
  return { settings };
}

async function mySalary(session: OrgSession, params: Params) {
  const _gate = await salaryGate(session);
  if ("redirect" in _gate) return _gate;
  const { access } = _gate;

  return { access };
}

async function mySlip(session: OrgSession, params: Params) {
  const _gate = await salaryGate(session);
  if ("redirect" in _gate) return _gate;
  const {  } = _gate;
  const runId = params.runId ?? "";
  const slip = await loadSlip(session.orgId, runId, { userId: session.userId }).catch(() => null);
  if (!slip || slip.status !== "paid") return { notFound: true as const };
  const org = await prisma.organization.findUnique({ where: { id: session.orgId }, select: { name: true } });
  // ตั้งค่าเงินเดือนอ่านได้ผ่าน RLS ของบริษัท (เลขผู้เสียภาษีบริษัทบนหัวสลิป — ไม่ใช่ข้อมูลเงินเดือนของใคร)
  const settings = await withSalaryTenant(session.orgId, (tx) => readSettings(tx, session.orgId));
  const position = await positionOf(session.orgId, slip.line.employmentId, slip.endsOn);
  // หัวสลิป = บริษัทที่ออกเงินเดือนของคนนี้ (หลายบริษัท 27/11/2569) + เลขที่สลิป
  const head = (await slipHeaders(session.orgId, runId)).get(slip.line.employmentId);
  const legalName = await legalNameOf(session.orgId, slip.line.employmentId);
  const nationalId = await maskedNationalIdOf(session.orgId, slip.line.employmentId);
  return { slip, org, settings, position, head, legalName, nationalId };
}

async function runDetail(session: OrgSession, params: Params) {
  const _gate = await salaryGate(session, { edit: true });
  if ("redirect" in _gate) return _gate;
  const { access } = _gate;
  const id = params.id ?? "";
  const orgId = session.orgId;
  const run = await loadRun(orgId, id);
  if (!run) return { notFound: true as const };
  const { settings, rates } = await withSalaryTenant(orgId, async (tx) => ({ settings: await readSettings(tx, orgId), rates: await readRates(tx, orgId) }));
  const items = await withSalaryTenant(orgId, (tx) => tx.salaryItem.findMany({ where: { orgId, active: true }, orderBy: [{ sort: "asc" }, { name: "asc" }] }));
  // เงินเบิกที่เบิกหลังวันตัดรอบ — ไม่หักรอบนี้ รอหักรอบถัดไป (บอกให้ชัดว่าไม่ได้หายไป)
  const laterAdvances = run.status === "draft"
    ? await withRequestsTenant(orgId, (tx) =>
        loadRequests(tx, orgId, { beneficiaryKind: "staff", deductedAt: null, deductAmount: { gt: 0 }, workDate: { gt: new Date(`${run.endsOn}T00:00:00Z`) } }, 200),
      )
    : [];
  const summary = run.status === "submitted" || run.status === "approved" ? await approvalSummary(orgId, run) : null;
  // หลายบริษัท (27/11/2569): แถบเลือกดูทีละบริษัท — บริษัทเดียว = หน้าตาเดิม
  const companies = await loadPayCompanies(orgId);
  return { access, run, settings, rates, items, laterAdvances, summary, companies };
}

async function runReport(session: OrgSession, params: Params) {
  const _gate = await salaryGate(session, { edit: true });
  if ("redirect" in _gate) return _gate;
  const {  } = _gate;
  const id = params.id ?? "";
  const orgId = session.orgId;
  const run = await loadRun(orgId, id);
  if (!run) return { notFound: true as const };
  const settings = await withSalaryTenant(orgId, (tx) => readSettings(tx, orgId));
  return { run, settings };
}

async function slip(session: OrgSession, params: Params) {
  const _gate = await salaryGate(session, { edit: true });
  if ("redirect" in _gate) return _gate;
  const {  } = _gate;
  const id = params.id ?? "";
  const employmentId = params.employmentId ?? "";
  const slip = await loadSlip(session.orgId, id, { employmentId });
  if (!slip) return { notFound: true as const };
  // ใครเปิดดูสลิปของใคร เมื่อไหร่ — ดูได้ที่ หลังบ้าน › ประวัติการใช้งาน (ไม่บันทึกยอดเงิน)
  await audit({ userId: session.userId, action: "PAYSLIP_VIEWED", targetId: slip.line.userId ?? null, detail: { runId: id, employmentId, name: slip.line.name } });
  const org = await prisma.organization.findUnique({ where: { id: session.orgId }, select: { name: true } });
  const settings = await withSalaryTenant(session.orgId, (tx) => readSettings(tx, session.orgId));
  const position = await positionOf(session.orgId, employmentId, slip.endsOn);
  // หัวสลิป = บริษัทที่ออกเงินเดือนของคนนี้ (หลายบริษัท 27/11/2569) + เลขที่สลิป
  const head = (await slipHeaders(session.orgId, id)).get(slip.line.employmentId);
  const legalName = await legalNameOf(session.orgId, employmentId);
  const nationalId = await maskedNationalIdOf(session.orgId, employmentId);
  return { slip, org, settings, position, head, legalName, nationalId };
}

async function settings(session: OrgSession, params: Params) {
  const _gate = await salaryGate(session, { edit: true });
  if ("redirect" in _gate) return _gate;
  const { access } = _gate;
  const orgId = session.orgId;
  const { settings, rates, items } = await withSalaryTenant(orgId, async (tx) => {
    await ensureDefaultItems(tx, orgId);
    return {
      settings: await readSettings(tx, orgId),
      rates: await readRates(tx, orgId),
      items: await tx.salaryItem.findMany({ where: { orgId }, orderBy: [{ kind: "asc" }, { sort: "asc" }, { name: "asc" }] }),
    };
  });
  const users = await prisma.user.findMany({
    where: { orgId, isActive: true, roles: { none: { role: { code: { in: ["WORKER", "CEO"] } } } } },
    select: { id: true, name: true, roles: { select: { role: { select: { name: true } } } } },
    orderBy: { name: "asc" },
  });
  const [companies, staff] = await Promise.all([loadPayCompanies(orgId), listStaff(orgId)]);
  return { access, settings, rates, items, users, companies, staff };
}

async function salaryHome(session: OrgSession) {
  const _gate = await salaryGate(session);
  if ("redirect" in _gate) return _gate;
  const { access } = _gate;
  if (!access.canEdit) {
    if (access.blocked === "ip") await audit({ userId: session.userId, action: "SALARY_ACCESS_BLOCKED_IP", targetId: session.orgId });
    return { access };
  }
  const orgId = session.orgId;
  const settings = await withSalaryTenant(orgId, async (tx) => {
    await ensureDefaultItems(tx, orgId);
    return readSettings(tx, orgId);
  });
  const runs = await listRuns(orgId);
  // ค่าแรงเด็กฝึกงาน (จ่ายรายสัปดาห์ ไม่อยู่ในรอบเงินเดือน)
  const internTotals = await internTotalsFor(orgId, runs);
  const grade = await loadScorePeriodConfig(orgId);
  // งวดแรกดึง OT ที่อนุมัติแต่ยังไม่จ่าย/เบิกที่ยังไม่หัก "ทั้งหมด" มาให้เห็นก่อนสร้าง
  const carried =
    runs.length === 0
      ? await withSalaryTenant(orgId, async (tx) => {
          const [ot, adv] = await Promise.all([
            loadRequests(tx, orgId, { kind: "ot", status: "approved", beneficiaryKind: "staff" }, 2000),
            loadRequests(tx, orgId, { beneficiaryKind: "staff", deductedAt: null, deductAmount: { gt: 0 } }, 2000),
          ]);
          return { otDates: ot.filter((r) => r.netAmount - r.paidTotal > 0).map((r) => r.workDate).filter(Boolean), advances: adv.length };
        })
      : null;
  const staff = runs.length === 0 ? await listStaff(orgId) : [];
  return { access, settings, runs, internTotals, grade, carried, staff };
}

async function printSlips(session: OrgSession, params: Params) {
  const runId = params.runId ?? "";
  const sp = params;
  const orgId = session.orgId;
  let slips: SlipData[] = [];
  if (sp.mine) {
    const s = await loadSlip(orgId, runId, { userId: session.userId });
    if (!s || s.status !== "paid") return { notFound: true as const };
    slips = [s];
  } else {
    if (!(await salaryAccess(session)).canEdit) return { redirect: "/salary" };
    const all = await withSalaryTenant(orgId, (tx) => tx.salaryRunLine.findMany({ where: { orgId, runId, ...(sp.only ? { employmentId: sp.only } : {}) }, select: { employmentId: true, name: true, companyId: true } }));
    // ?company=<id> = เฉพาะคนที่ออกเงินเดือนในนามบริษัทนั้น (หลายบริษัท 27/11/2569)
    const ids = sp.company ? all.filter((x) => companyKey(x.companyId) === sp.company) : all;
    ids.sort((a, b) => a.name.localeCompare(b.name, "th"));
    for (const x of ids) {
      const s = await loadSlip(orgId, runId, { employmentId: x.employmentId });
      if (s) slips.push(s);
    }
    if (slips.length === 0) return { notFound: true as const };
    await audit({ userId: session.userId, action: "PAYSLIP_VIEWED", targetId: sp.only ? (slips[0]?.line.userId ?? null) : null, detail: { runId, print: true, count: slips.length, ...(sp.only ? { employmentId: sp.only, name: slips[0]?.line.name } : {}) } });
  }
  const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { name: true } });
  const settings = await withSalaryTenant(orgId, (tx) => readSettings(tx, orgId));
  const positions = await Promise.all(slips.map((s) => positionOf(orgId, s.line.employmentId, s.endsOn)));
  const heads = await slipHeaders(orgId, runId);
  const nationalIds = await Promise.all(slips.map((s) => maskedNationalIdOf(orgId, s.line.employmentId)));
  const legalNames = await Promise.all(slips.map((s) => legalNameOf(orgId, s.line.employmentId)));
  return { slips, org, settings, positions, heads, nationalIds, legalNames };
}

export const salaryLoaders = {
  "salary.printSlips": printSlips,
  "salary.home": salaryHome,
  "salary.settings": settings,
  "salary.slip": slip,
  "salary.runReport": runReport,
  "salary.runDetail": runDetail,
  "salary.mySlip": mySlip,
  "salary.mySalary": mySalary,
  "salary.guide": guide,
  "salary.employeeDetail": employeeDetail,
  "salary.employees": employees,
  "salary.commission": commission,
};
