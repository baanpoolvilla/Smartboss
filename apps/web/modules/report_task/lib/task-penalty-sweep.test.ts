import { describe, expect, it } from "vitest";
import { sweepAutoPenalties, LATE_PENALTY_POINTS, SYSTEM_USER_ID } from "@/modules/report_task/lib/task-penalty-sweep";
import type { Task } from "@/modules/report_task/types";

function makeTask(overrides: Partial<Task> = {}): Task {
  const now = new Date().toISOString();
  return {
    id: "t1",
    title: "Test task",
    description: "",
    status: "todo",
    priority: "medium",
    taskMode: "individual",
    assigneeIds: ["usr-02"],
    assignedById: "usr-01",
    departmentIds: ["dep-eng"],
    startDate: now,
    dueDate: now,
    originalDueDate: now,
    attachments: [],
    comments: [],
    revisions: [],
    reactions: [],
    checklist: [],
    showChecklistOnCard: false,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function daysFromNow(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString();
}

describe("sweepAutoPenalties", () => {
  it("never docks a personal task (the creator is its only assignee)", () => {
    const result = sweepAutoPenalties([makeTask({ assigneeIds: ["usr-01"], originalDueDate: daysFromNow(-3) })]);
    expect(result.changed).toBe(false);
    expect(result.tasks[0]!.penalty).toBeFalsy();
    expect(result.notifications).toHaveLength(0);
  });

  // ผู้ใช้ 23/11/2569: งานโปรเจกต์ที่มอบให้ตัวเองคนเดียวไม่หัก · มีคนอื่นพ่วงหักตามเดิม
  it("never docks a project task the creator assigned only to themself", () => {
    const project = { projectId: "p1", sectionId: "s1" } as Task["project"];
    const result = sweepAutoPenalties([makeTask({ project, assigneeIds: ["usr-01"], originalDueDate: daysFromNow(-3) })]);
    expect(result.changed).toBe(false);
    expect(result.tasks[0]!.penalty).toBeFalsy();
  });

  it("still docks a project task assigned to someone else, or to the creator plus others", () => {
    const project = { projectId: "p1", sectionId: "s1" } as Task["project"];
    const other = sweepAutoPenalties([makeTask({ project, assigneeIds: ["usr-02"], originalDueDate: daysFromNow(-1) })]);
    expect(other.tasks[0]!.penalty?.points).toBe(LATE_PENALTY_POINTS);
    const withMe = sweepAutoPenalties([makeTask({ project, taskMode: "individual", assigneeIds: ["usr-01", "usr-02"], originalDueDate: daysFromNow(-1) })]);
    expect(withMe.changed).toBe(true);
  });

  describe("โปรเจกต์ที่เว้นคะแนน", () => {
    const project = { projectId: "p1", sectionId: "s1" } as Task["project"];
    const exempt = new Set(["p1"]);
    const dock = { points: 3, byUserId: SYSTEM_USER_ID, appliedAt: new Date().toISOString(), reason: "x" };

    it("ไม่หักงานเลยกำหนดในโปรเจกต์ที่เว้น", () => {
      const result = sweepAutoPenalties([makeTask({ project, originalDueDate: daysFromNow(-3) })], 3, exempt);
      expect(result.changed).toBe(false);
      expect(result.tasks[0]!.penalty).toBeFalsy();
      expect(result.notifications).toHaveLength(0);
    });

    it("โปรเจกต์อื่นยังหักเหมือนเดิม", () => {
      const other = { projectId: "p2", sectionId: "s1" } as Task["project"];
      const result = sweepAutoPenalties([makeTask({ project: other, originalDueDate: daysFromNow(-3) })], 3, exempt);
      expect(result.tasks[0]!.penalty?.points).toBe(3);
      expect(result.exemptRefIds).toEqual([]);
    });

    it("คืนคะแนนที่หักไปแล้ว ทั้งงานเดี่ยวและงานกลุ่ม แล้วรอบถัดไปไม่เปลี่ยนซ้ำ", () => {
      const single = makeTask({ id: "a", project, missedDeadlineOnce: true, penalty: dock, originalDueDate: daysFromNow(-3) });
      const group = makeTask({ id: "b", project, taskMode: "group", assigneeIds: ["usr-02", "usr-03"], missedDeadlineOnce: true, penalties: { "usr-03": dock }, originalDueDate: daysFromNow(-3) });
      const first = sweepAutoPenalties([single, group], 3, exempt);
      expect(first.changed).toBe(true);
      expect(first.exemptRefIds).toEqual(["a", "b:usr-03"]);
      expect(first.tasks[0]!.penalty?.waived?.byUserId).toBe(SYSTEM_USER_ID);
      expect(first.tasks[1]!.penalties?.["usr-03"]?.waived).toBeTruthy();
      expect(first.tasks[1]!.penalties?.["usr-02"]).toBeUndefined();
      const second = sweepAutoPenalties(first.tasks, 3, exempt);
      expect(second.changed).toBe(false);
      expect(second.exemptRefIds).toEqual([]);
    });
  });

  it("still docks a normal task the creator shares with someone else", () => {
    const result = sweepAutoPenalties([makeTask({ assigneeIds: ["usr-01", "usr-02"], originalDueDate: daysFromNow(-1) })]);
    expect(result.changed).toBe(true);
  });

  it("is a no-op for a task that isn't overdue", () => {
    const result = sweepAutoPenalties([makeTask({ originalDueDate: daysFromNow(5) })]);
    expect(result.changed).toBe(false);
    expect(result.tasks[0]!.missedDeadlineOnce).toBeFalsy();
  });

  it("docks an overdue task automatically and logs/notifies once", () => {
    const result = sweepAutoPenalties([
      makeTask({ originalDueDate: daysFromNow(-1) }),
    ]);
    expect(result.changed).toBe(true);
    expect(result.tasks[0]!.missedDeadlineOnce).toBe(true);
    expect(result.tasks[0]!.penalty?.points).toBe(LATE_PENALTY_POINTS);
    expect(result.tasks[0]!.penalty?.byUserId).toBe(SYSTEM_USER_ID);
    expect(result.logs).toHaveLength(1);
    expect(result.notifications).toHaveLength(1);
  });

  it("is idempotent — a second sweep over already-flagged tasks changes nothing", () => {
    const first = sweepAutoPenalties([makeTask({ originalDueDate: daysFromNow(-1) })]);
    const second = sweepAutoPenalties(first.tasks);
    expect(second.changed).toBe(false);
    expect(second.logs).toHaveLength(0);
  });

  it("flags a done task that finished after its original due date", () => {
    const result = sweepAutoPenalties([
      makeTask({
        status: "done",
        originalDueDate: daysFromNow(-5),
        completedAt: daysFromNow(-1),
      }),
    ]);
    expect(result.changed).toBe(true);
    expect(result.tasks[0]!.missedDeadlineOnce).toBe(true);
  });

  it("does not flag a done task that finished on time", () => {
    const result = sweepAutoPenalties([
      makeTask({
        status: "done",
        originalDueDate: daysFromNow(5),
        completedAt: daysFromNow(-1),
      }),
    ]);
    expect(result.changed).toBe(false);
  });

  it("never re-docks a task that already has a penalty", () => {
    const result = sweepAutoPenalties([
      makeTask({
        originalDueDate: daysFromNow(-1),
        missedDeadlineOnce: true,
        penalty: { points: 3, byUserId: "usr-01", appliedAt: new Date().toISOString() },
      }),
    ]);
    expect(result.changed).toBe(false);
    expect(result.logs).toHaveLength(0);
  });

  describe("due-date extensions", () => {
    const ext = (revisedAtDays: number, from: number, to: number) => ({
      revisionNumber: 1,
      previousDate: daysFromNow(from),
      newDate: daysFromNow(to),
      reason: ".",
      revisedBy: "usr-01",
      revisedAt: daysFromNow(revisedAtDays),
    });

    it("does not dock a task extended before its original deadline passed", () => {
      const result = sweepAutoPenalties([
        makeTask({ originalDueDate: daysFromNow(-3), dueDate: daysFromNow(4), revisions: [ext(-3, -3, 4)] }),
      ]);
      expect(result.changed).toBe(false);
      expect(result.tasks[0]!.penalty).toBeFalsy();
    });

    it("still docks a task extended only after it was already late", () => {
      const result = sweepAutoPenalties([
        makeTask({ originalDueDate: daysFromNow(-3), dueDate: daysFromNow(4), revisions: [ext(-1, -3, 4)] }),
      ]);
      expect(result.tasks[0]!.penalty?.byUserId).toBe(SYSTEM_USER_ID);
    });

    it("takes back an automatic dock that an in-time extension made wrong", () => {
      const result = sweepAutoPenalties([
        makeTask({
          originalDueDate: daysFromNow(-3),
          dueDate: daysFromNow(4),
          revisions: [ext(-3, -3, 4)],
          missedDeadlineOnce: true,
          penalty: { points: 3, byUserId: SYSTEM_USER_ID, appliedAt: daysFromNow(-2) },
        }),
      ]);
      expect(result.changed).toBe(true);
      expect(result.tasks[0]!.penalty).toBeNull();
      expect(result.tasks[0]!.missedDeadlineOnce).toBe(false);
      expect(result.revokedRefIds).toEqual(["t1"]);
    });

    it("ignores a revision that set the date into the past (typo) and returns the dock", () => {
      // จริง: 30/09 → 04/09 (ตั้งใจ 04/10) แล้วแก้เป็น 04/10 — ไม่เคยเลยกำหนดจริง
      const result = sweepAutoPenalties([
        makeTask({
          originalDueDate: daysFromNow(-1),
          dueDate: daysFromNow(3),
          revisions: [ext(-2, -1, -27), { ...ext(-1, -27, 3), revisionNumber: 2 }],
          missedDeadlineOnce: true,
          penalty: { points: 3, byUserId: SYSTEM_USER_ID, appliedAt: daysFromNow(-1) },
        }),
      ]);
      expect(result.tasks[0]!.penalty).toBeNull();
      expect(result.revokedRefIds).toEqual(["t1"]);
    });

    // เจอจริง T-2569-0027: 25/09→02/10 (ทัน) · ส่งกลับ 05/10 เป็น 23/10 (originalDueDate รีเซ็ตเป็น 23/10)
    // · 09/10 เลื่อนเป็น 15/11 ก่อนถึง 23/10 ⇒ เดิมยังตัดสินด้วย 23/10 แล้วหัก −3
    it("follows an in-time extension made after a send-back reset", () => {
      const t = makeTask({
        status: "in_progress",
        dueDate: daysFromNow(20),
        originalDueDate: daysFromNow(-3),
        revisions: [
          { ...ext(-31, -31, -24), revisionNumber: 1 },
          { ...ext(-21, -24, -3), revisionNumber: 2 },
          { ...ext(-17, -3, 20), revisionNumber: 3 },
        ],
        penalty: { points: 3, byUserId: SYSTEM_USER_ID, appliedAt: daysFromNow(-2), reason: "." },
        missedDeadlineOnce: true,
      });
      const result = sweepAutoPenalties([t]);
      expect(result.tasks[0]!.penalty).toBeNull();
      expect(result.tasks[0]!.missedDeadlineOnce).toBe(false);
      expect(result.revokedRefIds).toEqual(["t1"]);
    });

    it("leaves a manual dock alone", () => {
      const result = sweepAutoPenalties([
        makeTask({
          originalDueDate: daysFromNow(-3),
          revisions: [ext(-3, -3, 4)],
          missedDeadlineOnce: true,
          penalty: { points: 3, byUserId: "usr-01", appliedAt: daysFromNow(-2) },
        }),
      ]);
      expect(result.changed).toBe(false);
    });
  });

  describe("done tasks", () => {
    it("is on time when finished on the due day itself", () => {
      const due = new Date();
      due.setUTCHours(0, 0, 0, 0);
      const result = sweepAutoPenalties([
        makeTask({ status: "done", originalDueDate: due.toISOString(), completedAt: new Date().toISOString() }),
      ]);
      expect(result.tasks[0]!.missedDeadlineOnce).toBeFalsy();
    });

    it("honours per-assignee extensions on a finished group task and clears a wrong flag", () => {
      const result = sweepAutoPenalties([
        makeTask({
          taskMode: "group",
          status: "done",
          assigneeIds: ["usr-02", "usr-03"],
          originalDueDate: daysFromNow(-3),
          assigneeDueDates: { "usr-02": daysFromNow(4), "usr-03": daysFromNow(4) },
          completedAt: daysFromNow(-1),
          missedDeadlineOnce: true,
        }),
      ]);
      expect(result.changed).toBe(true);
      expect(result.tasks[0]!.missedDeadlineOnce).toBe(false);
    });

    it("keeps the flag when a finished task was really late", () => {
      const result = sweepAutoPenalties([
        makeTask({ status: "done", originalDueDate: daysFromNow(-5), completedAt: daysFromNow(-1), missedDeadlineOnce: true }),
      ]);
      expect(result.changed).toBe(false);
      expect(result.tasks[0]!.missedDeadlineOnce).toBe(true);
    });
  });

  describe("group tasks", () => {
    it("only docks the assignee whose own effective due date passed", () => {
      const result = sweepAutoPenalties([
        makeTask({
          taskMode: "group",
          assigneeIds: ["usr-02", "usr-03"],
          originalDueDate: daysFromNow(5),
          assigneeDueDates: { "usr-02": daysFromNow(-1) },
        }),
      ]);
      const t = result.tasks[0]!;
      expect(t.penalties?.["usr-02"]?.points).toBe(LATE_PENALTY_POINTS);
      expect(t.penalties?.["usr-03"]).toBeUndefined();
      expect(result.logs).toHaveLength(1);
      expect(result.notifications).toHaveLength(1);
    });

    it("never docks an assignee who already completed their part", () => {
      const result = sweepAutoPenalties([
        makeTask({
          taskMode: "group",
          assigneeIds: ["usr-02", "usr-03"],
          originalDueDate: daysFromNow(-1),
          completedAssigneeIds: ["usr-02"],
        }),
      ]);
      const t = result.tasks[0]!;
      expect(t.penalties?.["usr-02"]).toBeUndefined();
      expect(t.penalties?.["usr-03"]?.points).toBe(LATE_PENALTY_POINTS);
    });

    it("is idempotent per assignee", () => {
      const first = sweepAutoPenalties([
        makeTask({ taskMode: "group", assigneeIds: ["usr-02", "usr-03"], originalDueDate: daysFromNow(-1) }),
      ]);
      const second = sweepAutoPenalties(first.tasks);
      expect(second.changed).toBe(false);
      expect(second.logs).toHaveLength(0);
    });
  });
});
