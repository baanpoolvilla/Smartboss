import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * รับค่าบริการด้วยบัตรและพร้อมเพย์ผ่าน Stripe Checkout (TOR แถว 21, 105) — ปิดจนกว่าจะตั้งกุญแจทั้งสองตัวใน env
 *   STRIPE_SECRET_KEY      กุญแจฝั่งเซิร์ฟเวอร์ (sk_...)
 *   STRIPE_WEBHOOK_SECRET  รหัสตรวจลายเซ็นของ webhook (whsec_...) — ตั้ง endpoint ที่ Stripe เป็น /api/webhooks/stripe
 * ไม่ใช้ SDK: เรียก REST ตรง ๆ เพื่อไม่เพิ่ม dependency
 */
export interface StripeConfig {
  secretKey: string;
  webhookSecret: string;
}

export function stripeConfig(env: Record<string, string | undefined> = process.env): StripeConfig | null {
  const secretKey = env.STRIPE_SECRET_KEY?.trim() ?? "";
  const webhookSecret = env.STRIPE_WEBHOOK_SECRET?.trim() ?? "";
  return secretKey && webhookSecret ? { secretKey, webhookSecret } : null;
}

/** ตรวจ header Stripe-Signature (t=เวลา,v1=ลายเซ็น) กับตัวคำขอดิบ · เวลาห่างเกิน 5 นาทีไม่รับ (กันยิงซ้ำ) */
export function verifyStripeSignature(rawBody: string, header: string | null, secret: string, nowSec = Math.floor(Date.now() / 1000), toleranceSec = 300): boolean {
  if (!header) return false;
  const parts = header.split(",").map((p) => p.trim().split("=") as [string, string]);
  const t = parts.find(([k]) => k === "t")?.[1];
  const signatures = parts.filter(([k]) => k === "v1").map(([, v]) => v);
  if (!t || signatures.length === 0 || !/^\d+$/.test(t) || Math.abs(nowSec - Number(t)) > toleranceSec) return false;
  const expected = createHmac("sha256", secret).update(`${t}.${rawBody}`).digest();
  return signatures.some((s) => {
    const got = Buffer.from(s, "hex");
    return got.length === expected.length && timingSafeEqual(got, expected);
  });
}

export type StripeOutcome =
  | { kind: "paid"; paymentId: string; orgId: string; amountSatang: number; currency: string; ref: string }
  | { kind: "failed"; paymentId: string; orgId: string; reason: string }
  | { kind: "ignore" };

/** แปลงเหตุการณ์จาก Stripe เป็นผลชำระของเรา — ไม่รู้จัก/ไม่ใช่ของเรา = ignore */
export function stripeOutcome(event: unknown): StripeOutcome {
  const e = (event ?? {}) as { type?: string; data?: { object?: Record<string, unknown> } };
  const o = e.data?.object;
  const meta = (o?.metadata ?? {}) as Record<string, string | undefined>;
  const paymentId = meta.payment_id;
  const orgId = meta.org_id;
  if (!o || !paymentId || !orgId) return { kind: "ignore" };
  const sessionId = String(o.id ?? "");
  if (e.type === "checkout.session.completed" || e.type === "checkout.session.async_payment_succeeded") {
    // พร้อมเพย์/ช่องทางที่จ่ายทีหลัง: completed มาก่อนแต่ยังไม่จ่าย (unpaid) — รอ async_payment_succeeded
    if (o.payment_status !== "paid" || !sessionId) return { kind: "ignore" };
    return { kind: "paid", paymentId, orgId, amountSatang: Number(o.amount_total), currency: String(o.currency ?? "").toLowerCase(), ref: sessionId };
  }
  if (e.type === "checkout.session.expired") return { kind: "failed", paymentId, orgId, reason: "หมดเวลาชำระ" };
  if (e.type === "checkout.session.async_payment_failed") return { kind: "failed", paymentId, orgId, reason: "ชำระเงินไม่สำเร็จ" };
  return { kind: "ignore" };
}

/** สร้างหน้าชำระเงินของ Stripe · คืนลิงก์ให้พาลูกค้าไป */
export async function createCheckout(
  config: StripeConfig,
  input: { paymentId: string; orgId: string; months: number; amountBaht: number; successUrl: string; cancelUrl: string; productName?: string; expiresInSec?: number },
  fetchImpl: typeof fetch = fetch,
): Promise<{ id: string; url: string }> {
  const body = new URLSearchParams({
    mode: "payment",
    success_url: input.successUrl,
    cancel_url: input.cancelUrl,
    client_reference_id: input.paymentId,
    "payment_method_types[0]": "card",
    "payment_method_types[1]": "promptpay",
    "line_items[0][quantity]": "1",
    "line_items[0][price_data][currency]": "thb",
    "line_items[0][price_data][unit_amount]": String(Math.round(input.amountBaht * 100)),
    "line_items[0][price_data][product_data][name]": `ค่าบริการ ${input.productName || "SmartBoss"} ${input.months} เดือน`,
    "metadata[payment_id]": input.paymentId,
    "metadata[org_id]": input.orgId,
    expires_at: String(Math.floor(Date.now() / 1000) + (input.expiresInSec ?? 3600)),
  });
  const res = await fetchImpl("https://api.stripe.com/v1/checkout/sessions", {
    method: "POST",
    headers: { Authorization: `Bearer ${config.secretKey}`, "Content-Type": "application/x-www-form-urlencoded", "Idempotency-Key": `billing-${input.paymentId}` },
    body,
    signal: AbortSignal.timeout(20_000),
  });
  const json = (await res.json().catch(() => ({}))) as { id?: string; url?: string; error?: { message?: string } };
  if (!res.ok || !json.id || !json.url) throw new Error(`stripe: ${res.status} ${json.error?.message ?? ""}`.trim());
  return { id: json.id, url: json.url };
}
