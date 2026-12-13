import "server-only";
import { prisma } from "@smartboss/database";
import { countControllers } from "@/modules/admin/data/ownership";
import { MODULE_GUIDES } from "./guides";

/**
 * ความคืบหน้า "เริ่มต้นใช้งาน" ของบริษัท (13/12/2569) — ตรวจจากข้อมูลจริงเท่าที่ตรวจได้
 * ตั้งค่าโมดูลตรวจอัตโนมัติไม่ได้ทุกข้อ ⇒ คนตั้งกด "ตั้งค่าส่วนนี้เสร็จแล้ว" เอง (เก็บใน Organization.onboarding)
 */
export interface OnboardingState {
  dismissed?: boolean;
  modules?: Record<string, boolean>;
}

export interface ChecklistItem {
  key: string;
  title: string;
  why: string;
  href: string;
  done: boolean;
}

export async function loadOnboarding(orgId: string) {
  const org = await prisma.organization.findUniqueOrThrow({
    where: { id: orgId },
    select: { onboarding: true, ownerUserId: true, trialEndsAt: true, signupSource: true, createdAt: true },
  });
  const state = (org.onboarding ?? {}) as OnboardingState;
  const [departments, activeUsers, tasks, workOrders, controllers, owner] = await Promise.all([
    prisma.department.count({ where: { orgId } }),
    prisma.user.count({ where: { orgId, isActive: true } }),
    prisma.reportTask.count({ where: { orgId } }),
    prisma.workOrder.count({ where: { orgId } }),
    countControllers(orgId, org.ownerUserId),
    org.ownerUserId
      ? prisma.user.findFirst({ where: { orgId, id: org.ownerUserId }, select: { roles: { select: { role: { select: { code: true } } } } } })
      : null,
  ]);
  const ownerIsIt = !!owner && !owner.roles.some((r) => r.role.code === "CEO");
  const modules = state.modules ?? {};
  const items: ChecklistItem[] = [
    { key: "departments", title: "ตรวจแผนกของบริษัท", why: "แผนกใช้แบ่งว่าใครเห็นงานและรายงานของใคร", href: "/admin/departments", done: departments > 0 },
    { key: "invite", title: "เชิญทีมเข้าบริษัท", why: "ส่งลิงก์ในกลุ่ม LINE หรืออีเมล แต่ละคนตั้งรหัสเอง", href: "/admin/users/invite", done: activeUsers >= 2 },
    ...MODULE_GUIDES.map((g) => ({ key: `module:${g.code}`, title: `ตั้งค่า${g.name}`, why: g.summary, href: `/start/${g.code}`, done: !!modules[g.code] })),
    { key: "try", title: "ลองใช้งานจริง 1 ครั้ง", why: "สั่งงานแรก หรือเปิดใบแจ้งซ่อมใบแรก", href: "/report-task/tasks", done: tasks + workOrders > 0 },
    { key: "backup", title: "มีผู้ดูแลระบบอย่างน้อย 2 คน", why: "ถ้าคนเดียวลาออกหรือลืมรหัส บริษัทยังมีคนดูแลต่อได้", href: "/admin/users/invite", done: controllers >= 2 },
    ...(ownerIsIt
      ? [{ key: "owner", title: "โอนความเป็นเจ้าของให้หัวหน้า", why: "เมื่อตั้งระบบเสร็จ ให้หัวหน้าเป็นเจ้าของบริษัท", href: "/admin/organization", done: false }]
      : []),
  ];
  const done = items.filter((i) => i.done).length;
  const trialDaysLeft = org.trialEndsAt ? Math.max(0, Math.ceil((org.trialEndsAt.getTime() - Date.now()) / 86_400_000)) : null;
  return { items, done, total: items.length, dismissed: !!state.dismissed, trialDaysLeft, state };
}
