import { daysUntil, graceEndsAt } from "./entitlement";

/** ขั้นเตือน = จำนวนวันที่เหลือ · 0 = หมดแล้วแต่ยังอยู่ในช่วงผ่อนผัน */
export type TrialStage = 7 | 3 | 1 | 0;

/** ถึงขั้นไหนแล้ว — null = ยังไม่ถึงเวลาเตือน หรือเลยช่วงผ่อนผันไปแล้ว */
export function trialStage(trialEndsAt: Date, now = new Date()): TrialStage | null {
  if (trialEndsAt <= now) return graceEndsAt(trialEndsAt) > now ? 0 : null;
  const left = daysUntil(trialEndsAt, now);
  return left <= 1 ? 1 : left <= 3 ? 3 : left <= 7 ? 7 : null;
}

export const thaiDateTime = (d: Date) => {
  const zone = { timeZone: "Asia/Bangkok" } as const;
  return `${d.toLocaleDateString("th-TH", { ...zone, weekday: "long", day: "numeric", month: "long" })} เวลา ${d.toLocaleTimeString("th-TH", { ...zone, hour: "2-digit", minute: "2-digit" })} น.`;
};

/** ข้อความเดียวกันทั้งการ์ดหน้าหลัก กระดิ่ง และอีเมล */
export function trialMessage(stage: TrialStage, trialEndsAt: Date, daysLeft: number = stage): { title: string; body: string } {
  if (stage === 0) return { title: "หมดช่วงใช้ฟรีแล้ว", body: `ทีมยังใช้ได้ถึง${thaiDateTime(graceEndsAt(trialEndsAt))} จ่ายก่อนเวลานี้เพื่อใช้ต่อ ข้อมูลอยู่ครบ` };
  if (stage === 1) return { title: "ใช้ฟรีได้อีกไม่ถึง 1 วัน", body: `หมด${thaiDateTime(trialEndsAt)} จ่ายวันนี้ ทีมใช้ต่อได้ไม่สะดุด` };
  return { title: `ใช้ฟรีได้อีก ${daysLeft} วัน`, body: `ถึง${thaiDateTime(trialEndsAt)}` };
}
