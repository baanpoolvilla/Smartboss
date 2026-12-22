/** กติกาค่าบริการ (ฟังก์ชันล้วน ทดสอบได้) */
export interface BillingConfig {
  promptPayId: string;
  pricePerMonth: number;
}

export const MONTH_CHOICES = [1, 3, 6, 12] as const;
/** ส่วนลดเมื่อจ่ายครบปีขึ้นไป (%) — ตั้งที่หน้าตั้งค่าแพลตฟอร์ม · 0 = ไม่มีส่วนลด */
export function yearlyDiscountPercent(env: Record<string, string | undefined> = process.env): number {
  const n = Number(env.BILLING_YEARLY_DISCOUNT_PERCENT);
  return Number.isFinite(n) && n > 0 && n <= 50 ? n : 0;
}

/** ยอดที่ต้องชำระ (บาท ปัดเป็นสตางค์) — ส่วนลดใช้กับ 12 เดือนขึ้นไป · ทุกที่ (หน้าจอ สลิป บัตร) ต้องเรียกตัวนี้ตัวเดียว */
export function billingAmount(pricePerMonth: number, months: number, discountPercent = 0): number {
  const off = months >= 12 ? discountPercent : 0;
  return Math.round(pricePerMonth * months * (100 - off)) / 100;
}

/** จำนวนเดือนที่เลือกเองได้ — ตัวเลือกสำเร็จรูปข้างบนเป็นแค่ทางลัด */
export const MAX_MONTHS = 36;
export const isValidMonths = (n: number) => Number.isInteger(n) && n >= 1 && n <= MAX_MONTHS;

/** ไม่ตั้งทั้งสองค่า = ระบบค่าบริการปิด ลูกค้าไม่เห็นอะไรเลย */
export function billingConfig(env: Record<string, string | undefined> = process.env): BillingConfig | null {
  const promptPayId = env.BILLING_PROMPTPAY_ID?.trim() ?? "";
  const pricePerMonth = Number(env.BILLING_PRICE_PER_MONTH);
  return promptPayId && pricePerMonth > 0 ? { promptPayId, pricePerMonth } : null;
}

/** ราคาต่อเดือน — 0 = ปิดระบบค่าบริการ */
export function billingPrice(env: Record<string, string | undefined> = process.env): number {
  const n = Number(env.BILLING_PRICE_PER_MONTH);
  return n > 0 ? n : 0;
}

/** รับชำระด้วยบัตร/พร้อมเพย์ผ่าน Stripe ได้ไหม (ตั้งกุญแจครบ) — ใช้ร่วมกับสลิปพร้อมเพย์ได้ */
export function cardEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return Boolean(env.STRIPE_SECRET_KEY?.trim() && env.STRIPE_WEBHOOK_SECRET?.trim());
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

/**
 * ช่วงเวลาที่แต่ละการชำระครอบคลุม — คำนวณซ้ำด้วยกติกาเดียวกับ nextPaidUntil
 * (เริ่มจากวันที่ไกลสุดของ: วันที่อนุมัติ / วันหมดอายุเดิม / วันหมดทดลองใช้) เรียงจากเก่าไปใหม่
 */
export function coveragePeriods(
  payments: { id: string; months: number; decidedAt: Date | null; paidUntil: Date | null }[],
  trialEndsAt: Date | null,
): { id: string; months: number; paidAt: Date; from: Date; to: Date }[] {
  const done = payments
    .filter((p): p is typeof p & { decidedAt: Date; paidUntil: Date } => p.decidedAt !== null && p.paidUntil !== null)
    .sort((a, b) => a.decidedAt.getTime() - b.decidedAt.getTime());
  let prev: Date | null = null;
  return done.map((p) => {
    const from = [p.decidedAt, prev, trialEndsAt].reduce<Date>((a, b) => (b && b > a ? b : a), p.decidedAt);
    if (!prev || p.paidUntil > prev) prev = p.paidUntil;
    return { id: p.id, months: p.months, paidAt: p.decidedAt, from, to: p.paidUntil };
  });
}

/** สถานะการใช้งานของบริษัท ณ เวลา now — ใช้กับหน้าที่ทีมแพลตฟอร์มดูลูกค้า */
export function subscriptionState(paidUntil: Date | null, trialEndsAt: Date | null, now = new Date()) {
  const active = !!paidUntil && paidUntil > now;
  const trial = !active && !!trialEndsAt && trialEndsAt > now;
  const until = active ? paidUntil : trial ? trialEndsAt : (paidUntil ?? trialEndsAt);
  const state: "active" | "trial" | "expired" | "none" = active ? "active" : trial ? "trial" : until ? "expired" : "none";
  const msLeft = until && (active || trial) ? Math.max(0, until.getTime() - now.getTime()) : null;
  return { state, until, msLeft };
}
