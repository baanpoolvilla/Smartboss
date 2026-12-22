import test from "node:test";
import assert from "node:assert/strict";
import { crc16, promptPayPayload } from "../../lib/billing/promptpay";
import { addMonths, billingConfig, isBillableOrg, nextPaidUntil } from "../../lib/billing/rules";
import { judgeSlipResponse } from "../../lib/billing/slip-check";

/** อ่านข้อความ QR กลับเป็นช่อง ๆ */
const parse = (s: string) => {
  const out: Record<string, string> = {};
  for (let i = 0; i < s.length; ) {
    const len = Number(s.slice(i + 2, i + 4));
    out[s.slice(i, i + 2)] = s.slice(i + 4, i + 4 + len);
    i += 4 + len;
  }
  return out;
};

test("พร้อมเพย์: CRC ตรงค่ามาตรฐาน และช่องข้อมูลครบ", () => {
  assert.equal(crc16("123456789"), "29B1");
  const phone = promptPayPayload("080-123-4567", 990)!;
  const f = parse(phone);
  assert.deepEqual([f["00"], f["01"], f["53"], f["54"], f["58"]], ["01", "12", "764", "990.00", "TH"]);
  assert.deepEqual(parse(f["29"]!), { "00": "A000000677010111", "01": "0066801234567" });
  assert.equal(crc16(phone.slice(0, -4)), phone.slice(-4));
  assert.equal(parse(parse(promptPayPayload("0105551234567", 1)!)["29"]!)["02"], "0105551234567");
  assert.equal(promptPayPayload("12345", 100), null);
  assert.equal(promptPayPayload("0801234567", 0), null);
});

test("กติกา: ปิดเมื่อไม่ตั้งค่า · เก็บเฉพาะบริษัทที่สมัครเอง · ต่ออายุไม่เสียวัน", () => {
  assert.equal(billingConfig({}), null);
  assert.equal(billingConfig({ BILLING_PROMPTPAY_ID: "0801234567" }), null);
  assert.deepEqual(billingConfig({ BILLING_PROMPTPAY_ID: "0801234567", BILLING_PRICE_PER_MONTH: "990" }), { promptPayId: "0801234567", pricePerMonth: 990 });
  assert.equal(isBillableOrg({ signupSource: null }), false);
  assert.equal(isBillableOrg({ signupSource: "admin" }), false);
  assert.equal(isBillableOrg({ signupSource: "self" }), true);
  const d = (s: string) => new Date(`${s}T00:00:00Z`);
  assert.equal(addMonths(d("2027-01-31"), 1).toISOString().slice(0, 10), "2027-02-28");
  assert.equal(nextPaidUntil(d("2027-01-10"), 1, null, d("2027-01-20")).toISOString().slice(0, 10), "2027-02-20");
  assert.equal(nextPaidUntil(d("2027-01-10"), 3, d("2027-03-05"), null).toISOString().slice(0, 10), "2027-06-05");
  assert.equal(nextPaidUntil(d("2027-05-10"), 1, d("2027-03-05"), null).toISOString().slice(0, 10), "2027-06-10");
});

test("สลิป: ผ่านเฉพาะยอดตรงและไม่เก่า · ปลอม/ผิดบัญชีปฏิเสธ · ไม่แน่ใจให้คนตรวจ", () => {
  const expected = { amount: 990, notBefore: new Date("2027-01-10T00:00:00+07:00") };
  const ok = { success: true, data: { success: true, transRef: "T1", amount: 990, transDate: "20270111" } };
  assert.deepEqual(judgeSlipResponse(ok, expected), { result: "approved", transRef: "T1" });
  assert.equal(judgeSlipResponse({ ...ok, data: { ...ok.data, amount: 1 } }, expected).result, "rejected");
  assert.equal(judgeSlipResponse({ ...ok, data: { ...ok.data, transDate: "20260101" } }, expected).result, "manual");
  assert.equal(judgeSlipResponse({ code: 1013, message: "x" }, expected).result, "rejected");
  assert.equal(judgeSlipResponse({ code: 1014, message: "x" }, expected).result, "rejected");
  assert.equal(judgeSlipResponse({ code: 1012, message: "x" }, expected).result, "manual");
  assert.equal(judgeSlipResponse({ code: 1010, message: "x" }, expected).result, "manual");
  assert.equal(judgeSlipResponse(null, expected).result, "manual");
});

import { createHmac } from "node:crypto";
import { createCheckout, stripeConfig, stripeOutcome, verifyStripeSignature } from "../../lib/billing/stripe";
import { billingPrice, cardEnabled } from "../../lib/billing/rules";

const sign = (body: string, secret: string, t: number) => `t=${t},v1=${createHmac("sha256", secret).update(`${t}.${body}`).digest("hex")}`;

test("Stripe: ตรวจลายเซ็น — ถูกต้องผ่าน · แก้เนื้อหา/ผิดรหัส/เก่าเกินไม่ผ่าน", () => {
  const body = '{"id":"evt_1"}';
  const now = 1_800_000_000;
  assert.equal(verifyStripeSignature(body, sign(body, "whsec_a", now), "whsec_a", now), true);
  assert.equal(verifyStripeSignature(body + " ", sign(body, "whsec_a", now), "whsec_a", now), false);
  assert.equal(verifyStripeSignature(body, sign(body, "whsec_b", now), "whsec_a", now), false);
  assert.equal(verifyStripeSignature(body, sign(body, "whsec_a", now - 301), "whsec_a", now), false);
  assert.equal(verifyStripeSignature(body, null, "whsec_a", now), false);
  assert.equal(verifyStripeSignature(body, "t=abc,v1=zz", "whsec_a", now), false);
  // Stripe ส่งได้หลาย v1 ระหว่างเปลี่ยนรหัส — ตัวใดตัวหนึ่งถูกก็ผ่าน
  assert.equal(verifyStripeSignature(body, `${sign(body, "whsec_a", now)},v1=00`, "whsec_a", now), true);
});

test("Stripe: แปลงเหตุการณ์ — จ่ายแล้วต่ออายุ · ยังไม่จ่าย/ไม่ใช่ของเราข้าม · หมดเวลาปฏิเสธ", () => {
  const ev = (type: string, o: Record<string, unknown>) => ({ type, data: { object: { id: "cs_1", metadata: { payment_id: "p1", org_id: "o1" }, ...o } } });
  assert.deepEqual(stripeOutcome(ev("checkout.session.completed", { payment_status: "paid", amount_total: 99000, currency: "THB" })), { kind: "paid", paymentId: "p1", orgId: "o1", amountSatang: 99000, currency: "thb", ref: "cs_1" });
  assert.equal(stripeOutcome(ev("checkout.session.completed", { payment_status: "unpaid" })).kind, "ignore");
  assert.equal(stripeOutcome(ev("checkout.session.async_payment_succeeded", { payment_status: "paid", amount_total: 1, currency: "thb" })).kind, "paid");
  assert.equal(stripeOutcome(ev("checkout.session.expired", {})).kind, "failed");
  assert.equal(stripeOutcome(ev("checkout.session.async_payment_failed", {})).kind, "failed");
  assert.equal(stripeOutcome(ev("charge.refunded", {})).kind, "ignore");
  assert.equal(stripeOutcome({ type: "checkout.session.completed", data: { object: { id: "cs_2", payment_status: "paid" } } }).kind, "ignore");
  assert.equal(stripeOutcome(null).kind, "ignore");
});

test("Stripe: ปิดเมื่อไม่ตั้งกุญแจครบ · สร้างหน้าชำระเงินส่งยอดเป็นสตางค์และรหัสรายการ", async () => {
  assert.equal(stripeConfig({}), null);
  assert.equal(stripeConfig({ STRIPE_SECRET_KEY: "sk" }), null);
  assert.equal(cardEnabled({ STRIPE_SECRET_KEY: "sk", STRIPE_WEBHOOK_SECRET: "wh" }), true);
  assert.equal(cardEnabled({ STRIPE_SECRET_KEY: "sk" }), false);
  assert.equal(billingPrice({}), 0);
  assert.equal(billingPrice({ BILLING_PRICE_PER_MONTH: "990" }), 990);

  let seen: { url: string; init: RequestInit } | null = null;
  const fake = (async (url: string, init: RequestInit) => {
    seen = { url, init };
    return new Response(JSON.stringify({ id: "cs_9", url: "https://checkout.stripe.com/c/pay/cs_9" }), { status: 200 });
  }) as unknown as typeof fetch;
  const out = await createCheckout({ secretKey: "sk_test", webhookSecret: "wh" }, { paymentId: "p1", orgId: "o1", months: 3, amountBaht: 2970, successUrl: "https://x/ok", cancelUrl: "https://x/no" }, fake);
  assert.deepEqual(out, { id: "cs_9", url: "https://checkout.stripe.com/c/pay/cs_9" });
  const form = new URLSearchParams(String(seen!.init.body));
  assert.equal(seen!.url, "https://api.stripe.com/v1/checkout/sessions");
  assert.equal(form.get("line_items[0][price_data][unit_amount]"), "297000");
  assert.equal(form.get("line_items[0][price_data][currency]"), "thb");
  assert.equal(form.get("metadata[payment_id]"), "p1");
  assert.equal(form.get("metadata[org_id]"), "o1");
  assert.equal(form.get("payment_method_types[1]"), "promptpay");
  assert.equal((seen!.init.headers as Record<string, string>).Authorization, "Bearer sk_test");
  const bad = (async () => new Response(JSON.stringify({ error: { message: "bad key" } }), { status: 401 })) as unknown as typeof fetch;
  await assert.rejects(() => createCheckout({ secretKey: "x", webhookSecret: "y" }, { paymentId: "p", orgId: "o", months: 1, amountBaht: 1, successUrl: "a", cancelUrl: "b" }, bad), /stripe: 401 bad key/);
});

import { coveragePeriods } from "../../lib/billing/rules";

test("ช่วงที่ครอบคลุม: ต่อจากวันหมดทดลองและวันหมดอายุเดิม ตรงกับกติกาต่ออายุ", () => {
  const d = (s: string) => new Date(`${s}T00:00:00Z`);
  const trialEnds = d("2027-01-20");
  const first = { id: "a", months: 1, decidedAt: d("2027-01-10"), paidUntil: nextPaidUntil(d("2027-01-10"), 1, null, trialEnds) }; // เริ่มจากหมดทดลอง 20 ม.ค.
  const second = { id: "b", months: 3, decidedAt: d("2027-02-01"), paidUntil: nextPaidUntil(d("2027-02-01"), 3, first.paidUntil, trialEnds) }; // ต่อจาก 20 ก.พ.
  const late = { id: "c", months: 1, decidedAt: d("2027-08-01"), paidUntil: nextPaidUntil(d("2027-08-01"), 1, second.paidUntil, trialEnds) }; // ขาดช่วง เริ่มวันที่จ่าย
  const out = coveragePeriods([late, { ...first }, second, { id: "x", months: 1, decidedAt: null, paidUntil: null }], trialEnds);
  assert.deepEqual(out.map((o) => [o.id, o.from.toISOString().slice(0, 10), o.to.toISOString().slice(0, 10)]), [
    ["a", "2027-01-20", "2027-02-20"],
    ["b", "2027-02-20", "2027-05-20"],
    ["c", "2027-08-01", "2027-09-01"],
  ]);
  assert.deepEqual(coveragePeriods([], null), []);
});

import { isValidMonths } from "../../lib/billing/rules";

test("จำนวนเดือน: ใช้ได้เฉพาะจำนวนเต็ม 1–36", () => {
  for (const ok of [1, 5, 12, 24, 36]) assert.equal(isValidMonths(ok), true);
  for (const bad of [0, -1, 37, 1.5, NaN, Infinity]) assert.equal(isValidMonths(bad), false);
});

import { billingAmount, yearlyDiscountPercent } from "../../lib/billing/rules";

test("ส่วนลดรายปี: ลดเฉพาะ 12 เดือนขึ้นไป · ไม่ตั้ง = ราคาเดิมทุกกรณี · ปัดเป็นสตางค์", () => {
  assert.equal(billingAmount(990, 3, 20), 2970);
  assert.equal(billingAmount(990, 11, 20), 10890);
  assert.equal(billingAmount(990, 12, 0), 11880);
  assert.equal(billingAmount(990, 12, 20), 9504);
  assert.equal(billingAmount(990, 36, 20), 28512);
  assert.equal(billingAmount(999, 12, 17), 9950.04);
  assert.equal(yearlyDiscountPercent({}), 0);
  assert.equal(yearlyDiscountPercent({ BILLING_YEARLY_DISCOUNT_PERCENT: "20" }), 20);
  assert.equal(yearlyDiscountPercent({ BILLING_YEARLY_DISCOUNT_PERCENT: "90" }), 0);
  assert.equal(yearlyDiscountPercent({ BILLING_YEARLY_DISCOUNT_PERCENT: "abc" }), 0);
});

import { buildReceipt, nextReceiptNo, normalizeBuyerProfile, payableTotal, sellerInfo, sellerMissing, splitVat, vatSettings } from "../../lib/billing/receipt";

test("VAT: รวมแล้ว = จ่ายเท่าราคา แยก VAT ในใบ · ยังไม่รวม = บวกเพิ่ม · ไม่จด = ไม่มีบรรทัด VAT", () => {
  assert.deepEqual(vatSettings({}), { percent: 0, includesVat: true });
  assert.deepEqual(vatSettings({ BILLING_VAT_PERCENT: "7" }), { percent: 7, includesVat: true });
  assert.deepEqual(vatSettings({ BILLING_VAT_PERCENT: "7", BILLING_PRICE_INCLUDES_VAT: "0" }), { percent: 7, includesVat: false });
  assert.equal(vatSettings({ BILLING_VAT_PERCENT: "99" }).percent, 0);
  const inc = { percent: 7, includesVat: true };
  const exc = { percent: 7, includesVat: false };
  assert.equal(payableTotal(990, 1, 0, inc), 990);
  assert.equal(payableTotal(990, 1, 0, exc), 1059.3);
  assert.equal(payableTotal(990, 12, 20, exc), 10169.28);
  assert.equal(payableTotal(990, 1, 0, { percent: 0, includesVat: false }), 990);
  assert.deepEqual(splitVat(990, 7), { subtotal: 925.23, vat: 64.77, total: 990 });
  assert.deepEqual(splitVat(1059.3, 7), { subtotal: 990, vat: 69.3, total: 1059.3 });
  assert.deepEqual(splitVat(990, 0), { subtotal: 990, vat: 0, total: 990 });
});

test("ใบเสร็จ: เลขที่ต่อเนื่อง · ขึ้นปีใหม่เริ่มใหม่ · ผู้ซื้อ/ผู้ขายตรวจข้อมูล", () => {
  assert.equal(nextReceiptNo("RC", 2026, null), "RC2026-000001");
  assert.equal(nextReceiptNo("RC", 2026, "RC2026-000041"), "RC2026-000042");
  assert.equal(nextReceiptNo("RC", 2027, null), "RC2027-000001");
  const s = sellerInfo({ BILLING_SELLER_NAME: " บริษัท ตัวอย่าง จำกัด ", BILLING_SELLER_TAX_ID: "0-1055-12345-67-8", BILLING_PRODUCT_NAME: "" });
  assert.equal(s.name, "บริษัท ตัวอย่าง จำกัด");
  assert.equal(s.taxId, "0105512345678");
  assert.equal(s.productName, "SmartBoss");
  assert.equal(s.branch, "สำนักงานใหญ่");
  assert.deepEqual(sellerMissing(s), ["ที่อยู่"]);
  assert.deepEqual(sellerMissing(sellerInfo({})), ["ชื่อนิติบุคคลผู้ขาย", "ที่อยู่", "เลขประจำตัวผู้เสียภาษี 13 หลัก"]);
  assert.equal(normalizeBuyerProfile({ name: "", address: "x" }).ok, false);
  assert.equal(normalizeBuyerProfile({ name: "ก", taxId: "123", address: "x" }).ok, false);
  assert.equal(normalizeBuyerProfile({ name: "ก", taxId: "", address: "" }).ok, false);
  const ok = normalizeBuyerProfile({ name: " บริษัท  ก ", taxId: "0-1055-12345-67-8", address: "1 ถนน", branch: "" });
  assert.deepEqual(ok.ok && ok.value, { name: "บริษัท ก", taxId: "0105512345678", branch: "สำนักงานใหญ่", address: "1 ถนน" });
  const r = buildReceipt({ no: "RC2026-000001", issuedAt: new Date("2026-12-22T02:00:00Z"), seller: s, buyer: null, buyerOrgName: "บริษัทลูกค้า", months: 12, from: new Date("2026-12-22T02:00:00Z"), to: new Date("2027-12-22T02:00:00Z"), total: 9504, discountPercent: 20, vatPercent: 7, via: "gateway" });
  assert.deepEqual([r.subtotal, r.vat, r.total, r.discountPercent, r.via, r.itemName], [8882.24, 621.76, 9504, 20, "gateway", "ค่าบริการระบบ SmartBoss"]);
  assert.equal(buildReceipt({ no: "x", issuedAt: new Date(), seller: s, buyer: null, buyerOrgName: "", months: 3, from: new Date(), to: new Date(), total: 2970, discountPercent: 20, vatPercent: 0, via: null }).discountPercent, 0);
});

test("ผู้ซื้อต่างประเทศ: ไม่บังคับ 13 หลัก · Tax ID อิสระ · เก็บประเทศ", () => {
  const f = normalizeBuyerProfile({ name: "Acme Ltd", country: "United Kingdom", taxId: "GB 123-456.789 #!", address: "1 High St, London" });
  assert.deepEqual(f.ok && f.value, { name: "Acme Ltd", taxId: "GB 123-456.789", branch: "", address: "1 High St, London", country: "United Kingdom" });
  assert.equal(normalizeBuyerProfile({ name: "Acme", country: "Japan", taxId: "", address: "Tokyo" }).ok, true);
  assert.equal(normalizeBuyerProfile({ name: "ก", country: "ประเทศไทย", taxId: "GB123", address: "x" }).ok, false); // ไทยยังบังคับ 13 หลัก
  const th = normalizeBuyerProfile({ name: "ก", country: "Thailand", taxId: "0-1055-99999-11-1", address: "x" });
  assert.deepEqual(th.ok && th.value, { name: "ก", taxId: "0105599999111", branch: "สำนักงานใหญ่", address: "x" });
});

import { enforceEnabled, entitlementOf, groupOfPath, lockFor, trialModules } from "../../lib/billing/entitlement";

test("สิทธิ์ตามสถานะ: ปิดเป็นค่าเริ่มต้น · ล็อกเฉพาะบริษัทสมัครเอง · ทดลองล็อกบางโมดูล · หมดอายุล็อกหมด", () => {
  const d = (s: string) => new Date(`${s}T00:00:00Z`);
  const now = d("2027-01-15");
  const base = { signupSource: "self" as string | null, trialEndsAt: d("2027-01-20"), paidUntil: null as Date | null, now, enforce: true, trial: new Set(["report_task", "chat"]) as Set<string> | null };
  // เงื่อนไขเปิดบังคับ: สวิตช์ + ราคา + ช่องทางจ่าย ครบทั้งสาม
  assert.equal(enforceEnabled({}), false);
  assert.equal(enforceEnabled({ BILLING_ENFORCE: "1" }), false);
  assert.equal(enforceEnabled({ BILLING_ENFORCE: "1", BILLING_PRICE_PER_MONTH: "990" }), false); // ยังไม่มีช่องทางจ่าย
  assert.equal(enforceEnabled({ BILLING_ENFORCE: "1", BILLING_PRICE_PER_MONTH: "990", BILLING_PROMPTPAY_ID: "0801234567" }), true);
  assert.equal(enforceEnabled({ BILLING_ENFORCE: "1", BILLING_PRICE_PER_MONTH: "990", STRIPE_SECRET_KEY: "a", STRIPE_WEBHOOK_SECRET: "b" }), true);
  assert.equal(enforceEnabled({ BILLING_PRICE_PER_MONTH: "990", BILLING_PROMPTPAY_ID: "0801234567" }), false);
  // ไม่ใช่บริษัทสมัครเอง / ปิดบังคับ = ไม่แตะ
  assert.equal(entitlementOf({ ...base, signupSource: null }), null);
  assert.equal(entitlementOf({ ...base, signupSource: "admin" }), null);
  assert.equal(entitlementOf({ ...base, enforce: false }), null);
  // ทดลอง: ล็อกโมดูลที่ไม่ได้เลือก
  const t = entitlementOf(base)!;
  assert.deepEqual([t.phase, t.daysLeft, t.locked.map((g) => g.code)], ["trial", 5, ["hr", "maintenance", "company_files"]]);
  assert.equal(entitlementOf({ ...base, trial: null })!.locked.length, 0); // ไม่ได้ตั้ง = เปิดทุกโมดูล
  assert.equal(entitlementOf({ ...base, trial: new Set() })!.locked.length, 5); // "-" = ไม่เปิดเลย
  // จ่ายแล้ว = ปลดทั้งหมด แม้ยังอยู่ในช่วงทดลอง
  assert.deepEqual([entitlementOf({ ...base, paidUntil: d("2027-03-01") })!.phase, entitlementOf({ ...base, paidUntil: d("2027-03-01") })!.locked.length], ["paid", 0]);
  // หมดทดลองไม่จ่าย / จ่ายแล้วแต่หมดอายุ = ล็อกทั้งหมด
  assert.equal(entitlementOf({ ...base, trialEndsAt: d("2027-01-10") })!.phase, "expired");
  assert.equal(entitlementOf({ ...base, trialEndsAt: d("2027-01-10"), paidUntil: d("2027-01-12") })!.phase, "expired");
  assert.equal(entitlementOf({ ...base, trialEndsAt: null })!.phase, "expired");
  // หน้าไหนล็อก
  assert.equal(groupOfPath("/hr")?.code, "hr");
  assert.equal(groupOfPath("/hr/employees/1")?.code, "hr");
  assert.equal(groupOfPath("/hrx"), null);
  assert.equal(groupOfPath("/chat")?.code, "chat");
  assert.equal(groupOfPath("/chat-report/chat")?.code, "report_task"); // ไม่ปนกับ /chat
  assert.equal(groupOfPath("/salary/runs/1")?.code, "hr");
  assert.deepEqual(lockFor(t, "/hr/employees"), { kind: "module", name: "ระบบบุคคล (รวมเงินเดือน เบิกจ่าย คนงานรายวัน)" });
  assert.equal(lockFor(t, "/report-task"), null);
  assert.equal(lockFor(t, "/billing"), null);
  assert.equal(lockFor(t, "/"), null);
  const x = entitlementOf({ ...base, trialEndsAt: d("2027-01-10") });
  assert.deepEqual([lockFor(x, "/")?.kind, lockFor(x, "/hr")?.kind, lockFor(x, "/admin/users")?.kind, lockFor(x, "/billing"), lockFor(x, "/billing/expired"), lockFor(x, "/account/security")], ["expired", "expired", "expired", null, null, null]);
  assert.equal(lockFor(null, "/hr"), null);
  // รายการโมดูลที่ตั้งไว้
  assert.equal(trialModules({}), null);
  assert.deepEqual([...trialModules({ TRIAL_MODULES: "hr, chat ,xx" })!], ["hr", "chat"]);
  assert.equal(trialModules({ TRIAL_MODULES: "-" })!.size, 0);
});
