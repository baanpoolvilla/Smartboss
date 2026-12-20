import test from "node:test";
import assert from "node:assert/strict";
import { apiRateDecision, clientIp, countsForRateLimit } from "../../lib/api-rate-limit";
import { platformAdminPolicy, strictAdminIdle, strictestIdle } from "../../lib/platform-security";

test("rate limit: เปิดบังคับแล้วบล็อกเมื่อเกิน และนับใหม่ทุกวินาที", () => {
  const env = { API_RATE_LIMIT_PER_SEC: "3", API_RATE_LIMIT_ENFORCE: "1" };
  const at = (ms: number) => apiRateDecision("1.1.1.1", env, ms);
  assert.deepEqual([at(1000), at(1001), at(1002), at(1003)], ["ok", "ok", "ok", "block"]);
  assert.equal(at(2000), "ok");
  // env ว่าง (คัดลอกจาก example) ต้องได้ค่าเริ่มต้น 100 ไม่ใช่ปิด
  const blank = { API_RATE_LIMIT_PER_SEC: "", TOR_STRICT: "1" };
  for (let i = 0; i < 100; i++) assert.equal(apiRateDecision("5.5.5.5", blank, 9000), "ok");
  assert.equal(apiRateDecision("5.5.5.5", blank, 9000), "block");
});

test("rate limit: โหมดจดอย่างเดียว · ในเครื่อง/ปิดอยู่ไม่นับ · ไฟล์ไม่นับ", () => {
  const log = { API_RATE_LIMIT_PER_SEC: "1" };
  assert.equal(apiRateDecision("2.2.2.2", log, 5000), "ok");
  assert.equal(apiRateDecision("2.2.2.2", log, 5001), "log");
  assert.equal(apiRateDecision("3.3.3.3", log, 5002), "ok");
  for (let i = 0; i < 5; i++) assert.equal(apiRateDecision("127.0.0.1", { API_RATE_LIMIT_PER_SEC: "1" }, 5000), "ok");
  for (let i = 0; i < 5; i++) assert.equal(apiRateDecision("4.4.4.4", { API_RATE_LIMIT_PER_SEC: "0" }, 5000), "ok");
  assert.deepEqual(["/api/chat/send", "/api/files/a/b.webp", "/requests"].map(countsForRateLimit), [true, false, false]);
  assert.equal(clientIp(new Headers({ "x-forwarded-for": "9.9.9.9, 10.0.0.1" })), "9.9.9.9");
  assert.equal(clientIp(new Headers()), null);
});

test("super admin: ปิดเป็นค่าเริ่มต้น · เปิดด้วย env · เลือกเวลาที่เข้มกว่า", () => {
  assert.deepEqual(platformAdminPolicy({}), { requireTwoFactor: false, idleMinutes: 0 });
  assert.deepEqual(platformAdminPolicy({ PLATFORM_SUPERADMIN_2FA: "1", PLATFORM_SUPERADMIN_IDLE_MINUTES: "30" }), { requireTwoFactor: true, idleMinutes: 30 });
  assert.equal(strictestIdle(0, 30), 30);
  assert.equal(strictestIdle(15, 30), 15);
  assert.equal(strictestIdle(60, 0), 60);
  assert.equal(strictestIdle(0, 0), 0);
});

test("TOR_STRICT: เปิดค่าตาม TOR ทั้งชุด และ env รายตัวชนะ", () => {
  assert.deepEqual(platformAdminPolicy({ TOR_STRICT: "1" }), { requireTwoFactor: true, idleMinutes: 30 });
  assert.deepEqual(platformAdminPolicy({ TOR_STRICT: "1", PLATFORM_SUPERADMIN_2FA: "0" }), { requireTwoFactor: false, idleMinutes: 30 });
  assert.equal(strictAdminIdle(["CEO"], {}), 0);
  assert.equal(strictAdminIdle(["CEO"], { TOR_STRICT: "1" }), 30);
  assert.equal(strictAdminIdle(["STAFF"], { TOR_STRICT: "1" }), 0);
  const e = { API_RATE_LIMIT_PER_SEC: "1", TOR_STRICT: "1", API_RATE_LIMIT_ENFORCE: "0" };
  apiRateDecision("7.7.7.7", e, 1000);
  assert.equal(apiRateDecision("7.7.7.7", e, 1001), "log");
});
