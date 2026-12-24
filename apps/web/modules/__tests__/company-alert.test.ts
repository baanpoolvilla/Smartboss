// TOR แถว 145: แจ้งเจ้าของบริษัทและทีมเราเมื่อบริษัทเดียวใช้งานไม่ได้
import assert from "node:assert/strict";
import test from "node:test";

import { noteCompanyError, troubleMails } from "../../lib/company-alert";

test("ครบเกณฑ์จึงแจ้ง · แยกบริษัท · ไม่ซ้ำใน 1 ชั่วโมง · ของเก่าเกิน 5 นาทีไม่นับ", () => {
  const T = 1_000_000_000;
  for (let i = 0; i < 9; i++) assert.equal(noteCompanyError("a", `u${i % 2}`, "/hr?x=ลับ", T + i), null);
  assert.equal(noteCompanyError("b", "z", "/hr", T + 9), null);
  const hit = noteCompanyError("a", "u1", "/chat", T + 10);
  assert.deepEqual(hit, { orgId: "a", errors: 10, users: 2, paths: ["/hr", "/chat"] });
  assert.equal(noteCompanyError("a", "u1", "/chat", T + 11), null);
  for (let i = 0; i < 19; i++) assert.equal(noteCompanyError("solo", "one", "/hr", T + i), null);
  assert.equal(noteCompanyError("solo", "one", "/hr", T + 20)?.errors, 20);
  for (let i = 0; i < 9; i++) noteCompanyError("old", `u${i}`, "/hr", T);
  assert.equal(noteCompanyError("old", "u", "/hr", T + 6 * 60_000), null);
  let again = null;
  for (let i = 0; i < 10; i++) again = noteCompanyError("a", `u${i}`, "/hr", T + 2 * 3_600_000 + i) ?? again;
  assert.ok(again);
});

test("ผู้รับ: ทีมเราและเจ้าของ · ไม่ตั้งอีเมลทีม = ไม่ส่งใครเลย · คนเดียวกันได้ฉบับเดียว", () => {
  const t = { orgId: "a", errors: 12, users: 3, paths: ["/hr"] };
  const to = (owner: string | null, env: Record<string, string>) => troubleMails(t, "ก", owner, env).map((m) => m.to);
  assert.deepEqual(to("boss@a.co", {}), []);
  assert.deepEqual(to("boss@a.co", { ALERT_EMAIL_TO: "it@x.co, me@x.co" }), ["it@x.co", "me@x.co", "boss@a.co"]);
  assert.deepEqual(to("IT@x.co", { ALERT_EMAIL_TO: "it@x.co" }), ["it@x.co"]);
  assert.deepEqual(to("boss@a.co", { ALERT_EMAIL_TO: "it@x.co", ALERT_OWNER_EMAIL: "0" }), ["it@x.co"]);
});
