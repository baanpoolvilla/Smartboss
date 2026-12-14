import { describe, expect, it } from "vitest";
import { sumDays, unpaidDays } from "./intern-pay-calc";

describe("ค่าแรงเด็กฝึกงาน", () => {
  const came = ["2026-12-09", "2026-12-07", "2026-12-08", "2026-12-14"].map((date) => ({ date, rate: 200 }));
  it("วันที่จ่ายแล้วไม่ถูกนับซ้ำ และนับถึงวันที่เลือกเท่านั้น", () => {
    const days = unpaidDays(came, new Set(["2026-12-07"]), "2026-12-13");
    expect(days.map((d) => d.date)).toEqual(["2026-12-08", "2026-12-09"]);
    expect(sumDays(days)).toBe(400);
  });
});
