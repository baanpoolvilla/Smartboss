import { emailLabel } from "@/lib/no-email";
import "server-only";
import { prisma } from "@smartboss/database";
import { isUnlinkedOt, listPeople, workerCompanyOtPercent, workerRateOn } from "@/modules/requests/lib/data";
import { otScanNote } from "@/modules/requests/lib/ot-scan";
import { hasPermission, type OrgSession } from "@smartboss/auth";
import { canSeeWorkerOt } from "@/modules/daily_worker/lib/ot-access";
import { loadOtList } from "@/modules/daily_worker/lib/ot-list";
import { canSee, loadSettings } from "@/modules/requests/lib/data";
import { loadRequests, withRequestsTenant } from "@/modules/requests/lib/db";
import { canSeePay, payPrivacy } from "@/modules/requests/lib/pay-privacy";
import { requestsGate } from "@/modules/requests/lib/page";
import { notFound } from "next/navigation";
import { loadDay } from "@/modules/daily_worker/lib/data";
import { readOt } from "@/modules/daily_worker/lib/data";
import { loadMoney } from "@/modules/daily_worker/lib/data";
import { loadUnlinkedWorkers } from "@/modules/daily_worker/lib/unlinked-pay";
import { readAudit } from "@/modules/daily_worker/lib/db";
import { shiftMonth } from "@/modules/daily_worker/lib/types";
import { DW_PERMS } from "@/modules/daily_worker/permissions";
import { loadPlaces } from "@/modules/daily_worker/lib/places-db";
import { inPlace, pickPlace } from "@/modules/daily_worker/lib/places";
import { loadMonth } from "@/modules/daily_worker/lib/data";
import { syncUserToWorkforce } from "@/modules/admin/data/user-guards";
import { redirect } from "next/navigation";
import { bangkokToday, loadMyMonth } from "@/modules/daily_worker/lib/data";
import { scanners, workerPanel } from "@/modules/daily_worker/lib/worker-account";
import { workerLangFor } from "@/modules/daily_worker/lang-server";

/**
 * ข้อมูลของหน้าเว็บ — หน้าเรียกผ่าน lib/data-api (TOR แถว 8, 63, 69)
 * ทุกฟังก์ชันตรวจสิทธิ์เอง และคืน redirect/notFound ให้หน้าเว็บจัดการ
 */
type Params = Record<string, string | undefined>;


const addDays = (date: string, n: number) => {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
/** วันจันทร์ของสัปดาห์ที่วันนั้นอยู่ */
const mondayOf = (date: string) => addDays(date, -((new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7));
async function clock(session: OrgSession, params: Params) {
  const lang = await workerLangFor(session.roles);
  const me = await prisma.user.findUnique({ where: { id: session.userId }, select: { name: true } });
  return { lang, userName: me?.name ?? "" };
}

async function me(session: OrgSession, params: Params) {
  const raw = params.raw;
  const lang = await workerLangFor(session.roles);
  const today = bangkokToday();
  const thisWeek = mondayOf(today);
  const week = raw && /^\d{4}-\d{2}-\d{2}$/.test(raw) ? mondayOf(raw) : thisWeek;
  const start = week > thisWeek ? thisWeek : week;
  const dates = Array.from({ length: 7 }, (_, i) => addDays(start, i));

  // สัปดาห์คร่อมสองเดือนได้ — โหลดทุกเดือนที่เกี่ยว
  const months = [...new Set(dates.map((d) => d.slice(0, 7)))];
  const loaded = await Promise.all(months.map((m) => loadMyMonth(session.orgId, session.userId, m).catch(() => null)));
  if (loaded.every((x) => x === null)) return { redirect: "/" };
  return { lang, loaded };
}

async function home(session: OrgSession, params: Params) {
  const raw = params.raw;
  const canView = hasPermission(session, DW_PERMS.view);
  const canManage = hasPermission(session, DW_PERMS.manage);
  const canOverride = hasPermission(session, DW_PERMS.override);
  const canPay = hasPermission(session, DW_PERMS.pay);
  if (!canView && !canManage && !canOverride && !canPay) return { redirect: "/" };
  const month = raw && /^\d{4}-(0[1-9]|1[0-2])$/.test(raw) ? raw : bangkokToday().slice(0, 7);
  const load = () =>
    loadMonth(session.orgId, month).catch((error: unknown) => {
      console.error("[daily-workers] load failed", error);
      return null;
    });
  let data = await load();
  // คนงานที่บัญชียังไม่ผูกกับทะเบียน (อีเมลต่างกันแค่ตัวพิมพ์) — ผูกให้เลยครั้งเดียว ไม่ต้องให้แอดมินไปกดบันทึกผู้ใช้
  // คนเหล่านี้ลงเวลาในมือถือได้ทันทีหลังผูก · คนที่ผูกแล้วไม่ถูกแตะ
  if (data && data.unlinkedUserIds.length > 0) {
    for (const userId of data.unlinkedUserIds) await syncUserToWorkforce(userId, session.orgId, session.userId);
    data = await load();
  }
  const departments = canManage ? await prisma.department.findMany({ where: { orgId: session.orgId }, select: { id: true, name: true }, orderBy: { name: "asc" } }) : [];
  // โหลดพลาด = null ให้หน้าเว็บบอก ตารางยังใช้ได้ตามปกติ
  const otList = data
    ? await loadOtList(session.orgId, data).catch((error: unknown) => {
        console.error("[daily-workers] ot list failed", error);
        return null;
      })
    : null;
  return { data, departments, otList, places: await loadPlaces(session.orgId) };
}

async function payLog(session: OrgSession, params: Params) {
  const sp = params;
  if (![DW_PERMS.view, DW_PERMS.manage, DW_PERMS.override, DW_PERMS.pay].some((p) => hasPermission(session, p))) return { redirect: "/" };
  const today = bangkokToday();
  const month = sp.month && /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.month) ? sp.month : today.slice(0, 7);
  const from = new Date(`${month}-01T00:00:00+07:00`);
  const to = new Date(`${shiftMonth(month, 1)}-01T00:00:00+07:00`);
  const [events, data] = await Promise.all([
    readAudit(session.orgId, { from, to, employmentId: sp.employment || undefined, limit: 1000 }),
    loadMonth(session.orgId, month).catch(() => null),
  ]);
  return { events, data };
}

async function pay(session: OrgSession, params: Params) {
  const sp = params;
  if (![DW_PERMS.view, DW_PERMS.manage, DW_PERMS.override, DW_PERMS.pay].some((p) => hasPermission(session, p))) return { redirect: "/" };
  const today = bangkokToday();
  const monthView = !!sp.month && /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.month);
  const date = !monthView && sp.date && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) && sp.date <= today ? sp.date : today;
  const month = monthView ? sp.month! : date.slice(0, 7);

  const res = await loadMoney(session.orgId, month).catch((error: unknown) => {
    console.error("[daily-workers/pay] load failed", error);
    return null;
  });

  // คนที่ยังไม่มีในระบบ (พิมพ์ชื่อ) — เฉพาะแท็บทั้งเดือน · โหลดพลาดต้องบอก ไม่ใช่หายเงียบ
  const unlinked = monthView
    ? await loadUnlinkedWorkers(session, month).catch((error: unknown) => {
        console.error("[daily-workers/pay] unlinked load failed", error);
        return "error" as const;
      })
    : null;
  return { res, unlinked, places: await loadPlaces(session.orgId) };
}

async function paySettings(session: OrgSession, params: Params) {
  if (!hasPermission(session, DW_PERMS.pay)) return { redirect: "/daily-workers/pay" };
  const today = bangkokToday();
  const data = await loadMonth(session.orgId, today.slice(0, 7)).catch((error: unknown) => {
    console.error("[daily-workers/pay/settings] load failed", error);
    return null;
  });

  // OT ที่ลง/อนุมัติแล้ว ยอดยังไม่ล็อก — เตือนก่อนตั้งค่าแรง/ชั่วโมงย้อนหลัง (จะคิดใหม่)
  const ot = (await readOt(session.orgId).catch(() => ({ list: [] }))).list.filter((o) => o.amount === undefined).map((o) => ({ employmentId: o.employmentId, date: o.date }));
  return { data, ot };
}

async function today(session: OrgSession, params: Params) {
  const raw = params.raw;
  if (![DW_PERMS.view, DW_PERMS.manage, DW_PERMS.override, DW_PERMS.pay].some((p) => hasPermission(session, p))) return { redirect: "/" };
  const today = bangkokToday();
  const date = raw && /^\d{4}-\d{2}-\d{2}$/.test(raw) && raw <= today ? raw : today;
  const load = () =>
    loadDay(session.orgId, date).catch((error: unknown) => {
      console.error("[daily-workers/today] load failed", error);
      return null;
    });
  let data = await load();
  // คนงานที่บัญชียังไม่ผูกกับทะเบียน (อีเมลต่างกันแค่ตัวพิมพ์) — ผูกให้เลยครั้งเดียว
  if (data && data.unlinkedUserIds.length > 0) {
    for (const userId of data.unlinkedUserIds) await syncUserToWorkforce(userId, session.orgId, session.userId);
    data = await load();
  }
  // ยังไม่มีเครื่องสแกน = หัวหน้าติ๊กคนที่มาแทนได้
  const noScanner = await scanners(session.orgId).then((d) => d.length === 0, () => false);
  return { data, noScanner, places: await loadPlaces(session.orgId) };
}

async function worker(session: OrgSession, params: Params) {
  const employmentId = params.employmentId ?? "";
  const raw = params.raw;
  if (![DW_PERMS.view, DW_PERMS.manage, DW_PERMS.override, DW_PERMS.pay].some((p) => hasPermission(session, p))) return { redirect: "/" };
  const today = bangkokToday();
  const month = raw && /^\d{4}-(0[1-9]|1[0-2])$/.test(raw) ? raw : today.slice(0, 7);
  const res = await loadMoney(session.orgId, month);
  const m = res.money.get(employmentId);
  if (!m) return { notFound: true as const };
  const audit = await readAudit(session.orgId, {
    from: new Date(`${month}-01T00:00:00+07:00`),
    to: new Date(`${shiftMonth(month, 1)}-01T00:00:00+07:00`),
    employmentId,
    limit: 300,
  }).catch(() => []);
  const panel = await workerPanel(session.orgId, employmentId).catch(() => null);
  return { res, m, audit, panel, places: await loadPlaces(session.orgId) };
}

async function payOt(session: OrgSession, params: Params) {
  const _gate = await requestsGate(session);
  if ("redirect" in _gate) return _gate;
  const { viewer } = _gate;
  const sp = params;
  if (!canSeeWorkerOt(session)) return { redirect: "/daily-workers/pay" };
  const orgId = session.orgId;
  const thisMonth = bangkokToday().slice(0, 7);
  const month = sp.month && /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.month) ? sp.month : thisMonth;
  const privacy = await payPrivacy(session);
  const seesAll = viewer.canViewAll || viewer.canApprove || viewer.canApproveCeo || viewer.canPay || viewer.isPettyHolder;
  const first = new Date(`${month}-01T00:00:00Z`);
  const next = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 1));
  const picked = sp.id && /^[0-9a-f-]{36}$/.test(sp.id) ? [{ id: sp.id }] : [];
  // ดึงเฉพาะ OT คนงาน: ที่รออนุมัติทั้งหมด + ของเดือนนี้ + ใบที่เปิดอยู่
  const all = (
    await withRequestsTenant(orgId, (tx) =>
      loadRequests(tx, orgId, {
        kind: "ot",
        beneficiaryKind: "worker",
        OR: [{ status: "pending" }, { workDate: { gte: first, lt: next } }, ...picked],
        ...(seesAll ? {} : { AND: [{ OR: [{ createdBy: viewer.userId }, { beneficiaryUserId: viewer.userId }] }] }),
      }, 1000),
    )
  ).filter((r) => canSee(r, viewer) && canSeePay(privacy, r));
  const settings = await loadSettings(orgId);
  // ข้อมูลของใบที่เลือกเปิดดู (อัตราคนงาน · รายชื่อคนงานให้ผูก · บันทึกการสแกน · % OT ของบริษัท)
  // ต้องเลือกใบเดียวกับที่หน้าแสดง: หน้ากรองตามสถานที่ก่อนหยิบใบแรก — ไม่งั้นค่าแรง/บันทึกสแกนเป็นของอีกคน
  const places = await loadPlaces(orgId);
  const waitingShown = inPlace(places, all.filter((r) => r.status === "pending"), (r) => r.employmentId, pickPlace(places, sp.place));
  const selectedRow = all.find((r) => r.id === sp.id) ?? waitingShown[0] ?? null;
  let detail = null as null | { rate: Awaited<ReturnType<typeof workerRateOn>> | null; workers: { id: string; name: string; badge: string; sub: string; keywords: string }[]; note: Awaited<ReturnType<typeof otScanNote>>; companyOtPercent: Awaited<ReturnType<typeof workerCompanyOtPercent>> };
  if (selectedRow) {
    const r = selectedRow;
    const unlinked = isUnlinkedOt(r);
    const canSetWorker =
      r.status === "pending" && !r.firstDecidedAt && !!r.beneficiaryUserId && !!r.employmentId &&
      (viewer.canApprove || viewer.canApproveCeo) && r.createdBy !== session.userId && r.beneficiaryUserId !== session.userId;
    const rate = canSetWorker ? await workerRateOn(session.orgId, r.employmentId!, r.workDate) : null;
    const canLink = unlinked && (r.createdBy === session.userId || viewer.canApprove || viewer.canApproveCeo);
    const workers = canLink
      ? (await listPeople(session.orgId))
          .filter((p) => p.isWorker && p.userId !== r.createdBy)
          .map((p) => ({ id: p.userId, name: p.name, badge: "คนงาน", sub: [p.departmentName, emailLabel(p.email ?? "")].filter(Boolean).join(" · "), keywords: p.email ?? "" }))
      : [];
    const note = await otScanNote(session.orgId, r);
    detail = { rate, workers, note, companyOtPercent: unlinked ? await workerCompanyOtPercent(session.orgId) : 0 };
  }
  return { detail, viewer, all, settings, places };
}

async function payReport(session: OrgSession, params: Params) {
  const sp = params;
  if (![DW_PERMS.view, DW_PERMS.manage, DW_PERMS.pay].some((p) => hasPermission(session, p))) return { redirect: "/" };
  const today = bangkokToday();
  const monthMode = !!sp.month && /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.month);
  const date = !monthMode && sp.date && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) && sp.date <= today ? sp.date : today;
  const month = monthMode ? sp.month! : date.slice(0, 7);
  const res = await loadMoney(session.orgId, month);
  // คนที่ยังไม่มีในระบบ — เฉพาะเอกสารทั้งเดือนของทุกคน
  const unlinked = monthMode && !sp.employment ? ((await loadUnlinkedWorkers(session, month)) ?? []) : [];
  return { res, unlinked, places: await loadPlaces(session.orgId) };
}

async function places(session: OrgSession) {
  if (!hasPermission(session, DW_PERMS.manage)) return { redirect: "/daily-workers/today" };
  const data = await loadMonth(session.orgId, bangkokToday().slice(0, 7)).catch((error: unknown) => {
    console.error("[daily-workers/places] load failed", error);
    return null;
  });
  const workers = data?.workers.filter((w) => w.employmentId && !w.leftOn).map((w) => ({ employmentId: w.employmentId!, name: w.name })) ?? null;
  return { places: data ? await loadPlaces(session.orgId) : null, workers };
}

export const dailyWorkerLoaders = {
  "dw.payReport": payReport,
  "dw.payOt": payOt,
  "dw.worker": worker,
  "dw.today": today,
  "dw.paySettings": paySettings,
  "dw.pay": pay,
  "dw.payLog": payLog,
  "dw.home": home,
  "dw.me": me,
  "dw.clock": clock,
  "dw.places": places,
};
