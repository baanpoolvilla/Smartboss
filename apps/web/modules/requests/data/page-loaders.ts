import "server-only";
import { type OrgSession } from "@smartboss/auth";
import { prisma } from "@smartboss/database";
import { notFound, redirect } from "next/navigation";
import { hasPermission } from "@smartboss/auth";
import { listLinkableWorkOrders, listPeople, listProperties, loadSettings, workerCompanyOtPercent } from "@/modules/requests/lib/data";
import { canManageVendors, requestsGate } from "@/modules/requests/lib/page";
import { loadRequests, toVendor, withRequestsTenant } from "@/modules/requests/lib/db";
import { REQ_PERMS } from "@/modules/requests/permissions";
import { loadInternPeriod, loadInterns } from "@/modules/requests/lib/intern-pay";
import { payrollHandoffBlock } from "@/modules/requests/lib/pay-privacy";
import { loadScorePeriodConfig } from "@/lib/score-period-config";
import { scorePeriodOf, scorePeriodRange } from "@/lib/score-period";
import { loadPeopleSummary } from "@/modules/requests/lib/people-summary";
import { monthRequests } from "@/modules/requests/lib/report";
import { moneyOutOfMonth } from "@/modules/requests/lib/petty-report";
import { readSettings } from "@/modules/requests/lib/db";
import { usersWithPermission } from "@/modules/maintenance/data/notify";
import { pettyBalances } from "@/modules/requests/lib/db";
import { listPettyHolders } from "@/modules/requests/lib/holders";
import { canSetOtAmount, listVisibleRequests, needsOtAmount, type Viewer } from "@/modules/requests/lib/data";
import { loadHomePage } from "@/modules/requests/lib/home-page";
import { ceoTitle } from "@/lib/ceo-title";
import { pettyAccess } from "@/modules/requests/lib/page";
import { canSeePay, maskRequest, payPrivacy } from "@/modules/requests/lib/pay-privacy";
import { canSeeWorkerOt } from "@/modules/daily_worker/lib/ot-access";
import { typedNames } from "@/modules/requests/lib/people-summary";
import { usesSalaryModule } from "@/modules/requests/lib/pay-privacy";
import { KINDS, bangkokToday } from "@/modules/requests/lib/types";
import { readSettings as readSalarySettings, withSalaryTenant } from "@/modules/salary/lib/db";
import { periodDates, periodLabel, periodOfDate } from "@/modules/salary/lib/types";

/**
 * ข้อมูลของหน้าโมดูลเบิกจ่าย — หน้าเว็บเรียกผ่าน lib/data-api (TOR แถว 8, 63, 69)
 * ทุกฟังก์ชันตรวจสิทธิ์เอง และคืน redirect/notFound ให้หน้าเว็บจัดการ
 */
type Params = Record<string, string | undefined>;

async function settingsPage(session: OrgSession) {
  const gate = await requestsGate(session, REQ_PERMS.settings);
  if ("redirect" in gate) return gate;
  const [settings, people] = await Promise.all([loadSettings(session.orgId), listPeople(session.orgId)]);
  return { settings, people };
}

async function requestEdit(session: OrgSession, params: Params) {
  const gate = await requestsGate(session);
  if ("redirect" in gate) return gate;
  const { viewer } = gate;
  const id = params.id ?? "";
  const orgId = session.orgId;
  const [r] = await withRequestsTenant(orgId, (tx) => loadRequests(tx, orgId, { id }, 1));
  if (!r) return { notFound: true as const };
  if (r.createdBy !== session.userId || r.status !== "pending" || r.firstDecidedAt) return { redirect: `/requests/${id}` };

  const [people, properties, workOrders, vendors, settings, me] = await Promise.all([
    viewer.canFileOthers ? listPeople(orgId) : Promise.resolve([]),
    listProperties(orgId),
    listLinkableWorkOrders(orgId),
    viewer.canFileOthers
      ? withRequestsTenant(orgId, (tx) => tx.moneyVendor.findMany({ where: { orgId, active: true }, orderBy: { name: "asc" } })).then((v) => v.map(toVendor))
      : Promise.resolve([]),
    loadSettings(orgId),
    prisma.user.findUnique({ where: { id: session.userId }, select: { name: true } }),
  ]);
  // ใบงานที่ผูกไว้อาจปิดเกิน 30 วันแล้ว — ใส่กลับให้เลือกค้างไว้ได้
  if (r.workOrderId && !workOrders.some((w) => w.id === r.workOrderId)) {
    workOrders.unshift({ id: r.workOrderId, code: r.workOrderCode ?? "", title: "", propertyId: r.propertyId ?? "" });
  }
  return { viewer, r, people, properties, workOrders, vendors, settings, me, canManageVendors: await canManageVendors(session) };
}

async function requestNew(session: OrgSession, params: Params) {
  const gate = await requestsGate(session);
  if ("redirect" in gate) return gate;
  const { viewer } = gate;
  // เบิกซ้ำรายการเดิม (ผู้ใช้ 22/11/2569 — ของประจำ น้ำแข็ง แก๊ส) — เอาข้อความ/ยอด/บ้าน/หมวดจากใบเดิมของตัวเองมาเติม ไม่เอาไฟล์/วันที่
  const from = params.from;
  const [source] = from && /^[0-9a-f-]{36}$/.test(from)
    ? await withRequestsTenant(session.orgId, (tx) => loadRequests(tx, session.orgId, { id: from, kind: { in: ["expense", "cash_advance"] }, OR: [{ createdBy: session.userId }, { beneficiaryUserId: session.userId }] }, 1))
    : [];
  const kinds = KINDS.filter((k) => (k === "expense" || k === "cash_advance" ? true : viewer.canFileOthers));
  const [people, properties, workOrders, vendors, settings, me] = await Promise.all([
    viewer.canFileOthers ? listPeople(session.orgId) : Promise.resolve([]),
    listProperties(session.orgId, { activeOnly: true }),
    listLinkableWorkOrders(session.orgId),
    viewer.canFileOthers
      ? withRequestsTenant(session.orgId, (tx) => tx.moneyVendor.findMany({ where: { orgId: session.orgId, active: true }, orderBy: { name: "asc" } })).then((v) => v.map(toVendor))
      : Promise.resolve([]),
    loadSettings(session.orgId),
    prisma.user.findUnique({ where: { id: session.userId }, select: { name: true } }),
  ]);
  // เบิกล่วงหน้าหักตามรอบของวันที่เบิก — บอกตั้งแต่ตอนยื่นว่าจะหักรอบไหน (หน้าเว็บเอาไปเรียบเรียงเป็นข้อความ)
  const today = bangkokToday();
  const advance =
    kinds.includes("advance") && (await usesSalaryModule(session.orgId))
      ? await withSalaryTenant(session.orgId, async (db) => {
          const { cutoffDay, payDay } = await readSalarySettings(db, session.orgId);
          const p = periodOfDate(today, cutoffDay);
          const d = periodDates(p, cutoffDay, payDay);
          return { label: String(periodLabel(p)), startsOn: d.startsOn, endsOn: d.endsOn, payDate: d.payDate };
        })
      : null;
  // เปิดจากคนงานรายวัน › จ่ายเงิน › OT คนงาน
  const workerOnly = params.who === "worker" && viewer.canFileOthers && canSeeWorkerOt(session) && !source;
  return {
    viewer, source: source ?? null, kinds, people, properties, workOrders, vendors, settings, me, advance, workerOnly, today,
    canManageVendors: await canManageVendors(session),
    workerOtPercent: viewer.canFileOthers ? await workerCompanyOtPercent(session.orgId) : undefined,
    typedNames: viewer.canFileOthers ? await typedNames(session.orgId) : [],
  };
}

/** ส่วนที่หน้ารวมใช้เหมือนกันทั้งสองแบบ: เงินสดย่อย · รายชื่อ HR ที่ไม่ใช่ CEO · จ่ายเงินสดไม่ต้องถ่ายรูป */
async function homeExtras(session: OrgSession, viewer: Viewer) {
  // เงินสดย่อยคงเหลือของคนถือเงินแต่ละคน — เห็นเฉพาะคนถือเงิน/HR/ผู้ดูทั้งหมด (คนถือเห็นแค่ของตัวเอง)
  const pettyAll = pettyAccess(session).view;
  const seesPetty = pettyAll || viewer.isPettyHolder;
  const petty = seesPetty
    ? await (async () => {
        const holders = await listPettyHolders(session.orgId);
        const bal = await withRequestsTenant(session.orgId, (tx) => pettyBalances(tx, session.orgId)).catch(() => new Map<string, number>());
        return holders
          .filter((h) => pettyAll || h.id === viewer.userId)
          .map((h) => ({ id: h.id, name: h.name, balance: bal.get(h.id) ?? 0 }));
      })()
    : [];
  const ceoIds = new Set(await usersWithPermission(session.orgId, REQ_PERMS.approveCeo));
  const pureHr = (await usersWithPermission(session.orgId, REQ_PERMS.approve)).filter((id) => !ceoIds.has(id));
  const cashConfirm = (await loadSettings(session.orgId)).cashConfirmMode;
  return { petty, pureHr, cashConfirm };
}

async function requestsHome(session: OrgSession) {
  const gate = await requestsGate(session);
  if ("redirect" in gate) return gate;
  const { viewer } = gate;
  const today = bangkokToday();
  const month = today.slice(0, 7);
  // ยอด OT พนักงานประจำตัดทิ้งก่อนส่งหน้าเว็บ สำหรับคนที่ไม่ใช่เจ้าตัว/CEO/ผู้ดูแลเงินเดือน (lib/pay-privacy.ts)
  const privacy = await payPrivacy(session);
  // OT ที่ยื่นแบบไม่มียอด — ดูจากข้อมูลจริงก่อนตัดยอด: null = ไม่ได้รอยอด · true = ฉันใส่ยอดได้ (ขึ้น "รอฉัน")
  const awaitingAmount = new Map<string, boolean>();
  const all = await listVisibleRequests(session.orgId, viewer)
    .then((list) => {
      for (const r of list) if (needsOtAmount(r)) awaitingAmount.set(r.id, canSetOtAmount(r, viewer) && (!r.beneficiaryUserId || canSeePay(privacy, r)));
      return list.map((r) => maskRequest(privacy, r));
    })
    .catch((error: unknown) => {
      console.error("[requests] list failed", error);
      return null;
    });
  const { petty, pureHr, cashConfirm } = await homeExtras(session, viewer);
  return { viewer, today, month, all, awaitingAmount, petty, pureHr, cashConfirm };
}

/** หน้ารวมแบบแบ่งหน้าที่ฐานข้อมูล (REQUESTS_SERVER_PAGE=1 · TOR แถว 153) — ไม่ส่งรายการทั้งหมดออกไป */
async function requestsHomePage(session: OrgSession, params: Params) {
  const gate = await requestsGate(session);
  if ("redirect" in gate) return gate;
  const { viewer } = gate;
  const today = bangkokToday();
  const month = today.slice(0, 7);
  const privacy = await payPrivacy(session);
  const { petty, pureHr, cashConfirm } = await homeExtras(session, viewer);
  const ceo = await ceoTitle(session.orgId);
  const { en, ...query } = params;
  const page = await withRequestsTenant(session.orgId, (tx) => loadHomePage(tx, session.orgId, { viewer, privacy, pureHr, cashConfirm, today, month, en: en === "1", ceo, query })).catch((error: unknown) => {
    console.error("[requests] page failed", error);
    return null;
  });
  return { viewer, month, petty, page };
}

async function internPay(session: OrgSession, params: Params) {
  const gate = await requestsGate(session, REQ_PERMS.pay);
  if ("redirect" in gate) return gate;
  const today = bangkokToday();
  const to = params.to;
  const upTo = to && /^\d{4}-\d{2}-\d{2}$/.test(to) && to <= today ? to : today;
  const [{ rows, defaultRate }, sheet] = await Promise.all([loadInterns(session.orgId, upTo), loadInternPeriod(session.orgId, params.period ?? null)]);
  return { today, upTo, rows, defaultRate, sheet };
}

async function payrollHandoff(session: OrgSession) {
  const gate = await requestsGate(session, REQ_PERMS.pay);
  if ("redirect" in gate) return gate;
  const orgId = session.orgId;
  const block = await payrollHandoffBlock(session);
  if (block) return { block };
  const config = await loadScorePeriodConfig(orgId);
  const period = scorePeriodOf(config, new Date());
  const range = scorePeriodRange(config, period);
  const { pays, deducts } = await withRequestsTenant(orgId, async (tx) => ({
    pays: await loadRequests(tx, orgId, { kind: "ot", status: "approved", beneficiaryKind: "staff", beneficiaryUserId: { not: null }, workDate: { lte: range.to } }, 500),
    deducts: await loadRequests(tx, orgId, { beneficiaryKind: "staff", deductedAt: null, deductAmount: { gt: 0 } }, 500),
  }));
  return { block: null, config, pays, deducts };
}

async function peopleSummary(session: OrgSession, params: Params) {
  const gate = await requestsGate(session, REQ_PERMS.viewAll);
  if ("redirect" in gate) return gate;
  const { viewer } = gate;
  const month = params.month && /^\d{4}-(0[1-9]|1[0-2])$/.test(params.month) ? params.month : bangkokToday().slice(0, 7);
  const privacy = await payPrivacy(session);
  const { people: everyone } = await loadPeopleSummary(session.orgId, viewer, month, (r) => maskRequest(privacy, r));
  return { viewer, month, everyone };
}

async function monthReport(session: OrgSession, params: Params) {
  const gate = await requestsGate(session, REQ_PERMS.viewAll);
  if ("redirect" in gate) return gate;
  const { viewer } = gate;
  const month = params.month && /^\d{4}-(0[1-9]|1[0-2])$/.test(params.month) ? params.month : bangkokToday().slice(0, 7);
  // ยอด OT พนักงานประจำ: เห็นเฉพาะเจ้าตัว/CEO/ผู้ดูแลเงินเดือน — ที่เหลือเป็น 0 + "ซ่อนยอด"
  const privacy = await payPrivacy(session);
  const rows = (await monthRequests(session.orgId, viewer, month)).map((r) => maskRequest(privacy, r));
  const out = await moneyOutOfMonth(session.orgId, month, (r) => !canSeePay(privacy, r));
  return { viewer, month, rows, out };
}

async function vendorsPage(session: OrgSession) {
  const gate = await requestsGate(session);
  if ("redirect" in gate) return gate;
  if (!(await canManageVendors(session))) return { redirect: "/requests" };
  const orgId = session.orgId;
  const { vendors, jobs, settings } = await withRequestsTenant(orgId, async (tx) => ({
    vendors: (await tx.moneyVendor.findMany({ where: { orgId }, orderBy: [{ active: "desc" }, { name: "asc" }] })).map(toVendor),
    jobs: await loadRequests(tx, orgId, { kind: "contractor", status: { notIn: ["rejected", "cancelled"] } }, 1000),
    settings: await readSettings(tx, orgId),
  }));
  return { vendors, jobs, settings };
}

async function whtCert(session: OrgSession, params: Params) {
  const id = params.id ?? "";
  if (!hasPermission(session, REQ_PERMS.pay) && !hasPermission(session, REQ_PERMS.viewAll)) return { redirect: "/requests" };
  const orgId = session.orgId;
  const [[r], settings] = await withRequestsTenant(orgId, (tx) => Promise.all([loadRequests(tx, orgId, { id }, 1), readSettings(tx, orgId)]));
  if (!r || r.kind !== "contractor" || r.whtAmount <= 0) return { notFound: true as const };
  const vendor = r.vendorId ? await withRequestsTenant(orgId, (tx) => tx.moneyVendor.findFirst({ where: { orgId, id: r.vendorId! } })) : null;
  return { r, settings, vendor };
}

export const requestsLoaders = {
  "requests.whtCert": whtCert,
  "requests.interns": internPay,
  "requests.payroll": payrollHandoff,
  "requests.people": peopleSummary,
  "requests.report": monthReport,
  "requests.vendors": vendorsPage,
  "requests.home": requestsHome,
  "requests.homePage": requestsHomePage,
  "requests.new": requestNew,
  "requests.settings": settingsPage,
  "requests.edit": requestEdit,
};
