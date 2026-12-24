import type { CalendarEvent } from "@/modules/report_task/types";

/** YYYY-MM-DD ของวันถัดไป */
function nextYmd(ymd: string): string {
  const d = new Date(`${ymd}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return "";
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/**
 * ดัชนีรายการตามวัน — เดิมทุกช่องวัน (35–42 ช่อง) ไล่รายการทั้งหมดใหม่สองรอบ
 * ลำดับและกติกาวันสิ้นสุด (ไม่รวมวันสิ้นสุด) เหมือนเดิมทุกอย่าง
 */
export function buildDayIndex(events: CalendarEvent[]) {
  const holidays: CalendarEvent[] = [];
  const single = new Map<string, { i: number; e: CalendarEvent }[]>();
  const spans: { i: number; e: CalendarEvent; start: string; end: string }[] = [];

  events.forEach((e, i) => {
    if (e.type === "holiday") {
      holidays.push(e);
      return;
    }
    const start = e.start.slice(0, 10);
    const end = e.end ? e.end.slice(0, 10) : start;
    if (end <= start || end === nextYmd(start)) {
      const list = single.get(start);
      if (list) list.push({ i, e });
      else single.set(start, [{ i, e }]);
    } else {
      spans.push({ i, e, start, end });
    }
  });

  return {
    holidayOn: (ymd: string): CalendarEvent | undefined =>
      holidays.find((e) => ymd >= e.start.slice(0, 10) && ymd < e.end.slice(0, 10)),
    itemsOn: (ymd: string): CalendarEvent[] => {
      const own = single.get(ymd) ?? [];
      const over = spans.filter((s) => ymd >= s.start && ymd < s.end);
      if (over.length === 0) return own.map((x) => x.e);
      return [...own, ...over].sort((a, b) => a.i - b.i).map((x) => x.e);
    },
  };
}

/** ช่วงที่ตารางเดือนวาดจริง (อาทิตย์–เสาร์เต็มสัปดาห์) — ตรงกับที่ FullCalendar แจ้งหลัง mount จึงไม่ต้องวาดซ้ำ */
export function monthGridRange(date: Date): { start: Date; end: Date; weeks: number } {
  const y = date.getFullYear();
  const m = date.getMonth();
  const lead = new Date(y, m, 1).getDay();
  const weeks = Math.ceil((lead + new Date(y, m + 1, 0).getDate()) / 7);
  return { start: new Date(y, m, 1 - lead), end: new Date(y, m, 1 - lead + weeks * 7), weeks };
}

/** ช่วงเวลาเดิมหรือไม่ — เทียบค่าเวลา ไม่ใช่ตัวอ้างอิงของ Date */
export function sameRange(a: { start: Date; end: Date }, b: { start: Date; end: Date }): boolean {
  return a.start.getTime() === b.start.getTime() && a.end.getTime() === b.end.getTime();
}
