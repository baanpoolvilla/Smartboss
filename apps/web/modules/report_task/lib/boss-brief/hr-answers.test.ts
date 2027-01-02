import { expect, test } from "vitest";
import { addAttendance, emptyAttendance, leaveSpan } from "./hr-answers";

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
