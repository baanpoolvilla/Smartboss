/** อ่าน store ให้คิวรีน้อยลง: อ่านพร้อมกันใช้คิวรีเดียว · แต่ละคนได้สำเนาของตัวเอง · หลายคีย์ในคิวรีเดียว (TOR ความเร็ว) */
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  rows: new Map<string, { data: unknown; version: number; updatedAt: Date }>(),
  dataReads: 0,
  headReads: 0,
  batchReads: 0,
}));

vi.mock("server-only", () => ({}));
vi.mock("@smartboss/database", () => ({
  prisma: {
    reportTaskStore: {
      findUnique: async ({ where, select }: any) => {
        const row = h.rows.get(where.orgId_key.key);
        if (select.data) h.dataReads++;
        else h.headReads++;
        await new Promise((r) => setTimeout(r, 5));
        return row ? structuredClone(row) : null;
      },
      findMany: async ({ where }: any) => {
        h.batchReads++;
        expect(where.orgId).toBe("o1");
        return where.key.in.filter((k: string) => h.rows.has(k)).map((key: string) => ({ key, ...structuredClone(h.rows.get(key)!) }));
      },
    },
  },
}));
vi.mock("@/lib/notify-push", () => ({ announceNotification: vi.fn() }));
vi.mock("@/lib/realtime/server", () => ({ publishToOrg: vi.fn(), publishToUsers: vi.fn() }));
vi.mock("@/lib/notification-prefs", () => ({ loadNotificationPrefs: vi.fn() }));
vi.mock("@/modules/chat/data/task-cards", () => ({ postMeetingCard: vi.fn(), postTaskCard: vi.fn() }));
vi.mock("@/modules/chat/data/approval-cards", () => ({ postTaskDueRequestCard: vi.fn(), postTaskReviewCard: vi.fn() }));
vi.mock("./deletion-audit", () => ({ logDeletions: vi.fn() }));

const { readStore, readStoresVersioned } = await import("./org-store");

beforeEach(() => {
  h.rows.clear();
  h.dataReads = h.headReads = h.batchReads = 0;
});

describe("readStore ก้อนใหญ่", () => {
  it("10 คำขอพร้อมกันตอนยังไม่จำ = ดึงก้อน 1 ครั้ง และแก้ของตัวเองไม่กระทบคนอื่น", async () => {
    h.rows.set("reminder-sent-log", { data: ["a"], version: 1, updatedAt: new Date(1) });
    const all = await Promise.all(Array.from({ length: 10 }, () => readStore<string[]>("o-flight", "reminder-sent-log")));
    expect(h.dataReads).toBe(1);
    all[0]!.data!.push("mutated");
    expect(all[1]!.data).toEqual(["a"]);
    expect((await readStore<string[]>("o-flight", "reminder-sent-log")).data).toEqual(["a"]);
    expect(h.dataReads).toBe(1);
  });
  it("รุ่นขยับ = ดึงใหม่", async () => {
    h.rows.set("notifications", { data: [1], version: 1, updatedAt: new Date(1) });
    expect((await readStore("o-next", "notifications")).data).toEqual([1]);
    h.rows.set("notifications", { data: [2], version: 2, updatedAt: new Date(2) });
    expect(await readStore("o-next", "notifications")).toEqual({ data: [2], version: 2 });
  });
});

describe("readStoresVersioned", () => {
  it("หลายคีย์คิวรีเดียว · คีย์ที่ไม่มีแถว = null รุ่น 0 (ไม่หายไปจากผล)", async () => {
    h.rows.set("meetings", { data: [{ id: "m" }], version: 4, updatedAt: new Date(1) });
    const out = await readStoresVersioned("o1", ["meetings", "todos"]);
    expect(h.batchReads).toBe(1);
    expect(out.get("meetings")).toEqual({ data: [{ id: "m" }], version: 4 });
    expect(out.get("todos")).toEqual({ data: null, version: 0 });
  });
});
