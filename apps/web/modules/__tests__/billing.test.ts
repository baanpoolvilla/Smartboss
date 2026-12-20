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
