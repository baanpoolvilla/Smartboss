/**
 * ตรรกะวันกำหนด PM — port 1:1 จาก supabase_service.dart (nextDueSlot / _addMonthsClamped)
 * ยึด anchor เป็นหลัก ไม่ให้วันดริฟต์ตามวันจบงาน
 */

export interface PmFreq {
  value: string;
  label: string;
  months: number | null;
  weekDays: number | null;
}

export const PM_FREQUENCIES: PmFreq[] = [
  { value: "weekly", label: "1 สัปดาห์", months: null, weekDays: 7 },
  { value: "biweekly", label: "2 สัปดาห์", months: null, weekDays: 14 },
  { value: "triweekly", label: "3 สัปดาห์", months: null, weekDays: 21 },
  { value: "monthly", label: "1 เดือน", months: 1, weekDays: null },
  { value: "bimonthly", label: "2 เดือน", months: 2, weekDays: null },
  { value: "quarterly", label: "3 เดือน", months: 3, weekDays: null },
  { value: "month4", label: "4 เดือน", months: 4, weekDays: null },
  { value: "month5", label: "5 เดือน", months: 5, weekDays: null },
  { value: "semiannual", label: "6 เดือน", months: 6, weekDays: null },
  { value: "month7", label: "7 เดือน", months: 7, weekDays: null },
  { value: "month8", label: "8 เดือน", months: 8, weekDays: null },
  { value: "month9", label: "9 เดือน", months: 9, weekDays: null },
  { value: "month10", label: "10 เดือน", months: 10, weekDays: null },
  { value: "month11", label: "11 เดือน", months: 11, weekDays: null },
  { value: "annual", label: "12 เดือน", months: 12, weekDays: null },
];

const LEGACY: Record<string, string> = {
  triweekly: "triweekly",
};

function freq(value: string): PmFreq {
  const v = LEGACY[value] ?? value;
  return PM_FREQUENCIES.find((f) => f.value === v) ?? PM_FREQUENCIES[3]!; // monthly
}

export function freqLabel(value: string): string {
  return freq(value).label;
}
export function freqMonths(value: string): number | null {
  return freq(value).months;
}
export function freqWeekDays(value: string): number | null {
  return freq(value).weekDays;
}
/**
 * จำนวนรอบต่อปีสูงสุด = จำนวนช่องที่ยังตกอยู่ในปีเดียวกันนับจากวันตั้งต้น
 *
 * ⚠ ปัด **ขึ้น** ไม่ใช่ลง — ทุก 7 เดือนได้ช่องที่เดือน 0 กับ 7 = 2 รอบ ไม่ใช่ 1
 * ตอนปัดลงจะได้ 1 แล้วโดนเงื่อนไข "> 1" ตัดทิ้ง กลายเป็นเลือกอะไรไม่ได้เลย
 * (ความถี่แบบสัปดาห์ไม่ใช้ระบบรอบต่อปี จึงคืน 0)
 */
export function maxRoundsPerYear(value: string): number {
  const m = freq(value).months;
  if (m == null) return 0;
  return Math.ceil(12 / m);
}

/**
 * ตัวเลือก "ทำกี่รอบต่อปี" ที่ให้ผลต่างจากแบบทำต่อเนื่องจริง ๆ
 *
 * ถ้า 12 หารด้วยความถี่ลงตัว (ทุก 3 เดือน → 4 รอบ) การทำครบทุกช่องคือแบบ
 * ต่อเนื่องอยู่แล้ว จึงตัดตัวเลือกสุดท้ายออกไม่ให้มีสองทางที่ผลเหมือนกัน
 * แต่ถ้าหารไม่ลงตัว (ทุก 7 เดือน → 25/2, 25/9 แล้ววนกลับ 25/2 ปีหน้า)
 * รอบสุดท้ายยังต่างจากต่อเนื่อง จึงต้องเลือกได้
 */
export function roundsPerYearOptions(value: string): number[] {
  const m = freq(value).months;
  if (m == null || m >= 12) return [];
  const max = maxRoundsPerYear(value);
  const last = 12 % m === 0 ? max - 1 : max;
  return Array.from({ length: Math.max(0, last) }, (_, i) => i + 1);
}

const MS_PER_DAY = 86_400_000;

function dateOnlyUTC(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}
function isAfter(a: Date, b: Date): boolean {
  return a.getTime() > b.getTime();
}

/** บวกเดือนโดยไม่ให้วันล้นเดือน (31/1 + 1 เดือน = 28/2) — port จาก _addMonthsClamped */
export function addMonthsClamped(d: Date, months: number): Date {
  const total = d.getUTCMonth() + months;
  const year = d.getUTCFullYear() + Math.floor(total / 12);
  const month = ((total % 12) + 12) % 12; // 0-based
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const day = Math.min(d.getUTCDate(), lastDay);
  return new Date(Date.UTC(year, month, day));
}

/**
 * คืนช่องเวลา (วันกำหนด) แรกที่อยู่ "หลัง" after โดยยึด anchor
 * roundsPerYear = จำนวนรอบต่อปี (null/<=0 = ต่อเนื่อง)
 */
export function nextDueSlot(
  anchor: Date,
  frequency: string,
  roundsPerYear: number | null,
  after: Date
): Date {
  const a = dateOnlyUTC(anchor);
  const x = dateOnlyUTC(after);

  const wd = freqWeekDays(frequency);
  if (wd != null) {
    let next = a;
    let guard = 0;
    while (!isAfter(next, x) && guard++ < 10000) {
      next = new Date(next.getTime() + wd * MS_PER_DAY);
    }
    return next;
  }

  const months = freqMonths(frequency) ?? 1;

  if (roundsPerYear == null || roundsPerYear <= 0) {
    let next = a;
    let k = 0;
    while (!isAfter(next, x) && k < 10000) {
      k++;
      next = addMonthsClamped(a, months * k);
    }
    return next;
  }

  for (let c = 0; c < 200; c++) {
    for (let i = 0; i < roundsPerYear; i++) {
      const d = addMonthsClamped(a, c * 12 + i * months);
      if (isAfter(d, x)) return d;
    }
  }
  return addMonthsClamped(a, 12);
}

/** เวลาไทยเร็วกว่า UTC 7 ชั่วโมง — ค่าคงที่เดียวของโมดูล ไม่ใช่กฎธุรกิจ */
const TH_OFFSET_MS = 7 * 60 * 60 * 1000;

/**
 * วันแบบไม่มีเวลา **ตามปฏิทินไทย** สำหรับเก็บลง @db.Date
 *
 * ⚠ ต้องเลื่อนเป็นเวลาไทยก่อนตัดเวลาทิ้ง เพราะเซิร์ฟเวอร์ production รันด้วย
 * เขตเวลา UTC — ช่างกดปิดงานตีสองของวันที่ 14 (= 19:00 UTC ของวันที่ 13)
 * ถ้าตัดตรง ๆ จะถูกบันทึกว่าทำวันที่ 13 แล้วรอบถัดไปก็เคลื่อนตามไปด้วย
 * (วันที่ผู้ใช้กรอกเองเป็นเที่ยงคืน UTC อยู่แล้ว บวก 7 ชม. ยังเป็นวันเดิม)
 */
export function toDateOnly(d: Date): Date {
  return dateOnlyUTC(new Date(d.getTime() + TH_OFFSET_MS));
}

/** บวกความถี่ 1 ช่วง (สัปดาห์ = บวกวัน, ที่เหลือ = บวกเดือนแบบไม่ล้นเดือน) */
export function addInterval(base: Date, frequency: string): Date {
  const b = dateOnlyUTC(base);
  const wd = freqWeekDays(frequency);
  if (wd != null) return new Date(b.getTime() + wd * MS_PER_DAY);
  return addMonthsClamped(b, freqMonths(frequency) ?? 1);
}

/**
 * ล็อกวันเองจากปฏิทิน — เก็บเป็น "MM-DD" ซ้ำทุกปี (เช่น ล้างแอร์ 3 ครั้ง: 03-03, 09-03, 12-03)
 * คืนเฉพาะค่าที่เป็นวันจริง (29 ก.พ. ใช้ได้ ปีไม่อธิกสุรทินเลื่อนเป็น 28) เรียงตามปฏิทิน ไม่ซ้ำ
 */
export function cleanFixedDates(input: readonly string[] | null | undefined): string[] {
  const out = new Set<string>();
  for (const v of input ?? []) {
    const m = /^(\d{2})-(\d{2})$/.exec(v);
    if (!m) continue;
    const mo = Number(m[1]);
    const d = Number(m[2]);
    if (mo < 1 || mo > 12 || d < 1) continue;
    if (d > new Date(Date.UTC(2024, mo, 0)).getUTCDate()) continue; // 2024 = ปีอธิกสุรทิน
    out.add(v);
  }
  return [...out].sort();
}

/** วันที่ล็อกไว้ของปี year (29 ก.พ. ในปีไม่อธิกสุรทิน = 28 ก.พ.) */
function fixedDatesInYear(fixed: string[], year: number): Date[] {
  return fixed.map((v) => {
    const mo = Number(v.slice(0, 2));
    const d = Number(v.slice(3, 5));
    const last = new Date(Date.UTC(year, mo, 0)).getUTCDate();
    return new Date(Date.UTC(year, mo - 1, Math.min(d, last)));
  });
}

/**
 * รอบถัดไปหลังล็อกวัน: วันที่ล็อกไว้วันแรกที่ตั้งแต่ today เป็นต้นไป และยังไม่มีใบของวันนั้น (taken = YYYY-MM-DD)
 * ใช้ตอนกดบันทึกวันจากปฏิทิน — รอบที่เปิดใบไปแล้วไม่ถูกเปิดซ้ำ
 */
export function firstLockedRound(fixed: string[], today: Date, taken: ReadonlySet<string> = new Set()): Date {
  const from = dateOnlyUTC(today);
  const slots = fixedSlotsBetween(fixed, from, addMonthsClamped(from, 36));
  return slots.find((d) => !taken.has(d.toISOString().slice(0, 10))) ?? nextFixedSlot(fixed, from);
}

/** วันที่ล็อกไว้วันแรกที่อยู่ "หลัง" after (ข้ามปีได้) — fixed ต้องผ่าน cleanFixedDates แล้ว */
export function nextFixedSlot(fixed: string[], after: Date): Date {
  const x = dateOnlyUTC(after);
  for (let y = x.getUTCFullYear(); y <= x.getUTCFullYear() + 2; y++) {
    for (const d of fixedDatesInYear(fixed, y)) if (isAfter(d, x)) return d;
  }
  return addMonthsClamped(x, 12); // ไม่มีทางถึง — fixed ว่างถูกกันไว้ก่อนเรียก
}

/** ทุกวันที่ล็อกไว้ในช่วง [from, to] (รวมปลาย) เรียงตามวัน — ใช้วาดบนปฏิทิน */
export function fixedSlotsBetween(fixed: string[], from: Date, to: Date): Date[] {
  const out: Date[] = [];
  const a = dateOnlyUTC(from);
  const b = dateOnlyUTC(to);
  for (let y = a.getUTCFullYear(); y <= b.getUTCFullYear(); y++) {
    for (const d of fixedDatesInYear(fixed, y)) if (!isAfter(a, d) && !isAfter(d, b)) out.push(d);
  }
  return out.sort((p, q) => p.getTime() - q.getTime());
}

/**
 * วันกำหนดของรอบถัดไป เมื่อรอบปัจจุบันเพิ่งถูกปิด (+ anchor ใหม่ที่ต้องเก็บ)
 *
 * ยึดวันที่ตั้งไว้เสมอ ปิดวันไหนรอบไม่ขยับ (ผู้ใช้ 4/11/2569 "ปิดวันไหนนับต่อไม่เอาแล้ว") — แทนกติกาเดิมที่ปิดช้าแล้วนับจากวันที่ทำจริง
 *   · ปิดตรงเวลาหรือก่อนกำหนด ⇒ รอบถัดจากวันกำหนดเดิม
 *   · ปิดช้า ⇒ ช่องแรกของแผนที่อยู่หลังวันปิด ใบถัดไปจะได้ไม่เลยกำหนดตั้งแต่เกิด
 *   · แผนที่ตั้งวันตกช่องของ anchor ไม่ได้ (ของเก่า/เปลี่ยนความถี่) ⇒ เริ่มช่องใหม่จากวันกำหนดปัจจุบัน
 *
 * โหมด "รอบต่อปี" ไม่แตะเลย (เหมือนเดิมทุกประการ) — ทั้งโหมดคือการตรึงช่อง
 * เวลาไว้กับปฏิทิน "3 รอบต่อปี" ต้องได้ 3 รอบในปีนั้นจริง ๆ ถ้าไปบังคับว่า
 * ช่องถัดไปต้องห่างจากวันที่ทำอย่างน้อย 1 ช่วงความถี่ การปิดงานช้าไป 2 สัปดาห์
 * จะทำให้ปีถัดไปหายไปทั้งรอบ ซึ่งผิดจากสิ่งที่บริษัทตกลงไว้ยิ่งกว่าเดิม
 */
export function nextDueAfterCompletion(
  pm: {
    anchorDate: Date | null;
    nextDueDate: Date;
    frequency: string;
    roundsPerYear: number | null;
    /** ล็อกวันเอง (MM-DD ซ้ำทุกปี) — มีค่า = ใช้แทนความถี่ทั้งหมด · ไม่ส่ง/ว่าง = เหมือนเดิมทุกประการ */
    fixedDates?: string[] | null;
  },
  completedOn: Date
): { nextDue: Date; anchor: Date } {
  const due = dateOnlyUTC(pm.nextDueDate);
  const done = toDateOnly(completedOn);
  const base = isAfter(done, due) ? done : due;

  // ล็อกวันเอง: รอบถัดไป = วันที่ล็อกไว้วันแรกหลังวันกำหนด/วันปิด (ปิดช้าก็ไม่ย้อนมาซ้ำวันเดิม)
  const fixed = cleanFixedDates(pm.fixedDates);
  if (fixed.length > 0) {
    return { nextDue: nextFixedSlot(fixed, base), anchor: dateOnlyUTC(pm.anchorDate ?? due) };
  }

  if (pm.roundsPerYear == null || pm.roundsPerYear <= 0) {
    // anchor ไม่ขยับตามรอบ — สิ้นเดือนจะได้ไม่หดตาม (31 ม.ค. → 28 ก.พ. → 31 มี.ค.)
    const set = dateOnlyUTC(pm.anchorDate ?? due);
    const dayBefore = new Date(due.getTime() - MS_PER_DAY);
    const start = nextDueSlot(set, pm.frequency, null, dayBefore).getTime() === due.getTime() ? set : due;
    return { nextDue: nextDueSlot(start, pm.frequency, null, base), anchor: start };
  }

  const anchor = dateOnlyUTC(pm.anchorDate ?? pm.nextDueDate);
  // ช่องถัดไปต้องห่างจากวันกำหนดของรอบที่เพิ่งจบอย่างน้อยครึ่งช่วงความถี่ — วันกำหนดไม่ตรง
  // ช่องของ anchor ได้ (แก้วันเอง / ดึงวันจาก ChangYai มาแต่ anchor เป็นของเดิม) เช่นกำหนด
  // 23/09 แต่ช่องอยู่ 28/09: ปิดงาน 25/09 เดิมได้รอบถัดไป 28/09 อีก 3 วัน ทั้งที่รอบคือ
  // 3 เดือน ("ล้างแอร์ประจำปี" เปิดใบใหม่ 3 วันหลังปิด) ช่อง 28/09 คือรอบเดียวกับที่เพิ่งทำ
  // ปิดช้าเกินครึ่งช่วงยังนับจากวันที่ทำจริงเหมือนเดิม (base ชนะ)
  const halfSpan = Math.floor((addInterval(due, pm.frequency).getTime() - due.getTime()) / 2);
  const floor = new Date(due.getTime() + halfSpan);
  const after = isAfter(base, floor) ? base : floor;
  return {
    nextDue: nextDueSlot(anchor, pm.frequency, pm.roundsPerYear, after),
    anchor,
  };
}

export type PmMode = "continuous" | "yearlyRounds" | "limitedCount";

export function pmMode(schedule: {
  totalRounds: number | null;
  roundsPerYear: number | null;
}): PmMode {
  if (schedule.totalRounds != null) return "limitedCount";
  if (schedule.roundsPerYear != null) return "yearlyRounds";
  return "continuous";
}

export const PM_MODE_LABEL: Record<PmMode, string> = {
  continuous: "ทำต่อเนื่อง",
  yearlyRounds: "ทำเป็นรอบต่อปี",
  limitedCount: "จำกัดจำนวนครั้ง",
};
