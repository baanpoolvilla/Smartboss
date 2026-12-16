import { bangkokDay, scorePeriodRange, type ScorePeriodConfig } from "@/lib/score-period";

/** รอบเกรดของปีปฏิทิน `year` (ค.ศ.) ที่เลือกดูสรุปได้ — เริ่มนับคะแนนแล้ว และไม่ใช่รอบในอนาคต */
export function summarizableMonths(config: ScorePeriodConfig, year: number, currentMonth: string, scoringStart: Date | null): string[] {
  return Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, "0")}`).filter(
    (m) => m <= currentMonth && (!scoringStart || scorePeriodRange(config, m).to >= scoringStart),
  );
}

export interface SummaryRow {
  userId: string;
  name: string;
  /** คะแนนรายรอบ — ไม่มีคีย์ = รอบนั้นยังไม่ได้เข้างาน (ไม่เอามาเฉลี่ย) */
  byMonth: Record<string, { score: number; grade: string }>;
  months: number;
  sum: number;
  /** คะแนนเฉลี่ยต่อรอบ ปัดทศนิยม 1 ตำแหน่ง · null = ไม่มีรอบที่นับได้ */
  average: number | null;
}

/**
 * รวมคะแนนหลายรอบเป็นตารางสรุป — ทุกรอบเริ่มที่คะแนนตั้งต้นใหม่ จึงตัดเกรดสรุปจาก "คะแนนเฉลี่ย"
 * คนที่บัญชีสร้างหลังรอบนั้นจบ ไม่นับรอบนั้น (ไม่งั้นคนเข้าใหม่ได้ 100 ฟรีทุกเดือนก่อนมาทำงาน)
 */
export function summarizeScores(
  config: ScorePeriodConfig,
  perMonth: { month: string; cards: { userId: string; name: string; score: number; grade: string }[] }[],
  joinedAt: Map<string, Date>,
): SummaryRow[] {
  const rows = new Map<string, SummaryRow>();
  for (const { month, cards } of perMonth) {
    const lastDay = bangkokDay(scorePeriodRange(config, month).to);
    for (const c of cards) {
      let row = rows.get(c.userId);
      if (!row) rows.set(c.userId, (row = { userId: c.userId, name: c.name, byMonth: {}, months: 0, sum: 0, average: null }));
      const joined = joinedAt.get(c.userId);
      if (joined && bangkokDay(joined) > lastDay) continue;
      row.byMonth[month] = { score: c.score, grade: c.grade };
      row.months += 1;
      row.sum += c.score;
    }
  }
  for (const row of rows.values()) if (row.months > 0) row.average = Math.round((row.sum / row.months) * 10) / 10;
  return [...rows.values()].sort((a, b) => (a.average ?? Infinity) - (b.average ?? Infinity) || a.name.localeCompare(b.name, "th"));
}
