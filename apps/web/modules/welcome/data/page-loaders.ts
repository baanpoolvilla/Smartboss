import "server-only";
import { hasPermission, type OrgSession } from "@smartboss/auth";
import { prisma } from "@smartboss/database";
import { ADMIN_PERMS } from "@/modules/admin/permissions";
import { loadOnboarding } from "@/lib/onboarding/progress";
import { listOpenInvites } from "@/modules/admin/data/invites";
import { ceoTitle } from "@/lib/ceo-title";
import { redirect } from "next/navigation";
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
  return { org, me, boss };
}

export const welcomeLoaders = {
  "account.welcome": acc_welcome,
  "account.startLab": acc_startLab,
  "account.formLab": acc_formLab,
  "account.chat": acc_chat,
  "account.chatFirst": acc_chatFirst,
};
