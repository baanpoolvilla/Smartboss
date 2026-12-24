import "server-only";
import { hasPermission, type OrgSession } from "@smartboss/auth";
import { prisma } from "@smartboss/database";
import { daysUntil, enforceEnabled } from "@/lib/billing/entitlement";
import { trialMessage, trialStage } from "@/lib/billing/trial-stage";
import { trialSettled } from "@/lib/billing/trial-settled";
import { ADMIN_PERMS } from "@/modules/admin/permissions";
import { todayIso } from "@/modules/hr/lib/date";
import { inLeaveScope, leaveScope } from "@/modules/hr/lib/leave-scope";
import { todayShift } from "@/modules/hr/lib/today-clock-data";
import { HR_PERMS } from "@/modules/hr/permissions";
import { withWorkforceTenant } from "@/modules/report_task/lib/db/workforce-calendar";
import { REPORT_TASK_PERMS } from "@/modules/report_task/permissions";
import { NOT_WORKER } from "@/lib/worker-role";
import { loadOnboarding } from "./progress";
import { selfSignupState } from "./state";
import { stepId } from "./step-id";
import { needsClock } from "./team-register";

export type StepIcon = "clock" | "task" | "leave" | "owner" | "pin" | "team" | "gift" | "check";

/** การ์ดเดียวบนหน้าหลัก: ทำอะไรต่อ (ผู้ใช้ 23/12/2569) · action ว่าง = บอกให้รู้เฉย ๆ */
export interface HomeStep {
  key: string;
  label: string;
  icon: StepIcon;
  title: string;
  why: string;
  action?: { href: string; text: string };
  /** ข้อความมุมขวา เช่น เหลือ 3 เรื่อง */
  left?: string;
  /** ลิงก์รองใต้ปุ่ม */
  more?: { href: string; text: string };
  /** hide = ซ่อนรายการตั้งบริษัท · later = พับการ์ดใช้ฟรีไว้ก่อน */
  dismiss?: "hide" | "later";
}
export interface HomeStepData {
  step: HomeStep | null;
  /** แถบเล็กเมื่อไม่มีการ์ด */
  trialDaysLeft: number | null;
  firstWeek: boolean;
}

const ITEM: Record<string, { icon: StepIcon; text: string }> = {
  departments: { icon: "team", text: "ดูแผนก" },
  workplace: { icon: "pin", text: "ปักหมุดเลย" },
  "team-invite": { icon: "team", text: "สร้างลิงก์ชวนทีม" },
  team: { icon: "team", text: "ตรวจรายชื่อ" },
  try: { icon: "task", text: "สั่งงาน" },
  "module:maintenance": { icon: "check", text: "ตั้งค่าแจ้งซ่อม" },
  backup: { icon: "owner", text: "เพิ่มผู้ดูแล" },
  owner: { icon: "owner", text: "ไปหน้าโอนเจ้าของ" },
};
const WAITING = "กำลังรอ";
const FIRST_WEEK = 7 * 86_400_000;

/** ลงเวลาวันนี้: ต้องลงและยังไม่ได้ลง = true · วันหยุด/ลา/ลงแล้ว/อ่านไม่ได้ = false (ไม่ชวนผิด) */
async function shouldClockIn(orgId: string, email: string): Promise<boolean> {
  const today = todayIso();
  try {
    const [row] = await withWorkforceTenant(orgId, (tx) =>
      tx.$queryRaw<{ id: string; clocked: boolean; leave: boolean }[]>`
        SELECT e.id::text AS id,
               EXISTS (SELECT 1 FROM workforce.raw_time_events t
                        WHERE t.employment_id = e.id
                          AND t.captured_at >= (${today}::date::timestamp AT TIME ZONE 'Asia/Bangkok')) AS clocked,
               EXISTS (SELECT 1 FROM workforce.leave_requests l
                        WHERE l.employment_id = e.id AND l.status = 'APPROVED' AND ${today}::date BETWEEN l.starts_on AND l.ends_on
                          AND NOT l.half_day_start AND NOT l.half_day_end) AS leave
          FROM workforce.employments e
          JOIN workforce.people p ON p.id = e.person_id
         WHERE lower(p.email) = ${email.toLowerCase()} AND e.hired_on <= ${today}::date AND e.status = 'ACTIVE' AND e.terminated_on IS NULL
         LIMIT 1`,
    );
    if (!row || row.clocked || row.leave) return false;
    return !(await todayShift(orgId, row.id, today))?.restDay;
  } catch (error) {
    console.error("[onboarding] clock status failed", error);
    return false;
  }
}

async function pendingLeave(s: OrgSession): Promise<number> {
  try {
    const rows = await withWorkforceTenant(s.orgId, (tx) => tx.$queryRaw<{ employment_id: string }[]>`SELECT employment_id::text AS employment_id FROM workforce.leave_requests WHERE status = 'SUBMITTED'`);
    // หัวหน้าแผนกนับเฉพาะใบของคนในแผนกตัวเอง
    const scope = rows.length > 0 ? await leaveScope(s) : null;
    return rows.filter((r) => scope === null || inLeaveScope(scope, r.employment_id)).length;
  } catch {
    return 0;
  }
}

async function managerStep(s: OrgSession): Promise<HomeStep | null> {
  if (hasPermission(s, HR_PERMS.leaveApprove)) {
    const n = await pendingLeave(s);
    if (n > 0) return { key: "leave", label: "เรื่องที่รอคุณ", icon: "leave", title: `มีใบลารออนุมัติ ${n} ใบ`, why: "ดูวันและเหตุผล แล้วกดอนุมัติหรือไม่อนุมัติ", action: { href: "/hr?tab=calendar", text: "ดูใบลา" } };
  }
  const [assigned, others] = await Promise.all([
    prisma.reportTask.count({ where: { orgId: s.orgId, assignedById: s.userId } }),
    prisma.user.count({ where: { orgId: s.orgId, isActive: true, id: { not: s.userId }, ...NOT_WORKER } }),
  ]);
  if (assigned > 0 || others === 0) return null;
  return { key: "assign", label: "ขั้นต่อไป", icon: "task", title: "สั่งงานแรกให้ทีม", why: "ใส่ชื่องาน คนรับ และกำหนดส่ง คนรับได้แจ้งเตือนทันที", action: { href: "/report-task/tasks?new=1", text: "สั่งงาน" } };
}

async function firstTask(s: OrgSession): Promise<HomeStep | null> {
  if (!hasPermission(s, REPORT_TASK_PERMS.taskView)) return null;
  const task = await prisma.reportTask.findFirst({
    where: { orgId: s.orgId, assigneeIds: { has: s.userId }, assignedById: { not: s.userId }, status: "todo" },
    orderBy: { dueDate: "asc" },
    select: { id: true, title: true },
  });
  if (!task) return null;
  return { key: "task", label: "มีงานรอคุณ", icon: "task", title: task.title, why: "เปิดอ่านรายละเอียด เริ่มทำแล้วกดเปลี่ยนสถานะที่งานนี้", action: { href: `/report-task/tasks?task=${encodeURIComponent(task.id)}`, text: "เปิดงาน" } };
}

export async function loadHomeStep(s: OrgSession): Promise<HomeStepData | null> {
  const ctx = await selfSignupState(s.orgId);
  if (!ctx) return null;
  const manage = hasPermission(s, ADMIN_PERMS.orgManage);
  const [me, org, transfer] = await Promise.all([
    prisma.user.findFirst({ where: { orgId: s.orgId, id: s.userId }, select: { email: true, createdAt: true } }),
    prisma.organization.findUnique({ where: { id: s.orgId }, select: { trialEndsAt: true } }),
    prisma.ownershipTransfer.findFirst({ where: { orgId: s.orgId, toUserId: s.userId, status: "pending", expiresAt: { gt: new Date() } }, orderBy: { createdAt: "desc" }, select: { fromUserId: true } }),
  ]);
  const now = new Date();
  const firstWeek = !!me && now.getTime() - me.createdAt.getTime() <= FIRST_WEEK;
  const end = org?.trialEndsAt ?? null;
  // ยังไม่เปิดเก็บเงิน = ไม่มีหน้าให้จ่าย จึงไม่ชวนจ่าย เหลือแค่บอกจำนวนวัน
  const payable = manage && !!end && enforceEnabled() && !(await trialSettled(s.orgId));
  const stage = payable ? trialStage(end!, now) : null;
  const trial = (dismiss?: "later"): HomeStep => {
    const m = trialMessage(stage!, end!, daysUntil(end!, now));
    return { key: "trial", label: "การใช้งานของบริษัท", icon: "gift", title: m.title, why: m.body, action: { href: "/billing", text: "ดูราคาและจ่าย" }, dismiss };
  };
  const out = (step: HomeStep | null, trialDaysLeft: number | null = null): HomeStepData => ({ step, trialDaysLeft, firstWeek });

  // 1) เรื่องที่รอไม่ได้: วันสุดท้าย / ผ่อนผัน
  if (stage === 0 || stage === 1) return out(trial());
  // 2) มีคนโอนบริษัทให้ — บอกแม้มีคนกดซ่อนรายการตั้งบริษัทไปแล้ว
  if (transfer) {
    const from = (await prisma.user.findFirst({ where: { orgId: s.orgId, id: transfer.fromUserId }, select: { name: true } }))?.name ?? "ผู้ดูแลระบบ";
    return out({ key: "own", label: "ขั้นต่อไป", icon: "owner", title: "รับเป็นเจ้าของบริษัท", why: `${from} ตั้งระบบไว้แล้วและส่งต่อให้คุณ รับแล้วคุณจัดการคน สิทธิ์ และค่าบริการได้`, action: { href: "/account", text: "ดูและรับเป็นเจ้าของ" } });
  }
  // 3) คนจัดการบริษัท: ข้อแรกที่ทำต่อได้ · เหลือแต่ข้อที่รอคนอื่น = บอกว่ารออะไร
  if (manage) {
    const p = await loadOnboarding(s.orgId);
    if (!p.dismissed && p.done < p.total) {
      const open = p.items.filter((i) => !i.done);
      const next = open.find((i) => !i.waiting) ?? open[0]!;
      const look = (next.key === "owner" && next.direct ? { icon: "team" as const, text: "สร้างลิงก์ชวน" } : ITEM[next.key]) ?? { icon: "check" as const, text: "ไปทำ" };
      const days = p.trialDaysLeft !== null ? `ทดลองใช้ฟรี เหลือ ${p.trialDaysLeft} วัน` : undefined;
      return out({
        key: next.key,
        label: next.waiting ? WAITING : "ขั้นต่อไป",
        icon: look.icon,
        title: next.title,
        why: next.note ?? next.why,
        action: next.waiting ? { href: "/start", text: "ดูรายการทั้งหมด" } : { href: next.href, text: look.text },
        left: `เหลือ ${open.length} เรื่อง`,
        more: stage !== null ? { href: "/billing", text: `${days ?? "ใกล้หมดช่วงใช้ฟรี"} · ดูราคา` } : next.waiting ? undefined : { href: "/start", text: days ? `ดูรายการทั้งหมด · ${days}` : "ดูรายการทั้งหมด" },
        dismiss: "hide",
      });
    }
    if (stage !== null) return out(trial("later"));
    return out(null, p.trialDaysLeft);
  }
  // 4) คนอื่นในสัปดาห์แรก
  if (!firstWeek || !me) return out(null);
  const mustClock = needsClock(ctx.state, ctx.ownerUserId, s.userId, s.roles);
  if (mustClock && ctx.state.work?.done && (await shouldClockIn(s.orgId, me.email))) {
    return out({ key: "clock", label: "ขั้นต่อไป", icon: "clock", title: "ลงเวลาเข้างาน", why: "กดเมื่อมาถึงที่ทำงาน และกดอีกครั้งตอนเลิกงาน", action: { href: "/hr/clock", text: "ไปลงเวลา" } });
  }
  const leads = s.roles.some((r) => r === "MANAGER" || r === "CEO");
  const step = (await firstTask(s)) ?? (leads ? await managerStep(s) : null);
  if (step) return out(step);
  if (mustClock && !ctx.state.work?.done) {
    return out({ key: "wait-pin", label: WAITING, icon: "pin", title: "ยังลงเวลาไม่ได้ตอนนี้", why: "ผู้ดูแลบริษัทยังไม่ได้ปักหมุดที่ทำงาน ตั้งเสร็จแล้วปุ่มลงเวลาจะขึ้นตรงนี้", more: { href: "/welcome", text: "ดูว่าคุณทำอะไรได้บ้าง" } });
  }
  return out(null);
}

export interface StepAfter {
  /** false = ข้อที่กำลังทำยังไม่เสร็จ */
  done: boolean;
  message?: string;
  next?: { id: string; label: string; title: string; href: string; text: string } | null;
}

const DONE_TEXT: Record<string, string> = {
  "team-invite": "ได้ลิงก์แล้ว ส่งให้ทีมแล้วไปต่อได้เลย",
  task: "อัปเดตงานแล้ว",
};

/**
 * ข้อที่ไม่อยู่ในรายการตั้งบริษัท เช็กจากข้อมูลของข้อนั้นเอง — การ์ดเปลี่ยนเพราะมีเรื่องอื่นแทรกเข้ามา ไม่ได้แปลว่าข้อนี้เสร็จ
 * อ่านข้อมูลไม่ได้ = ยังไม่เสร็จ
 */
async function stepFinished(s: OrgSession, key: string, href: string): Promise<boolean> {
  const { orgId, userId } = s;
  try {
    switch (key) {
      case "clock": {
        const me = await prisma.user.findFirst({ where: { orgId, id: userId }, select: { email: true } });
        if (!me) return false;
        const [row] = await withWorkforceTenant(orgId, (tx) =>
          tx.$queryRaw<{ n: number }[]>`
            SELECT count(*)::int AS n
              FROM workforce.raw_time_events t
              JOIN workforce.employments e ON e.id = t.employment_id
              JOIN workforce.people p ON p.id = e.person_id
             WHERE lower(p.email) = ${me.email.toLowerCase()}
               AND t.captured_at >= (${todayIso()}::date::timestamp AT TIME ZONE 'Asia/Bangkok')`,
        );
        return (row?.n ?? 0) > 0;
      }
      case "task": {
        const id = new URLSearchParams(href.split("?")[1] ?? "").get("task");
        const task = id ? await prisma.reportTask.findFirst({ where: { orgId, id, assigneeIds: { has: userId } }, select: { status: true } }) : null;
        return !!task && task.status !== "todo";
      }
      case "leave": {
        const [row] = await withWorkforceTenant(orgId, (tx) => tx.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM workforce.leave_requests WHERE status = 'SUBMITTED'`);
        return row?.n === 0;
      }
      case "assign":
        return (await prisma.reportTask.count({ where: { orgId, assignedById: userId } })) > 0;
      case "own":
        return (await prisma.organization.count({ where: { id: orgId, ownerUserId: userId } })) > 0;
      case "trial":
        return await trialSettled(orgId);
      default:
        return false;
    }
  } catch (error) {
    console.error("[onboarding] step check failed", key, error);
    return false;
  }
}

/** ข้อที่กำลังทำ (from) เสร็จจริงหรือยัง และข้อถัดไปคืออะไร — ใช้กติกาชุดเดียวกับการ์ดบนหน้าหลัก */
export async function loadStepAfter(s: OrgSession, from: string): Promise<StepAfter> {
  if (!(await selfSignupState(s.orgId))) return { done: false };
  const [key = "", href = ""] = from.split("|");
  const item = hasPermission(s, ADMIN_PERMS.orgManage) ? (await loadOnboarding(s.orgId)).items.find((i) => i.key === key) : undefined;
  const done = item ? item.done || !!item.waiting || item.href !== href : await stepFinished(s, key, href);
  if (!done) return { done: false };
  const step = (await loadHomeStep(s))?.step;
  return {
    done: true,
    message: (item?.done ? undefined : (DONE_TEXT[key] ?? item?.note)) ?? "เสร็จแล้ว",
    next: step?.action && step.label !== WAITING && (step.key !== key || key === "task") ? { id: stepId(step.key, step.action.href), label: step.label, title: step.title, href: step.action.href, text: step.action.text } : null,
  };
}
