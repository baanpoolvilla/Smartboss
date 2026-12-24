import "server-only";
import { hasPermission, type OrgSession } from "@smartboss/auth";
import { prisma } from "@smartboss/database";
import { ADMIN_PERMS } from "@/modules/admin/permissions";
import { loadOnboarding } from "@/lib/onboarding/progress";
import { listOpenInvites } from "@/modules/admin/data/invites";
import { ceoTitle } from "@/lib/ceo-title";
import { redirect } from "next/navigation";
import { selfSignupState } from "@/lib/onboarding/state";
import { myRights, rightsByRole } from "@/lib/onboarding/role-rights";
import { needsClock } from "@/lib/onboarding/team-register";
import { CHAT_PERMS } from "@/modules/chat/permissions";
import { chatFirstRows } from "@/modules/chat/data/first-rows";

/**
 * ข้อมูลของหน้าเว็บ — หน้าเรียกผ่าน lib/data-api (TOR แถว 8, 63, 69)
 * ทุกฟังก์ชันตรวจสิทธิ์เอง และคืน redirect/notFound ให้หน้าเว็บจัดการ
 */
type Params = Record<string, string | undefined>;

async function acc_chat(session: OrgSession, params: Params) {
  if (!hasPermission(session, CHAT_PERMS.access)) return { redirect: "/" };

  const me = await prisma.user.findUniqueOrThrow({
    where: { id: session.userId },
    select: { id: true, name: true, avatarUrl: true },
  });
  return { me };
}

/** แถวห้องชุดแรก — แยกจาก account.chat เพราะหน้าไม่รอ (ส่งตามมาในคำขอเดียวกัน) */
async function acc_chatFirst(session: OrgSession, params: Params) {
  if (!session.orgId || !hasPermission(session, CHAT_PERMS.access)) return null;
  return chatFirstRows(session.orgId, session.userId);
}

async function acc_formLab(session: OrgSession, params: Params) {
  const [me, boss] = await Promise.all([
    prisma.user.findUnique({ where: { id: session.userId }, select: { name: true } }),
    ceoTitle(),
  ]);
  return { me, boss };
}

async function acc_startLab(session: OrgSession, params: Params) {
  const role = params.role;
  const canManage = hasPermission(session, ADMIN_PERMS.orgManage);
  const [org, me, onboarding, invites, byRole] = await Promise.all([
    prisma.organization.findUnique({ where: { id: session.orgId }, select: { name: true } }),
    prisma.user.findFirst({ where: { orgId: session.orgId, id: session.userId }, select: { name: true } }),
    loadOnboarding(session.orgId),
    listOpenInvites(session.orgId),
    prisma.userRole.findMany({ where: { user: { orgId: session.orgId, isActive: true } }, select: { role: { select: { code: true } } } }),
  ]);
  if (!canManage && role) return { redirect: "/start-lab" };
  return { org, me, onboarding, invites, byRole };
}

async function acc_welcome(session: OrgSession, params: Params) {
  const [org, me, boss] = await Promise.all([
    prisma.organization.findUnique({ where: { id: session.orgId }, select: { name: true } }),
    prisma.user.findFirst({ where: { orgId: session.orgId, id: session.userId }, select: { name: true } }),
    ceoTitle(session.orgId),
  ]);
  // บริษัทที่สมัครเอง: ปุ่มลงเวลาอยู่บนสุดของวันแรก (23/12/2569) · ที่ทำงานยังไม่ได้ปักหมุด = บอกตรง ๆ ว่ายังลงไม่ได้
  const self = await selfSignupState(session.orgId);
  const clock = !self || !needsClock(self.state, self.ownerUserId, session.userId, session.roles) ? null : self.state.work?.done ? ("ready" as const) : ("waiting" as const);
  // ใครทำอะไรได้ — คนจัดการบริษัทเปิดดูของตำแหน่งอื่นได้ด้วย
  const rights = !self ? null : { mine: await myRights(session, boss), byRole: hasPermission(session, ADMIN_PERMS.orgManage) ? await rightsByRole(session.orgId, ["CEO", "ADMIN", "MANAGER", "HR_OFFICER", "STAFF"], boss) : {} };
  return { org, me, boss, clock, self: !!self, rights };
}

export const welcomeLoaders = {
  "account.welcome": acc_welcome,
  "account.startLab": acc_startLab,
  "account.formLab": acc_formLab,
  "account.chat": acc_chat,
  "account.chatFirst": acc_chatFirst,
};
