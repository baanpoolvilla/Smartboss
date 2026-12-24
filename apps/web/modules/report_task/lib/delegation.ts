/**
 * มอบต่อจากเช็คลิสต์ (21/12/2569) — ข้อในเช็คลิสต์ของเรามอบให้คนอื่นทำ โดยเรายังรับผิดชอบงานหลักอยู่
 *
 * "การ์ดมอบต่อ" = งานย่อยปกติ (parentId) ที่มี delegation ติดไว้ ⇒ บอร์ด/ขอเลื่อน/ตรวจ/หักคะแนน ใช้ของเดิมทั้งหมด
 *   - การ์ดคือตัวจริง: ข้อในงานหลักเป็นเงาของข้อในการ์ด (syncDelegations) คนมอบติ๊กเองไม่ได้ ต้องดึงกลับก่อน
 *   - ข้อในงานหลักติ๊กเมื่อคนมอบ "ตรวจผ่าน" การ์ดแล้วเท่านั้น — บอสเห็นเฉพาะงานที่คนรับผิดชอบดูแล้ว
 *   - เรื่องเดียวกัน คนชุดเดียวกัน วันส่งเดียวกัน = การ์ดเดียว
 *   - หลายคน = ช่วยกันทำ (completionRule "shared")
 *   - วันส่งไม่เกินกำหนดของคนมอบในงานหลัก · มอบต่อได้ชั้นเดียว
 * งานย่อยแบบ "+ เพิ่มงานย่อย" ไม่มี delegation จึงไม่ถูกกติกาในไฟล์นี้แตะเลย
 */
import type { ChecklistItem, Task } from "@/modules/report_task/types";

const day = (iso: string) => iso.slice(0, 10);
const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));

export function isDelegatedCard(t: Pick<Task, "delegation" | "parentId">): boolean {
  return !!t.delegation && !!t.parentId;
}

/** ข้อในการ์ดนับเป็นเสร็จของงานหลักไหม — ทำแล้ว และการ์ดตรวจผ่านแล้ว */
export function itemPassed(card: Task, c: ChecklistItem): boolean {
  return c.done && !!card.reviewedBy;
}

export function delegatedCardsOf(tasks: Task[], parentId: string): Task[] {
  return tasks.filter((t) => t.parentId === parentId && !!t.delegation);
}

/** การ์ดที่ถือข้อนี้อยู่ */
export function cardOfItem(tasks: Task[], parentId: string, itemId: string): Task | undefined {
  return tasks.find((t) => t.parentId === parentId && !!t.delegation && t.checklist.some((c) => c.sourceItemId === itemId));
}

/** คนนี้กดมอบ/เปลี่ยนคน ของข้อนี้ได้ไหม (ไม่ดูว่าติ๊กเสร็จ — ข้อที่เสร็จแล้วย้ายไม่ได้ ตรวจแยก) */
export function ownsForDelegation(parent: Task, item: ChecklistItem, me: string, personal: boolean): boolean {
  if (personal || parent.parentId || parent.delegation) return false;
  if (!parent.assigneeIds.includes(me) || item.shared || parent.completionRule === "shared") return false;
  if (item.ownerId) return item.ownerId === me;
  return parent.assigneeIds.length === 1;
}

export function canDelegateItem(parent: Task, item: ChecklistItem, me: string, personal: boolean): boolean {
  return !item.done && parent.status !== "done" && ownsForDelegation(parent, item, me, personal);
}

/** ช่วงวันส่งที่เลือกได้ — วันนี้ ถึงกำหนดของคนมอบในงานหลัก (เลยแล้ว = วันนี้วันเดียว) */
export function delegationDueRange(parent: Task, fromUserId: string, today: string): { min: string; max: string } {
  const own = day(parent.assigneeDueDates?.[fromUserId] ?? parent.dueDate);
  return { min: today, max: own > today ? own : today };
}

/** เลื่อนกำหนดการ์ดเกินงานหลักไหม (การ์ดทั่วไป = false เสมอ) */
export function exceedsParentDue(tasks: Task[], card: Task, newDate: string): boolean {
  if (!isDelegatedCard(card)) return false;
  const parent = tasks.find((t) => t.id === card.parentId);
  if (!parent) return false;
  return day(newDate) > day(parent.assigneeDueDates?.[card.delegation!.fromUserId] ?? parent.dueDate);
}

/** ตีกลับการ์ดแล้วตั้งวันใหม่: ได้ถึงกำหนดงานหลัก (งานหลักเลยแล้ว = วันนี้) — ไม่ให้ตีกลับไม่ได้เลย */
export function beyondDelegationLimit(tasks: Task[], card: Task, newDate: string, today: string): boolean {
  return exceedsParentDue(tasks, card, newDate) && day(newDate) > today;
}

/**
 * การ์ดเลยกำหนดแต่ระบบยังไม่ได้หักคะแนน — ย้ายข้อออกตอนนี้จะกลายเป็นหนีคะแนน ต้องรอรอบหักก่อน
 * (หักแล้วย้ายได้ คะแนนที่หักไปแล้วยังอยู่)
 */
export function lockedForMove(card: Task, today: string): boolean {
  if (card.status === "done" || day(card.dueDate) >= today) return false;
  return !card.penalty && !Object.keys(card.penalties ?? {}).length;
}

export interface DelegationChange {
  tasks: Task[];
  /** การ์ดใหม่ที่เพิ่งสร้าง */
  created?: Task;
  /** การ์ดเดิมที่ได้ข้อเพิ่ม */
  appended?: Task;
  /** การ์ดที่ถูกเอาข้อออก — deleted = ไม่เหลือข้อแล้ว */
  removed?: { card: Task; deleted: boolean };
}

/** เอาข้อออกจากการ์ดของมัน (การ์ดว่าง = ลบการ์ด) */
export function takeBackItem(tasks: Task[], parentId: string, itemId: string, nowIso: string): DelegationChange {
  const card = cardOfItem(tasks, parentId, itemId);
  if (!card) return { tasks };
  const checklist = card.checklist.filter((c) => c.sourceItemId !== itemId);
  if (!checklist.length) return { tasks: tasks.filter((t) => t.id !== card.id), removed: { card, deleted: true } };
  const next = { ...card, checklist, updatedAt: nowIso };
  return { tasks: tasks.map((t) => (t.id === card.id ? next : t)), removed: { card: next, deleted: false } };
}

export interface AssignInput {
  parentId: string;
  itemId: string;
  from: string;
  to: string[];
  /** YYYY-MM-DD */
  due: string;
  today: string;
  nowIso: string;
  ids: { taskId: string; checklistId: string };
  departmentIds: string[];
}

export function assignItem(tasks: Task[], input: AssignInput): DelegationChange | { error: string } {
  const parent = tasks.find((t) => t.id === input.parentId);
  const item = parent?.checklist.find((c) => c.id === input.itemId);
  if (!parent || !item) return { error: "ไม่พบข้อนี้แล้ว" };
  if (item.done) return { error: "ข้อที่เสร็จแล้วมอบต่อไม่ได้" };
  const to = [...new Set(input.to)].filter((id) => id !== input.from);
  if (!to.length) return { error: "เลือกคนรับก่อน" };
  const range = delegationDueRange(parent, input.from, input.today);
  const due = input.due < range.min ? range.min : input.due > range.max ? range.max : input.due;

  const current = cardOfItem(tasks, parent.id, item.id);
  if (current) {
    if (current.checklist.some((c) => c.sourceItemId === item.id && c.done)) return { error: "คนรับทำข้อนี้แล้ว — ตรวจผ่าน หรือกดให้แก้ก่อนจึงย้ายได้" };
    if (sameSet(current.assigneeIds, to) && day(current.dueDate) === due) return { tasks };
    if (lockedForMove(current, input.today)) return { error: "การ์ดของคนเดิมเลยกำหนดแล้ว รอระบบบันทึกคะแนนก่อนจึงย้ายได้" };
  }
  const taken = current ? takeBackItem(tasks, parent.id, item.id, input.nowIso) : { tasks };
  const list = taken.tasks;
  const many = to.length > 1;
  const entry: ChecklistItem = { id: input.ids.checklistId, text: item.text, done: false, sourceItemId: item.id, ...(many ? {} : { ownerId: to[0]! }) };

  const host = delegatedCardsOf(list, parent.id).find(
    (c) => c.delegation!.fromUserId === input.from && c.status !== "done" && sameSet(c.assigneeIds, to) && day(c.dueDate) === due,
  );
  if (host) {
    const appended = { ...host, checklist: [...host.checklist, entry], updatedAt: input.nowIso };
    return { tasks: list.map((t) => (t.id === host.id ? appended : t)), appended, removed: taken.removed };
  }

  const parentStart = day(parent.startDate);
  const start = [parentStart < input.today ? input.today : parentStart, due].sort()[0]!;
  const created: Task = {
    id: input.ids.taskId,
    title: parent.title,
    description: "",
    status: "todo",
    priority: parent.priority,
    taskMode: many ? "group" : "individual",
    ...(many ? { completionRule: "shared" as const } : {}),
    assigneeIds: to,
    assignedById: input.from,
    departmentIds: input.departmentIds,
    startDate: `${start}T00:00:00.000Z`,
    dueDate: `${due}T00:00:00.000Z`,
    originalDueDate: `${due}T00:00:00.000Z`,
    attachments: [],
    comments: [],
    revisions: [],
    reactions: [],
    checklist: [entry],
    completedAssigneeIds: [],
    showChecklistOnCard: true,
    parentId: parent.id,
    delegation: { fromUserId: input.from },
    ...(parent.project ? { project: { projectId: parent.project.projectId, sectionId: parent.project.sectionId, dependsOn: [] } } : {}),
    createdAt: input.nowIso,
    updatedAt: input.nowIso,
  };
  return { tasks: [created, ...list], created, removed: taken.removed };
}

/**
 * เรียกหลังการกระทำของผู้ใช้ทุกครั้ง: ข้อในงานหลักตามข้อในการ์ดเสมอ
 *   - ลบข้อในงานหลัก → เอาข้อออกจากการ์ดด้วย
 *   - `settle` (คิดว่างานเสร็จ/เปิดกลับ) เรียกกับงานหลักเฉพาะเมื่อ "การ์ด" เป็นฝ่ายเปลี่ยน — ถ้างานหลักถูกตีกลับ
 *     เราแค่คืนค่าติ๊กจากการ์ด ไม่ปิดงานหลักซ้ำเอง
 * ไม่มีการ์ดมอบต่อ = คืน array เดิม (พฤติกรรมเดิมทุกอย่าง)
 */
export function syncDelegations(
  prev: Task[],
  next: Task[],
  settle: (parent: Task, checklist: ChecklistItem[], fromUserId: string) => Task,
): Task[] {
  if (prev === next || !next.some(isDelegatedCard)) return next;
  const prevById = new Map(prev.map((t) => [t.id, t]));
  let out = next;

  // ข้อในงานหลักที่เพิ่งถูกลบ → ลบออกจากการ์ด
  for (const card of next.filter(isDelegatedCard)) {
    const before = prevById.get(card.parentId!);
    const after = next.find((t) => t.id === card.parentId);
    if (!before || !after || before.checklist === after.checklist) continue;
    const gone = card.checklist.filter(
      (c) => c.sourceItemId && before.checklist.some((p) => p.id === c.sourceItemId) && !after.checklist.some((p) => p.id === c.sourceItemId),
    );
    for (const g of gone) out = takeBackItem(out, after.id, g.sourceItemId!, new Date().toISOString()).tasks;
  }

  const parentIds = new Set(out.filter(isDelegatedCard).map((t) => t.parentId!));
  for (const parentId of parentIds) {
    const parent = out.find((t) => t.id === parentId);
    if (!parent) continue;
    // คนมอบของการ์ดที่เพิ่งติ๊ก — ใช้เป็นคนส่งงานหลัก (หลายคนมอบในงานเดียว ชื่อต้องตรงคน)
    let changedBy: string | undefined;
    const mirror = new Map<string, { done: boolean; doneBy?: string }>();
    for (const card of delegatedCardsOf(out, parentId)) {
      const before = prevById.get(card.id);
      for (const c of card.checklist) {
        if (!c.sourceItemId) continue;
        const passed = itemPassed(card, c);
        mirror.set(c.sourceItemId, { done: passed, doneBy: passed ? c.doneBy : undefined });
        const old = before?.checklist.find((x) => x.id === c.id);
        if (before && old && itemPassed(before, old) !== passed) changedBy = card.delegation!.fromUserId;
      }
    }
    let changed = false;
    const checklist = parent.checklist.map((p) => {
      const m = mirror.get(p.id);
      if (!m || (p.done === m.done && p.doneBy === m.doneBy)) return p;
      changed = true;
      return { ...p, done: m.done, doneBy: m.doneBy };
    });
    if (!changed) continue;
    const updated = changedBy ? settle(parent, checklist, changedBy) : { ...parent, checklist };
    out = out.map((t) => (t.id === parentId ? { ...updated, updatedAt: new Date().toISOString() } : t));
  }
  return out;
}
