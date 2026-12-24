import { describe, expect, it } from "vitest";
import {
  assignItem, canDelegateItem, delegationDueRange, exceedsParentDue, lockedForMove, syncDelegations, takeBackItem,
  type DelegationChange,
} from "@/modules/report_task/lib/delegation";
import { sweepAutoPenalties } from "@/modules/report_task/lib/task-penalty-sweep";
import { taskSchema } from "@/modules/report_task/lib/db/task-schema";
import type { ChecklistItem, Task } from "@/modules/report_task/types";

const day = (n: number) => new Date(Date.now() + 7 * 3600e3 + n * 86400e3).toISOString().slice(0, 10);
const iso = (n: number) => `${day(n)}T00:00:00.000Z`;
const item = (id: string, ownerId = "me", done = false): ChecklistItem => ({ id, text: id, done, ownerId });

function parent(over: Partial<Task> = {}): Task {
  return {
    id: "P", title: "คอร์สออนไลน์", description: "", status: "todo", priority: "high", taskMode: "individual",
    assigneeIds: ["me"], assignedById: "boss", departmentIds: [], startDate: iso(0), dueDate: iso(4), originalDueDate: iso(4),
    attachments: [], comments: [], revisions: [], reactions: [], checklist: [item("a"), item("b"), item("c")],
    showChecklistOnCard: false, createdAt: iso(0), updatedAt: iso(0), ...over,
  };
}

let n = 0;
function give(tasks: Task[], itemId: string, to: string[], due = day(1), from = "me"): DelegationChange {
  n += 1;
  const r = assignItem(tasks, { parentId: "P", itemId, from, to, due, today: day(0), nowIso: iso(0), ids: { taskId: `C${n}`, checklistId: `cc${n}` }, departmentIds: [] });
  if ("error" in r) throw new Error(r.error);
  return r;
}
const cards = (t: Task[]) => t.filter((x) => x.delegation);
const tick = (t: Task[], cardId: string, done = true, by = "a1") =>
  t.map((x) => (x.id !== cardId ? x : { ...x, checklist: x.checklist.map((c) => ({ ...c, done, doneBy: done ? by : undefined })) }));
const pass = (t: Task[], cardId: string) => t.map((x) => (x.id !== cardId ? x : { ...x, status: "done" as const, reviewedBy: "me" }));
const settle = (p: Task, checklist: ChecklistItem[]): Task => ({ ...p, checklist, status: checklist.every((c) => c.done) ? "done" : "in_progress" });

describe("มอบต่อจากเช็คลิสต์", () => {
  it("คนเดียว เรื่องเดียว วันเดียว = การ์ดเดียว", () => {
    const one = give([parent()], "a", ["a1"]);
    const two = give(one.tasks, "b", ["a1"]);
    expect(cards(two.tasks)).toHaveLength(1);
    expect(two.appended?.checklist.map((c) => c.sourceItemId)).toEqual(["a", "b"]);
    expect(cards(two.tasks)[0]).toMatchObject({ title: "คอร์สออนไลน์", assignedById: "me", assigneeIds: ["a1"], parentId: "P", taskMode: "individual" });
  });

  it("คนต่างกันหรือวันต่างกัน = คนละการ์ด · หลายคน = ช่วยกันทำ", () => {
    let t = give([parent()], "a", ["a1"]).tasks;
    t = give(t, "b", ["a1"], day(2)).tasks;
    t = give(t, "c", ["a1", "a2"]).tasks;
    expect(cards(t)).toHaveLength(3);
    const group = cards(t).find((c) => c.assigneeIds.length === 2)!;
    expect(group).toMatchObject({ taskMode: "group", completionRule: "shared" });
    expect(group.checklist[0]!.ownerId).toBeUndefined();
  });

  it("วันส่งไม่เกินกำหนดงานหลัก และไม่ย้อนก่อนวันนี้", () => {
    expect(cards(give([parent()], "a", ["a1"], day(30)).tasks)[0]!.dueDate.slice(0, 10)).toBe(day(4));
    expect(cards(give([parent()], "a", ["a1"], day(-3)).tasks)[0]!.dueDate.slice(0, 10)).toBe(day(0));
    expect(delegationDueRange(parent({ dueDate: iso(-2) }), "me", day(0))).toEqual({ min: day(0), max: day(0) });
    const t = give([parent()], "a", ["a1"]).tasks;
    expect(exceedsParentDue(t, cards(t)[0]!, day(5))).toBe(true);
    expect(exceedsParentDue(t, cards(t)[0]!, day(4))).toBe(false);
  });

  it("เปลี่ยนคน: การ์ดเดิมว่างถูกลบ · ดึงกลับได้", () => {
    const first = give([parent()], "a", ["a1"]);
    const moved = give(first.tasks, "a", ["a2"]);
    expect(moved.removed).toMatchObject({ deleted: true });
    expect(cards(moved.tasks).map((c) => c.assigneeIds)).toEqual([["a2"]]);
    expect(cards(takeBackItem(moved.tasks, "P", "a", iso(0)).tasks)).toHaveLength(0);
  });

  it("การ์ดเลยกำหนดที่ยังไม่ถูกหัก ย้ายไม่ได้ (กันหนีคะแนน) · หักแล้วย้ายได้", () => {
    const late = { ...cards(give([parent()], "a", ["a1"]).tasks)[0]!, dueDate: iso(-1) };
    expect(lockedForMove(late, day(0))).toBe(true);
    expect(lockedForMove({ ...late, penalty: { points: 3, byUserId: "system", appliedAt: iso(0) } }, day(0))).toBe(false);
  });

  it("ใครมอบต่อได้: เจ้าของข้อที่ยังไม่เสร็จเท่านั้น และการ์ดมอบต่อมอบต่ออีกไม่ได้", () => {
    const p = parent();
    expect(canDelegateItem(p, p.checklist[0]!, "me", false)).toBe(true);
    expect(canDelegateItem(p, p.checklist[0]!, "boss", false)).toBe(false);
    expect(canDelegateItem(p, item("x", "me", true), "me", false)).toBe(false);
    expect(canDelegateItem(p, p.checklist[0]!, "me", true)).toBe(false);
    const card = cards(give([p], "a", ["a1"]).tasks)[0]!;
    expect(canDelegateItem(card, card.checklist[0]!, "a1", false)).toBe(false);
  });

  it("คนรับติ๊กยังไม่นับ → คนมอบตรวจผ่านแล้วข้อในงานหลักจึงติ๊ก · ยกเลิกติ๊กก็ตาม", () => {
    const before = give([parent()], "a", ["a1"]).tasks;
    const ticked = syncDelegations(before, tick(before, cards(before)[0]!.id), settle);
    expect(ticked.find((t) => t.id === "P")!.checklist[0]!.done).toBe(false);
    // ทำแล้วแต่ยังไม่ตรวจ ย้ายงานออกไม่ได้
    expect(assignItem(ticked, { parentId: "P", itemId: "a", from: "me", to: ["a2"], due: day(1), today: day(0), nowIso: iso(0), ids: { taskId: "Z", checklistId: "z" }, departmentIds: [] })).toHaveProperty("error");
    const after = syncDelegations(ticked, pass(ticked, cards(ticked)[0]!.id), settle);
    expect(after.find((t) => t.id === "P")!.checklist[0]).toMatchObject({ done: true, doneBy: "a1" });
    const undone = syncDelegations(after, tick(after, cards(after)[0]!.id, false), settle);
    expect(undone.find((t) => t.id === "P")!.checklist[0]!.done).toBe(false);
  });

  it("งานหลักถูกล้างติ๊ก (ตีกลับ) → คืนค่าจากการ์ด โดยไม่ปิดงานหลักซ้ำเอง", () => {
    let t = give([parent({ checklist: [item("a")] })], "a", ["a1"]).tasks;
    t = syncDelegations(t, pass(tick(t, cards(t)[0]!.id), cards(t)[0]!.id), settle);
    const rejected = t.map((x) => (x.id === "P" ? { ...x, status: "in_progress" as const, checklist: x.checklist.map((c) => ({ ...c, done: false })) } : x));
    const p = syncDelegations(t, rejected, settle).find((x) => x.id === "P")!;
    expect(p.checklist[0]!.done).toBe(true);
    expect(p.status).toBe("in_progress");
  });

  it("หลายคนมอบในงานเดียว: งานหลักส่งในนามคนมอบของการ์ดที่เพิ่งติ๊ก", () => {
    const p = parent({ taskMode: "group", assigneeIds: ["me", "you"], checklist: [item("a"), item("b", "you")] });
    let t = give([p], "a", ["a1"]).tasks;
    t = give(t, "b", ["a2"], day(1), "you").tasks;
    const youCard = cards(t).find((c) => c.delegation!.fromUserId === "you")!;
    let by = "";
    syncDelegations(t, pass(tick(t, youCard.id, true, "a2"), youCard.id), (pp, checklist, from) => { by = from; return { ...pp, checklist }; });
    expect(by).toBe("you");
  });

  it("ลบข้อในงานหลัก → การ์ดที่ว่างหายไป · ไม่มีการ์ดมอบต่อ = ไม่แตะอะไร", () => {
    const t = give([parent()], "a", ["a1"]).tasks;
    const removed = t.map((x) => (x.id === "P" ? { ...x, checklist: x.checklist.slice(1) } : x));
    expect(cards(syncDelegations(t, removed, settle))).toHaveLength(0);
    const plain = [parent()];
    const next = [{ ...plain[0]!, title: "x" }];
    expect(syncDelegations(plain, next, settle)).toBe(next);
  });

  it("คะแนน: การ์ดเลยกำหนดหักคนรับ (หลายคนหักทุกคน) งานหลักที่ยังไม่เลยไม่โดน", () => {
    let t = give([parent()], "a", ["a1"]).tasks;
    t = give(t, "b", ["a2", "a3"]).tasks;
    const late = t.map((x) => (x.delegation ? { ...x, dueDate: iso(-1), originalDueDate: iso(-1) } : x));
    const r = sweepAutoPenalties(late);
    const [single, group] = [r.tasks.find((x) => x.assigneeIds[0] === "a1")!, r.tasks.find((x) => x.assigneeIds.length === 2)!];
    expect(single.penalty?.points).toBe(3);
    expect(Object.keys(group.penalties ?? {}).sort()).toEqual(["a2", "a3"]);
    expect(r.tasks.find((x) => x.id === "P")!.penalty).toBeFalsy();
  });

  it("ฟิลด์ใหม่ผ่านสคีมาบันทึก ไม่ถูกตัดทิ้ง", () => {
    const t = give([parent()], "a", ["a1"]).tasks;
    const card = { ...cards(t)[0]!, checklist: cards(t)[0]!.checklist.map((c) => ({ ...c, doneBy: "a1" })) };
    const saved = taskSchema.parse(card);
    expect(saved.delegation).toEqual({ fromUserId: "me" });
    expect(saved.checklist[0]).toMatchObject({ sourceItemId: "a", doneBy: "a1" });
  });
});
