import { describe, expect, it } from "vitest";
import { planRecalc } from "./recalc-plan";

const MIN = 60_000;
const t0 = 1_000_000_000;
const first = planRecalc(undefined, "2026-11-27", "2026-12-27", t0)!;

describe("planRecalc", () => {
  it("รอบแรกคำนวณเต็มช่วง", () => {
    expect([first.from, first.to]).toEqual(["2026-11-27", "2026-12-27"]);
  });
  it("ภายใน 5 นาทีข้าม", () => {
    expect(planRecalc(first.next, "2026-11-27", "2026-12-27", t0 + 4 * MIN)).toBeNull();
  });
  it("หลัง 5 นาทีคำนวณแค่เมื่อวานกับวันนี้", () => {
    const r = planRecalc(first.next, "2026-11-27", "2026-12-27", t0 + 6 * MIN)!;
    expect([r.from, r.to]).toEqual(["2026-12-26", "2026-12-27"]);
    expect(r.next.fullAt).toBe(t0);
  });
  it("ครบชั่วโมงกลับมาเต็มช่วง แม้มีรอบสั้นคั่นตลอด", () => {
    let prev = first.next;
    for (let m = 6; m <= 60; m += 6) prev = planRecalc(prev, "2026-11-27", "2026-12-27", t0 + m * MIN)!.next;
    expect(planRecalc(prev, "2026-11-27", "2026-12-27", t0 + 66 * MIN)!.from).toBe("2026-11-27");
  });
  it("ข้ามวันแล้วได้วันใหม่กับวันก่อนหน้า", () => {
    const r = planRecalc(first.next, "2026-11-28", "2026-12-28", t0 + 2 * MIN)!;
    expect([r.from, r.to]).toEqual(["2026-12-27", "2026-12-28"]);
  });
  it("ล้างคิว (ไม่มีรอบก่อน) หรือขอย้อนไกลกว่าเดิม = เต็มช่วง", () => {
    expect(planRecalc(first.next, "2026-11-01", "2026-12-27", t0 + 6 * MIN)!.from).toBe("2026-11-01");
  });
  it("ช่วงที่ขอสั้นกว่า 2 วันไม่ถูกขยาย", () => {
    expect(planRecalc(first.next, "2026-12-27", "2026-12-27", t0 + 6 * MIN)!.from).toBe("2026-12-27");
  });
});
