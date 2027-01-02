import { localDateStr } from "@/modules/report_task/lib/now";

/** ส่วนคำนวณของคำตอบ AI เรื่องลาและลงเวลา — ใช้ร่วมกันระหว่าง Boss และพนักงาน */
const DAY = 86_400_000;
const isDay = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
const shift = (day: string, days: number) => localDateStr(new Date(Date.parse(`${day}T12:00:00`) + days * DAY));

/** ช่วงวันของใบลา — ลาล่วงหน้าได้ จึงไม่ตัดที่วันนี้ (ต่างจากข้อมูลอื่นที่มีแค่อดีต) · ไม่ระบุ = ย้อน 30 วันถึงอีก 180 วัน */
export function leaveSpan(a: { from?: unknown; to?: unknown }, today: string): { from: string; to: string } {
  const from = isDay(a.from) ? a.from : shift(isDay(a.to) && a.to < today ? a.to : today, -30);
  let to = isDay(a.to) ? a.to : shift(from > today ? from : today, 180);
  if (to < from) to = from;
  const max = shift(from, 730);
  return { from, to: to > max ? max : to };
}

export interface AttendanceRow {
  work_date: string;
  actual_in_at: string | null;
  actual_out_at: string | null;
  late_minutes: number;
  absence_minutes: number;
  is_on_leave: boolean;
  is_holiday: boolean;
  is_rest_day: boolean;
}

export const emptyAttendance = () => ({
  workDays: 0, lateDays: 0, lateMinutes: 0, absentDays: 0, noCheckIn: 0, noCheckOut: 0, leaveDays: 0,
  lateDates: [] as string[], absentDates: [] as string[], noCheckInDates: [] as string[], noCheckOutDates: [] as string[],
});

export function addAttendance(x: ReturnType<typeof emptyAttendance>, r: AttendanceRow): void {
  if (r.is_on_leave) x.leaveDays++;
  else if (!r.is_holiday && !r.is_rest_day) {
    x.workDays++;
    if (r.late_minutes > 0) { x.lateDays++; x.lateMinutes += r.late_minutes; x.lateDates.push(r.work_date); }
    if (r.absence_minutes > 0 && !r.actual_in_at) { x.absentDays++; x.absentDates.push(r.work_date); }
    else if (!r.actual_in_at) { x.noCheckIn++; x.noCheckInDates.push(r.work_date); }
    else if (!r.actual_out_at) { x.noCheckOut++; x.noCheckOutDates.push(r.work_date); }
  }
}
