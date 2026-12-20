import test from "node:test";
import assert from "node:assert/strict";
import { apiRateDecision, clientIp } from "../../lib/api-rate-limit";
import { platformAdminPolicy, strictestIdle } from "../../lib/platform-security";

test("rate limit: ค่าเริ่มต้นจดอย่างเดียว ไม่บล็อก และนับใหม่ทุกวินาที", () => {
  const env = { API_RATE_LIMIT_PER_SEC: "3" };
  const at = (ms: number, e: Record<string, string> = env) => apiRateDecision("1.1.1.1", e, ms);
  assert.deepEqual([at(1000), at(1001), at(1002), at(1003)], ["ok", "ok", "ok", "log"]);
  assert.equal(at(2000), "ok");
  // env ว่าง (คัดลอกจาก example) ต้องได้ค่าเริ่มต้น 100 ไม่ใช่ปิด
  const blank = { API_RATE_LIMIT_PER_SEC: "" };
  for (let i = 0; i < 100; i++) assert.equal(apiRateDecision("5.5.5.5", blank, 9000), "ok");
  assert.equal(apiRateDecision("5.5.5.5", blank, 9000), "log");
});

test("rate limit: เปิดบังคับแล้วบล็อกเฉพาะ IP ที่เกิน · ในเครื่อง/ปิดอยู่ไม่นับ", () => {
  const env = { API_RATE_LIMIT_PER_SEC: "1", API_RATE_LIMIT_ENFORCE: "1" };
  assert.equal(apiRateDecision("2.2.2.2", env, 5000), "ok");
  assert.equal(apiRateDecision("2.2.2.2", env, 5001), "block");
  assert.equal(apiRateDecision("3.3.3.3", env, 5002), "ok");
  for (let i = 0; i < 5; i++) assert.equal(apiRateDecision("127.0.0.1", env, 5000), "ok");
  for (let i = 0; i < 5; i++) assert.equal(apiRateDecision("4.4.4.4", { API_RATE_LIMIT_PER_SEC: "0" }, 5000), "ok");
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
