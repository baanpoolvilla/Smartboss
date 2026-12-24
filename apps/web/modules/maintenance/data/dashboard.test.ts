import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ n: 0 }));
vi.mock("@smartboss/database", () => {
  const count = async () => db.n;
  return { prisma: { workOrder: { count }, purchaseOrder: { count }, pmSchedule: { count }, expense: { findMany: async () => [] } } };
});
vi.mock("@/modules/maintenance/data/work-order-access", () => ({ workOrderVisibilityWhere: () => null }));

const { noteChange } = await import("@smartboss/database/change-stamp");
const { dashboardStats } = await import("./dashboard");
const access = { seeAll: true, userId: "u", caretakerPropertyIds: [] };
const urgent = async (org: string) => (await dashboardStats(org, access)).urgent;

describe("ตัวเลขแดชบอร์ดงานซ่อมเมื่อเปิดแคช (TOR แถว 13, 150)", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 60_000);
    vi.stubEnv("CACHE_TTL_SECONDS", "600");
    vi.stubEnv("REDIS_URL", "");
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it("ไม่มีใครแก้ = ใช้ค่าที่จำไว้ · แก้ใบงานแล้วเห็นเลขใหม่ทันที · บริษัทอื่นไม่กระทบ", async () => {
    db.n = 1;
    expect(await urgent("a")).toBe(1);
    expect(await urgent("b")).toBe(1);
    db.n = 2;
    expect(await urgent("a")).toBe(1);
    noteChange("WorkOrder", "updateMany", { where: { orgId: "a", id: "x" }, data: {} });
    expect(await urgent("a")).toBe(2);
    expect(await urgent("b")).toBe(1);
  });

  it("อ่านระหว่างที่ transaction ยังไม่ commit ไม่ถูกจำไว้", async () => {
    noteChange("Expense", "create", { data: { orgId: "c" } });
    db.n = 3;
    expect(await urgent("c")).toBe(3);
    db.n = 4;
    expect(await urgent("c")).toBe(4);
  });

  it("แก้ด้วย id เดี่ยว (ไม่รู้บริษัท) = อ่านใหม่ทุกบริษัท · การอ่านไม่นับเป็นการแก้", async () => {
    db.n = 5;
    expect(await urgent("d")).toBe(5);
    db.n = 6;
    noteChange("WorkOrder", "findMany", { where: { orgId: "d" } });
    expect(await urgent("d")).toBe(5);
    noteChange("WorkOrder", "update", { where: { id: "x" }, data: {} });
    expect(await urgent("d")).toBe(6);
  });
});
