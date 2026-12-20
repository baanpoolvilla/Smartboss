import test from "node:test";
import assert from "node:assert/strict";
import { normalizeSetting, SETTING_DEFS } from "../../lib/platform-settings-keys";

const def = (k: string) => SETTING_DEFS.find((d) => d.key === k)!;

test("ค่าตั้ง: ว่าง = ลบ · ผิดรูปแบบไม่รับ · ไม่มีคีย์ที่เป็นรหัสลับ", () => {
  assert.equal(normalizeSetting(def("TOR_STRICT"), ""), null);
  assert.equal(normalizeSetting(def("TOR_STRICT"), "1"), "1");
  assert.equal(normalizeSetting(def("TOR_STRICT"), "yes"), undefined);
  assert.equal(normalizeSetting(def("API_RATE_LIMIT_PER_SEC"), "200"), "200");
  assert.equal(normalizeSetting(def("API_RATE_LIMIT_PER_SEC"), "-1"), undefined);
  assert.equal(normalizeSetting(def("BILLING_PROMPTPAY_ID"), "080-123-4567"), "0801234567");
  assert.equal(normalizeSetting(def("BILLING_PROMPTPAY_ID"), "12"), undefined);
  assert.equal(SETTING_DEFS.some((d) => /SECRET|KEY|PASSWORD|TOKEN|DATABASE/.test(d.key)), false);
});
