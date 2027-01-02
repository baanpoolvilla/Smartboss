import { localDateStr } from "@/modules/report_task/lib/now";
import { groupByPlace, type Places } from "@/modules/daily_worker/lib/places";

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

/** ข้อมูลลาและลงเวลาของทั้งบริษัทต้องครบ ตัดครึ่งแล้วคำตอบผิด (ตกคน) — ให้ยาวกว่าเครื่องมืออื่น */
export const MAX_HR_CHARS = 16_000;

/** "2026-12-03","2026-12-05","2026-12-06","2027-01-02" → "2026-12: 3,5-6 · 2027-01: 2" */
export function shortDates(days: string[]): string {
  const months = new Map<string, number[]>();
  for (const d of [...new Set(days)].sort()) months.set(d.slice(0, 7), [...(months.get(d.slice(0, 7)) ?? []), Number(d.slice(8, 10))]);
  return [...months].map(([m, ds]) => {
    const parts: string[] = [];
    for (let i = 0; i < ds.length; ) {
      let j = i;
      while (j + 1 < ds.length && ds[j + 1] === ds[j]! + 1) j++;
      parts.push(j > i ? `${ds[i]}-${ds[j]}` : String(ds[i]));
      i = j + 1;
    }
    return `${m}: ${parts.join(",")}`;
  }).join(" · ");
}

/** ตัดช่องที่เป็นศูนย์/ว่างออกและย่อวันที่ — คนที่สายมากอยู่บนสุด */
export function compactAttendance(rows: ({ name?: string } & ReturnType<typeof emptyAttendance>)[]) {
  return [...rows]
    .sort((a, b) => b.lateDays - a.lateDays || b.absentDays - a.absentDays)
    .map(({ lateDates, absentDates, noCheckInDates, noCheckOutDates, ...n }) =>
      Object.fromEntries(
        Object.entries({ ...n, lateDates: shortDates(lateDates), absentDates: shortDates(absentDates), noCheckInDates: shortDates(noCheckInDates), noCheckOutDates: shortDates(noCheckOutDates) })
          .filter(([, v]) => v !== 0 && v !== "")
      )
    );
}

export interface LeaveLine { name: string; type: string; status: string; from: string; to: string; reason?: string }

/** ใบลาของคนเดียวกัน ประเภทและสถานะเดียวกัน รวมเป็นบรรทัดเดียว — เหตุผลเก็บเฉพาะใบที่รออนุมัติ */
export function groupLeave(list: LeaveLine[]) {
  const groups = new Map<string, { name: string; type: string; status: string; days: string[]; reasons: Set<string> }>();
  for (const l of list) {
    const key = `${l.name}|${l.type}|${l.status}`;
    const g = groups.get(key) ?? { name: l.name, type: l.type, status: l.status, days: [], reasons: new Set<string>() };
    for (let t = Date.parse(`${l.from}T12:00:00`), n = 0; t <= Date.parse(`${l.to}T12:00:00`) && n < 400; t += DAY, n++) g.days.push(localDateStr(new Date(t)));
    if (l.reason && l.status === "รออนุมัติ") g.reasons.add(l.reason);
    groups.set(key, g);
  }
  return [...groups.values()]
    .sort((a, b) => Number(b.status === "รออนุมัติ") - Number(a.status === "รออนุมัติ"))
    .map((g) => ({ name: g.name, type: g.type, status: g.status, count: new Set(g.days).size, days: shortDates(g.days), ...(g.reasons.size ? { reason: [...g.reasons].join(" · ") } : {}) }));
}

/** พนักงานกับคนงานเป็นคนละกลุ่ม · คนงานแบ่งตามโซน (สถานที่) ที่บริษัทตั้งไว้ */
export function splitWorkers<T>(rows: T[], empOf: (row: T) => string, workers: Set<string>, places: Places) {
  const staff = rows.filter((r) => !workers.has(empOf(r)));
  const theirs = rows.filter((r) => workers.has(empOf(r)));
  const zones = theirs.length === 0 ? [] : groupByPlace(places, theirs, empOf).map((g) => ({ zone: g.name ?? (g.id ? "ยังไม่ได้ระบุโซน" : "ไม่ได้แบ่งโซน"), rows: g.rows }));
  return { staff, zones };
}

export const SPLIT_RULE = "พนักงานกับคนงานเป็นคนละกลุ่ม ตอบแยกกัน (พนักงานก่อน แล้วคนงานแยกตามโซน) ห้ามรวมยอด · บอกชื่อให้ครบทุกคน รวมหลายคนในข้อเดียวได้";

/** ยาวเกินเพดาน = ตัดท้ายกลุ่มที่ยาวที่สุดทีละคน และบอกจำนวนที่ตัด */
export function splitPayload(note: string, staff: unknown[], zones: { zone: string; rows: unknown[] }[], max = MAX_HR_CHARS): string {
  const lists = [[...staff], ...zones.map((z) => [...z.rows])];
  let cut = 0;
  for (;;) {
    const out = JSON.stringify({
      note: `${note} · ${SPLIT_RULE}${cut ? ` · ข้อมูลยาวเกิน ไม่ได้แสดง ${cut} รายการ` : ""}`,
      พนักงาน: lists[0],
      ...(zones.length ? { คนงาน: zones.map((z, i) => ({ โซน: z.zone, รายการ: lists[i + 1] })) } : {}),
    });
    const longest = lists.reduce((a, b) => (b.length > a.length ? b : a));
    if (out.length <= max || longest.length <= 1) return out;
    longest.pop();
    cut++;
  }
}
