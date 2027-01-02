import "server-only";
import { ACTIVITY_MODULES, collectActivity, type ActivityRow } from "./activity";
import { analysisEnabled, savedAnalyses } from "./analyze";
import { verbOf, type Verb } from "../log-verb";
import { getIssueConsoleAccess } from "@/modules/admin/data/issue-console-access";
import { pageLabel } from "@/modules/help/data/page-label";
import { classifyIssueSource, OTHER_MODULE_ID } from "@/modules/admin/issue-source";
import { moduleRegistry } from "@/module-registry";
import { CAUSE_TEXT, errorCause } from "@/lib/error-scrub";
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
  const [rows, tickets, errorsToday] = await Promise.all([
    companies(),
    listAllIssueTickets(),
    crossOrg("admin:platform-support-console-cross-company-users", () => prisma.errorLog.count({ where: { lastAt: { gte: new Date(Date.now() - DAY) } } })),
  ]);
  return { rows, tickets: tickets.map((t) => ({ status: t.status })), errorsToday };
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
  const modules = moduleRegistry.map((m) => ({ id: m.id, name: m.name, color: m.color, icon: m.icon, basePath: m.basePath, menus: m.menus.filter((x) => !x.parent).map((x) => ({ label: x.label, path: x.path })) }));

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

/** หมวดในหน้าบันทึกระบบของข้อผิดพลาดหนึ่งรายการ (จากหน้าที่เกิด) */
function moduleOfPage(page: string): string {
  if (/^\/(maintenance)/.test(page)) return "maintenance";
  if (/^\/(hr|clock|m)(\/|$)/.test(page)) return "hr";
  if (/^\/requests/.test(page)) return "requests";
  if (/^\/salary/.test(page)) return "salary";
  if (/^\/daily-workers/.test(page)) return "daily_worker";
  if (/^\/company-files/.test(page)) return "files";
  if (/^\/(report-task|chat-report|chat|issue-reports|approvals)/.test(page)) return "report";
  return "system";
}

/**
 * บันทึกระบบ: ข้อผิดพลาด + ใครทำอะไร เรียงตามเวลาในที่เดียว
 * ดู "การกระทำ" ของลูกค้าได้เฉพาะผู้ดูแลสูงสุด และต้องเลือกบริษัทก่อน · ทีมไอทีเห็นเฉพาะข้อผิดพลาดเหมือนเดิม
 */
async function logs(session: OrgSession, params: Record<string, string | undefined>) {
  const access = await getIssueConsoleAccess(session);
  if (!access || !canActOnTickets(access)) return { redirect: "/" };
  const full = access.kind === "full";
  const days = [1, 7, 30].includes(Number(params.days)) ? Number(params.days) : 1;
  const at = params.at ? new Date(params.at) : null;
  const around = at && !Number.isNaN(at.getTime()) ? at : null;
  const before = params.before ? new Date(params.before) : null;
  const from = around ? new Date(around.getTime() - 30 * 60_000) : new Date(Date.now() - days * DAY);
  const to = around ? new Date(around.getTime() + 10 * 60_000) : before && !Number.isNaN(before.getTime()) ? before : new Date(Date.now() + 60_000);
  const orgId = params.org || undefined;
  const userId = params.user || undefined;
  const module = params.module && params.module in ACTIVITY_MODULES ? params.module : undefined;
  const verb = (["add", "edit", "delete", "approve"] as Verb[]).find((v) => v === params.kind);
  const kind = verb ?? (params.kind === "error" || params.kind === "action" ? params.kind : "all");
  const PAGE = 100;
  /** จำนวนแถวต่อหน้าจอ */
  const ROWS = 30;

  // กรองชนิดการกระทำหลังดึง — ดึงเผื่อไว้มากกว่า ไม่งั้นรายการที่หายากจะไม่ติดมา
  const TAKE = verb ? 500 : PAGE;
  /** กรองชนิดแล้วยังได้ไม่พอหนึ่งหน้า ให้ดึงชุดเก่ากว่าต่อ (ไม่เกิน 5 ชุด) · floor = เก่ากว่านี้ยังไม่ได้อ่าน */
  async function actions(org: string) {
    const rows = new Map<string, ActivityRow>();
    const failed = new Set<string>();
    let until = to;
    let floor: string | null = null;
    for (let batch = 0; batch < 5; batch++) {
      const got = await crossOrg("admin:platform-support-console-cross-company-users", () => collectActivity(org, { from, to: until, userId, module, take: TAKE }));
      for (const f of got.failed) failed.add(f);
      for (const r of got.rows) if (!verb || verbOf(r.what) === verb) rows.set(r.id, r);
      floor = got.rows.length === TAKE ? got.rows.at(-1)!.at.toISOString() : null;
      if (!floor || !verb || rows.size >= ROWS) break;
      until = new Date(floor);
    }
    return { rows: [...rows.values()], failed: [...failed], floor };
  }
  const [found, activity, orgs] = await Promise.all([
    kind === "action" || verb
      ? []
      : crossOrg("admin:platform-support-console-cross-company-users", () =>
          prisma.errorLog.findMany({ where: { lastAt: { gte: from, lt: to }, ...(orgId ? { orgId } : {}), ...(userId ? { userId } : {}) }, orderBy: { lastAt: "desc" }, take: module ? 500 : PAGE }),
        ),
    full && orgId && kind !== "error" ? actions(orgId) : { rows: [] as ActivityRow[], failed: [] as string[], floor: null },
    listAllOrganizations(),
  ]);
  const errorsFound = found.filter((r) => !module || moduleOfPage(r.page) === module).slice(0, PAGE);

  const ids = [...new Set([...errorsFound.map((r) => r.userId), ...activity.rows.map((r) => r.userId), userId].filter((x): x is string => !!x))];
  const users = ids.length ? await crossOrg("admin:platform-support-console-cross-company-users", () => prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })) : [];
  const userName = new Map(users.map((u) => [u.id, u.name]));
  const orgName = new Map(orgs.map((o) => [o.id, o.name]));
  const analyses = await savedAnalyses(session.orgId!);

  const items = [
    ...errorsFound.map((r) => ({
      type: "error" as const,
      id: r.id,
      at: r.lastAt.toISOString(),
      orgId: r.orgId,
      orgName: r.orgId ? (orgName.get(r.orgId) ?? "-") : null,
      userId: r.userId,
      userName: r.userId ? (userName.get(r.userId) ?? null) : null,
      module: moduleOfPage(r.page),
      where: pageLabel(r.page),
      page: r.page,
      what: CAUSE_TEXT[errorCause(r.name, r.message)],
      technical: [`${r.name} ${r.message}`.trim(), r.page, r.ref ? `ref ${r.ref}` : "", r.device, r.stack].filter(Boolean).join("\n"),
      count: r.count,
      analysis: analyses[r.id] ?? null,
    })),
    ...activity.rows.map((r) => ({
      type: "action" as const,
      id: r.id,
      at: r.at.toISOString(),
      orgId: orgId!,
      orgName: orgName.get(orgId!) ?? "-",
      userId: r.userId,
      userName: r.actor || (r.userId ? (userName.get(r.userId) ?? "-") : "-"),
      module: r.module,
      part: r.part ?? "",
      verb: verbOf(r.what),
      what: r.what,
      count: 1,
    })),
  ].sort((a, b) => b.at.localeCompare(a.at));
  // แหล่งใดดึงมาเต็ม = เก่ากว่านั้นยังมีอีก · ตัดให้จบที่จุดเดียวกัน ไม่งั้นหน้าถัดไปจะข้ามรายการ
  const floors = [
    ...(activity.floor ? [activity.floor] : []),
    ...(errorsFound.length === PAGE ? [errorsFound.at(-1)!.lastAt.toISOString()] : []),
  ].sort();
  const floor = floors.at(-1) ?? null;
  const visible = floor ? items.filter((i) => i.at >= floor) : items;
  // คนเดียวกันทำอย่างเดียวกันในชั่วโมงเดียวกัน = แถวเดียวพร้อมจำนวน · เต็มหน้าแล้วหยุดตรงนั้น ที่เหลืออยู่หน้าถัดไปครบ ไม่ซ้ำ
  const groups = new Map<string, (typeof items)[number]>();
  let used = 0;
  for (const item of visible) {
    const key = item.type === "action" ? [item.userName, item.module, item.what, item.at.slice(0, 13)].join("|") : `error:${item.id}`;
    const same = groups.get(key);
    if (same?.type === "action") same.count += 1;
    else if (groups.size >= ROWS && item.at !== visible[used - 1]!.at) break;
    else groups.set(key, item);
    used += 1;
  }
  const shown = [...groups.values()];
  const next = around ? null : used < visible.length ? visible[used - 1]!.at : floor;
  const oursName = configuredSupportOrg();

  return {
    items: shown,
    next,
    failed: activity.failed,
    full,
    canAnalyze: analysisEnabled(),
    orgs: orgs.map((o) => ({ id: o.id, name: o.name })),
    oursId: (oursName && orgs.find((o) => isSupportOrg(o, oursName))?.id) || null,
    personName: userId ? (userName.get(userId) ?? null) : null,
    modules: ACTIVITY_MODULES,
    filter: { org: orgId ?? "", user: userId ?? "", module: module ?? "", kind, days, at: around?.toISOString() ?? "" },
  };
}

export const providerLoaders = { "provider.logs": logs,
  "provider.errors": errors,
  "provider.overview": overview,
  "provider.usage": usage,
  "provider.ai": ai,
  "provider.storage": storage,
};
