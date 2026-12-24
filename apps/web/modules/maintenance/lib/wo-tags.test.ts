// TOR แถว 58: แท็กของใบแจ้งซ่อม — ทำความสะอาด และใครแก้ได้ (ฐานข้อมูลเป็นของปลอม)
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  session: { orgId: "o1", userId: "u1" },
  perms: [] as string[],
  sees: true,
  wo: null as any,
  update: vi.fn(),
  create: vi.fn(async (..._a: any[]) => ({ workOrder: { id: "w9", code: "WO-9", title: "x" }, duplicate: true })),
  log: vi.fn(),
}));
vi.mock("@smartboss/auth", () => ({
  requireOrg: async () => h.session,
  hasPermission: (_s: unknown, p: string) => h.perms.includes(p),
  canViewAll: () => false,
}));
vi.mock("@smartboss/database", () => ({ prisma: {}, Prisma: {} }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (to: string) => { throw new Error(`redirect ${to}`); } }));
vi.mock("@/modules/maintenance/data/activity", () => ({ logActivity: h.log }));
vi.mock("@/modules/maintenance/data/work-order-access", () => ({ workOrderAccess: async () => ({}), canSeeWorkOrder: () => h.sees }));
vi.mock("@/modules/maintenance/lib/wo-media-store", () => ({ putWoFiles: async () => [] }));
vi.mock("@/modules/maintenance/data/work-orders", () => ({ getWorkOrder: async () => h.wo, updateWorkOrder: h.update, createWorkOrder: h.create }));

import { createWorkOrderAction, updateWorkOrderInfoAction } from "@/app/(shell)/maintenance/work-orders/actions";
import { MAINT_PERMS } from "@/modules/maintenance/permissions";
import { cleanWoTags, rankWoTags } from "./wo-tags";

const form = (tags: string[] | null, extra: Record<string, string> = {}) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries({ title: "แอร์เสีย", description: "", priority: "medium", ...extra })) fd.set(k, v);
  for (const t of tags ?? []) fd.append("tags", t);
  return fd;
};

beforeEach(() => {
  vi.clearAllMocks();
  h.perms = [];
  h.sees = true;
  h.wo = { id: "w1", code: "WO-1", title: "แอร์เสีย", description: null, priority: "medium", status: "open", createdBy: "u1", tags: ["เดิม"] };
});

describe("cleanWoTags", () => {
  it("ตัดช่องว่าง # ค่าว่าง และตัวซ้ำไม่สนตัวพิมพ์", () => {
    expect(cleanWoTags(["  ปั๊มน้ำ ", "#Pump", "pump", "", "   ", "งาน   ด่วน", "\u200b", null, 5])).toEqual(["ปั๊มน้ำ", "Pump", "งาน ด่วน"]);
    expect(cleanWoTags(["แอร์, ไฟ\nน้ำ"])).toEqual(["แอร์", "ไฟ", "น้ำ"]);
  });
  it("ไม่เกิน 30 ตัวอักษร และไม่เกิน 10 แท็ก", () => {
    expect(cleanWoTags(["a".repeat(50)])).toEqual(["a".repeat(30)]);
    expect(cleanWoTags(Array.from({ length: 15 }, (_, i) => `t${i}`))).toHaveLength(10);
  });
  it("แท็กแนะนำ เรียงจากใช้บ่อย ไม่ซ้ำ", () => {
    expect(rankWoTags([{ tags: ["ไฟ"] }, { tags: ["Pump", "น้ำ"] }, { tags: ["pump"] }])).toEqual(["Pump", "ไฟ", "น้ำ"]);
  });
});

describe("แก้แท็กของใบแจ้งซ่อม", () => {
  it("คนเปิดใบแก้ได้ แม้แก้แค่แท็ก และลง Log เก่า→ใหม่", async () => {
    expect(await updateWorkOrderInfoAction("w1", form(["ปั๊ม", " ปั๊ม ", "ด่วน", ""]))).toEqual({ ok: true });
    expect(h.update).toHaveBeenCalledWith("o1", "w1", expect.objectContaining({ tags: ["ปั๊ม", "ด่วน"] }));
    expect(h.log.mock.calls[0]![1].detail).toMatchObject({ from: { tags: ["เดิม"] }, to: { tags: ["ปั๊ม", "ด่วน"] } });
  });
  it("คนมีสิทธิ์จัดการใบงานแก้ได้ · เอาแท็กออกหมดได้", async () => {
    h.wo.createdBy = "u2";
    h.perms = [MAINT_PERMS.workorderManage];
    expect(await updateWorkOrderInfoAction("w1", form([""]))).toEqual({ ok: true });
    expect(h.update).toHaveBeenCalledWith("o1", "w1", expect.objectContaining({ tags: [] }));
  });
  it("คนอื่น / มองไม่เห็นใบ / ใบยกเลิก แก้ไม่ได้", async () => {
    h.wo.createdBy = "u2";
    expect((await updateWorkOrderInfoAction("w1", form(["x"]))).ok).toBe(false);
    h.wo.createdBy = "u1";
    h.sees = false;
    expect((await updateWorkOrderInfoAction("w1", form(["x"]))).ok).toBe(false);
    h.sees = true;
    h.wo.status = "cancelled";
    expect((await updateWorkOrderInfoAction("w1", form(["x"]))).ok).toBe(false);
    expect(h.update).not.toHaveBeenCalled();
  });
  it("ฟอร์มไม่มีช่องแท็ก = แท็กเดิมไม่หาย · ไม่เปลี่ยนอะไร = ไม่บันทึก", async () => {
    await updateWorkOrderInfoAction("w1", form(null, { title: "ใหม่" }));
    expect(h.update.mock.calls[0]![2]).not.toHaveProperty("tags");
    h.update.mockClear();
    await updateWorkOrderInfoAction("w1", form(["เดิม", ""]));
    expect(h.update).not.toHaveBeenCalled();
  });
});

describe("สร้างใบพร้อมแท็ก", () => {
  const create = () => createWorkOrderAction(form(["ไฟ", "ไฟ", "น้ำ"], { propertyIds: "p1", assignedTo: "u2", dueDate: "2999-01-01" }));
  it("ไม่มีสิทธิ์สร้าง = ไม่สร้าง", async () => {
    await expect(create()).rejects.toThrow("ไม่มีสิทธิ์");
    expect(h.create).not.toHaveBeenCalled();
  });
  it("มีสิทธิ์ = เก็บแท็กที่ทำความสะอาดแล้ว", async () => {
    h.perms = [MAINT_PERMS.workorderManage];
    await expect(create()).rejects.toThrow("redirect /maintenance/work-orders/w9");
    expect(h.create.mock.calls[0]![1]).toMatchObject({ tags: ["ไฟ", "น้ำ"] });
  });
});
