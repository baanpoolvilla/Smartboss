import { describe, expect, it } from "vitest";
import { csvCell, filterRows, visibleTaskEntries, type LogRow } from "./log-feed";

const dept: Record<string, string> = { a: "d1", b: "d2" };
const entries = [
  { userId: "a" },
  { userId: "b" },
  { userId: "system" },
  { userId: "a", privateTo: ["a"] },
  { userId: "a", privateTo: ["a", "head"] },
];
const see = (id: string, isOwner: boolean, heads: string[]) => visibleTaskEntries(entries, { id, isOwner, headedDeptIds: new Set(heads) }, (u) => dept[u]);

describe("ประวัติงานในหลังบ้าน — สิทธิ์การเห็น", () => {
  it("เจ้าของเห็นทั้งหมด", () => expect(see("boss", true, [])).toHaveLength(5));
  it("หัวหน้าแผนกเห็นเฉพาะแผนกตัวเอง ไม่เห็นรายการระบบและงานส่วนตัวของคนอื่น", () =>
    expect(see("head", false, ["d1"])).toEqual([entries[0], entries[4]]));
  it("คนที่ไม่ใช่หัวหน้าไม่เห็นอะไร", () => expect(see("x", false, [])).toEqual([]));
});

describe("ตัวกรอง", () => {
  const row: LogRow = { id: "1", at: "2027-01-02T03:00:00.000Z", who: "สมชาย", type: "work_order", tag: "ใบงาน", text: "เปิดใบงาน WO-1", detail: null, target: "มานี" };
  const none = { actor: "", type: "", target: "", q: "" };
  it("ใช้ทีละอันและใช้พร้อมกันได้", () => {
    expect(filterRows([row], none)).toHaveLength(1);
    expect(filterRows([row], { actor: "สมชาย", type: "work_order", target: "มานี", q: "wo-1" })).toHaveLength(1);
    expect(filterRows([row], { ...none, actor: "คนอื่น" })).toHaveLength(0);
    expect(filterRows([row], { ...none, type: "pm" })).toHaveLength(0);
    expect(filterRows([row], { ...none, target: "คนอื่น" })).toHaveLength(0);
    expect(filterRows([row], { ...none, q: "ไม่มี" })).toHaveLength(0);
  });
  it("ค้นด้วยเลขที่เอกสารและค่าที่ถูกแก้ได้", () => {
    const r: LogRow = { ...row, text: "แก้ใบงาน", code: "WO-2570-0009", changes: [{ label: "สถานะ", before: "เปิด", after: "ปิดงาน" }] };
    expect(filterRows([r], { ...none, q: "2570-0009" })).toHaveLength(1);
    expect(filterRows([r], { ...none, q: "ปิดงาน" })).toHaveLength(1);
  });
  it("CSV กันสูตร Excel", () => expect(csvCell('=1+"a"\nb')).toBe(`"'=1+""a"" b"`));
});
