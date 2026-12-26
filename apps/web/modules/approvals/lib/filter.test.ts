import { describe, expect, it } from "vitest";

import type { PendingGroup, PendingItem } from "../data/types";
import { filterOptions, filterPending, NONE, pendingTotal } from "./filter";

const item = (id: string, extra: Partial<PendingItem> = {}): PendingItem => ({ id, title: id, who: id, at: "2026-12-01", href: "/", ...extra });
const groups: PendingGroup[] = [
  { key: "leave", label: "ใบลา", items: [item("a", { personId: "u1", departmentId: "d1", department: "ช่าง" }), item("b", { employmentId: "e2" })] },
  { key: "purchase", label: "ใบขอซื้อ", items: [item("c", { personId: "u1", departmentId: "d1", department: "ช่าง" })] },
  { key: "score", label: "ขอแก้คะแนน", items: [], failed: true },
];
const all = { type: "", person: "", dept: "" };
const ids = (f: Partial<typeof all>) => filterPending(groups, { ...all, ...f }).flatMap((g) => g.items.map((i) => i.id));

describe("filterPending", () => {
  it("กรองตามประเภท คน และแผนก (รวมกันได้)", () => {
    expect(ids({})).toEqual(["a", "b", "c"]);
    expect(ids({ type: "leave" })).toEqual(["a", "b"]);
    expect(ids({ person: "u1" })).toEqual(["a", "c"]);
    expect(ids({ dept: "d1", type: "purchase" })).toEqual(["c"]);
    expect(ids({ person: "e:e2" })).toEqual(["b"]);
    expect(ids({ dept: NONE })).toEqual(["b"]);
  });
  it("หัวข้อที่โหลดไม่สำเร็จยังอยู่เสมอ และนับรวมแบบแน่นอนไม่ได้", () => {
    expect(filterPending(groups, { ...all, type: "leave" }).map((g) => g.key)).toEqual(["leave", "score"]);
    expect(pendingTotal(groups)).toBeNull();
    expect(pendingTotal(groups.slice(0, 2))).toBe(3);
  });
  it("คนเดียวกันที่ชื่อในทะเบียนต่างจากชื่อบัญชี ขึ้นเป็นตัวเลือกเดียวมีทั้งสองชื่อ", () => {
    const two: PendingGroup[] = [{ key: "leave", label: "ใบลา", items: [item("a", { personId: "u", who: "บอย ทดสอบ", personName: "บอย ช่างไฟ" }), item("b", { personId: "u", who: "บอย ช่างไฟ", personName: "บอย ช่างไฟ" })] }];
    expect(filterOptions(two, "ไม่ระบุ").people).toEqual([{ value: "u", label: "บอย ช่างไฟ (บอย ทดสอบ)" }]);
  });
  it("ตัวเลือก: ไม่ระบุ อยู่ท้าย", () => {
    expect(filterOptions(groups, "ไม่ระบุ").depts).toEqual([
      { value: "d1", label: "ช่าง" },
      { value: NONE, label: "ไม่ระบุ" },
    ]);
  });
});
