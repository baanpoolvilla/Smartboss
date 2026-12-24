"use client";

import { useMemo } from "react";

import { getUser, isDepartmentHead } from "@/modules/report_task/lib/directory";
import { PROJECT_STATUS_META, dayNum } from "@/modules/report_task/lib/project-schedule";
import { cn } from "@/modules/report_task/lib/utils";
import { useHolidayStore } from "@/modules/report_task/store/holiday-store";
import { useNotificationStore } from "@/modules/report_task/store/notification-store";
import { useProjectStore } from "@/modules/report_task/store/project-store";
import { addChannelMembers, createGroupChannel, removeChannelMember, sendMessage } from "@/modules/chat/lib/api";
import { toast } from "sonner";
import type { ProjectStatus } from "@/modules/report_task/types";
import { useProjectsTx } from "@/lib/area-tx/projects";
import { labelIn, labelNow } from "@/lib/area-tx/core";

/** แจ้งคนที่ถูกเพิ่มเข้าโปรเจกต์ (แบบ Asana "added you to project") — ข้ามคนที่กดเอง */
export function notifyAddedToProject(project: { id: string; name: string }, userIds: string[], actorId: string, taskCountOf?: (userId: string) => number) {
  if (!userIds.length) return;
  const actor = getUser(actorId)?.name ?? "มีคน";
  const link = `/report-task/projects/${project.id}`;
  const base = `${actor} เพิ่มคุณเข้าโปรเจกต์ "${project.name}"`;
  if (!taskCountOf) {
    useNotificationStore.getState().notifyMany(userIds, actorId, base, undefined, link);
    return;
  }
  // ตอนสร้างโปรเจกต์ บอกด้วยว่าได้งานกี่งาน (ผู้ใช้ 13/11/2569 "แจ้งให้ชัดเจนว่าถูกสร้างงานอะไร") — รายงานแต่ละงานแจ้งแยกอยู่แล้ว
  const byCount = new Map<number, string[]>();
  for (const id of new Set(userIds)) byCount.set(taskCountOf(id), [...(byCount.get(taskCountOf(id)) ?? []), id]);
  for (const [n, ids] of byCount) {
    useNotificationStore.getState().notifyMany(ids, actorId, n > 0 ? `${base} · คุณได้รับ ${n} งานในโปรเจกต์นี้` : base, undefined, link);
  }
}

/**
 * งานใหม่ในโปรเจกต์ → แถบเล็กในห้องแชทของโปรเจกต์ "กาย เพิ่มงาน "…" ให้ ต้น · ส่ง 13 พ.ย." (ผู้ใช้ 13/11/2569 "เตือนเบา ๆ ให้รู้")
 * ไม่มีห้อง = ไม่ทำอะไร · พลาด = เงียบ · เลื่อนวัน/ตามงาน/คอมเมนต์ ยังแจ้งในกระดิ่งเหมือนเดิม ไม่ลงห้อง
 */
export async function postProjectTaskNotices(channelId: string | undefined, taskIds: string[]) {
  if (!channelId) return;
  for (const taskId of taskIds) {
    await fetch(`/api/chat/channels/${encodeURIComponent(channelId)}/task-card`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ taskId, notice: true }),
    }).catch(() => {});
  }
}

/**
 * สร้างโปรเจกต์ใหม่ → เปิดห้องแชทของโปรเจกต์ให้เลย (เดิมต้องกดสร้างเองในแท็บข้อความ) + ข้อความเดียวสรุปงานทั้งหมด บรรทัดละงาน
 * (ผู้ใช้ 13/11/2569: การ์ดทีละงานเยอะไป) · ไม่เด้ง "เพิ่มคุณเข้ากลุ่ม" ซ้ำ (กระดิ่งแจ้งเข้าโปรเจกต์แล้ว) · ทำเบื้องหลัง
 */
export async function openProjectRoom(
  project: { id: string; name: string; ownerId: string },
  memberIds: string[],
  actorId: string,
  tasks: { title: string; assigneeIds: string[]; dueDate: string }[],
) {
  try {
    const others = [...new Set(memberIds)].filter((id) => id && id !== actorId);
    if (!others.length) return;
    const { channelId } = await createGroupChannel(`📁 ${project.name}`, others, { quietAdd: true });
    useProjectStore.getState().updateProject(project.id, { chatChannelId: channelId });
    const lines = tasks.map((t) => `• ${t.title} — ${t.assigneeIds.map((id) => getUser(id)?.name ?? "").filter(Boolean).join(", ") || "-"} · ส่ง ${fmtDay(t.dueDate.slice(0, 10))}`);
    await sendMessage(channelId, {
      clientId: `project-open-${project.id}`,
      body: [`เปิดโปรเจกต์ "${project.name}" · ผู้ดูแล ${getUser(project.ownerId)?.name ?? "-"} · ${tasks.length} งาน`, ...lines].join("\n"),
    }).catch(() => {});
  } catch {
    toast.error(labelNow("สร้างห้องแชทของโปรเจกต์ไม่สำเร็จ — กดสร้างเองได้ในแท็บข้อความของโปรเจกต์"));
  }
}

/** เพิ่ม/เอาสมาชิกออกจากโปรเจกต์ → ทำตามในห้องแชทโปรเจกต์ด้วย (ถ้ามีห้องแล้ว) — ทำไม่ได้ก็แค่บอก ไม่ย้อนการเปลี่ยนสมาชิก */
export function syncChatMember(project: { chatChannelId?: string }, userId: string, op: "add" | "remove") {
  const ch = project.chatChannelId;
  if (!ch) return;
  (op === "add" ? addChannelMembers(ch, [userId]) : removeChannelMember(ch, userId)).catch(() => {
    toast.error(labelNow(op === "add" ? "เพิ่มเข้าห้องแชทโปรเจกต์ไม่ได้ — กด \"ดึงสมาชิกโปรเจกต์เข้าห้อง\" ในแท็บข้อความ" : "เอาออกจากห้องแชทโปรเจกต์ไม่ได้ — ให้แอดมินห้องเอาออกในหน้าแชท"));
  });
}

/**
 * สิทธิ์เริ่มต้นของคนที่ถูกเพิ่มเข้าโปรเจกต์ (ตกลงกับผู้ใช้ 17/10/2569):
 * หัวหน้าแผนก = "แก้ได้" (เพิ่ม/แบ่งงานให้ลูกน้อง) · พนักงานทั่วไป = "ดูอย่างเดียว" (เห็นงาน ติ๊กเสร็จงานตัวเอง
 * คอมเมนต์ แตกงานย่อยจากงานที่ได้รับ แต่เพิ่มงานใหม่ในโปรเจกต์ไม่ได้ งานไม่รก) · เจ้าของเปลี่ยนรายคนได้ในตั้งค่า
 * ใช้กับคนที่เพิ่มใหม่เท่านั้น — สมาชิกเดิมไม่เปลี่ยน
 */
export function defaultMemberRole(userId: string): "editor" | "viewer" {
  return isDepartmentHead(userId) ? "editor" : "viewer";
}

/** ขอให้เจ้าของโปรเจกต์อัปเดตสถานะ (แจ้งเตือนไปที่เจ้าของ) */
export function askProjectUpdate(project: { id: string; name: string; ownerId: string }, actorId: string) {
  const name = getUser(actorId)?.name ?? "มีคน";
  useNotificationStore.getState().notifyMany([project.ownerId], actorId, `${name} ขอให้อัปเดตสถานะโปรเจกต์ "${project.name}"`, undefined, `/report-task/projects/${project.id}`);
  const owner = getUser(project.ownerId)?.name;
  toast.success(labelNow("ส่งคำขอให้ {name} แล้ว").replace("{name}", () => owner ?? labelNow("ผู้ดูแลโปรเจกต์")));
}

/** มอบงานในโปรเจกต์ให้คนที่ยังไม่ใช่สมาชิก → เพิ่มเป็นสมาชิกให้เลย (สิทธิ์ตาม defaultMemberRole) (เหมือนตอนสร้างจากแม่แบบ) + แจ้ง + เข้าห้องแชท */
export function ensureProjectMembers(projectId: string, userIds: string[], actorId: string) {
  const p = useProjectStore.getState().projects.find((x) => x.id === projectId);
  if (!p) return;
  const have = new Set([p.ownerId, ...p.members.map((m) => m.userId)]);
  const fresh = [...new Set(userIds)].filter((id) => id && !have.has(id));
  if (!fresh.length) return;
  useProjectStore.getState().updateProject(p.id, { members: [...p.members, ...fresh.map((userId) => ({ userId, role: defaultMemberRole(userId) }))] });
  // แจ้ง "เพิ่มเข้าโปรเจกต์" ไม่ซ้ำกับแจ้ง "มอบหมายงาน" ที่ตัวงานส่งเอง
  notifyAddedToProject(p, fresh, actorId);
  fresh.forEach((id) => syncChatMember(p, id, "add"));
}

const TH_MONTHS = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
export const TH_MONTH_SHORT = TH_MONTHS;

/** "16 ต.ค." / "16 ต.ค. 2569" */
export function fmtDay(s: string, withYear = false, en = false): string {
  const d = new Date(dayNum(s.slice(0, 10)) * 864e5);
  if (en) return `${d.getUTCDate()} ${labelIn(TH_MONTHS[d.getUTCMonth()], true)}${withYear ? ` ${d.getUTCFullYear()}` : ""}`;
  return `${d.getUTCDate()} ${TH_MONTHS[d.getUTCMonth()]}${withYear ? ` ${d.getUTCFullYear() + 543}` : ""}`;
}

/** วันนี้ตามเวลาไทย YYYY-MM-DD */
export function todayBkk(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date());
}

/** วันหยุดบริษัท (ไม่นับเป็นวันทำงาน) — บริษัทที่แปลงวันหยุดเป็นสิทธิ์ลาเอง ไม่ใช่วันที่ทุกคนหยุด จึงไม่นับ */
export function useCompanyHolidays(): Set<string> {
  const holidays = useHolidayStore((s) => s.holidays);
  const credit = useHolidayStore((s) => s.holidaysAreLeaveCredit);
  return useMemo(() => (credit ? new Set<string>() : new Set(holidays.map((h) => h.start.slice(0, 10)))), [holidays, credit]);
}

const TONE: Record<string, string> = {
  ok: "bg-green-50 text-green-700 dark:bg-green-950/40 dark:text-green-300",
  risk: "bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300",
  late: "bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300",
  info: "bg-sky-50 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300",
  muted: "bg-[var(--bg-soft)] text-[var(--ink-soft)]",
};
const DOT: Record<string, string> = { ok: "bg-green-500", risk: "bg-amber-500", late: "bg-red-500", info: "bg-sky-500", muted: "bg-slate-400" };

export function ProjectStatusChip({ status, className }: { status: ProjectStatus; className?: string }) {
  const tx = useProjectsTx();
  const m = PROJECT_STATUS_META[status];
  return (
    <span className={cn("inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold", TONE[m.tone], className)}>
      <span className={cn("h-1.5 w-1.5 rounded-full", DOT[m.tone])} />
      {tx.label(m.label)}
    </span>
  );
}

export function PersonDot({ userId, size = 22 }: { userId: string; size?: number }) {
  const u = getUser(userId);
  return u?.avatarUrl ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={u.avatarUrl} alt={u.name} title={u.name} className="shrink-0 rounded-full object-cover" style={{ width: size, height: size }} />
  ) : (
    <span
      title={u?.name ?? ""}
      className="inline-grid shrink-0 place-items-center rounded-full bg-[var(--bg-soft)] font-semibold text-[var(--ink-soft)] ring-1 ring-[var(--line)]"
      style={{ width: size, height: size, fontSize: Math.max(9, size * 0.4) }}
    >
      {u?.avatar ?? "?"}
    </span>
  );
}

export function ProgressBar({ pct, className }: { pct: number; className?: string }) {
  return (
    <span className={cn("flex items-center gap-2", className)}>
      <span className="h-1.5 min-w-14 flex-1 overflow-hidden rounded-full bg-[var(--line)]">
        <span className="block h-full rounded-full bg-[var(--brand-green)]" style={{ width: `${pct}%` }} />
      </span>
      <b className="text-xs tabular-nums">{pct}%</b>
    </span>
  );
}

export const PCT_HELP = "คิดจากจำนวนวันของงาน ไม่ใช่จำนวนงาน — งาน 10 วันที่เสร็จนับมากกว่างาน 1 วัน · งานที่กำลังทำนับตาม % เช็คลิสต์ที่ติ๊กแล้ว";

export const STATE_COLOR: Record<string, string> = {
  done: "var(--chart-green)",
  doing: "var(--chart-blue)",
  todo: "var(--chart-gray)",
  late: "var(--chart-red)",
};
export const STATE_LABEL: Record<string, string> = { done: "เสร็จ", doing: "กำลังทำ", todo: "ยังไม่เริ่ม", late: "เลยกำหนด" };

/** ป้ายสถานะ — พื้นอ่อน ตัวเข้ม (เดิมพื้นทึบตัวขาว "ยังไม่เริ่ม" เป็นเทาอ่านยาก ทุกแถวดูเหมือนกัน) */
const STATE_PILL: Record<string, string> = {
  done: "bg-green-100 text-green-800 dark:bg-green-950/60 dark:text-green-300",
  doing: "bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300",
  todo: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300",
  late: "bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300",
};
const STATE_ICON: Record<string, string> = { done: "✓", doing: "▶", todo: "○", late: "!" };
export function StatePill({ state }: { state: string }) {
  const tx = useProjectsTx();
  return (
    <span className={cn("inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold", STATE_PILL[state])}>
      <span aria-hidden className="text-[10px]">{STATE_ICON[state]}</span>
      {tx.label(STATE_LABEL[state])}
    </span>
  );
}

/** สีแถบบนแผนเวลา — ยังไม่เริ่ม = ฟ้าอ่อนขอบชัด ตัวหนังสือเข้ม (อ่านง่ายกว่าแถบเทาตัวขาว) */
export function barStyle(state: string): { background: string; color: string; border: string } {
  if (state === "todo")
    return {
      background: "color-mix(in srgb, var(--chart-blue) 16%, var(--bg))",
      color: "var(--ink)",
      border: "1px solid color-mix(in srgb, var(--chart-blue) 55%, var(--bg))",
    };
  return { background: STATE_COLOR[state] ?? "var(--chart-gray)", color: "#fff", border: "1px solid transparent" };
}
