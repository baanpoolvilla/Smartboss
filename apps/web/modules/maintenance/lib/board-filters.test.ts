import { describe, expect, it } from "vitest";
import { matchesBoardFilter, type FilterRow } from "./board-filters";

// 15 ธ.ค. 2569 10:00 เวลาไทย
const now = new Date("2026-12-15T03:00:00Z");
const all = { kind: "all", due: "all", review: false } as const;
const open = (day: string): FilterRow => ({ status: "open", dueDateIso: `${day}T00:00:00Z` });

describe("ตัวกรองบอร์ดแจ้งซ่อม", () => {
  it("ประเภทงาน: PM กับแจ้งซ่อมแยกกัน", () => {
    expect(matchesBoardFilter({ isPm: true }, { ...all, kind: "pm" }, now)).toBe(true);
    expect(matchesBoardFilter({ isPm: true }, { ...all, kind: "repair" }, now)).toBe(false);
    expect(matchesBoardFilter({}, { ...all, kind: "repair" }, now)).toBe(true);
  });
  it("กำหนดส่ง: เลย / วันนี้ / 7 วัน เฉพาะใบที่ยังไม่ปิด", () => {
    expect(matchesBoardFilter(open("2026-12-14"), { ...all, due: "late" }, now)).toBe(true);
    expect(matchesBoardFilter(open("2026-12-15"), { ...all, due: "today" }, now)).toBe(true);
    expect(matchesBoardFilter(open("2026-12-15"), { ...all, due: "late" }, now)).toBe(false);
    expect(matchesBoardFilter(open("2026-12-21"), { ...all, due: "week" }, now)).toBe(true);
    expect(matchesBoardFilter(open("2026-12-22"), { ...all, due: "week" }, now)).toBe(false);
    expect(matchesBoardFilter({ status: "completed", dueDateIso: "2026-12-01T00:00:00Z" }, { ...all, due: "late" }, now)).toBe(false);
  });
  it("รอฉันตรวจ", () => {
    expect(matchesBoardFilter({ reviewWaitsMe: true }, { ...all, review: true }, now)).toBe(true);
    expect(matchesBoardFilter({}, { ...all, review: true }, now)).toBe(false);
  });
});
