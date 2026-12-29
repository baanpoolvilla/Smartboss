import "server-only";
import { getIssueConsoleAccess } from "@/modules/admin/data/issue-console-access";
import { classifyIssueSource, OTHER_MODULE_ID } from "@/modules/admin/issue-source";
import { moduleRegistry } from "@/module-registry";
import { errorCause } from "@/lib/error-scrub";
import { isSuperAdmin, type OrgSession } from "@smartboss/auth";
import { prisma } from "@smartboss/database";
import { crossOrg } from "@smartboss/database/cross-org";

import { listCustomers } from "@/lib/billing/data";
import { listAllIssueTickets } from "@/modules/admin/data/issue-tickets";
import { listAllOrganizations } from "@/modules/admin/data/orgs";
import { canActOnTickets, configuredSupportOrg, isSupportOrg } from "@/modules/admin/support-org";
import { getOrgStorageUsage } from "@/modules/company-files/lib/quota";
import { effectiveCap, readBriefSettings, readUsage } from "@/modules/report_task/lib/boss-brief/server";
import { localDateStr } from "@/modules/report_task/lib/now";

/** กิจกรรมที่นับว่า "ยังใช้งานอยู่" — รวมการต่ออายุ session ด้วย คนที่ล็อกอินค้างไว้จะได้ไม่ดูเหมือนเงียบไป */
const ACTIVITY = ["LOGIN_SUCCESS", "LOGIN_SUCCESS_LINE", "TOKEN_REFRESH"];
const DAY = 86_400_000;

/** บริษัททั้งหมดพร้อมตัวเลขรวมของแต่ละแห่ง — ไม่อ่านเนื้อหางาน แชท หรือเงินเดือนของใคร */
async function companies() {
  const [orgs, billing] = await Promise.all([listAllOrganizations(), listCustomers()]);
  const ids = orgs.map((o) => o.id);
  const active = await crossOrg("admin:platform-support-console-cross-company-users", () =>
    prisma.auditLog.groupBy({ by: ["orgId"], where: { orgId: { in: ids }, action: { in: ACTIVITY } }, _max: { createdAt: true } }),
  );
  const lastActive = new Map(active.map((a) => [a.orgId, a._max.createdAt]));
  const bill = new Map(billing.map((b) => [b.id, b]));
  const ours = configuredSupportOrg();
  const now = Date.now();
  return orgs.map((o) => {
    const b = bill.get(o.id);
    const last = lastActive.get(o.id) ?? null;
    return {
      id: o.id,
      name: o.name,
      code: o.code,
      isActive: o.isActive,
      ours: ours ? isSupportOrg(o, ours) : false,
      userCount: o.userCount,
      lastActive: last,
      idleDays: last ? Math.floor((now - last.getTime()) / DAY) : null,
      // มีเฉพาะบริษัทที่สมัครเอง — บริษัทที่ทีมเราเปิดให้ไม่มีรอบบิล
      billing: b ? { state: b.state, daysLeft: b.msLeft === null ? null : Math.floor(b.msLeft / DAY), expiresAt: b.expiresAt, pending: b.pending } : null,
    };
  });
}

/** หน้าของผู้ให้บริการ: ผู้ดูแลสูงสุดเท่านั้น (หน้าที่ลิงก์ต่อไปก็รับเฉพาะคนนี้) */
async function overview(session: OrgSession) {
  if (!isSuperAdmin(session)) return { redirect: "/" };
  const [rows, tickets] = await Promise.all([companies(), listAllIssueTickets()]);
  return { rows, tickets: tickets.map((t) => ({ status: t.status })) };
}

async function usage(session: OrgSession) {
  if (!isSuperAdmin(session)) return { redirect: "/" };
  return { rows: await companies() };
}

async function ai(session: OrgSession) {
  if (!isSuperAdmin(session)) return { redirect: "/" };
  const month = localDateStr(new Date()).slice(0, 7);
  const orgs = await listAllOrganizations();
  const ours = configuredSupportOrg();
  const rows = await Promise.all(
    orgs.map(async (o) => {
      const settings = await readBriefSettings(o.id);
      const [used, { cap }] = await Promise.all([readUsage(o.id, month), effectiveCap(o.id, settings)]);
      return { id: o.id, name: o.name, code: o.code, ours: ours ? isSupportOrg(o, ours) : false, thb: used.thb, calls: used.calls, capThb: cap };
    }),
  );
  return { month, rows };
}

async function storage(session: OrgSession) {
  if (!isSuperAdmin(session)) return { redirect: "/" };
  const orgs = await listAllOrganizations();
  const sizes = await Promise.all(orgs.map((o) => getOrgStorageUsage(o.id)));
  return { totalBytes: sizes.reduce((sum, s) => sum + s.total, 0) };
}

/**
 * ข้อผิดพลาดที่ระบบบันทึกไว้ (lib/error-log.ts) — คนที่รับเรื่องตั๋วได้: ผู้ดูแลสูงสุด และแผนก IT ของบริษัทเรา
 * org/user = กรอง · at = เวลาที่ลูกค้าแจ้งปัญหา (ดูย้อน 24 ชม. ถึงหลังแจ้ง 1 ชม.) · ไม่มี at = ย้อน days วัน
 */
async function errors(session: OrgSession, params: Record<string, string | undefined>) {
  const access = await getIssueConsoleAccess(session);
  if (!access || !canActOnTickets(access)) return { redirect: "/" };
  const days = [1, 7, 30, 90].includes(Number(params.days)) ? Number(params.days) : 7;
  const at = params.at ? new Date(params.at) : null;
  const around = at && !Number.isNaN(at.getTime()) ? at : null;
  const lastAt = around
    ? { gte: new Date(around.getTime() - DAY), lte: new Date(around.getTime() + 3_600_000) }
    : { gte: new Date(Date.now() - days * DAY) };
  const where = { lastAt, ...(params.org ? { orgId: params.org } : {}), ...(params.user ? { userId: params.user } : {}) };

  const found = await crossOrg("admin:platform-support-console-cross-company-users", () =>
    prisma.errorLog.findMany({ where, orderBy: { lastAt: "desc" }, take: 200 }),
  );
  const userIds = [...new Set(found.flatMap((r) => (r.userId ? [r.userId] : [])))];
  const [orgs, users] = await Promise.all([
    listAllOrganizations(),
    userIds.length
      ? crossOrg("admin:platform-support-console-cross-company-users", () =>
          prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true } }),
        )
      : [],
  ]);
  const orgName = new Map(orgs.map((o) => [o.id, o.name]));
  const userName = new Map(users.map((u) => [u.id, u.name]));
  const modules = moduleRegistry.map((m) => ({ id: m.id, name: m.name, color: m.color, icon: m.icon, basePath: m.basePath, menus: m.menus.map((x) => ({ label: x.label, path: x.path })) }));

  return {
    days,
    around,
    full: access.kind === "full",
    orgs: orgs.map((o) => ({ id: o.id, name: o.name })),
    rows: found.map((r) => {
      const source = classifyIssueSource(r.page, modules);
      return {
        id: r.id,
        orgId: r.orgId,
        orgName: r.orgId ? (orgName.get(r.orgId) ?? "-") : null,
        userId: r.userId,
        userName: r.userId ? (userName.get(r.userId) ?? null) : null,
        source: r.source,
        // หน้านอกโมดูล (หน้าหลัก บัญชี ฯลฯ) ไม่ต้องขึ้นว่า "ไม่ทราบหน้า" — บอก path ไปเลย
        where: !r.page ? "" : r.page === "/" ? "หน้าหลัก" : source.moduleId === OTHER_MODULE_ID ? r.page : [source.moduleName, source.menuLabel].filter(Boolean).join(" › "),
        page: r.page,
        cause: errorCause(r.name, r.message),
        name: r.name,
        message: r.message,
        stack: r.stack,
        ref: r.ref,
        device: r.device,
        count: r.count,
        createdAt: r.createdAt,
        lastAt: r.lastAt,
      };
    }),
  };
}

export const providerLoaders = {
  "provider.errors": errors,
  "provider.overview": overview,
  "provider.usage": usage,
  "provider.ai": ai,
  "provider.storage": storage,
};
