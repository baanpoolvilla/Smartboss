// TOR แถว 145: ส่ง error เข้า Sentry โดยไม่พาข้อมูลส่วนตัวไปด้วย
import assert from "node:assert/strict";
import test from "node:test";

import { parseDsn, reportError } from "../../lib/sentry-lite";

test("ไม่ตั้ง DSN ไม่ส่ง · ตั้งแล้วส่งแบบตัดอีเมล เลขยาว และ query ออก", async () => {
  const sent: { url: string; body: string }[] = [];
  const fake = (async (url: string, init: { body: string }) => (sent.push({ url, body: init.body }), new Response("{}"))) as unknown as typeof fetch;
  await reportError(new Error("x"), "/a", {}, fake);
  assert.equal(sent.length, 0);
  await reportError(new Error("ไม่พบ somchai@example.com เลข 1234567890123"), "/requests?token=secret", { SENTRY_DSN: "https://abc@o1.ingest.sentry.io/42" }, fake);
  assert.equal(sent[0]!.url, "https://o1.ingest.sentry.io/api/42/store/");
  assert.ok(!/somchai|1234567890123|secret/.test(sent[0]!.body));
  assert.equal(parseDsn("ไม่ใช่"), null);
});
