import { describe, expect, it } from "vitest";
import { enDateText } from "@/lib/en-date-text";
import { fmtThaiDate, fmtThaiDateTime } from "@/modules/maintenance/lib/format";

describe("enDateText", () => {
  it("คนใช้ไทยได้ข้อความเดิมทุกตัวอักษร", () => {
    const text = "ภายใน 3 ธ.ค. 23:59";
    expect(enDateText(text, false)).toBe(text);
  });
  it("วันที่จาก th-TH เป็นอังกฤษ และปีเป็น ค.ศ.", () => {
    const at = new Date("2026-12-24T03:05:00Z");
    expect(enDateText(fmtThaiDate(at), true)).toBe("24 Dec 2026");
    expect(enDateText(fmtThaiDateTime(at), true)).not.toMatch(/[ก-๙]/);
    expect(enDateText("ภายใน 3 ธ.ค. 23:59", true)).toBe("by 3 Dec 23:59");
    expect(enDateText("24 มี.ค. 09:00 น.", true)).toBe("24 Mar 09:00");
  });
});
