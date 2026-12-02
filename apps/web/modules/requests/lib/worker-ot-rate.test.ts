import { describe, expect, it } from "vitest";
import { multText, otCalc, parseWorkerOtPercent, workerRateLabel } from "./types";

// ค่า OT คนงาน = ค่าแรง/วัน ÷ 8 ชม. × อัตรา × ชั่วโมง (ผู้ใช้ 2/12/2569 — เลือกอัตราต่อใบได้)
describe("worker OT pay", () => {
  it("400/วัน ×1.5 2 ชม. = 150", () => expect(otCalc("daily", 400, 150, 120).amount).toBe(150));
  it("400/วัน ×2 2 ชม. = 200", () => expect(otCalc("daily", 400, 200, 120).amount).toBe(200));
  it("400/วัน ×3 3 ชม. = 450", () => expect(otCalc("daily", 400, 300, 180).amount).toBe(450));
  it("400/วัน ×1 1 ชม. 30 นาที = 75", () => expect(otCalc("daily", 400, 100, 90).amount).toBe(75));
  it("ค่าแรงไม่ลงตัว 350/วัน ×1.5 1 ชม. = 65.63 (ปัดสตางค์)", () => expect(otCalc("daily", 350, 150, 60).amount).toBe(65.63));
  it("บริษัทปัดขึ้นเป็นบาท → 66", () => expect(otCalc("daily", 350, 150, 60, true).amount).toBe(66));
  it("สูตรบอกเป็นเท่า", () => expect(otCalc("daily", 400, 200, 120).formula).toBe("ค่าแรง ฿400/วัน ÷ 8 = ฿50/ชม. × 2 เท่า × 2 ชม."));
  it("พนักงานยังบอกเป็น %", () => expect(otCalc("monthly", 24000, 150, 120).formula).toContain("× 150%"));
});

describe("อัตราที่เลือกในใบ", () => {
  it("รับ ×1 ถึง ×5", () => {
    expect(parseWorkerOtPercent(100)).toBe(100);
    expect(parseWorkerOtPercent(250)).toBe(250);
    expect(parseWorkerOtPercent(500)).toBe(500);
  });
  it("นอกช่วง/ไม่ใช่ตัวเลข = ใช้ที่ตั้งไว้", () => {
    expect(parseWorkerOtPercent(50)).toBeNull();
    expect(parseWorkerOtPercent(600)).toBeNull();
    expect(parseWorkerOtPercent("abc")).toBeNull();
    expect(parseWorkerOtPercent(null)).toBeNull();
  });
  it("ป้าย", () => {
    expect(multText(150)).toBe("×1.5");
    expect(workerRateLabel(200, true)).toBe("อัตราที่เลือกในใบ ×2");
    expect(workerRateLabel(150, false)).toBe("อัตราที่ตั้งไว้ของคนงาน ×1.5");
  });
});
