import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => {
  const state = { rows: [] as { id: string; code: string; data: unknown }[] };
  const tx = {
    $executeRaw: vi.fn(async () => 0),
    reportTaskCollection: { findUnique: vi.fn(async () => ({ version: 3 })), upsert: vi.fn(async () => ({})) },
    reportTask: { findMany: vi.fn(async () => structuredClone(state.rows)), update: vi.fn(async () => ({})), create: vi.fn(), deleteMany: vi.fn() },
  };
  return {
    state,
    $transaction: vi.fn(async (run: (t: typeof tx) => unknown) => run(tx)),
    auditLog: { create: vi.fn(async (_args: { data: Record<string, unknown> }) => ({})) },
  };
});
vi.mock("server-only", () => ({}));
vi.mock("@smartboss/database", () => ({ prisma: db }));
vi.mock("./org-store", () => ({ readStore: vi.fn(), removeNotificationsFor: vi.fn() }));
vi.mock("./employee-directory", () => ({ listDirectory: vi.fn(async () => []) }));
vi.mock("@/modules/chat/data/task-cards", () => ({ removeTaskCards: vi.fn() }));
vi.mock("@/lib/realtime/server", () => ({ publishToOrg: vi.fn() }));
vi.mock("@/lib/performance", () => ({ recordPerformanceEvents: vi.fn() }));
vi.mock("@/lib/document-code", () => ({ nextTaskCode: vi.fn() }));
vi.mock("@/lib/score-request-store", () => ({ closePendingScoreRequests: vi.fn() }));

import type { Task } from "../../types";
import { writeTasks } from "./task-repo";

const task = () =>
  ({
    id: "task-1",
    title: "งาน",
    assignedById: "boss",
    assigneeIds: ["u1"],
    attachments: [],
    reactions: [],
    comments: [{ id: "c1", authorId: "u1", message: "ลับ" }],
    checklist: [{ id: "k1", text: "ข้อหนึ่ง", done: false }],
  }) as unknown as Task;
const save = (next: Task, version = 3) => writeTasks("o", [next], version, "boss", true);
const logs = () => db.auditLog.create.mock.calls.map((c) => c[0].data);

beforeEach(() => {
  db.state.rows = [{ id: "task-1", code: "T-1", data: task() }];
  db.auditLog.create.mockClear();
});

describe("writeTasks จดของในงานที่ถูกลบ (TOR แถว 144)", () => {
  it("ลบคอมเมนต์กับเช็กลิสต์ = หนึ่งแถว พร้อมคนลบ ไม่เก็บข้อความ", async () => {
    await save({ ...task(), comments: [], checklist: [] });
    expect(logs()).toHaveLength(1);
    expect(logs()[0]).toMatchObject({ action: "DATA_DELETED", userId: "boss", targetId: "tasks", detail: { total: 2 } });
    expect(JSON.stringify(logs()[0])).not.toContain("ลับ");
  });

  it("แก้/ติ๊ก ไม่จด · เวอร์ชันชน ไม่จด", async () => {
    await save({ ...task(), title: "แก้", checklist: [{ id: "k1", text: "ข้อหนึ่ง", done: true }] as Task["checklist"] });
    await save({ ...task(), comments: [] }, 2);
    expect(logs()).toEqual([]);
  });
});
