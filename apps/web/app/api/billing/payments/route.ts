import { requireOrg } from "@smartboss/auth";
import { z } from "zod";

import { billingCaller, failureResponse } from "@/lib/billing/api";
import { billingStatus } from "@/lib/billing/data";
import { promptPayPayload } from "@/lib/billing/promptpay";
import { payableTotal, vatSettings } from "@/lib/billing/receipt";
import { billingConfig, billingPrice, MAX_MONTHS, yearlyDiscountPercent } from "@/lib/billing/rules";
import { startCardPayment } from "@/lib/billing/service";
import { publicOrigin } from "@/lib/google-oauth";

export const dynamic = "force-dynamic";

/** ประวัติการชำระค่าบริการของบริษัท (ใหม่สุดก่อน · สูงสุด 36 รายการ) พร้อมเลขที่และลิงก์ใบเสร็จของรายการที่ชำระแล้ว */
export async function GET() {
  const caller = await billingCaller(await requireOrg().catch(() => null));
  if ("response" in caller) return caller.response;
  const { payments } = await billingStatus(caller.session.orgId);
  return Response.json({
    items: payments.map((p) => ({
      id: p.id,
      months: p.months,
      amount: Number(p.amount),
      status: p.status,
      channel: p.slipUrl ? "promptpay_slip" : "card",
      note: p.note,
      createdAt: p.createdAt,
      paidUntil: p.paidUntil,
      receiptNo: p.receiptNo,
      receiptUrl: p.status === "approved" ? `/billing/receipt/${p.id}` : null,
    })),
  });
}

const createSchema = z.object({
  months: z.number().int().min(1).max(MAX_MONTHS),
  method: z.enum(["card", "promptpay"]),
});

/**
 * เริ่มชำระค่าบริการ
 *  - method "card": สร้างรายการรอชำระ + คืน checkoutUrl ของ Stripe (บัตร/พร้อมเพย์ออนไลน์) — ผลชำระกลับมาทาง /api/webhooks/stripe แล้วต่ออายุให้เอง
 *  - method "promptpay": คืนยอดและข้อมูล QR พร้อมเพย์ — โอนแล้วส่งสลิปที่ POST /api/billing/slip
 */
export async function POST(request: Request) {
  const caller = await billingCaller(await requireOrg().catch(() => null));
  if ("response" in caller) return caller.response;
  const body = createSchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return Response.json({ error: "ข้อมูลไม่ถูกต้อง", issues: body.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })) }, { status: 400 });
  const { months, method } = body.data;

  if (method === "card") {
    const origin = publicOrigin(request.headers, process.env.NEXT_PUBLIC_APP_ORIGIN ?? new URL(request.url).origin);
    const started = await startCardPayment(caller.session, { months, origin });
    if (!started.ok) return failureResponse(started);
    return Response.json({ method, months, paymentId: started.paymentId, amount: started.amount, currency: "THB", checkoutUrl: started.checkoutUrl }, { status: 201 });
  }
  const config = billingConfig();
  if (!config) return Response.json({ error: "ยังไม่เปิดรับโอนพร้อมเพย์", code: "closed" }, { status: 404 });
  const amount = payableTotal(billingPrice(), months, yearlyDiscountPercent(), vatSettings());
  return Response.json({ method, months, amount, currency: "THB", promptPayPayload: promptPayPayload(config.promptPayId, amount), next: "POST /api/billing/slip (multipart: months, slip)" });
}
