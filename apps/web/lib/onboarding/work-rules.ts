/** กติกาล้วน ๆ ของการตั้งเวลาทำงานและขึ้นทะเบียน (ไม่แตะฐานข้อมูล) — มีเทสต์ที่ modules/__tests__/onboarding-work-rules.test.ts */

const BKK = "Asia/Bangkok";
export const bangkokToday = (now = new Date()): string => new Intl.DateTimeFormat("en-CA", { timeZone: BKK }).format(now);
export const addDays = (ymd: string, n: number): string => new Date(Date.parse(`${ymd}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
export const isYmd = (v: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && addDays(v, 0) === v;
export const minutesOf = (hhmm: string): number => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
export const isHm = (v: string): boolean => /^([01]\d|2[0-3]):[0-5]\d$/.test(v);

function bangkokMinutes(now: Date): number {
  const [h, m] = new Intl.DateTimeFormat("en-GB", { timeZone: BKK, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(now).split(":");
  return Number(h) * 60 + Number(m);
}

/** ก่อนเข้างานกี่นาทีที่ยังถือว่ามาทันวันแรก */
const HEAD_START_MIN = 15;

/**
 * กะเริ่มมีผลวันไหน — ห้ามย้อนหลัง (ระบบหักคะแนนดูย้อน 31 วัน) และวันแรกที่สมัครหลังเวลาเข้างานต้องไม่กลายเป็นสาย/ขาด
 * freeToday = วันนี้ลงเวลาได้แต่ยังไม่คิดสาย กะจริงเริ่มพรุ่งนี้
 */
export function shiftStart(hiredOn: string, start: string, now = new Date()): { from: string; freeToday: boolean } {
  const today = bangkokToday(now);
  if (hiredOn > today) return { from: hiredOn, freeToday: false };
  const inTime = bangkokMinutes(now) <= minutesOf(start) - HEAD_START_MIN;
  return inTime ? { from: today, freeToday: false } : { from: addDays(today, 1), freeToday: true };
}

const DAY_FIELDS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"] as const;

/** กะเดียวกางเป็น 7 วัน วันหยุดประจำสัปดาห์ใช้กะวันหยุด */
export function weekPattern(shiftId: string, restShiftId: string | null | undefined, daysOff: number[]): Record<string, string> {
  return Object.fromEntries(DAY_FIELDS.map((d, i) => [`${d}_shift_id`, daysOff.includes(i) && restShiftId ? restShiftId : shiftId]));
}

/** "พลอย ใจดี" → ชื่อ / นามสกุล · มีคำเดียว = ยังไม่รู้นามสกุล */
export function splitName(full: string): { firstName: string; lastName: string } {
  const parts = full.trim().split(/\s+/);
  return { firstName: parts[0] ?? "", lastName: parts.slice(1).join(" ") };
}

/** ทะเบียนบังคับให้มีนามสกุล — ยังไม่รู้ใส่ขีดไว้ หน้าตรวจรายชื่อโชว์เป็นช่องว่างให้กรอก */
export const NO_LAST_NAME = "-";

/** วันเริ่มงานที่รับได้: ไม่เก่ากว่า 60 ปี ไม่ล่วงหน้าเกิน 1 ปี */
export function hiredOnError(hiredOn: string, now = new Date()): string | null {
  if (!isYmd(hiredOn)) return "เลือกวันเริ่มงานให้ครบ วัน เดือน ปี";
  const today = bangkokToday(now);
  if (hiredOn > addDays(today, 366)) return "วันเริ่มงานไกลเกินไป ตรวจปีอีกครั้ง";
  if (hiredOn < addDays(today, -366 * 60)) return "วันเริ่มงานเก่าเกินไป ตรวจปีอีกครั้ง";
  return null;
}
