import test from "node:test";
import assert from "node:assert/strict";
import { apiRateDecision, clientIp, rateBucket, rateLimitResponse } from "../../lib/api-rate-limit";
import { INTERNAL_HEADER, internalKey } from "../../lib/data-api/internal";
import { platformAdminPolicy, strictestIdle } from "../../lib/platform-security";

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
  assert.equal(clientIp(new Headers({ "x-forwarded-for": "9.9.9.9, 10.0.0.1" })), "9.9.9.9");
  assert.equal(clientIp(new Headers()), null);
});

test("rate limit: นับ server action และลิงก์ส่งออก · ไฟล์แยกถัง · รหัสภายในเท่านั้นที่ข้าม", () => {
  const none = new Headers();
  const bucket = (method: string, path: string, headers = none) => rateBucket(method, path, headers);
  assert.equal(bucket("POST", "/requests"), "api"); // server action (มีหรือไม่มีหัว Next-Action ก็นับ)
  assert.equal(bucket("GET", "/requests"), null);
  assert.equal(bucket("GET", "/hr/log/export"), "api");
  assert.equal(bucket("GET", "/api/files/o/a.webp"), "files");
  assert.equal(bucket("GET", "/api/data/tasks"), "api");
  assert.equal(bucket("GET", "/api/data/tasks", new Headers({ [INTERNAL_HEADER]: "guess" })), "api");
  assert.equal(bucket("GET", "/api/data/tasks", new Headers({ [INTERNAL_HEADER]: internalKey() })), null);
});

test("rate limit: API กับ server action ใช้เพดาน 100 ร่วมกัน · รูปเต็มหน้าของหลายคนไม่ชน", () => {
  const env = { API_RATE_LIMIT_ENFORCE: "1" };
  const headers = new Headers({ "x-forwarded-for": "8.8.4.4" });
  const hit = (method: string, path: string, ms = 20_000) => rateLimitResponse(method, path, headers, env, ms);
  for (let i = 0; i < 50; i++) {
    assert.equal(hit("GET", "/api/chat/rooms"), null);
    assert.equal(hit("POST", "/requests"), null);
  }
  const blocked = hit("POST", "/requests");
  assert.equal(blocked?.status, 429);
  assert.equal(blocked?.headers.get("x-sb-rate-limited"), "1");
  for (let i = 0; i < 600; i++) assert.equal(hit("GET", "/api/files/o/a.webp"), null);
  assert.equal(hit("GET", "/api/files/o/a.webp")?.status, 429);
  assert.equal(hit("POST", "/requests", 21_000), null);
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
  assert.deepEqual(platformAdminPolicy({ TOR_STRICT: "1" }), { requireTwoFactor: true, idleMinutes: 0 });
  assert.deepEqual(platformAdminPolicy({ TOR_STRICT: "1", PLATFORM_SUPERADMIN_2FA: "0" }), { requireTwoFactor: false, idleMinutes: 0 });
  const e = { API_RATE_LIMIT_PER_SEC: "1", TOR_STRICT: "1", API_RATE_LIMIT_ENFORCE: "0" };
  apiRateDecision("7.7.7.7", e, 1000);
  assert.equal(apiRateDecision("7.7.7.7", e, 1001), "log");
});
