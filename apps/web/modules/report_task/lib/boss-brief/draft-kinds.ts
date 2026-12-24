import "server-only";
import { prisma } from "@smartboss/database";
import { hasPermission } from "@smartboss/auth";
import { localDateStr } from "@/modules/report_task/lib/now";
import { REPORT_TASK_PERMS } from "@/modules/report_task/permissions";
import { MAINT_PERMS } from "@/modules/maintenance/permissions";
import { HR_PERMS } from "@/modules/hr/permissions";
import { listDirectory, type DirectoryUser } from "@/modules/report_task/lib/db/employee-directory";
import { readTasks, writeTasks } from "@/modules/report_task/lib/db/task-repo";
import { taskSchema } from "@/modules/report_task/lib/db/task-schema";
import { readStore, writeStore } from "@/modules/report_task/lib/db/org-store";
import type { Task } from "@/modules/report_task/types";
import type { AssistantAccess } from "./assistant-access";
import type { AiDraft, DraftKindName } from "./draft-store";

/**
 * ร่างได้ 3 อย่าง (TOR แถว 117) — ทุกอย่างลงผ่านฟังก์ชันเดียวกับหน้าเว็บ
 *   task    สร้างงานบนบอร์ด    → writeTasks (ทางบันทึกเดียวกับ PUT /api/report-task/tasks)
 *   leave   ยื่นใบลา            → submitLeaveAction (ฟอร์มลาของระบบบุคคล)
 *   wo_due  ขอเลื่อนใบงานซ่อม  → requestDueDateAction (ปุ่มขอเลื่อนบนใบงาน)
 * prepare = ตรวจและเตรียมการ์ด ไม่เขียนอะไร · execute = ลงมือหลังคนกดยืนยันเท่านั้น
 */
type Args = Record<string, unknown>;
export type Prepared = Pick<AiDraft, "title" | "lines" | "note" | "payload">;
export type Executed = { ok: true; message: string; link?: string } | { ok: false; error: string };
export interface DraftKind {
  kind: DraftKindName;
  tool: string;
  allowed(a: AssistantAccess): boolean;
  prepare(a: AssistantAccess, args: Args): Promise<Prepared | { error: string }>;
  execute(a: AssistantAccess, draft: AiDraft): Promise<Executed>;
}

/** ตัดอักขระควบคุม/กลับทิศตัวอักษร — ข้อความบนการ์ดต้องอ่านได้ตรงกับที่จะบันทึก */
const HIDDEN = /[\u0000-\u0008\u000B-\u001F\u007F\u200B\u200E\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g;
const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(HIDDEN, "").trim().slice(0, max) : "");
const oneLine = (v: unknown, max: number) => text(v, max).replace(/\s+/g, " ");
function isDay(v: unknown): v is string {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}
const thaiDay = (v: string) =>
  new Date(`${v}T00:00:00Z`).toLocaleDateString("th-TH", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const today = () => localDateStr(new Date());

const PRIORITY: Record<string, string> = { critical: "ด่วนมาก", high: "สำคัญ", medium: "ปกติ", low: "ไม่รีบ" };

/** ชื่อที่ AI ส่งมา → คนเดียวที่ตรง · ไม่ตรง/หลายคน = ให้ AI ถามผู้ใช้ */
function personNamed(users: DirectoryUser[], name: string): DirectoryUser | { error: string } {
  const q = name.toLowerCase();
  const exact = users.filter((u) => u.name.toLowerCase() === q);
  const hits = exact.length ? exact : users.filter((u) => u.name.toLowerCase().includes(q));
  if (hits.length === 1) return hits[0]!;
  return { error: hits.length === 0 ? `ไม่พบคนชื่อ "${name}"` : `ชื่อ "${name}" ตรงหลายคน: ${hits.slice(0, 6).map((u) => u.name).join(", ")} ให้ถามผู้ใช้ว่าคนไหน` };
}

/** แจ้งคนรับงาน — ข้อความและชนิดเดียวกับที่หน้าจอสร้างตอนสั่งงาน (ใช้ส่งการ์ดในแชทและเด้งแจ้งเตือน) */
async function notifyAssigned(orgId: string, byUserId: string, byName: string, task: Task): Promise<void> {
  const to = task.assigneeIds.filter((id) => id !== byUserId);
  if (to.length === 0) return;
  for (let i = 0; i < 3; i++) {
    const { data, version } = await readStore<unknown[]>(orgId, "notifications");
    const now = new Date().toISOString();
    const rows = to.map((userId) => ({
      id: `notif-ai-${task.id}-${userId}`,
      userId,
      byUserId,
      message: `${byName} มอบหมายงาน "${task.title}" ให้คุณ`,
      link: `/report-task/tasks?task=${task.id}`,
      kind: "task_assigned",
      taskId: task.id,
      createdAt: now,
      read: false,
    }));
    if ((await writeStore(orgId, "notifications", [...rows, ...(data ?? [])], version)).ok) return;
  }
}

const task: DraftKind = {
  kind: "task",
  tool: "draft_task",
  // หน้าเว็บ: เปิดบอร์ดงานได้ = กดสร้างงานได้
  allowed: (a) => a.modules.has("report_task") && hasPermission(a.session, REPORT_TASK_PERMS.taskView),

  async prepare(a, args) {
    const title = oneLine(args.title, 200);
    if (!title) return { error: "ต้องมีหัวข้องาน" };
    const due = args.due_date;
    if (!isDay(due)) return { error: "ต้องมีกำหนดส่งแบบ YYYY-MM-DD" };
    if (due < today()) return { error: "กำหนดส่งต้องเป็นวันนี้หรือหลังจากนี้" };
    const users = await listDirectory(a.session.orgId);
    const names = (Array.isArray(args.assignees) ? args.assignees : []).map((n) => oneLine(n, 80)).filter(Boolean).slice(0, 20);
    const people: DirectoryUser[] = [];
    for (const n of names) {
      const p = personNamed(users, n);
      if ("error" in p) return p;
      if (!people.some((x) => x.id === p.id)) people.push(p);
    }
    if (people.length === 0) {
      const self = users.find((u) => u.id === a.session.userId);
      if (!self) return { error: "ไม่พบชื่อผู้ใช้ในรายชื่อบริษัท" };
      people.push(self);
    }
    const description = text(args.description, 2000);
    const priority = typeof args.priority === "string" && PRIORITY[args.priority] ? args.priority : "medium";
    return {
      title: "สร้างงานใหม่",
      lines: [
        { label: "หัวข้องาน", value: title },
        { label: "รายละเอียด", value: description || "-" },
        { label: "มอบให้", value: people.map((p) => p.name).join(", ") },
        { label: "กำหนดส่ง", value: thaiDay(due) },
        { label: "ความสำคัญ", value: PRIORITY[priority]! },
      ],
      payload: { title, description, assigneeIds: people.map((p) => p.id), due, priority },
    };
  },

  async execute(a, draft) {
    const { orgId, userId } = a.session;
    const p = draft.payload as { title: string; description: string; assigneeIds: string[]; due: string; priority: Task["priority"] };
    if (p.due < today()) return { ok: false, error: "กำหนดส่งผ่านมาแล้ว ให้ร่างใหม่" };
    const users = await listDirectory(orgId);
    const people = p.assigneeIds.map((id) => users.find((u) => u.id === id));
    if (people.some((u) => !u)) return { ok: false, error: "มีคนรับงานที่ไม่อยู่ในบริษัทแล้ว ให้ร่างใหม่" };
    const now = new Date().toISOString();
    const id = `task-ai-${draft.id}`;
    const link = `/report-task/tasks?task=${id}`;
    const parsed = taskSchema.parse({
      id,
      title: p.title,
      description: p.description,
      status: "todo",
      priority: p.priority,
      taskMode: p.assigneeIds.length > 1 ? "group" : "individual",
      assigneeIds: p.assigneeIds,
      // มอบให้ตัวเองจากผู้ช่วย AI = งานปกติ เหมือนฟอร์มที่ไม่ได้ติ๊ก "ส่วนตัว"
      ...(p.assigneeIds.length === 1 && p.assigneeIds[0] === userId ? { selfWork: true } : {}),
      assignedById: userId,
      departmentIds: [...new Set(people.map((u) => u!.departmentId).filter(Boolean))],
      startDate: new Date(today()).toISOString(),
      dueDate: new Date(p.due).toISOString(),
      originalDueDate: new Date(p.due).toISOString(),
      attachments: [],
      comments: [],
      revisions: [],
      reactions: [],
      checklist: [],
      completedAssigneeIds: [],
      showChecklistOnCard: false,
      createdAt: now,
      updatedAt: now,
    }) as Task;
    // writeTasks เขียนทั้งชุด (ที่ไม่ส่ง = ลบ) — ต้องอ่านครบแล้วต่อท้าย และยืนเลขรุ่นเสมอ
    for (let i = 0; i < 5; i++) {
      const cur = await readTasks(orgId);
      if (cur.tasks.some((t) => t.id === id)) return { ok: true, message: "สร้างงานแล้ว", link };
      const saved = await writeTasks(orgId, [...cur.tasks, parsed], cur.version, userId);
      if (!saved.ok) continue;
      await notifyAssigned(orgId, userId, a.userName, parsed).catch((e) => console.error("[ai-draft] notify", e));
      return { ok: true, message: `สร้างงานแล้ว ${saved.codes[id] ?? ""}`.trim(), link };
    }
    return { ok: false, error: "บอร์ดงานกำลังมีคนแก้อยู่ ให้ร่างใหม่อีกครั้ง" };
  },
};

const leave: DraftKind = {
  kind: "leave",
  tool: "draft_leave_request",
  allowed: (a) => a.modules.has("hr") && hasPermission(a.session, HR_PERMS.access),

  async prepare(_a, args) {
    const dates = [...new Set((Array.isArray(args.dates) ? args.dates : []).filter(isDay))].sort();
    if (dates.length === 0) return { error: "ต้องมีวันที่จะหยุดแบบ YYYY-MM-DD" };
    if (dates.length > 14) return { error: "ร่างได้ครั้งละไม่เกิน 14 วัน" };
    // ย้อนหลังมีผลกับคะแนน — ให้ยื่นเองในหน้าระบบบุคคล
    if (dates[0]! < today()) return { error: "ร่างใบลาย้อนหลังไม่ได้ ให้ผู้ใช้ยื่นเองที่ระบบบุคคล" };
    const { wfTry } = await import("@/modules/hr/lib/api");
    const [me, types] = await Promise.all([
      wfTry<{ employment_id: string | null }>("/me"),
      wfTry<{ items: { id: string; name: string; auto_approve: boolean; archived?: boolean }[] }>("/leave-types"),
    ]);
    if (!me || !types) return { error: "เชื่อมต่อระบบลาไม่ได้ตอนนี้" };
    if (!me.employment_id) return { error: "บัญชีนี้ยังไม่ถูกผูกกับทะเบียนพนักงาน ให้แจ้งฝ่ายบุคคล" };
    const q = oneLine(args.leave_type, 80).toLowerCase();
    const usable = types.items.filter((t) => !t.archived);
    const exact = usable.filter((t) => t.name.toLowerCase() === q);
    const hits = exact.length ? exact : q ? usable.filter((t) => t.name.toLowerCase().includes(q)) : [];
    if (hits.length !== 1) return { error: `ระบุประเภทการลาไม่ชัด มีให้เลือก: ${usable.map((t) => t.name).join(", ")}` };
    const type = hits[0]!;
    const reason = text(args.reason, 500);
    return {
      title: "ยื่นใบลา / วันหยุด",
      lines: [
        { label: "ประเภท", value: type.name },
        { label: "วันที่ (ทั้งวัน)", value: dates.map(thaiDay).join(", ") },
        { label: "จำนวน", value: `${dates.length} วัน` },
        { label: "เหตุผล", value: reason || "-" },
      ],
      note: type.auto_approve
        ? "ประเภทนี้ปกติอนุมัติทันที กดยืนยันแล้วมีผลเลย ยกเว้นลงกระชั้นชิดที่ต้องรออนุมัติ"
        : "กดยืนยันแล้วจะส่งให้ผู้อนุมัติ",
      payload: { employmentId: me.employment_id, leaveTypeId: type.id, dates, reason },
    };
  },

  async execute(_a, draft) {
    const p = draft.payload as { employmentId: string; leaveTypeId: string; dates: string[]; reason: string };
    if (p.dates[0]! < today()) return { ok: false, error: "วันที่ในร่างผ่านมาแล้ว ให้ร่างใหม่" };
    const { wfTry } = await import("@/modules/hr/lib/api");
    const me = await wfTry<{ employment_id: string | null }>("/me");
    if (me?.employment_id !== p.employmentId) return { ok: false, error: "ทะเบียนพนักงานของบัญชีนี้ไม่ตรงกับร่าง ให้ร่างใหม่" };
    const form = new FormData();
    form.set("employment_id", p.employmentId);
    form.set("leave_type_id", p.leaveTypeId);
    for (const d of p.dates) form.append("day", d);
    form.set("reason", p.reason);
    const { submitLeaveAction } = await import("@/app/(shell)/hr/actions");
    const r = await submitLeaveAction({}, form);
    if (r.error || !r.ok) return { ok: false, error: r.error ?? "ยื่นไม่สำเร็จ" };
    const late = r.lateNoticeDates?.length ? " · บางวันลงกระชั้นชิด รออนุมัติ" : "";
    const part = (r.days ?? 0) < p.dates.length ? `ยื่นได้ ${r.days} จาก ${p.dates.length} วัน ตรวจวันที่เหลือที่ระบบบุคคล` : `ยื่นแล้ว ${r.days} วัน`;
    return { ok: true, message: part + late, link: "/hr" };
  },
};

/** ใบงานที่คนนี้มองเห็น + กำหนดส่งของตัวเอง */
async function ownWorkOrder(a: AssistantAccess, where: { id: string } | { code: string }) {
  const { workOrderAccess, canSeeWorkOrder } = await import("@/modules/maintenance/data/work-order-access");
  const { isWorkOrderMember, memberDueAt } = await import("@/modules/maintenance/lib/work-order-members");
  const wo = await prisma.workOrder.findFirst({ where: { orgId: a.session.orgId, ...where } });
  if (!wo || !canSeeWorkOrder(await workOrderAccess(a.session), wo)) return { error: "ไม่พบใบงานนี้" };
  if (!isWorkOrderMember(wo, a.session.userId)) return { error: "ขอเลื่อนได้เฉพาะผู้รับผิดชอบใบงาน" };
  // กติกาเดียวกับปุ่มขอเลื่อน — คนที่แก้วันเองได้ไม่ต้องขอ (ไม่ร่างการ์ดที่กดแล้วไม่ผ่าน)
  const { canEditDueDate, mustRequestDueChange } = await import("@/modules/maintenance/lib/due-request-access");
  const { isDueBoss } = await import("@/modules/maintenance/data/due-boss");
  const { workOrderOwnerId } = await import("@/modules/maintenance/data/work-orders");
  const owner = { createdBy: await workOrderOwnerId(a.session.orgId, wo) };
  if (canEditDueDate({ userId: a.session.userId, viewAll: await isDueBoss(a.session) }, owner) && !mustRequestDueChange(a.session, owner, true)) {
    return { error: "ผู้ใช้แก้กำหนดส่งใบนี้เองได้เลยที่หน้าใบงาน ไม่ต้องขอเลื่อน" };
  }
  if (wo.status === "completed" || wo.status === "cancelled") return { error: "ใบงานนี้ปิดแล้ว" };
  const due = memberDueAt(wo, a.session.userId);
  if (!due) return { error: "ใบงานนี้ไม่มีกำหนดส่ง" };
  return { wo, due: localDateStr(due) };
}

const woDue: DraftKind = {
  kind: "wo_due",
  tool: "draft_due_date_change",
  allowed: (a) => a.modules.has("maintenance") && hasPermission(a.session, MAINT_PERMS.workorderView),

  async prepare(a, args) {
    const code = oneLine(args.work_order_code, 40).toUpperCase();
    const newDate = args.new_date;
    const reason = text(args.reason, 500);
    if (!code) return { error: "ต้องระบุเลขใบงาน" };
    if (!isDay(newDate)) return { error: "ต้องมีวันใหม่แบบ YYYY-MM-DD" };
    if (!reason) return { error: "ต้องมีเหตุผลที่ต้องเลื่อน" };
    const got = await ownWorkOrder(a, { code });
    if ("error" in got) return { error: got.error! };
    if (newDate <= got.due || newDate < today()) return { error: "วันใหม่ต้องหลังกำหนดส่งเดิมและไม่ใช่วันที่ผ่านมาแล้ว" };
    return {
      title: "ขอเลื่อนกำหนดส่งใบงาน",
      lines: [
        { label: "ใบงาน", value: `${got.wo.code ?? code} ${got.wo.title}` },
        { label: "กำหนดส่งเดิม", value: thaiDay(got.due) },
        { label: "ขอเลื่อนเป็น", value: thaiDay(newDate) },
        { label: "เหตุผล", value: reason },
      ],
      note: "เป็นคำขอ ต้องรอผู้อนุมัติก่อน กำหนดส่งยังไม่เปลี่ยน",
      payload: { workOrderId: got.wo.id, previous: got.due, newDate, reason },
    };
  },

  async execute(a, draft) {
    const p = draft.payload as { workOrderId: string; previous: string; newDate: string; reason: string };
    const got = await ownWorkOrder(a, { id: p.workOrderId });
    if ("error" in got) return { ok: false, error: got.error! };
    if (got.due !== p.previous || p.newDate < today()) return { ok: false, error: "กำหนดส่งของใบงานเปลี่ยนไปแล้ว ให้ร่างใหม่" };
    const { requestDueDateAction } = await import("@/app/(shell)/maintenance/work-orders/due-request-actions");
    const r = await requestDueDateAction(p.workOrderId, p.newDate, p.reason);
    if (r.error) return { ok: false, error: r.error };
    return { ok: true, message: "ส่งคำขอเลื่อนแล้ว รออนุมัติ", link: `/maintenance/work-orders/${p.workOrderId}` };
  },
};

export const DRAFT_KINDS: DraftKind[] = [task, leave, woDue];
