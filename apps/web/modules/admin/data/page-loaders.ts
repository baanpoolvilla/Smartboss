import "server-only";
import { canActOnTickets } from "../support-org";
import { loadScorePeriodReadyAt } from "@/lib/score-period-config";
import type { TicketUserInfo } from "@/modules/admin/components/issue-reports/issue-ticket-detail-client";
import { migrateIssueStoreSlice } from "@/modules/report_task/lib/issue-migration";
import { readStore } from "@/modules/report_task/lib/db/org-store";
import { listAssignableStaff } from "@/modules/admin/data/issue-ticket-actions";
import { unreadIssueTicketIds, markTicketNotificationsRead } from "@/modules/admin/data/issue-notify-state";
import { listAllIssueTickets } from "@/modules/admin/data/issue-tickets";
import { issueConsoleGate } from "@/modules/admin/data/issue-console-access";
import { crossOrg } from "@smartboss/database/cross-org";
import { hasPermission, type OrgSession } from "@smartboss/auth";
import { prisma } from "@smartboss/database";
import { manageBlockReason } from "@/modules/admin/data/role-authority";
import { getOrgUser, getUserAnyOrg } from "@/modules/admin/data/users";
import { countDepartmentsHeadedBy } from "@/modules/admin/data/departments";
import { listUsersAcrossOrgs } from "@/modules/admin/data/users";
import { listOpenInvites } from "@/modules/admin/data/invites";
import { getStorageBreakdown } from "@/modules/admin/data/storage-breakdown";
import { getOrgStorageUsage } from "@/modules/company-files/lib/quota";
import { loadSecuritySettings } from "@/lib/security-settings";
import { getRole, listPermissionCatalog, listRoleHolders } from "@/modules/admin/data/roles";
import { listUserPeriodEvents, withoutSupersededLateReports } from "@/lib/performance";
import { loadPerformanceSettings } from "@/lib/performance";
import { buildPeriodScorecards } from "@/lib/performance";
import { shiftMonth } from "@/lib/performance-month";
import { resolveScorePeriodParam } from "@/lib/score-period";
import { loadScorePeriodConfig } from "@/lib/score-period-config";
import { listRoles } from "@/modules/admin/data/roles";
import { isSuperAdmin } from "@smartboss/auth";
import { listAllOrganizations } from "@/modules/admin/data/orgs";
import { listWorkforceTenantIds } from "@/modules/admin/data/workforce-tenants";
import { getOrganization } from "@/modules/admin/data/org";
import { countOrgUsers } from "@/modules/admin/data/users";
import { countControllers, loadOwnership } from "@/modules/admin/data/ownership";
import { listOrgModules } from "@/modules/admin/data/org";
import { notFound } from "next/navigation";
import { getDepartment, getReportTaskDepartmentHeadId } from "@/modules/admin/data/departments";
import { listOrgUsers } from "@/modules/admin/data/users";
import { listDepartments } from "@/modules/admin/data/departments";
import { redirect } from "next/navigation";
import { ADMIN_PERMS } from "@/modules/admin/permissions";
import { listAuditLogs } from "@/modules/admin/data/org";

/**
 * ข้อมูลของหน้าเว็บ — หน้าเรียกผ่าน lib/data-api (TOR แถว 8, 63, 69)
 * ทุกฟังก์ชันตรวจสิทธิ์เอง และคืน redirect/notFound ให้หน้าเว็บจัดการ
 */
type Params = Record<string, string | undefined>;

async function reportCounts(): Promise<Map<string, number>> {
  const rows = await prisma.$queryRaw<{ org_id: string; n: number }[]>`
    SELECT org_id, COALESCE(jsonb_array_length(data->'posts'), 0)::int AS n
    FROM report_task.stores WHERE key = 'report-feed' AND jsonb_typeof(data->'posts') = 'array'`;
  return new Map(rows.map((r) => [r.org_id, Number(r.n)]));
}

const TREND_MONTHS = 6;
async function adm_audit(session: OrgSession, params: Params) {
  if (!hasPermission(session, ADMIN_PERMS.auditView)) return { redirect: "/admin" };

  const logs = await listAuditLogs(session.orgId, 200);
  return { logs };
}

async function adm_departments(session: OrgSession, params: Params) {
  if (!hasPermission(session, ADMIN_PERMS.departmentView)) return { redirect: "/admin" };

  const departments = await listDepartments(session.orgId);
  return { departments };
}

async function adm_departmentsId(session: OrgSession, params: Params) {
  const id = params.id ?? "";
  if (!hasPermission(session, ADMIN_PERMS.departmentView)) return { redirect: "/admin" };

  // listOrgUsers/getReportTaskDepartmentHeadId ไม่ขึ้นกับ department เลย ยิง
  // คู่ขนานไปพร้อมกันได้
  const [department, users, reportTaskHeadId] = await Promise.all([
    getDepartment(session.orgId, id),
    listOrgUsers(session.orgId),
    getReportTaskDepartmentHeadId(session.orgId, id),
  ]);
  if (!department) return { notFound: true as const };
  return { department, users, reportTaskHeadId };
}

async function adm_modules(session: OrgSession, params: Params) {
  if (!hasPermission(session, ADMIN_PERMS.moduleManage)) return { redirect: "/admin" };

  const modules = await listOrgModules(session.orgId);
  return { modules };
}

async function adm_organization(session: OrgSession, params: Params) {
  if (!hasPermission(session, ADMIN_PERMS.orgManage)) return { redirect: "/admin" };

  const [org, users] = await Promise.all([
    getOrganization(session.orgId),
    countOrgUsers(session.orgId),
  ]);
  if (!org) return { notFound: true as const };
  // เจ้าของบริษัท (13/12/2569)
  const ownership = await loadOwnership(session.orgId);
  const members = await prisma.user.findMany({ where: { orgId: session.orgId, isActive: true }, select: { id: true, name: true }, orderBy: { name: "asc" } });
  const controllers = await countControllers(session.orgId, ownership.ownerUserId);
  return { org, users, ownership, members, controllers };
}

async function adm_organizations(session: OrgSession, params: Params) {
  if (!isSuperAdmin(session)) return { redirect: "/admin" };

  const orgs = await listAllOrganizations();
  // ต้องรู้รายชื่อบริษัทก่อน เพราะการอ่านตาราง workforce ต้องตั้ง tenant context
  // ทีละบริษัท (FORCE RLS — ดูคอมเมนต์ใน workforce-tenants.ts)
  const workforceTenants = await listWorkforceTenantIds(orgs.map((o) => o.id));
  return { orgs, workforceTenants };
}

async function adm_home(session: OrgSession, params: Params) {
  if (!hasPermission(session, ADMIN_PERMS.access)) return { redirect: "/" };

  const [users, roles, modules, org] = await Promise.all([
    countOrgUsers(session.orgId),
    listRoles(session.orgId),
    listOrgModules(session.orgId),
    getOrganization(session.orgId),
  ]);
  return { users, roles, modules, org };
}

async function adm_performance(session: OrgSession, params: Params) {
  const monthParam = params.monthParam;
  if (!hasPermission(session, ADMIN_PERMS.performanceView)) return { redirect: "/admin" };
  // รอบเกรด = ตัดทุกวันที่ 25 (score-period.ts) ไม่ใช่เดือนปฏิทิน
  const period = await loadScorePeriodConfig(session.orgId);
  const month = resolveScorePeriodParam(period, monthParam);
  const prevMonthKey = shiftMonth(month, -1);

  // แถบเทรนด์ — เดือนที่เลือกอยู่ขวาสุด ย้อนหลังไป TREND_MONTHS-1 เดือน
  const trendMonths = Array.from({ length: TREND_MONTHS }, (_, i) =>
    shiftMonth(month, -(TREND_MONTHS - 1 - i)),
  );

  const [current, previous, ...trend] = await Promise.all([
    buildPeriodScorecards(session.orgId, period, month),
    buildPeriodScorecards(session.orgId, period, prevMonthKey),
    ...trendMonths.map((m) =>
      buildPeriodScorecards(session.orgId, period, m),
    ),
  ]);
  const readyAtNow = await loadScorePeriodReadyAt(session.orgId, period, resolveScorePeriodParam(period, undefined));
  const readyAtMonth = await loadScorePeriodReadyAt(session.orgId, period, month);
  return { period, month, prevMonthKey, trendMonths, current, previous, trend, readyAtNow, readyAtMonth };
}

async function adm_performanceSettings(session: OrgSession, params: Params) {
  if (!hasPermission(session, ADMIN_PERMS.performanceSettingManage)) {
    return { redirect: "/admin/performance" };
  }

  const [settings, period] = await Promise.all([
    loadPerformanceSettings(session.orgId),
    loadScorePeriodConfig(session.orgId),
  ]);
  return { settings, period };
}

async function adm_performanceUserId(session: OrgSession, params: Params) {
  const userId = params.userId ?? "";
  const monthParam = params.monthParam;
  if (!hasPermission(session, ADMIN_PERMS.performanceView)) return { redirect: "/admin" };
  const period = await loadScorePeriodConfig(session.orgId);
  const month = resolveScorePeriodParam(period, monthParam);

  const { settings, cards } = await buildPeriodScorecards(session.orgId, period, month);
  const card = cards.find((c) => c.userId === userId);
  if (!card) return { notFound: true as const };

  const events = withoutSupersededLateReports(await listUserPeriodEvents(session.orgId, userId, period, month, 300));
  return { month, settings, card, events };
}

async function adm_roles(session: OrgSession, params: Params) {
  if (!hasPermission(session, ADMIN_PERMS.roleView)) return { redirect: "/admin" };

  const roles = await listRoles(session.orgId);
  return { roles };
}

async function adm_rolesId(session: OrgSession, params: Params) {
  const id = params.id ?? "";
  if (!hasPermission(session, ADMIN_PERMS.roleView)) return { redirect: "/admin" };

  // listPermissionCatalog ไม่ขึ้นกับ role เลย ยิงคู่ขนานไปพร้อมกันได้
  const [role, groups] = await Promise.all([
    getRole(session.orgId, id),
    listPermissionCatalog(),
  ]);
  if (!role) return { notFound: true as const };
  // ทั้งสองขึ้นกับ role แล้ว แต่ไม่ได้ขึ้นกับกันเอง ยิงคู่ขนานได้
  const [departments, holders] = await Promise.all([
    role.isSystem ? Promise.resolve([]) : listDepartments(session.orgId),
    !role.isSystem && role.departmentId ? listRoleHolders(session.orgId, role.id) : Promise.resolve([]),
  ]);
  return { role, groups, departments, holders };
}

async function adm_security(session: OrgSession, params: Params) {
  if (!hasPermission(session, ADMIN_PERMS.securitySettingManage)) {
    return { redirect: "/admin" };
  }

  const s = await loadSecuritySettings(session.orgId);
  // บทบาทของบริษัทนี้ + จำนวนคนที่เปิด 2 ชั้นแล้ว
  const [roles, users] = await Promise.all([
    listRoles(session.orgId),
    prisma.user.findMany({
      where: { orgId: session.orgId, isActive: true },
      select: { totpEnabledAt: true, roles: { select: { role: { select: { code: true } } } } },
    }),
  ]);
  const roleStats = new Map<string, { total: number; ready: number }>();
  for (const u of users) {
    for (const r of u.roles) {
      const st = roleStats.get(r.role.code) ?? { total: 0, ready: 0 };
      st.total += 1;
      if (u.totpEnabledAt) st.ready += 1;
      roleStats.set(r.role.code, st);
    }
  }
  return { s, roles, roleStatsList: [...roleStats.entries()] as [string, { total: number; ready: number }][] };
}

async function adm_storage(session: OrgSession, params: Params) {
  if (!isSuperAdmin(session)) return { redirect: "/admin" };

  const orgs = await listAllOrganizations();
  const [breakdown, reports] = await Promise.all([Promise.all(orgs.map((o) => getOrgStorageUsage(o.id))), reportCounts()]);
  return { orgs, breakdown, reports };
}

async function adm_storageOrgId(session: OrgSession, params: Params) {
  const orgId = params.orgId ?? "";
  if (!isSuperAdmin(session)) return { redirect: "/admin" };
  const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { id: true, name: true, code: true } });
  if (!org) return { notFound: true as const };

  const { totalBytes, totalCount, categories } = await getStorageBreakdown(org.id);
  return { org, totalBytes, totalCount, categories };
}

async function adm_usersInvite(session: OrgSession, params: Params) {
  if (!hasPermission(session, ADMIN_PERMS.userManage)) return { redirect: "/admin/users" };
  const [roles, departments, invites] = await Promise.all([
    prisma.role.findMany({ where: { orgId: session.orgId }, select: { code: true, name: true } }),
    prisma.department.findMany({ where: { orgId: session.orgId }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    listOpenInvites(session.orgId),
  ]);
  return { roles, departments, invites };
}

async function adm_usersNew(session: OrgSession, params: Params) {
  const requestedOrgId = params.requestedOrgId;
  if (!hasPermission(session, ADMIN_PERMS.userManage)) return { redirect: "/admin/users" };

  const superAdmin = isSuperAdmin(session);

  // เฉพาะ SUPER_ADMIN ที่เลือกบริษัทอื่นได้ คนอื่นล็อกที่บริษัทตัวเอง
  const organizations = superAdmin ? await listAllOrganizations() : [];
  const targetOrgId =
    superAdmin && requestedOrgId && organizations.some((o) => o.id === requestedOrgId)
      ? requestedOrgId
      : session.orgId;

  // role ระบบกำหนดให้ผู้ใช้จากหน้านี้ไม่ได้ — ต้องตั้งจากระดับแพลตฟอร์ม
  const roles = (await listRoles(targetOrgId)).filter((r) => !r.isSystem);
  const departments = await listDepartments(targetOrgId);

  // ความยาวรหัสผ่านขั้นต่ำตั้งได้รายบริษัท (/admin/security) — ต้องตรงกับที่
  // createUserAction ใช้ตรวจจริง ไม่งั้นฟอร์มยอมให้กรอกสั้นกว่าที่ผ่านจริง
  // แล้วพังตอนกด submit
  const { passwordMinLength } = await loadSecuritySettings(targetOrgId);
  return { organizations, targetOrgId, roles, departments, passwordMinLength };
}

async function adm_users(session: OrgSession, params: Params) {
  const filterOrgId = params.filterOrgId;
  if (!hasPermission(session, ADMIN_PERMS.userView)) return { redirect: "/admin" };

  const superAdmin = isSuperAdmin(session);

  /*
   * SUPER_ADMIN เห็นผู้ใช้ทุกบริษัท (กรองเฉพาะบริษัทเดียวได้)
   * แอดมินบริษัทเห็นเฉพาะคนในบริษัทตัวเองเท่านั้น — คนละ query กันชัดเจน
   */
  const organizations = superAdmin ? await listAllOrganizations() : [];
  const activeFilter =
    superAdmin && filterOrgId && organizations.some((o) => o.id === filterOrgId)
      ? filterOrgId
      : undefined;

  const users = superAdmin
    ? await listUsersAcrossOrgs(activeFilter)
    : (await listOrgUsers(session.orgId)).map((u) => ({ ...u, orgName: null }));
  return { organizations, activeFilter, users };
}

async function adm_usersId(session: OrgSession, params: Params) {
  const id = params.id ?? "";
  const moveTo = params.moveTo;
  if (!hasPermission(session, ADMIN_PERMS.userView)) return { redirect: "/admin" };
  // หัวหน้า (ไม่มีสิทธิ์จัดการบทบาท) เปิดบัญชีระดับสูงกว่าได้แต่แก้ไม่ได้ · เปลี่ยนบทบาทตัวเองไม่ได้ (role-authority.ts)
  const blockReason = hasPermission(session, ADMIN_PERMS.userManage) ? await manageBlockReason(session, id) : null;

  const superAdmin = isSuperAdmin(session);

  // SUPER_ADMIN เปิดดูผู้ใช้ของบริษัทไหนก็ได้ คนอื่นเห็นเฉพาะบริษัทตัวเอง —
  // ตัวที่ไม่ต้องรอ user (ความยาวรหัสผ่านขั้นต่ำ, รายชื่อบริษัท) ยิงคู่ขนานไปเลย
  const [user, { passwordMinLength }, organizations] = await Promise.all([
    superAdmin ? getUserAnyOrg(id) : getOrgUser(session.orgId, id),
    loadSecuritySettings(session.orgId),
    superAdmin ? listAllOrganizations() : Promise.resolve([]),
  ]);
  if (!user) return { notFound: true as const };

  // บทบาท/แผนกต้องมาจากบริษัท "ที่ผู้ใช้คนนี้สังกัด" ไม่ใช่บริษัทของคนที่กำลังดู
  // ทั้งสามตัวนี้ขึ้นกับ user แล้ว แต่ไม่ได้ขึ้นกับกันเอง ยิงคู่ขนานได้
  const [allRoles, departments, headOfCount] = await Promise.all([
    user.orgId ? listRoles(user.orgId) : Promise.resolve([]),
    user.orgId ? listDepartments(user.orgId) : Promise.resolve([]),
    countDepartmentsHeadedBy(user.id),
  ]);

  // บริษัทปลายทางที่กำลังจะย้ายไป — ต้องโหลดบทบาทของบริษัทนั้นมาให้เลือกด้วย
  const moveTarget =
    superAdmin && moveTo && moveTo !== user.orgId
      ? (organizations.find((o) => o.id === moveTo) ?? null)
      : null;
  const moveTargetRoles = moveTarget
    ? (await listRoles(moveTarget.id)).filter((r) => !r.isSystem)
    : [];
  return { blockReason, user, passwordMinLength, organizations, allRoles, departments, headOfCount, moveTarget, moveTargetRoles };
}

async function issueList(session: OrgSession) {
  const _gate = await issueConsoleGate(session);
  if ("redirect" in _gate) return _gate;
  const [rawTickets, organizations, unreadIds] = await Promise.all([
    listAllIssueTickets(),
    listAllOrganizations(),
    unreadIssueTicketIds(session.userId).catch(() => new Set<string>()),
  ]);
  return { rawTickets, organizations, unreadIds, canSeeErrors: canActOnTickets(_gate.access) };
}

async function issueDetail(session: OrgSession, params: Params) {
  const _gate = await issueConsoleGate(session);
  if ("redirect" in _gate) return _gate;
  const { access } = _gate;
  const orgId = params.orgId ?? "";
  const id = params.id ?? "";
  const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { id: true, name: true } });
  if (!org) return { notFound: true as const };
  const { data } = await readStore<unknown>(orgId, "issue-reports");
  const slice = migrateIssueStoreSlice(data);
  const ticket = slice.tickets.find((t) => t.id === id);
  if (!ticket) return { notFound: true as const };
  const userIds = Array.from(
    new Set([ticket.reporterId, ticket.assigneeId, ...ticket.messages.map((m) => m.authorId)].filter((x): x is string => !!x))
  );
  const users =
    userIds.length > 0
      ? await crossOrg("admin:platform-support-console-cross-company-users", () =>
          prisma.user.findMany({
            where: { id: { in: userIds } },
            select: { id: true, name: true, email: true, roles: { select: { role: { select: { name: true } } } } },
          })
        )
      : [];
  const userMap: Record<string, TicketUserInfo> = {};
  for (const u of users) userMap[u.id] = { name: u.name, email: u.email, role: u.roles[0]?.role.name ?? null };
  const assignees = await listAssignableStaff();
  // เปิดดูตั๋วนี้แล้ว — แจ้งเตือนของตั๋วนี้ที่ยังไม่อ่านถือว่าอ่านแล้ว
  await markTicketNotificationsRead(session.userId, id).catch((err) => console.error("[issue-reports] mark read failed", err));
  return { access, org, ticket, userMap, assignees };
}

export const adminLoaders = {
  "admin.issueList": issueList,
  "admin.issueDetail": issueDetail,
  "admin.usersId": adm_usersId,
  "admin.users": adm_users,
  "admin.usersNew": adm_usersNew,
  "admin.usersInvite": adm_usersInvite,
  "admin.storageOrgId": adm_storageOrgId,
  "admin.storage": adm_storage,
  "admin.security": adm_security,
  "admin.rolesId": adm_rolesId,
  "admin.roles": adm_roles,
  "admin.performanceUserId": adm_performanceUserId,
  "admin.performanceSettings": adm_performanceSettings,
  "admin.performance": adm_performance,
  "admin.home": adm_home,
  "admin.organizations": adm_organizations,
  "admin.organization": adm_organization,
  "admin.modules": adm_modules,
  "admin.departmentsId": adm_departmentsId,
  "admin.departments": adm_departments,
  "admin.audit": adm_audit,
};
