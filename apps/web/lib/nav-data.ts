import "server-only";
import { maybeNotifyPendingOvertime } from "@/modules/hr/lib/hr-notify";
import { sweepDueAccountDisables } from "@/lib/offboarding";
import { cookies } from "next/headers";
import { cached } from "@/lib/cache";
import { peopleListBlocked } from "@/lib/people-access";
import { LOCALE_COOKIE, resolveLocale, translateModules } from "@/lib/i18n";
import { getSession, loadAuthUser } from "@smartboss/auth";
import { prisma } from "@smartboss/database";
import { getVisibleModules, type ModuleManifest } from "@/module-registry";
import { roleLabel } from "@/lib/roles";
import { unreadCount } from "@/modules/maintenance/data/notify";
import { getIssueConsoleAccess } from "@/modules/admin/data/issue-console-access";
import { ADMIN_ISSUE_REPORT_CODE } from "@/modules/admin/issue-report-manifest";
import { WORKERS_MENU_CODE, WORKER_ROLE_CODE } from "@/modules/daily_worker/permissions";
import { activeWorkerCount } from "@/lib/worker-role";
import { WORKER_MENU_KEYS, WORKER_MODULE_KEYS, tr, type WorkerLang } from "@/modules/daily_worker/i18n";
import { workerLangFor } from "@/modules/daily_worker/lang-server";
import { salaryAccess } from "@/modules/salary/lib/access";
import { SALARY_EDIT_MENU } from "@/modules/salary/permissions";
import { logSections } from "@/modules/admin/data/log-access";
import { REQ_PERMS } from "@/modules/requests/permissions";
import { isPettyHolder } from "@/modules/requests/lib/holders";
import { hasInternPay } from "@/lib/day-off-quota";
import { enforceEnabled, entitlementOf, trialModules } from "@/lib/billing/entitlement";
import type { ShellEntitlement } from "@/components/shell/entitlement-gate";
import { guideRoleOf, packsFor, type GuideRole } from "@/lib/onboarding/guides";

export interface ShellNavUser {
  /** ใช้ฝั่งเบราว์เซอร์แยกของที่จำในเครื่องรายคน (เช่น อีโมจิที่ใช้ล่าสุด) — ไม่ใช่เส้นแบ่งสิทธิ์ */
  id: string;
  /** ภาษาหน้าจอของคนงาน — null = ผู้ใช้ทั่วไป */
  workerLang: WorkerLang | null;
  name: string;
  email: string;
  avatarUrl: string | null;
  roleLabel: string;
}

export interface ShellNav {
  user: ShellNavUser;
  /** โมดูลที่ผู้ใช้เห็นได้จริง (บริษัทเปิดใช้ + มีสิทธิ์) */
  modules: ModuleManifest[];
  unread: number;
  /** สถานะสิทธิ์ตามค่าบริการ — null = ไม่บังคับ (บริษัทที่ทีมเราเปิดให้ / ยังไม่เปิดสวิตช์) */
  entitlement: ShellEntitlement | null;
  /** ทัวร์สอนใช้งานบนหน้าจริง: บทบาทของคู่มือ (null = ไม่มีทัวร์ เช่น คนงาน) + จัดการบริษัทได้ไหม (เห็นทัวร์ตั้งค่า) */
  tour: {
    role: GuideRole | null;
    canManage: boolean;
    /** คนใหม่ที่ยังไม่เคยถูกทักทาย = พาเรียนพื้นฐานตอนเข้าหน้าแรก */
    force: boolean;
    welcomed: boolean;
    /** บัญชีสร้างตั้งแต่วันเปิดใช้บทเรียน — ปุ่มสอนบนแถบบนขึ้นเฉพาะกลุ่มนี้ */
    isNew: boolean;
    done: string[];
    menus: string[];
    packs: { id: string; name: string; desc: string }[];
    department: string | null;
  };
}

/**
 * ข้อมูลที่ทั้ง shell layout และหน้า launcher ต้องใช้ร่วมกัน
 * ห่อด้วย cache() → เรียกกี่ที่ใน request เดียวก็ query ครั้งเดียว
 */
export const loadShellNavData = async (): Promise<ShellNav | null> => {
  const session = await getSession();
  if (!session) return null;

  const user = await loadAuthUser(session.userId);
  if (!user) return null;
  // แจ้ง "มี OT รออนุมัติ" — prod ไม่มี cron จึงพ่วงกับการเปิดแอป (ไม่รอผล · บริษัทละไม่เกิน 1 ครั้ง/30 นาที)
  if (user.orgId) maybeNotifyPendingOvertime(user.orgId);
  // ปิดบัญชีพนักงานที่พ้นวันสุดท้ายแล้ว (ตั้งไว้ตอนแจ้งพ้นสภาพ) — ไม่รอผล · บริษัทละไม่เกิน 1 ครั้ง/10 นาที
  if (user.orgId) sweepDueAccountDisables(user.orgId);

  // คำถามทั้งหมดนี้ต้องการแค่ตัวผู้ใช้ ไม่ขึ้นต่อกัน — ถามพร้อมกัน (เดิมรอทีละอย่าง ทุกการเปิด/รีเฟรชหน้าเลยช้าสะสม)
  const orgId = user.orgId;
  const [enabledCodes, consoleAccess, workerLang, salaryEditor, pettyHolder, internPay] = await Promise.all([
    // โมดูลที่บริษัทของผู้ใช้เปิดใช้งาน (subscription) — platform user (ไม่มี org) = ว่าง
    // TOR แถว 150: อ่านทุกหน้า แคชได้ (ปิดเป็นค่าเริ่มต้น ดู lib/cache.ts) — เปิด/ปิดโมดูลแล้วเห็นผลภายในอายุแคช
    orgId
      ? cached(`modules:${orgId}`, async () => {
          const codes = (await prisma.orgModule.findMany({ where: { orgId, isEnabled: true }, include: { module: true } })).map((om) => om.module.code);
          // ปิดเมนู "คนงาน" ไว้แล้วมีคนงานเพิ่มเข้ามา (ตั้งบทบาทที่หน้าผู้ใช้) = เมนูกลับมาเอง ไม่ให้มีคนงานที่ไม่มีใครเห็น
          if (codes.includes("hr") && !codes.includes(WORKERS_MENU_CODE) && (await activeWorkerCount(orgId)) > 0) codes.push(WORKERS_MENU_CODE);
          return codes;
        })
      : [],
    // แผนก IT (คนแก้) และ CEO/ADMIN (แค่รู้) ของ "บริษัทของเรา" เห็นเมนูคอนโซลแจ้งบัคด้วย —
    // query เฉพาะเมื่อตั้ง ISSUE_SUPPORT_ORG แล้ว (ดู getSupportRole)
    getIssueConsoleAccess({ userId: user.id, orgId: user.orgId, roles: user.roles }),
    // คนงาน (WORKER): ชื่อโมดูล/เมนูตามภาษาที่เลือก (เริ่มต้นพม่า) · ผู้ใช้อื่นเหมือนเดิมทุกอย่าง
    user.roles.includes(WORKER_ROLE_CODE) ? workerLangFor(user.roles) : null,
    // เมนูของคนทำเงินเดือน (การเงินพนักงาน) ตัดสินจากรายชื่อที่ CEO เลือก ไม่ใช่บทบาท — SUPER_ADMIN ผ่านทุกสิทธิ์
    // ตาม resolvePermission จึงต้องตัดออกเองตรงนี้ถ้าไม่ได้รับเลือก
    orgId ? salaryAccess({ userId: user.id, roles: user.roles, orgId }).then((a) => a.canEdit) : false,
    // คนถือเงินสดย่อยมาจากรายชื่อที่ติ๊กหน้าเงินสดย่อย ไม่ใช่บทบาท — ติ๊กที่บทบาทเดิมไม่มีผลกับเมนูแล้ว
    orgId ? isPettyHolder(orgId, user.id) : false,
    // เมนูค่าแรงเด็กฝึกงาน เฉพาะบริษัทที่มีเด็กฝึกงาน (หรือเคยจ่าย) — บริษัทอื่นไม่เห็นอะไรเพิ่ม
    orgId && (user.permissions.includes(REQ_PERMS.pay) || user.roles.includes("SUPER_ADMIN")) ? hasInternPay(orgId) : false,
  ]);
  // ไม่มีสิทธิ์เข้าคอนโซล (เช่น Super Admin ของบริษัทอื่น) → ซ่อนโมดูลนี้ทั้งอัน ไม่ให้โผล่แล้วกดเข้าไม่ได้
  const supportStaff = consoleAccess?.kind === "home";
  const permissions = [
    ...user.permissions.filter((p) => p !== REQ_PERMS.pettyCash),
    ...(salaryEditor ? [SALARY_EDIT_MENU] : []),
    ...(pettyHolder ? [REQ_PERMS.pettyCash] : []),
  ];
  const visible = getVisibleModules({
    permissions,
    roles: user.roles,
    enabledCodes,
    isSupportStaff: supportStaff,
  })
    .map((m) => (salaryEditor ? m : { ...m, menus: m.menus.filter((menu) => menu.permission !== SALARY_EDIT_MENU) }))
    .map((m) => (internPay ? m : { ...m, menus: m.menus.filter((menu) => menu.path !== "/requests/interns") }))
    .filter((m) => m.menus.length > 0)
    .filter((m) => m.id !== ADMIN_ISSUE_REPORT_CODE || consoleAccess !== null);
  // ปุ่ม "พนักงาน" บนแถบล่างมือถือ: ซ่อนจากคนที่กดแล้วเจอแค่หน้า "ไม่มีสิทธิ์" (เมนูซ้ายจอใหญ่และสิทธิ์เหมือนเดิม)
  const hasPeopleMenu = visible.some((m) => m.menus.some((menu) => menu.path === "/hr/employees"));
  const noPeople = hasPeopleMenu && (await peopleListBlocked(user));
  const withBar = noPeople
    ? visible.map((m) => ({ ...m, menus: m.menus.map((menu) => (menu.path === "/hr/employees" ? { ...menu, hideOnPhoneBar: true } : menu)) }))
    : visible;
  // เมนูย่อยของประวัติ: เหลือเฉพาะโมดูลที่คนนี้เปิดดูได้ — อ่านฐานข้อมูลเฉพาะคนที่มีเมนูนี้
  const hasLogMenu = withBar.some((m) => m.menus.some((menu) => menu.parent === "/admin/audit"));
  const logs = hasLogMenu && orgId ? await logSections({ ...user, userId: user.id, orgId }) : [];
  const withLogs = hasLogMenu
    ? withBar.map((m) => ({ ...m, menus: m.menus.filter((menu) => menu.parent !== "/admin/audit" || menu.path === menu.parent || logs.some((s) => menu.path === `/admin/audit/${s}`)) }))
    : withBar;
  const modules =
    workerLang === null
      ? withLogs
      : withLogs.map((m) => ({
          ...m,
          name: WORKER_MODULE_KEYS[m.id] ? tr(workerLang, WORKER_MODULE_KEYS[m.id]!) : m.name,
          menus: m.menus.map((menu) => {
            const key = WORKER_MENU_KEYS[menu.path] ?? (menu.path.endsWith("/chat") ? "menuChat" : menu.path.endsWith("/report-feed") ? "menuReport" : undefined);
            return key ? { ...menu, label: tr(workerLang, key), shortLabel: undefined } : menu; // แปลแล้วใช้ชื่อแปล ไม่ใช่ชื่อสั้นภาษาไทย
          }),
        }));

  // สามอย่างท้ายนี้ก็ไม่ขึ้นต่อกัน
  const [unread, entitlement, tour] = await Promise.all([
    unreadCount(user.id),
    entitlementFor(user.orgId, user.permissions.includes("core.org.manage")),
    tourState(user, modules),
  ]);

  return {
    user: {
      workerLang,
      id: user.id,
      name: user.name,
      email: user.email,
      avatarUrl: user.avatarUrl,
      roleLabel: roleLabel(user.roles),
    },
    // คนงานมีภาษาของตัวเองอยู่แล้ว (daily_worker/i18n) — ไม่ทับ
    modules: workerLang === null ? translateModules(resolveLocale((await cookies()).get(LOCALE_COOKIE)?.value), modules) : modules,
    unread,
    entitlement,
    tour: {
      role: user.roles.includes(WORKER_ROLE_CODE) ? null : guideRoleOf(user.roles),
      canManage: user.permissions.includes("core.org.manage"),
      ...tour,
    },
  };
};

/** คนที่สร้างบัญชีตั้งแต่วันนี้ = คนใหม่ (ผู้ใช้ 14/12/2569) — บัญชีเดิมไม่ถูกบังคับเรียน */
const TOUR_NEW_FROM = new Date("2026-12-14T00:00:00+07:00");

async function tourState(user: { id: string; orgId: string | null; roles: string[] }, modules: ModuleManifest[]) {
  // คนงาน (หน้าจอภาษาพม่า) กับผู้ดูแลระบบของผู้ให้บริการ ไม่มีบทเรียน
  if (!user.orgId || user.roles.includes(WORKER_ROLE_CODE) || user.roles.includes("SUPER_ADMIN")) {
    return { force: false, welcomed: true, isNew: false, done: [], menus: [], packs: [], department: null };
  }
  const [row, me] = await Promise.all([
    prisma.userTourProgress.findUnique({ where: { userId: user.id }, select: { done: true } }),
    prisma.user.findFirst({ where: { orgId: user.orgId, id: user.id }, select: { createdAt: true, department: { select: { name: true } }, organization: { select: { signupSource: true } } } }),
  ]);
  const menus = modules.flatMap((m) => m.menus.filter((x) => !x.parent).map((x) => x.path.split("?")[0]!));
  const department = me?.department?.name ?? null;
  return {
    // บริษัทที่สมัครเอง: หน้าหลักมีการ์ด "ขั้นต่อไป" พาทำของจริงแล้ว ไม่เด้งบทเรียนขวาง (เปิดเองได้จากปุ่มสอนการใช้งาน)
    force: !row && !!me && me.createdAt >= TOUR_NEW_FROM && me.organization?.signupSource !== "self",
    isNew: !!me && me.createdAt >= TOUR_NEW_FROM,
    welcomed: !!row,
    done: Array.isArray(row?.done) ? (row.done as string[]) : [],
    menus,
    packs: packsFor(menus, department, guideRoleOf(user.roles)).map((p) => ({ id: p.id, name: p.name, desc: p.desc })),
    department,
  };
}

/** ไม่เปิดบังคับ = ไม่แตะฐานข้อมูลเลย (ไม่มีต้นทุน/ไม่เปลี่ยนพฤติกรรม) */
async function entitlementFor(orgId: string | null, canPay: boolean): Promise<ShellEntitlement | null> {
  if (!orgId || !enforceEnabled()) return null;
  const [org, paid] = await Promise.all([
    prisma.organization.findUnique({ where: { id: orgId }, select: { signupSource: true, trialEndsAt: true } }),
    prisma.billingPayment.aggregate({ where: { orgId, status: "approved" }, _max: { paidUntil: true } }),
  ]);
  if (!org) return null;
  const e = entitlementOf({ signupSource: org.signupSource, trialEndsAt: org.trialEndsAt, paidUntil: paid._max.paidUntil, enforce: true, trial: trialModules() });
  return e && { ...e, canPay };
}
