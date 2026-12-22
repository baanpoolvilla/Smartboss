import { NextResponse, type NextRequest } from "next/server";
import { audit } from "@smartboss/auth";
import { prisma } from "@smartboss/database";

import { approvePayment, rejectPayment } from "@/lib/billing/data";
import { stripeConfig, stripeOutcome, verifyStripeSignature } from "@/lib/billing/stripe";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Stripe → SmartBoss: ผลชำระค่าบริการ (TOR แถว 21, 105 "รับผลชำระเงิน")
 * ยืนยันด้วยลายเซ็นของ Stripe (STRIPE_WEBHOOK_SECRET) · อยู่ใต้ /api/webhooks/ ที่ proxy.ts ปล่อยผ่านโดยไม่ต้องมี session
 * ตอบ 200 = รับทราบแล้ว (รวมเหตุการณ์ที่ไม่เกี่ยวหรือส่งซ้ำ) · ตอบ 500 = ให้ Stripe ส่งมาใหม่
 */
export async function POST(req: NextRequest) {
  const config = stripeConfig();
  if (!config) return NextResponse.json({ ok: false }, { status: 404 });
  const raw = await req.text();
  if (!verifyStripeSignature(raw, req.headers.get("stripe-signature"), config.webhookSecret)) return NextResponse.json({ ok: false }, { status: 400 });

  let outcome;
  try {
    outcome = stripeOutcome(JSON.parse(raw));
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 });
  }
  if (outcome.kind === "ignore") return NextResponse.json({ ok: true });

  try {
    const row = await prisma.billingPayment.findFirst({ where: { id: outcome.paymentId, orgId: outcome.orgId } });
    if (!row || row.status !== "pending") return NextResponse.json({ ok: true }); // ไม่ใช่ของเรา หรือจัดการไปแล้ว (ส่งซ้ำ)

    if (outcome.kind === "failed") {
      await rejectPayment(row.orgId, row.id, outcome.reason);
      return NextResponse.json({ ok: true });
    }
    // ยอดต้องตรงกับที่เราตั้งไว้ตอนสร้างรายการ — ไม่ตรงไม่ต่ออายุให้เอง ปล่อยให้ทีมงานตรวจ
    if (outcome.currency !== "thb" || outcome.amountSatang !== Math.round(Number(row.amount) * 100)) {
      console.error("[billing] stripe amount mismatch", { paymentId: row.id, got: outcome.amountSatang, currency: outcome.currency });
      await prisma.billingPayment.updateMany({ where: { id: row.id, orgId: row.orgId, status: "pending" }, data: { note: "ได้รับเงินแต่ยอดไม่ตรง รอทีมงานตรวจ" } });
      return NextResponse.json({ ok: true });
    }
    const done = await approvePayment(row.orgId, row.id, { via: "gateway", transRef: `stripe:${outcome.ref}` });
    if (done) await audit({ userId: row.createdById, action: "BILLING_PAID_STRIPE", targetId: row.id, detail: { orgId: row.orgId, amountSatang: outcome.amountSatang } });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[billing] stripe webhook failed", error);
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
