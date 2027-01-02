import { expect, test } from "vitest";
import { MAX_HR_CHARS, addAttendance, compactAttendance, emptyAttendance, groupLeave, leaveSpan, shortDates, splitPayload, splitWorkers } from "./hr-answers";

test("ใบลาล่วงหน้าไม่ถูกตัดที่วันนี้", () => {
  expect(leaveSpan({}, "2027-01-02")).toEqual({ from: "2026-12-03", to: "2027-07-01" });
  expect(leaveSpan({ from: "2027-01-01", to: "2027-01-31" }, "2027-01-02")).toEqual({ from: "2027-01-01", to: "2027-01-31" });
  expect(leaveSpan({ to: "2026-10-31" }, "2027-01-02")).toEqual({ from: "2026-10-01", to: "2026-10-31" });
  expect(leaveSpan({ from: "2027-09-01" }, "2027-01-02").to).toBe("2028-02-28");
});

test("สรุปลงเวลาบอกวันที่ที่ลืมลงเวลาออกและขาด", () => {
  const x = emptyAttendance();
  const base = { late_minutes: 0, absence_minutes: 0, is_on_leave: false, is_holiday: false, is_rest_day: false };
  addAttendance(x, { ...base, work_date: "2026-12-29", actual_in_at: "a", actual_out_at: null });
  addAttendance(x, { ...base, work_date: "2026-12-30", actual_in_at: null, actual_out_at: null, absence_minutes: 480 });
  expect(x.noCheckOutDates).toEqual(["2026-12-29"]);
  expect(x.absentDates).toEqual(["2026-12-30"]);
});

test("ย่อวันที่เป็นช่วง", () => {
  expect(shortDates(["2026-12-05", "2026-12-03", "2026-12-06", "2027-01-02"])).toBe("2026-12: 3,5-6 · 2027-01: 2");
});

test("บริษัทใหญ่: คนและใบลาทั้งหมดอยู่ในข้อมูลที่ส่งให้ AI ไม่ถูกตัด", () => {
  const days = Array.from({ length: 31 }, (_, i) => `2026-12-${String(i + 1).padStart(2, "0")}`);
  const people = Array.from({ length: 40 }, (_, n) => ({ name: `พนักงาน นามสกุลยาวพอประมาณ ${n}`, ...emptyAttendance(), workDays: 22, lateDays: n % 3, lateMinutes: n % 3 * 7, lateDates: days.slice(0, n % 3), noCheckOut: 4, noCheckOutDates: [days[3]!, days[9]!, days[15]!, days[21]!] }));
  expect(JSON.stringify(compactAttendance(people)).length).toBeLessThan(MAX_HR_CHARS - 500);
  const leaves = Array.from({ length: 150 }, (_, i) => ({ name: `พนักงาน นามสกุลยาวพอประมาณ ${i % 30}`, type: i % 2 ? "Day-Off" : "Holiday", status: "APPROVED", from: days[i % 31]!, to: days[i % 31]! }));
  const groups = groupLeave(leaves);
  expect(groups.length).toBeLessThanOrEqual(60);
  expect(JSON.stringify(groups).length).toBeLessThan(MAX_HR_CHARS - 500);
});

test("คนงานแยกจากพนักงานและแบ่งตามโซน", () => {
  const places = { places: [{ id: "p1", name: "พัทยา" }], of: { w1: "p1" } };
  const { staff, zones } = splitWorkers(["s1", "w1", "w2"], (x) => x, new Set(["w1", "w2"]), places);
  expect(staff).toEqual(["s1"]);
  expect(zones).toEqual([{ zone: "พัทยา", rows: ["w1"] }, { zone: "ยังไม่ได้ระบุโซน", rows: ["w2"] }]);
  expect(splitWorkers(["s1"], (x) => x, new Set(), places).zones).toEqual([]);
});

test("ข้อมูลยาวเกินเพดานบอกว่าตัดไปกี่รายการ", () => {
  const out = splitPayload("n", Array.from({ length: 50 }, () => "x".repeat(20)), [], 600);
  expect(out.length).toBeLessThanOrEqual(600);
  expect(out).toContain("ไม่ได้แสดง");
});
