import { describe, expect, it } from "vitest";
import { bangkokDayOf, poDueAt, poStageHasDue, poDueRequestOf, poInvolvedIds, poLapseAt, poResponsibleId, poStageSince, poToBoardItem, poWaitingDays, type PoBoardRow } from "./po-board";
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
    // รอ Boss อนุมัติ = เหมือนงานที่ส่งแล้วรอตรวจ — ไม่มีกำหนด ไม่เลยกำหนด ไม่หัก (7/12/2569)
    expect(it.dueDate).toBeNull();
    expect(it.overdue).toBe(false);
    expect(poStageHasDue("pending")).toBe(false);
    expect(poStageHasDue("approved")).toBe(true);
    expect(poStageHasDue("ordered")).toBe(true);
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

describe("กำหนดส่งของงาน PR/PO", () => {
  it("กำหนด = วันเข้าขั้น + วันของขั้น (ค่าเริ่มต้น 2/3/7) และเลยกำหนดนับเป็นวันไทย", () => {
    // รอ Boss อนุมัติไม่มีกำหนด (7/12/2569 "เหมือน task") — ค้างนานแค่ไหนก็ไม่เลยกำหนด
    const late = poToBoardItem({ ...base, createdAt: new Date("2026-11-01T03:00:00Z") }, ctx)!;
    expect(late.dueDate).toBeNull();
    expect(late.overdue).toBe(false);
    const appr = poToBoardItem({ ...base, status: "approved", poCreatedAt: new Date("2026-12-01T03:00:00Z"), poAssignedTo: "b" }, ctx)!; // +3 = 4 ธ.ค.
    expect(appr.dueDate).toBe("2026-12-04T03:00:00.000Z");
    expect(appr.overdue).toBe(false);
    const ord = poToBoardItem({ ...base, status: "ordered", orderedAt: new Date("2026-11-23T03:00:00Z"), poAssignedTo: "b" }, ctx)!; // +7 = 30 พ.ย. เลย
    expect(ord.overdue).toBe(true);
  });

  it("จุดเริ่มหักคะแนน = ต้นวันถัดจากวันกำหนด (เวลาไทย)", () => {
    const d = { pending: 2, approved: 3, ordered: 7 };
    // เปิด 1 ธ.ค. +2 = กำหนด 3 ธ.ค. → หักตั้งแต่ 4 ธ.ค. 00:00 ไทย
    expect(poLapseAt({ ...base, createdAt: new Date("2026-12-01T03:00:00Z") }, d).toISOString()).toBe("2026-12-03T17:00:00.000Z");
  });

  it("ตั้งจำนวนวันเองได้", () => {
    const it = poToBoardItem({ ...base, status: "approved", poAssignedTo: "b", poCreatedAt: new Date("2026-12-01T03:00:00Z") }, { ...ctx, days: { pending: 2, approved: 5, ordered: 7 } })!;
    expect(it.dueDate).toBe("2026-12-06T03:00:00.000Z");
    expect(it.overdue).toBe(false);
  });

  it("ใบที่เลยกำหนดขึ้นก่อนใบที่ยังไม่เลย แล้วเรียงตามกำหนด", async () => {
    const { sortBoardEntries } = await import("./maintenance-board");
    const a = poToBoardItem({ ...base, id: "a", createdAt: new Date("2026-11-20T03:00:00Z") }, ctx)!; // เลยนานสุด
    const b = poToBoardItem({ ...base, id: "b", createdAt: new Date("2026-12-01T03:00:00Z") }, ctx)!; // เลย
    const c = poToBoardItem({ ...base, id: "c", createdAt: new Date("2026-12-04T03:00:00Z") }, ctx)!; // ยังไม่เลย
    const order = sortBoardEntries([c, b, a].map((item) => ({ type: "mx" as const, item }))).map((e) => (e.type === "mx" ? e.item.id : ""));
    expect(order).toEqual(["a", "b", "c"]);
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

describe("ใบสั่งซื้อครบวงจร: ขอเลื่อน + ตรวจรับของ (7/12/2569)", () => {
  const days = { pending: 2, approved: 3, ordered: 7 };
  const ordered = { ...base, status: "ordered", orderedAt: new Date("2026-12-01T03:00:00Z"), poAssignedTo: "buyer" };

  it("ไม่ได้เลื่อน: กำหนด = วันเข้าขั้น + จำนวนวันของขั้น", () => {
    expect(bangkokDayOf(poDueAt(ordered, days))).toBe("2026-12-08");
  });

  it("อนุมัติให้เลื่อนแล้ว: ใช้วันใหม่ทั้งกำหนดและวันเริ่มหัก", () => {
    const o = { ...ordered, stageDueOn: new Date("2026-12-15T00:00:00Z") };
    expect(bangkokDayOf(poDueAt(o, days))).toBe("2026-12-15");
    expect(poLapseAt(o, days).toISOString()).toBe("2026-12-15T17:00:00.000Z"); // ต้นวัน 16 ธ.ค. เวลาไทย
    const card = poToBoardItem(o, { ...ctx, now: new Date("2026-12-10T03:00:00Z"), days })!;
    expect(card.overdue).toBe(false);
    expect(card.po!.dueExtended).toBe(true);
  });

  it("มีคำขอเลื่อนของขั้นนี้ = ป้ายรออนุมัติ · คำขอของขั้นก่อนไม่นับ", () => {
    const req = { date: "2026-12-20", reason: "ของเข้าช้า", by: "buyer", at: "2026-12-05T03:00:00Z", stage: "ordered" };
    expect(poToBoardItem({ ...ordered, dueRequest: req }, ctx)!.po!.dueRequested).toBe(true);
    expect(poToBoardItem({ ...ordered, dueRequest: { ...req, stage: "approved" } }, ctx)!.po!.dueRequested).toBe(false);
    expect(poDueRequestOf(null)).toBeNull();
    expect(poDueRequestOf({ reason: "x" })).toBeNull();
  });

  it("ขอเลื่อนบนการ์ด = ช่องเดียวกับใบงาน · แถบรอคุณอนุมัติเฉพาะคนเปิด PR (ไม่มีคนเปิด/คนเปิดขอเอง = คนอนุมัติ PR)", () => {
    const req = { date: "2026-12-20", reason: "ของเข้าช้า", by: "buyer", at: "2026-12-05T03:00:00Z", stage: "ordered" };
    const o = { ...ordered, createdBy: "opener", dueRequest: req };
    const as = (userId: string, approver = false) => poToBoardItem(o, { ...ctx, viewer: { userId, approver } })!;
    const card = as("opener");
    expect(card.pendingDue).toBe(1);
    expect(card.pendingDueTo).toBe("2026-12-20");
    expect(card.pendingDueAt).toBe("2026-12-05T03:00:00Z");
    expect(card.pendingDueWaitsMe).toBe(true);
    expect(as("boss", true).pendingDueWaitsMe).toBe(false);
    expect(as("buyer").pendingDueWaitsMe).toBe(false);
    // คนเปิด PR เป็นคนขอเอง → คนอนุมัติ PR เห็นแถบ
    const own = { ...o, createdBy: "buyer" };
    expect(poToBoardItem(own, { ...ctx, viewer: { userId: "boss", approver: true } })!.pendingDueWaitsMe).toBe(true);
    expect(poToBoardItem(own, { ...ctx, viewer: { userId: "buyer", approver: true } })!.pendingDueWaitsMe).toBe(false);
    // ไม่มีคำขอ = เหมือนเดิม
    expect(poToBoardItem({ ...ordered }, { ...ctx, viewer: { userId: "opener", approver: true } })!.pendingDue).toBe(0);
  });

  it("รับของแล้วรอตรวจรับ: การ์ดคอลัมน์รอตรวจของคนเปิด PR ไม่มีกำหนด ไม่เลยกำหนด", () => {
    const o = { ...ordered, status: "received", inspectStatus: "pending", receivedAt: new Date("2026-12-03T03:00:00Z") };
    const card = poToBoardItem(o, ctx)!;
    expect(card.column).toBe("review");
    expect(card.responsibleId).toBe("opener");
    expect(card.po!.status).toBe("inspect");
    expect(card.dueDate).toBeNull();
    expect(card.overdue).toBe(false);
    expect(card.po!.waitingDays).toBe(1);
  });

  it("รับของแล้วไม่ต้องตรวจ / ตรวจแล้ว: ไม่ขึ้นบอร์ด", () => {
    expect(poToBoardItem({ ...ordered, status: "received", inspectStatus: null }, ctx)).toBeNull();
    expect(poToBoardItem({ ...ordered, status: "received", inspectStatus: "passed" }, ctx)).toBeNull();
    expect(poToBoardItem({ ...ordered, status: "received", inspectStatus: "failed" }, ctx)).toBeNull();
  });
});
