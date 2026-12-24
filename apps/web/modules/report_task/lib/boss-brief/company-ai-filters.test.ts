// TOR แถว 58: ผู้ช่วยกรองงานตามหมวด/โปรเจกต์ และใบแจ้งซ่อมตามหมวดบ้าน/อุปกรณ์ — ฐานข้อมูลเป็นของปลอม
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ tasks: [] as any[], orders: [] as any[], where: null as any }));
vi.mock("@smartboss/database", () => ({
  prisma: {
    user: { findMany: async () => [{ id: "u1", name: "สมชาย", department: null }] },
    property: { findMany: async () => [{ id: "p1", name: "บ้านทะเล" }] },
    reportTask: { findMany: async ({ where }: any) => h.tasks.filter((t) => t.orgId === where.orgId) },
    workOrder: { findMany: async ({ where }: any) => ((h.where = where), h.orders) },
  },
}));
vi.mock("@/modules/report_task/lib/db/store-cached-read", () => ({
  readStoreCached: async (_o: string, key: string) => ({ data: key === "project-topics" ? [{ id: "t1", name: "การตลาด" }] : key === "projects" ? [{ id: "pr1", name: "รีโนเวทบ้านทะเล" }] : null }),
}));
vi.mock("@/modules/hr/lib/api", () => ({ wfTry: async () => null }));
vi.mock("@/modules/salary/lib/db", () => ({ withSalaryTenant: async () => null }));
vi.mock("@/modules/requests/lib/db", () => ({ withRequestsTenant: async () => null }));
vi.mock("./server", () => ({ listBriefs: async () => [], readImageTextStore: async () => ({}) }));
vi.mock("./ai-billing", () => ({ aiClientFor: async () => ({}) }));
vi.mock("./company-file-search", () => ({ canSearchCompanyFiles: async () => false, searchCompanyFiles: async () => "" }));

import { runCompanyToolForTest } from "./company-ai";

const task = (title: string, data: object, orgId = "o1") => ({ orgId, id: title, code: title, title, status: "todo", priority: "low", assignedById: "u1", assigneeIds: ["u1"], dueDate: "2026-12-24", completedAt: null, data });
const titles = async (args: object) => (JSON.parse(await runCompanyToolForTest("o1", "tasks", args as any)).rows as any[]).map((r) => r.title);

beforeEach(() => {
  h.tasks = [task("ทำโพสต์", { projectTopicId: "t1" }), task("ทาสี", { project: { projectId: "pr1" } }), task("อื่นๆ", {}), task("ของบริษัทอื่น", { projectTopicId: "t1" }, "o2")];
  h.orders = [{ id: "w1", code: "WO-1", title: "แอร์เสีย", status: "open", priority: "low", propertyId: "p1", assignedTo: null, dueDate: null, completedAt: null, createdAt: new Date(), autoCreated: false, completionNotes: null, property: { category: { displayName: "พูลวิลล่า" } }, asset: { category: "แอร์" } }];
});

describe("ตัวกรองแท็ก/หมวด", () => {
  it("งาน: กรองตามหมวดงานหรือชื่อโปรเจกต์", async () => {
    expect(await titles({ tag: "การตลาด" })).toEqual(["ทำโพสต์"]);
    expect(await titles({ tag: "รีโนเวท" })).toEqual(["ทาสี"]);
    expect(await titles({ tag: "ไม่มีจริง" })).toEqual([]);
    expect(await titles({})).toHaveLength(3);
  });

  it("ใบแจ้งซ่อม: กรองหมวดในฐานข้อมูล orgId ยังอยู่ชั้นบนสุด", async () => {
    const out = JSON.parse(await runCompanyToolForTest("o1", "work_orders", { category: "แอร์" }));
    expect(h.where.orgId).toBe("o1");
    expect(h.where.OR).toHaveLength(2);
    expect(out.rows[0].category).toBe("พูลวิลล่า, แอร์");
    await runCompanyToolForTest("o1", "work_orders", {});
    expect(h.where.OR).toBeUndefined();
    expect(h.where.tags).toBeUndefined();
  });

  it("ใบแจ้งซ่อม: กรองตามแท็กบางส่วน ไม่สนตัวพิมพ์ · ไม่มีแท็กตรง = ไม่ได้ใบไหน", async () => {
    h.orders[0].tags = ["Pump เสีย", "ด่วนลูกค้า"];
    const out = JSON.parse(await runCompanyToolForTest("o1", "work_orders", { tag: "pump" }));
    expect(h.where.orgId).toBe("o1");
    expect(h.where.tags).toEqual({ hasSome: ["Pump เสีย"] });
    expect(out.rows[0].tags).toBe("Pump เสีย, ด่วนลูกค้า");
    await runCompanyToolForTest("o1", "work_orders", { tag: "ไม่มีจริง" });
    expect(h.where.tags).toEqual({ hasSome: [] });
  });
});
