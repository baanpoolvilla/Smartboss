import { describe, expect, it } from "vitest";
import { matchesQuick } from "./board-quick-filter";

// 15 ธ.ค. 2569 10:00 เวลาไทย
const now = new Date("2026-12-15T03:00:00Z");
const open = { status: "open", createdAtIso: "2026-12-14T17:30:00Z", dueDateIso: "2026-12-21T00:00:00Z" };

describe("กรองด่วนบนบอร์ดแจ้งซ่อม", () => {
  it("เปิดวันนี้ นับตามวันไทย (00:30 น. = วันนี้)", () => {
    expect(matchesQuick(open, "today", now)).toBe(true);
    expect(matchesQuick({ ...open, createdAtIso: "2026-12-14T16:00:00Z" }, "today", now)).toBe(false);
  });
  it("ปิดใน 7 วัน: นับใบที่เสร็จแล้ว ไม่นับรอตรวจ/ยกเลิก", () => {
    expect(matchesQuick({ completedAtIso: "2026-12-09T03:00:00Z" }, "closed", now)).toBe(true);
    expect(matchesQuick({ completedAtIso: "2026-12-08T03:00:00Z" }, "closed", now)).toBe(false);
    expect(matchesQuick({ status: "completed", reviewState: "pending", completedAtIso: "2026-12-15T01:00:00Z" }, "closed", now)).toBe(false);
    expect(matchesQuick({ completedAtIso: null }, "closed", now)).toBe(false);
  });
  it("ครบใน 7 วัน / เลยกำหนด เฉพาะใบที่ยังไม่ปิด", () => {
    expect(matchesQuick(open, "week", now)).toBe(true);
    expect(matchesQuick({ ...open, dueDateIso: "2026-12-22T00:00:00Z" }, "week", now)).toBe(false);
    expect(matchesQuick({ ...open, dueDateIso: "2026-12-14T00:00:00Z" }, "week", now)).toBe(false);
    expect(matchesQuick({ ...open, dueDateIso: "2026-12-14T00:00:00Z" }, "late", now)).toBe(true);
    expect(matchesQuick({ status: "completed", dueDateIso: "2026-12-01T00:00:00Z" }, "late", now)).toBe(false);
  });
});
