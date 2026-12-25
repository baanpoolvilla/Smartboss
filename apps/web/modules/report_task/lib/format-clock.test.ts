import { describe, expect, it } from "vitest";
import { formatDateTime, formatDateTimeShort } from "./format";

describe("clock format (cached formatter)", () => {
  it("matches toLocaleTimeString for every hour, and for a bad date", () => {
    for (let h = 0; h < 24; h++) {
      const d = new Date(2026, 0, 5, h, h * 2);
      const time = d.toLocaleTimeString("th-TH-u-ca-gregory", { hour: "numeric", minute: "2-digit" });
      expect(formatDateTimeShort(d)).toBe(`05/01 ${time}`);
      expect(formatDateTime(d)).toBe(`05/01/2026 ${time}`);
    }
    expect(formatDateTimeShort("x")).toBe("NaN/NaN Invalid Date");
  });
});
