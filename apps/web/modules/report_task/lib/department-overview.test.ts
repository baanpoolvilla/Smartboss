import { describe, expect, it, vi } from "vitest";

vi.mock("@/modules/report_task/lib/kpi-buckets", () => ({ taskBucketOf: (t: { late?: boolean }) => (t.late ? "overdue" : "pending") }));
vi.mock("@/modules/report_task/lib/personal-task", () => ({
  isPersonalTask: (t: { mine?: boolean }) => !!t.mine,
  isAwaitingReview: (t: { status: string; reviewedBy?: string }) => t.status === "done" && !t.reviewedBy,
}));

const { departmentOverview, NO_DEPARTMENT } = await import("./department-overview");

const task = (extra: object) => ({ status: "todo", departmentIds: ["a"], ...extra }) as never;

describe("departmentOverview", () => {
  it("นับคน ค้าง เลยกำหนด รอตรวจ เสร็จ แยกแผนก งานหลายแผนกนับทุกแผนก", () => {
    const rows = departmentOverview(
      ["a", "b", NO_DEPARTMENT],
      [{ departmentId: "a" }, { departmentId: "a" }, { departmentId: "" }, { departmentId: "other" }],
      [task({}), task({ late: true, departmentIds: ["a", "b"] }), task({ status: "done" }), task({ status: "done", reviewedBy: "x", departmentIds: ["b"] }), task({ mine: true }), task({ departmentIds: [] })],
    );
    expect(rows).toEqual([
      { id: "a", people: 2, open: 2, overdue: 1, review: 1, done: 1 },
      { id: "b", people: 0, open: 1, overdue: 1, review: 0, done: 1 },
      { id: NO_DEPARTMENT, people: 1, open: 1, overdue: 0, review: 0, done: 0 },
    ]);
  });
});
