/** กติกาค่าบริการ (ฟังก์ชันล้วน ทดสอบได้) */
export interface BillingConfig {
  promptPayId: string;
  pricePerMonth: number;
}

export const MONTH_CHOICES = [1, 3, 6, 12] as const;

/** ไม่ตั้งทั้งสองค่า = ระบบค่าบริการปิด ลูกค้าไม่เห็นอะไรเลย */
export function billingConfig(env: Record<string, string | undefined> = process.env): BillingConfig | null {
  const promptPayId = env.BILLING_PROMPTPAY_ID?.trim() ?? "";
  const pricePerMonth = Number(env.BILLING_PRICE_PER_MONTH);
  return promptPayId && pricePerMonth > 0 ? { promptPayId, pricePerMonth } : null;
}

/** เก็บเงินเฉพาะบริษัทที่สมัครเองจากหน้าเว็บ — บริษัทที่ทีมเราเปิดให้ (รวมของเราเอง) ไม่เกี่ยว */
export const isBillableOrg = (org: { signupSource: string | null }) => org.signupSource === "self";

export function addMonths(from: Date, months: number): Date {
  const d = new Date(from);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d;
}

/** ต่ออายุจากวันที่ไกลสุดของ: วันนี้ / วันหมดอายุเดิม / วันหมดทดลองใช้ — จ่ายก่อนกำหนดไม่เสียวัน */
export function nextPaidUntil(now: Date, months: number, paidUntil: Date | null, trialEndsAt: Date | null): Date {
  const start = [now, paidUntil, trialEndsAt].reduce<Date>((a, b) => (b && b > a ? b : a), now);
  return addMonths(start, months);
}
