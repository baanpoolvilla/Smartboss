import { describe, expect, it } from "vitest";
import { lineTotal, readSettleLines, settleBlockReason, settleByHouse } from "./closer-settle";

const row = (name: string, qty: string, price: string, houseId = "") => ({ name, qty, price, houseId });

describe("closer settle", () => {
  it("ล้างแอร์ 10 ตัว ตัวละ 400", () => {
    const r = readSettleLines([row("ล้างแอร์", "10", "400")], ["a"]);
    if (!("lines" in r)) throw new Error();
    expect(settleByHouse(r.lines, (x) => x).get("a")).toEqual({ amount: 4000, description: "ล้างแอร์ 10 × 400 บาท" });
  });
  it("แยกบ้าน + ทศนิยม", () => {
    const r = readSettleLines([row("แอร์", "3", "33.33", "a"), row("ปั๊ม", "1", "1,500", "b"), row("ท่อ", "1", "0.1", "a")], ["a", "b"]);
    if (!("lines" in r)) throw new Error();
    const m = settleByHouse(r.lines, (x) => `บ้าน ${x}`);
    expect(m.get("a")!.amount).toBe(100.09);
    expect(m.get("b")).toEqual({ amount: 1500, description: "ปั๊ม · บ้าน b" });
  });
  it("ใบหลายบ้านต้องเลือกบ้าน", () => {
    expect("error" in readSettleLines([row("แอร์", "1", "5")], ["a", "b"])).toBe(true);
  });
  it("ค่าผิดไม่ผ่าน", () => {
    const bad = [row("", "1", "5"), row("a", "0", "5"), row("a", "1", ""), row("a", "1", "-5"), row("a", "x", "5"), row("a", "1", "5", "zz"), row("a", "1", "0.001"), row("a", "1e9", "1e9")];
    for (const x of bad) expect("error" in readSettleLines([x], ["h"])).toBe(true);
    expect("error" in readSettleLines([], ["h"])).toBe(true);
    expect(lineTotal("10", "400")).toBe(4000);
  });
  it("เงื่อนไขที่ต้องไปทางเดิม", () => {
    const ok = { reviewState: "none", isPrivate: false, hasExpense: false, hold: false };
    expect(settleBlockReason(ok)).toBeNull();
    expect(settleBlockReason({ ...ok, reviewState: "failed" })).toBeTruthy();
    expect(settleBlockReason({ ...ok, hasExpense: true })).toBeTruthy();
    expect(settleBlockReason({ ...ok, hold: true })).toBeTruthy();
  });
});
