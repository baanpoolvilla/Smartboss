import "server-only";
import { prisma } from "@smartboss/database";
import { countControllers } from "@/modules/admin/data/ownership";
import { MODULE_GUIDES } from "./guides";
import type { OnboardingState } from "./state";
import { NOT_WORKER } from "@/lib/worker-role";
import { trialSettled } from "@/lib/billing/trial-settled";
import { ceoTitle } from "@/lib/ceo-title";
import { needsClock, registerByEmail } from "./team-register";

export type { OnboardingState };

/**
 * ความคืบหน้า "เริ่มต้นใช้งาน" ของบริษัท (13/12/2569) — ตรวจจากข้อมูลจริงเท่าที่ตรวจได้
 * ตั้งค่าโมดูลตรวจอัตโนมัติไม่ได้ทุกข้อ ⇒ คนตั้งกด "ตั้งค่าส่วนนี้เสร็จแล้ว" เอง (เก็บใน Organization.onboarding)
 */
export interface ChecklistItem {
  key: string;
  title: string;
  why: string;
  href: string;
  done: boolean;
  /** กดแล้วไปทำที่หน้านั้นเลย ไม่ต้องมีกล่องคำแนะนำ (บริษัทที่สมัครเอง) */
  direct?: boolean;
  /** ทำส่วนของเราแล้ว กำลังรอคนอื่น — ไปทำข้อถัดไปได้ */
  waiting?: boolean;
  /** ข้อความสถานะใต้ชื่อข้อ เช่น "มีคนใหม่รอตรวจ 2 คน" */
  note?: string;
}

/** ธุรกิจที่มีสถานที่/อุปกรณ์ต้องซ่อมเป็นงานประจำ — ที่เหลือตั้งค่าแจ้งซ่อมเมื่อไหร่ก็ได้ ไม่นับเป็นข้อที่ต้องทำ */
const NEEDS_MAINTENANCE = ["property", "factory"];

/** บริษัทที่สมัครเอง (23/12/2569): เหลือเฉพาะข้อที่ทำแล้วใช้งานได้จริง ความคืบหน้าดูจากข้อมูลจริงทุกข้อ */
async function selfItems(orgId: string, org: { ownerUserId: string | null; businessType: string | null }, state: OnboardingState, n: { departments: number; tasks: number; workOrders: number; controllers: number }): Promise<ChecklistItem[]> {
  const [users, links, properties, register] = await Promise.all([
    prisma.user.findMany({ where: { orgId, isActive: true, ...NOT_WORKER }, select: { id: true, email: true, roles: { select: { role: { select: { code: true } } } } } }),
    prisma.orgInvitation.count({ where: { orgId, status: "pending", expiresAt: { gt: new Date() } } }),
    prisma.property.count({ where: { orgId } }),
    registerByEmail(orgId).catch(() => null),
  ]);
  const joined = users.length >= 2;
  const team = users.filter((u) => needsClock(state, org.ownerUserId, u.id, u.roles.map((r) => r.role.code)));
  const unchecked = team.filter((u) => !state.checked?.[u.id] && !(u.id === org.ownerUserId)).length;
  const missing = register ? team.filter((u) => !register.get(u.email.toLowerCase())?.employmentId && !register.get(u.email.toLowerCase())?.left).length : 0;
  const checkedOnce = Object.keys(state.checked ?? {}).length > 0;
  const linked = !!state.modules?.maintenance || properties > 0;
  return [
    { key: "departments", title: "ตรวจแผนกของบริษัท", why: "แผนกใช้แบ่งว่าใครเห็นงานและรายงานของใคร ระบบสร้างให้ตามประเภทธุรกิจแล้ว แก้หรือเพิ่มได้", href: "/admin/departments", done: n.departments > 0 },
    {
      key: "workplace",
      title: "ปักหมุดที่ทำงานและตั้งเวลาทำงาน",
      why: "ใช้หน้าเดียวจบ บันทึกแล้วทีมกดลงเวลาด้วยมือถือได้เลย",
      href: "/start/workplace",
      done: !!state.work?.done || !!state.modules?.hr,
      direct: true,
    },
    {
      key: "team-invite",
      title: "ชวนทีมเข้ามาใช้",
      why: "สร้างลิงก์เดียวแล้วส่งในกลุ่ม LINE ของที่ทำงาน แต่ละคนกรอกชื่อและตั้งรหัสผ่านเอง",
      href: "/start/invite",
      done: joined,
      direct: true,
      ...(!joined && links > 0 ? { waiting: true, note: "สร้างลิงก์แล้ว รอคนแรกเข้าร่วม" } : {}),
    },
    {
      key: "team",
      title: "ตรวจรายชื่อคนที่เข้ามา",
      why: "ดูว่าชื่อ แผนก และวันเริ่มงานของแต่ละคนถูกต้อง วันเริ่มงานใช้คิดเงินเดือนและวันลา",
      href: "/start/team",
      done: joined && (checkedOnce || unchecked === 0),
      direct: true,
      ...(!joined ? { waiting: true, note: "ทำได้เมื่อมีคนเข้าร่วมแล้ว" } : unchecked > 0 ? { note: `มี ${unchecked} คนรอตรวจ` } : missing > 0 ? { note: `มี ${missing} คนยังลงเวลาไม่ได้` } : {}),
    },
    { key: "try", title: "สั่งงานแรก", why: "ใส่ชื่องาน คนรับ และกำหนดส่ง คนรับได้แจ้งเตือนทันที", href: "/report-task/tasks?new=1", done: n.tasks + n.workOrders > 0, direct: true },
    ...(NEEDS_MAINTENANCE.includes(org.businessType ?? "")
      ? [{ key: "module:maintenance", title: "ตั้งค่าแจ้งซ่อม", why: "เพิ่มสถานที่ที่ดูแล แล้วเปิดใบแจ้งซ่อมใบแรกได้", href: "/start/maintenance", done: linked }]
      : []),
    { key: "backup", title: "มีผู้ดูแลระบบอย่างน้อย 2 คน", why: "ถ้าคนเดียวลาออกหรือลืมรหัสผ่าน บริษัทยังมีคนดูแลต่อได้", href: "/start/invite?for=lead", done: n.controllers >= 2, direct: true },
  ];
}

/**
 * IT เป็นคนสมัคร: ต้องชวน Boss ก่อนถึงจะโอนให้ได้ — ยังไม่มี Boss = ข้อนี้พาไปสร้างลิงก์ชวน มีแล้ว = พาไปโอน
 * Boss รับแล้วบริษัทมีผู้ดูแล 2 คนพอดี จึงวางไว้ก่อนข้อ "ผู้ดูแล 2 คน" และไม่ชวนให้หาคนเพิ่มระหว่างรอ
 */
async function withBossStep(orgId: string, base: ChecklistItem[], heir: string | null): Promise<ChecklistItem[]> {
  const [boss, bosses, invites] = await Promise.all([
    ceoTitle(orgId),
    prisma.user.count({ where: { orgId, isActive: true, roles: { some: { role: { code: "CEO" } } } } }),
    prisma.orgInvitation.count({ where: { orgId, roleCode: "CEO", status: "pending", expiresAt: { gt: new Date() } } }),
  ]);
  const step: ChecklistItem =
    bosses > 0 || heir
      ? { key: "owner", title: `โอนความเป็นเจ้าของให้ ${boss}`, why: `${boss} จะจัดการคน สิทธิ์ และค่าบริการได้ คุณยังดูแลระบบต่อได้เหมือนเดิม`, href: "/admin/organization", done: false, ...(heir ? { waiting: true, note: `ส่งให้ ${heir} แล้ว รอกดรับ` } : {}) }
      : { key: "owner", title: `ชวน ${boss} เข้ามา`, why: `เจ้าของกิจการหรือคนที่ดูแลทั้งบริษัท เข้ามาแล้วคุณโอนความเป็นเจ้าของให้ได้`, href: "/start/invite?for=owner", done: false, direct: true, ...(invites > 0 ? { waiting: true, note: `สร้างลิงก์แล้ว รอ ${boss} เข้าร่วม` } : {}) };
  // ชวน Boss ต่อจากชวนทีมเลย (ส่งลิงก์รวดเดียว) · โอนอยู่ท้ายสุดเมื่อตั้งระบบเสร็จ · ยังไม่มีใครเข้ามา = ยังไม่ชวนสั่งงาน
  const alone = base.some((i) => i.key === "team" && i.waiting);
  return base.flatMap((i) => {
    if (i.key === "team-invite" && step.direct) return [i, step];
    if (i.key === "try" && !i.done && alone) return [{ ...i, waiting: true, note: "ทำได้เมื่อมีคนเข้าร่วมแล้ว" }];
    if (i.key !== "backup") return [i];
    const backup = i.done ? i : { ...i, waiting: true, note: `เสร็จเองเมื่อ ${boss} รับเป็นเจ้าของ` };
    return step.direct ? [backup] : [step, backup];
  });
}

export async function loadOnboarding(orgId: string) {
  const org = await prisma.organization.findUniqueOrThrow({
    where: { id: orgId },
    select: { onboarding: true, ownerUserId: true, trialEndsAt: true, signupSource: true, createdAt: true, businessType: true },
  });
  const state = (org.onboarding ?? {}) as OnboardingState;
  const self = org.signupSource === "self";
  const [departments, activeUsers, tasks, workOrders, controllers, owner, transfer, settled] = await Promise.all([
    prisma.department.count({ where: { orgId } }),
    prisma.user.count({ where: { orgId, isActive: true } }),
    prisma.reportTask.count({ where: { orgId } }),
    prisma.workOrder.count({ where: { orgId } }),
    countControllers(orgId, org.ownerUserId),
    org.ownerUserId
      ? prisma.user.findFirst({ where: { orgId, id: org.ownerUserId }, select: { roles: { select: { role: { select: { code: true } } } } } })
      : null,
    self ? prisma.ownershipTransfer.findFirst({ where: { orgId, status: "pending", expiresAt: { gt: new Date() } }, select: { toUserId: true } }) : null,
    self ? trialSettled(orgId) : false,
  ]);
  const heir = transfer ? (await prisma.user.findFirst({ where: { orgId, id: transfer.toUserId }, select: { name: true } }))?.name : null;
  const ownerIsIt = !!owner && !owner.roles.some((r) => r.role.code === "CEO");
  const modules = state.modules ?? {};
  const base: ChecklistItem[] = self ? await selfItems(orgId, org, state, { departments, tasks, workOrders, controllers }) : [
    { key: "departments", title: "ตรวจแผนกของบริษัท", why: "แผนกใช้แบ่งว่าใครเห็นงานและรายงานของใคร", href: "/admin/departments", done: departments > 0 },
    { key: "invite", title: "เชิญทีมเข้าบริษัท", why: "ส่งลิงก์ในกลุ่ม LINE หรืออีเมล แต่ละคนตั้งรหัสเอง", href: "/admin/users/invite", done: activeUsers >= 2 },
    ...MODULE_GUIDES.map((g) => ({ key: `module:${g.code}`, title: `ตั้งค่า${g.name}`, why: g.summary, href: `/start/${g.code}`, done: !!modules[g.code] })),
    { key: "try", title: "ลองใช้งานจริง 1 ครั้ง", why: "สั่งงานแรก หรือเปิดใบแจ้งซ่อมใบแรก", href: "/report-task/tasks", done: tasks + workOrders > 0 },
    { key: "backup", title: "มีผู้ดูแลระบบอย่างน้อย 2 คน", why: "ถ้าคนเดียวลาออกหรือลืมรหัส บริษัทยังมีคนดูแลต่อได้", href: "/admin/users/invite", done: controllers >= 2 },
  ];
  const items: ChecklistItem[] = self && ownerIsIt ? await withBossStep(orgId, base, heir ?? null) : [
    ...base,
    ...(ownerIsIt
      ? [{ key: "owner", title: "โอนความเป็นเจ้าของให้หัวหน้า", why: "เมื่อตั้งระบบเสร็จ ให้หัวหน้าเป็นเจ้าของบริษัท", href: "/admin/organization", done: false, ...(heir ? { waiting: true, note: `ส่งให้ ${heir} แล้ว รอกดรับ` } : {}) }]
      : []),
  ];
  const done = items.filter((i) => i.done).length;
  // สมัครเอง: จ่ายแล้ว/ส่งสลิปแล้ว หรือหมดช่วงฟรีไปแล้ว = ไม่ขึ้นว่าทดลองใช้
  const trialOver = self && (settled || (!!org.trialEndsAt && org.trialEndsAt <= new Date()));
  const trialDaysLeft = org.trialEndsAt && !trialOver ? Math.max(0, Math.ceil((org.trialEndsAt.getTime() - Date.now()) / 86_400_000)) : null;
  return { items, done, total: items.length, dismissed: !!state.dismissed, trialDaysLeft, self, state: { modules } };
}
