import { requireOrg } from "@smartboss/auth";

import { billingCaller } from "@/lib/billing/api";
import { billingStatus } from "@/lib/billing/data";
import { sellerInfo, vatSettings } from "@/lib/billing/receipt";
import { billingConfig, billingPrice, cardEnabled, MAX_MONTHS, yearlyDiscountPercent } from "@/lib/billing/rules";

export const dynamic = "force-dynamic";

/**
 * สถานะค่าบริการของบริษัท: ใช้งานได้ถึงเมื่อไหร่ เหลือกี่วัน ราคา ส่วนลด VAT และช่องทางที่รับชำระ
 * (TOR แถว 21 · เฉพาะผู้ดูแลบริษัทที่สมัครใช้งานเอง)
 */
export async function GET() {
  const caller = await billingCaller(await requireOrg().catch(() => null));
  if ("response" in caller) return caller.response;
  const { org, paidUntil } = await billingStatus(caller.session.orgId);
  const now = new Date();
  const active = !!paidUntil && paidUntil > now;
  const trial = !active && !!org?.trialEndsAt && org.trialEndsAt > now;
  const until = active ? paidUntil : trial ? org!.trialEndsAt : (paidUntil ?? org?.trialEndsAt ?? null);
  const vat = vatSettings();
  return Response.json({
    status: active ? "active" : trial ? "trial" : until ? "expired" : "none",
    paidUntil,
    trialEndsAt: org?.trialEndsAt ?? null,
    expiresAt: until,
    secondsLeft: until && (active || trial) ? Math.max(0, Math.floor((until.getTime() - now.getTime()) / 1000)) : null,
    pricePerMonth: billingPrice(),
    currency: "THB",
    maxMonths: MAX_MONTHS,
    yearlyDiscountPercent: yearlyDiscountPercent(),
    vat: { percent: vat.percent, priceIncludesVat: vat.includesVat },
    productName: sellerInfo().productName,
    methods: { card: cardEnabled(), promptpay: billingConfig() !== null },
  });
}
