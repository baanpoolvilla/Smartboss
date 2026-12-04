import { describe, expect, it } from "vitest";
import { poInvolvedIds, poResponsibleId, poStageSince, poToBoardItem, poWaitingDays, type PoBoardRow } from "./po-board";
import { poWaitLabel, poWaitTone } from "../components/kanban/po-board-card";
import { matchesMaintenanceFilters, sortBoardEntries } from "./maintenance-board";

const base: PoBoardRow = {
  id: "po1", code: "PO-2569-0001", title: "ก๊อกน้ำ", status: "pending",
  createdAt: new Date("2026-11-21T03:00:00Z"), poCreatedAt: null, orderedAt: null,
  createdBy: "opener", poCreatedBy: null, poAssignedTo: null, receiverAssignedTo: null, orderedBy: null,
  isEmergencyPurchase: false, totalPrice: "1348.00", items: [], propertyId: null, workOrderId: null,
};
const ctx = { now: new Date("2026-12-04T03:00:00Z"), placeName: "BS-T1", workOrderCode: "WO-2569-0610", itemCount: 2 };

describe("ใบสั่งซื้อค้างบนบอร์ดงาน", () => {
  it("นับวันตามวันไทย: ข้ามเที่ยงคืนไทยนับเป็นอีกวัน", () => {
    expect(poWaitingDays(new Date("2026-12-04T10:00:00Z"), new Date("2026-12-04T20:00:00Z"))).toBe(1); // 17:00 → 03:00 วันถัดไป
    expect(poWaitingDays(new Date("2026-12-03T20:00:00Z"), new Date("2026-12-04T10:00:00Z"))).toBe(0); // 03:00 → 17:00 วันเดียวกัน
    expect(poWaitingDays(new Date("2026-12-10T00:00:00Z"), new Date("2026-12-04T00:00:00Z"))).toBe(0); // อนาคตไม่ติดลบ
  });

  it("รอ Boss อนุมัติ: คนเปิด PR เป็นเจ้าของ คอลัมน์รอดำเนินการ ค้างตั้งแต่วันเปิดใบ", () => {
    const it = poToBoardItem(base, ctx)!;
    expect(it.kind).toBe("po");
    expect(it.column).toBe("todo");
    expect(it.responsibleId).toBe("opener");
    expect(it.po!.waitingDays).toBe(13);
    expect(it.dueDate).toBeNull();
    expect(it.overdue).toBe(false);
    expect(it.score).toBeUndefined();
    expect(it.href).toBe("/maintenance/purchase-orders/po1");
  });

  it("PO ที่ได้รับ: ผู้ซื้อเป็นเจ้าของ นับจากวันสร้าง PO", () => {
    const o = { ...base, status: "approved", poCreatedAt: new Date("2026-12-02T03:00:00Z"), poCreatedBy: "boss", poAssignedTo: "buyer" };
    const it = poToBoardItem(o, ctx)!;
    expect(it.column).toBe("todo");
    expect(it.responsibleId).toBe("buyer");
    expect(it.po!.waitingDays).toBe(2);
  });

  it("กำลังดำเนินการ: คอลัมน์กำลังทำ นับจากวันกดดำเนินการ ผู้รับของอยู่ในคนที่เกี่ยวข้อง", () => {
    const o = { ...base, status: "ordered", poAssignedTo: "buyer", receiverAssignedTo: "recv", orderedAt: new Date("2026-11-23T03:00:00Z"), orderedBy: "boss" };
    const it = poToBoardItem(o, ctx)!;
    expect(it.column).toBe("in_progress");
    expect(it.po!.waitingDays).toBe(11);
    expect(it.involvedIds.sort()).toEqual(["boss", "buyer", "opener", "recv"]);
    expect(it.po!.receiverId).toBe("recv");
  });

  it("ไม่มีผู้ซื้อ ใช้คนสร้าง PO แล้วคนเปิด PR", () => {
    expect(poResponsibleId({ ...base, status: "approved", poCreatedBy: "boss" })).toBe("boss");
    expect(poResponsibleId({ ...base, status: "ordered" })).toBe("opener");
  });

  it("รับของแล้ว/ยกเลิก ไม่ขึ้นบอร์ด", () => {
    expect(poToBoardItem({ ...base, status: "received" }, ctx)).toBeNull();
    expect(poToBoardItem({ ...base, status: "cancelled" }, ctx)).toBeNull();
  });

  it("ขั้นที่ไม่มีเวลาบันทึก ถอยไปใช้วันที่เปิดใบ", () => {
    expect(poStageSince({ status: "ordered", createdAt: base.createdAt, poCreatedAt: null, orderedAt: null })).toEqual(base.createdAt);
  });

  it("ใบด่วนเป็น priority ด่วนมาก ใบปกติปานกลาง", () => {
    expect(poToBoardItem({ ...base, isEmergencyPurchase: true }, ctx)!.priority).toBe("critical");
    expect(poToBoardItem(base, ctx)!.priority).toBe("medium");
  });

  it("เตือนสีตามวันค้าง และข้อความอ่านง่าย", () => {
    expect([0, 2, 3, 6, 7, 30].map(poWaitTone)).toEqual(["ok", "ok", "warn", "warn", "late", "late"]);
    expect(poWaitLabel(0)).toBe("วันนี้");
    expect(poWaitLabel(5)).toBe("ค้างมา 5 วัน");
  });

  it("poInvolvedIds ไม่ซ้ำและไม่มี null", () => {
    expect(poInvolvedIds({ createdBy: "a", poCreatedBy: "a", poAssignedTo: null, receiverAssignedTo: "b", orderedBy: null })).toEqual(["a", "b"]);
  });

  it("ตัวกรองคนบนบอร์ด: กรองผู้ซื้อเจอใบนั้น คนอื่นไม่เจอ · ใบค้างนานสุดขึ้นก่อน", () => {
    const old = poToBoardItem(base, ctx)!;
    const fresh = poToBoardItem({ ...base, id: "po2", createdAt: new Date("2026-12-03T03:00:00Z") }, ctx)!;
    const f = (assigneeId: string) => ({ assigneeId, assignedById: "all", departmentId: "all", priority: "all", projectId: "all", penalty: "all", preset: "all", quickView: "all" }) as never;
    expect(matchesMaintenanceFilters(old, f("opener"))).toBe(true);
    expect(matchesMaintenanceFilters(old, f("someone"))).toBe(false);
    const sorted = sortBoardEntries([{ type: "mx", item: fresh }, { type: "mx", item: old }]);
    expect(sorted.map((e) => (e.type === "mx" ? e.item.id : ""))).toEqual(["po1", "po2"]);
  });
});

describe("เรียงใบสั่งซื้อค้างในคอลัมน์เดียวกับงาน", () => {
  it("ค้าง 7 วันขึ้นไปขึ้นก่อนใบที่มีกำหนดแต่ยังไม่เลย · ค้างน้อยลงไปรวมตามวันเสมือน", async () => {
    const { sortBoardEntries, PO_STALE_DAYS } = await import("./maintenance-board");
    expect(PO_STALE_DAYS).toBe(7);
    const stale = poToBoardItem(base, ctx)!; // 13 วัน
    const fresh = poToBoardItem({ ...base, id: "po2", createdAt: new Date("2026-12-03T03:00:00Z") }, ctx)!; // 1 วัน
    const dated = { ...fresh, id: "wo1", kind: "wo" as const, po: undefined, dueDate: "2026-12-30T03:00:00Z", createdAt: "2026-12-01T03:00:00Z" };
    const order = sortBoardEntries([
      { type: "mx", item: dated },
      { type: "mx", item: fresh },
      { type: "mx", item: stale },
    ]).map((e) => (e.type === "mx" ? e.item.id : ""));
    // ค้างนาน → ใบสั่งซื้อค้างน้อยวัน (วันเสมือน 10 ธ.ค.) → ใบงานที่ครบ 30 ธ.ค.
    expect(order).toEqual(["po1", "po2", "wo1"]);
  });
});

describe("กรองชื่อบนบอร์ด", () => {
  it("กรองชื่อผู้ไปรับของ เจอใบที่กำลังซื้อ แต่ไม่เจอใบของคนอื่น", () => {
    const o = { ...base, status: "ordered", poAssignedTo: "buyer", receiverAssignedTo: "recv", orderedAt: new Date("2026-11-23T03:00:00Z") };
    const it = poToBoardItem(o, ctx)!;
    const f = (assigneeId: string) => ({ assigneeId, assignedById: "all", departmentId: "all", priority: "all", projectId: "all", penalty: "all", preset: "all", quickView: "all" }) as never;
    expect(matchesMaintenanceFilters(it, f("buyer"))).toBe(true);
    expect(matchesMaintenanceFilters(it, f("recv"))).toBe(true);
    expect(matchesMaintenanceFilters(it, f("other"))).toBe(false);
  });
});
