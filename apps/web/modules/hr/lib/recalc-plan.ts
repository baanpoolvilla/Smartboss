/**
 * รอบคำนวณผลลงเวลาตอนมีคนเปิดแท็บ "วันนี้" ควรคำนวณช่วงไหน (auto-recalculate.ts)
 *
 * เดิมคำนวณย้อน 30 วันของทุกคนทุก 5 นาที — ราว 45 วินาทีต่อรอบบนระบบจริง ระหว่างนั้นหน้าอื่นช้าลง
 * ตอนนี้ (ผู้ใช้อนุมัติ 27/12/2569): เมื่อวาน+วันนี้ ทุก 5 นาทีเหมือนเดิม · ย้อนเต็มช่วงชั่วโมงละครั้ง
 * แก้ข้อมูลวันเก่าที่ไม่ได้สั่งคำนวณเอง ตัวเลขจึงตามมาช้าสุด 1 ชั่วโมง
 * (การแก้ที่เรียก invalidateAttendanceThrottle ยังได้คำนวณเต็มช่วงในรอบถัดไปทันที)
 */
export const RECENT_EVERY_MS = 5 * 60_000;
export const FULL_EVERY_MS = 60 * 60_000;

export interface LastRun {
  at: number;
  fullAt: number;
  from: string;
  to: string;
}

const dayBefore = (iso: string) => new Date(Date.parse(`${iso}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);

/** null = เพิ่งคำนวณไป ข้ามได้ · ไม่งั้นคืนช่วงที่ต้องคำนวณ กับค่าที่ต้องจดไว้ */
export function planRecalc(prev: LastRun | undefined, from: string, to: string, now: number): { from: string; to: string; next: LastRun } | null {
  // เทียบสตริง ISO date ตรง ๆ ได้ เพราะรูปแบบ YYYY-MM-DD เรียงตามลำดับเวลาอยู่แล้ว
  if (prev && now - prev.at <= RECENT_EVERY_MS && prev.from <= from && prev.to >= to) return null;
  // ขอย้อนไกลกว่ารอบก่อน = มีวันที่ยังไม่เคยคำนวณ ต้องเต็มช่วง
  const full = !prev || now - prev.fullAt > FULL_EVERY_MS || from < prev.from;
  const recent = dayBefore(to);
  return {
    from: full || recent < from ? from : recent,
    to,
    next: { at: now, fullAt: full ? now : prev.fullAt, from, to },
  };
}
