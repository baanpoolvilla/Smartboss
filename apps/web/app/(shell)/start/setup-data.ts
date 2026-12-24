import "server-only";
import { hasPermission, type OrgSession } from "@smartboss/auth";
import { prisma } from "@smartboss/database";
import { ADMIN_PERMS } from "@/modules/admin/permissions";
import { STAFF_LEVEL_ROLES } from "@/modules/admin/data/invites";
import { boardHeads } from "@/lib/onboarding/board-head";
import { rightsByRole } from "@/lib/onboarding/role-rights";
import { roleGuide } from "@/lib/onboarding/roles";
import { ceoTitle } from "@/lib/ceo-title";
import { selfSignupState } from "@/lib/onboarding/state";
import { needsClock, oneAtATime, registerByEmail, registerWholeTeam } from "@/lib/onboarding/team-register";
import { NOT_WORKER } from "@/lib/worker-role";
import { NO_LAST_NAME, splitName } from "@/lib/onboarding/work-rules";
import { withWorkforceTenant } from "@/modules/report_task/lib/db/workforce-calendar";

/**
 * ข้อมูลหน้าตั้งค่าเริ่มต้น 3 หน้า (23/12/2569): ที่ทำงาน / ชวนทีม / ตรวจรายชื่อ — เฉพาะบริษัทที่สมัครเอง
 * บริษัทอื่นเปิดลิงก์มา = ส่งไปหน้าเดิมของเรื่องนั้น
 */
type Params = Record<string, string | undefined>;
const canManage = (s: OrgSession) => hasPermission(s, ADMIN_PERMS.orgManage);

async function workplace(session: OrgSession, _params: Params) {
  if (!canManage(session)) return { redirect: "/welcome" };
  const ctx = await selfSignupState(session.orgId);
  if (!ctx) return { redirect: "/hr/settings/attendance" };
  const work = ctx.state.work ?? {};
  const [org, me, sites] = await Promise.all([
    prisma.organization.findUniqueOrThrow({ where: { id: session.orgId }, select: { name: true } }),
    prisma.user.findFirst({ where: { orgId: session.orgId, id: session.userId }, select: { name: true, roles: { select: { role: { select: { code: true } } } } } }),
    work.siteId
      ? withWorkforceTenant(session.orgId, (tx) =>
          tx.$queryRaw<{ name: string; latitude: string | null; longitude: string | null; radius_m: number | null }[]>`
            SELECT name, latitude::text, longitude::text, radius_m FROM workforce.sites WHERE id = ${work.siteId}::uuid`,
        )
      : [],
  ]);
  const answered = ctx.state.clock?.[session.userId];
  const site = sites[0];
  return {
    orgName: org.name,
    done: !!work.done,
    site: site ? { name: site.name, latitude: site.latitude, longitude: site.longitude, radius: site.radius_m ?? 100 } : null,
    start: work.start ?? "",
    end: work.end ?? "",
    daysOff: work.done ? (work.daysOff ?? []) : null,
    /** ชื่อคำเดียว = ต้องถามนามสกุลถ้าจะลงเวลาด้วย (ทะเบียนพนักงานต้องมี) */
    needLastName: !splitName(me?.name ?? "").lastName,
    meClock: answered ?? (needsClock(ctx.state, ctx.ownerUserId, session.userId, (me?.roles ?? []).map((r) => r.role.code)) ? true : null),
  };
}

async function invite(session: OrgSession, _params: Params) {
  if (!canManage(session)) return { redirect: "/welcome" };
  const ctx = await selfSignupState(session.orgId);
  if (!ctx) return { redirect: "/admin/users/invite" };
  const [org, members, links, boss, roles] = await Promise.all([
    prisma.organization.findUniqueOrThrow({ where: { id: session.orgId }, select: { name: true } }),
    prisma.user.count({ where: { orgId: session.orgId, isActive: true, ...NOT_WORKER } }),
    prisma.orgInvitation.findMany({
      where: { orgId: session.orgId, kind: "link", status: "pending", expiresAt: { gt: new Date() } },
      select: { uses: true, maxUses: true, expiresAt: true, roleCode: true },
      orderBy: { createdAt: "desc" },
    }),
    ceoTitle(session.orgId),
    prisma.role.findMany({ where: { orgId: session.orgId, code: { in: ["MANAGER", "CEO", "ADMIN", "HR_OFFICER"] } }, select: { code: true } }),
  ]);
  const rights = await rightsByRole(session.orgId, ["STAFF", ...roles.map((r) => r.code)], boss);
  const teamLinks = links.filter((l) => STAFF_LEVEL_ROLES.includes(l.roleCode) && l.uses < l.maxUses);
  return {
    orgName: org.name,
    joined: members - 1,
    openTeamLinks: teamLinks.length,
    lastExpires: teamLinks[0]?.expiresAt.toISOString() ?? null,
    workplaceDone: !!ctx.state.work?.done,
    leads: ["MANAGER", "CEO", "HR_OFFICER", "ADMIN"].filter((c) => roles.some((r) => r.code === c)).map((code) => ({ code, ...roleGuide(code, boss), rights: rights[code] ?? null })),
    staffRights: rights.STAFF ?? null,
  };
}

async function team(session: OrgSession, _params: Params) {
  if (!canManage(session)) return { redirect: "/welcome" };
  const first = await selfSignupState(session.orgId);
  if (!first) return { redirect: "/hr/employees" };
  // คนที่ขึ้นทะเบียนไม่สำเร็จตอนเข้าร่วม ลองให้อีกครั้งตรงนี้
  const ready = await oneAtATime(session.orgId, () => registerWholeTeam(session.orgId)).then(
    () => true,
    (error) => {
      console.error("[onboarding] register team failed", error);
      return false;
    },
  );
  const [ctx, users, departments, register, boss, heads] = await Promise.all([
    selfSignupState(session.orgId),
    prisma.user.findMany({
      where: { orgId: session.orgId, isActive: true, ...NOT_WORKER },
      select: { id: true, name: true, email: true, departmentId: true, roles: { select: { role: { select: { code: true } } } } },
      orderBy: { createdAt: "asc" },
    }),
    prisma.department.findMany({ where: { orgId: session.orgId }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    registerByEmail(session.orgId).catch(() => new Map<string, never>()),
    ceoTitle(session.orgId),
    boardHeads(session.orgId),
  ]);
  const state = ctx!.state;
  return {
    ready,
    workplaceDone: !!state.work?.done,
    departments,
    people: users.map((u) => {
      const row = register.get(u.email.toLowerCase());
      const codes = u.roles.map((r) => r.role.code);
      const name = row ? { firstName: row.firstName, lastName: row.lastName === NO_LAST_NAME ? "" : row.lastName } : splitName(u.name);
      return {
        id: u.id,
        ...name,
        email: u.email,
        role: codes[0] ? roleGuide(codes[0], boss).label : "",
        departmentId: u.departmentId ?? "",
        lead: codes.includes("MANAGER"),
        headOf: [...heads].filter(([, h]) => h.id === u.id).map(([d]) => d),
        hiredOn: row?.hiredOn ?? "",
        registered: !!row?.employmentId,
        left: !!row?.left,
        clock: needsClock(state, ctx!.ownerUserId, u.id, codes),
        checked: !!state.checked?.[u.id],
        me: u.id === session.userId,
        owner: u.id === ctx!.ownerUserId,
      };
    }),
  };
}

export const setupLoaders = { "start.workplace": workplace, "start.invite": invite, "start.team": team };
