import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => {
  const row = { data: null as unknown, version: 0 };
  return {
    row,
    reportTaskStore: {
      findUnique: vi.fn(async () => (row.version ? { data: structuredClone(row.data), version: row.version, updatedAt: new Date(row.version) } : null)),
      updateMany: vi.fn(async ({ where, data }: { where: { version: number }; data: { data: unknown } }) => {
        if (where.version !== row.version) return { count: 0 };
        row.data = data.data;
        row.version += 1;
        return { count: 1 };
      }),
      upsert: vi.fn(async ({ create }: { create: { data: unknown } }) => {
        row.data = create.data;
        row.version += 1;
        return { version: row.version };
      }),
    },
    auditLog: { create: vi.fn(async (_args: { data: Record<string, unknown> }) => ({})) },
  };
});
vi.mock("server-only", () => ({}));
vi.mock("@smartboss/database", () => ({ prisma: db }));
vi.mock("@/lib/notify-push", () => ({ announceNotification: vi.fn() }));
vi.mock("@/lib/notification-prefs", () => ({ loadNotificationPrefs: vi.fn() }));
vi.mock("@/lib/realtime/server", () => ({ publishToOrg: vi.fn(), publishToUsers: vi.fn() }));
vi.mock("@/modules/chat/data/task-cards", () => ({ postMeetingCard: vi.fn(), postTaskCard: vi.fn() }));
vi.mock("@/modules/chat/data/approval-cards", () => ({ postTaskDueRequestCard: vi.fn(), postTaskReviewCard: vi.fn() }));

import { writeStore } from "./org-store";

const todos = [{ id: "a", title: "ก", userId: "u1" }, { id: "b", title: "ข", userId: "u1" }];
let org = 0;
const logs = () => db.auditLog.create.mock.calls.map((c) => c[0].data);

beforeEach(() => {
  db.row.data = structuredClone(todos);
  db.row.version = 1;
  db.auditLog.create.mockReset();
  db.auditLog.create.mockResolvedValue({});
  org += 1;
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("writeStore จดสิ่งที่ถูกลบ (TOR แถว 144)", () => {
  it("ลบหนึ่งรายการ = หนึ่งแถว พร้อมคนทำ", async () => {
    expect(await writeStore(`o${org}`, "todos", [todos[0]], 1, "boss")).toEqual({ ok: true, version: 2 });
    expect(logs()).toHaveLength(1);
    expect(logs()[0]).toMatchObject({
      action: "DATA_DELETED",
      userId: "boss",
      targetId: "store:todos",
      detail: { total: 1, items: [{ in: "todos", id: "b", name: "ข", authorId: "u1" }] },
    });
  });

  it("แก้/เพิ่ม ไม่จด · เวอร์ชันชน ไม่จด · คีย์ที่ระบบหมุนเอง ไม่จด", async () => {
    await writeStore(`o${org}`, "todos", [...todos, { id: "c" }], 1, "boss");
    await writeStore(`o${org}`, "todos", [], 1, "boss");
    await writeStore(`o${org}`, "activity-log", [], null, "boss");
    expect(logs()).toEqual([]);
  });

  it("ระบบทำเอง: ผูกบริษัทด้วย actorOrgId", async () => {
    await writeStore(`o${org}`, "todos", [todos[1]], null);
    expect(logs()[0]).toMatchObject({ actorOrgId: `o${org}`, actorName: "ระบบ" });
    expect(logs()[0]!.userId).toBeUndefined();
  });

  it("สิทธิ์เข้าหน้าตั้งค่า: เก็บก่อน-หลัง", async () => {
    db.row.data = { u1: ["a"], u2: ["b"] };
    await writeStore(`o${org}`, "settings-access", { u1: ["a"], u2: [] }, 1, "boss");
    expect(logs()[0]).toMatchObject({ action: "SETTINGS_ACCESS_CHANGED", detail: { items: [{ id: "u2", before: ["b"], after: [] }] } });
  });

  it("จดไม่ได้: งานยังบันทึกสำเร็จ และมีร่องรอยใน log", async () => {
    db.auditLog.create.mockRejectedValue(new Error("db down"));
    expect(await writeStore(`o${org}`, "todos", [], 1, "boss")).toEqual({ ok: true, version: 2 });
    expect(console.error).toHaveBeenCalled();
  });
});
