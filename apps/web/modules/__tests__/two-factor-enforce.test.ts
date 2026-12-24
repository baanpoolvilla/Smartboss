// TOR แถว 136: ถูกบังคับ 2 ชั้นแต่ยังไม่เปิด = เซิร์ฟเวอร์ไม่ให้ใช้ (หน้า ปุ่มบันทึก /api ไฟล์ส่งออก) แต่ตั้งค่าให้เสร็จได้
process.env.JWT_SECRET = "test-secret-test-secret-test-secret-1234";
import assert from "node:assert/strict";
import Module from "node:module";
import test, { beforeEach } from "node:test";
import { NextRequest } from "next/server";

// ── ของปลอม: ฐานข้อมูล + คุกกี้/หัวของคำขอ (โค้ดด่านเป็นตัวจริงทั้งหมด) ──
const db = { companyRoles: [] as string[], role: "SUPER_ADMIN", totpEnabledAt: null as Date | null, orgId: null as string | null, settingReads: 0, totpReads: 0, down: false };
const request = { headers: new Headers(), token: "" };
const prisma = {
  securitySetting: { findUnique: async () => { db.settingReads++; if (db.down) throw new Error("db down"); return { twoFactorRoles: db.companyRoles }; } },
  user: {
    findUnique: async ({ select }: { select?: unknown }) => {
      if (db.down) throw new Error("db down");
      if (select) { db.totpReads++; return { totpEnabledAt: db.totpEnabledAt, roles: [{ role: { code: db.role } }] }; }
      return { id: userId, orgId: db.orgId, email: "a@b.c", name: "A", avatarUrl: null, isActive: true, disableOn: null, totpEnabledAt: db.totpEnabledAt, headOf: [], organization: null, workerAccess: null, roles: [{ roleId: "r", role: { code: db.role, permissions: [] } }] };
    },
  },
};
let userId = "u0";
const m = Module as unknown as { _load: (id: string, ...rest: unknown[]) => unknown };
const load = m._load;
m._load = function (id, ...rest) {
  if (id === "server-only") return {};
  if (id === "@smartboss/database") return { prisma };
  if (id === "next/headers") return { cookies: async () => ({ get: () => ({ value: request.token }) }), headers: async () => request.headers };
  return load.call(this, id, ...rest);
};
const { signAccessToken } = require("@smartboss/auth/jwt") as typeof import("@smartboss/auth/jwt");
const { getSession } = require("@smartboss/auth/session") as typeof import("@smartboss/auth/session");
const guard = require("@smartboss/auth/guard") as typeof import("@smartboss/auth/guard");
const { proxyTwoFactorBlocked } = require("@smartboss/auth/two-factor-gate") as typeof import("@smartboss/auth/two-factor-gate");
const { proxy } = require("../../proxy") as typeof import("../../proxy");
const { INTERNAL_HEADER, internalKey } = require("../../lib/data-api/internal") as typeof import("../../lib/data-api/internal");

const g = globalThis as { __sbTwoFactorBlocked?: unknown };
const MODE = "x-sb-2fa";
let n = 0;
beforeEach(async () => {
  delete process.env.PLATFORM_SUPERADMIN_2FA;
  delete process.env.TOR_STRICT;
  // ผู้ใช้/บริษัทใหม่ทุกเทสต์ — แคช 2 และ 10 วินาทีไม่ข้ามกัน
  userId = `u${++n}`;
  Object.assign(db, { companyRoles: [], role: "SUPER_ADMIN", totpEnabledAt: null, orgId: `o${n}`, settingReads: 0, totpReads: 0, down: false });
  await signIn();
  g.__sbTwoFactorBlocked = proxyTwoFactorBlocked;
});
async function signIn() {
  request.headers = new Headers();
  request.token = await signAccessToken({ sub: userId, orgId: db.orgId, roles: [db.role], permissions: [] });
}
const send = (path: string, method = "GET", headers: Record<string, string> = {}) =>
  proxy(new NextRequest(`https://app.test${path}`, { method, headers: { ...headers, cookie: `sb_access=${request.token}` } }));
/** ค่าหัวที่ proxy ส่งต่อให้โค้ดข้างใน */
const forwarded = (res: Response) => res.headers.get(`x-middleware-request-${MODE}`);
const passed = (res: Response) => res.headers.get("x-middleware-next") === "1";
const digest = (part: string) => (e: unknown) => String((e as { digest?: string }).digest).includes(part);

test("ไม่ได้บังคับ (ค่าเริ่มต้น): ทุกทางผ่านเหมือนเดิม ไม่อ่านสถานะ 2 ชั้น อ่านกติกาบริษัทครั้งเดียว", async () => {
  for (const [p, method] of [["/", "GET"], ["/hr", "POST"], ["/api/chat/channels", "GET"], ["/hr/attendance/export", "GET"]] as const) assert.ok(passed(await send(p, method)), p);
  assert.equal((await getSession())?.userId, userId);
  assert.equal((await guard.requireOrg()).orgId, db.orgId);
  assert.equal(db.settingReads, 1);
  assert.equal(db.totpReads, 0);
});

test("proxy: /api และปุ่มบันทึกได้ 403 JSON · หน้าเว็บ ไฟล์ส่งออก และลิงก์ที่เปิดตรงไปหน้าตั้งค่า", async () => {
  process.env.PLATFORM_SUPERADMIN_2FA = "1";
  for (const [p, method, headers] of [["/api/chat/channels", "GET", {}], ["/api/files/x/a.jpg", "GET", {}], ["/api/m/checkin", "POST", {}], ["/requests", "POST", { "next-action": "abc" }], ["/requests", "POST", {}]] as const) {
    const res = await send(p, method, headers);
    assert.equal(res.status, 403, p);
    assert.equal(res.headers.get("x-sb-2fa-required"), "1");
    const body = (await res.json()) as { code: string; error: string };
    assert.equal(body.code, "TWO_FACTOR_SETUP_REQUIRED");
    assert.match(body.error, /2 ชั้น/);
  }
  for (const [p, headers] of [["/", {}], ["/hr/attendance/export", {}], ["/api/files/x/a.pdf", { "sec-fetch-mode": "navigate" }]] as const) {
    const res = await send(p, "GET", headers);
    assert.equal(res.status, 307, p);
    assert.equal(res.headers.get("location"), "https://app.test/account/security?setup=required");
  }
});

test("proxy: ของที่ต้องใช้ตอนยังไม่เปิดยังใช้ได้ · รหัสภายในปลอมไม่ผ่าน", async () => {
  process.env.PLATFORM_SUPERADMIN_2FA = "1";
  for (const [p, method] of [["/account/security", "GET"], ["/account/security", "POST"], ["/api/auth/me", "GET"], ["/api/auth/refresh", "POST"], ["/api/auth/refresh/logout", "POST"], ["/api/auth/line", "POST"], ["/worker-login", "GET"], ["/join/abc", "GET"], ["/m", "GET"], ["/api/cron/maintenance", "POST"], ["/sw.js", "GET"]] as const) assert.ok(passed(await send(p, method)), p);
  assert.equal(forwarded(await send("/account/security")), "allow");
  assert.equal(forwarded(await send("/account/security", "POST")), "page");
  assert.equal(forwarded(await send("/api/data/account.security", "GET", { [INTERNAL_HEADER]: internalKey() })), "allow");
  assert.equal((await send("/api/data/account.security", "GET", { [INTERNAL_HEADER]: "guess" })).status, 403);
});

test("proxy: หัวที่ผู้ใช้ปลอมมาถูกทับหรือลบทุกเส้นทาง", async () => {
  g.__sbTwoFactorBlocked = undefined;
  assert.equal(forwarded(await send("/hr", "GET", { [MODE]: "allow" })), "page");
  assert.equal(forwarded(await send("/api/chat/channels", "GET", { [MODE]: "allow" })), "api");
  for (const p of ["/login", "/api/auth/me", "/x.jpg"]) {
    const res = await send(p, "POST", { [MODE]: "allow" });
    assert.ok(passed(res) && res.headers.has("x-middleware-override-headers"), p);
    assert.ok(!res.headers.get("x-middleware-override-headers")!.split(",").includes(MODE), p);
  }
});

test("getSession กันเองแม้ proxy ไม่ได้กัน (ไม่มีตัวตรวจ/เส้นทางสาธารณะ/ยิง action อื่นมาที่หน้าตั้งค่า)", async () => {
  process.env.PLATFORM_SUPERADMIN_2FA = "1";
  await assert.rejects(getSession(), digest("/account/security?setup=required"));
  request.headers = new Headers({ [MODE]: "page" });
  for (const call of [guard.requireAuth, guard.requireOrg, () => guard.requirePermission("x")]) await assert.rejects(call(), digest("/account/security?setup=required"));
  request.headers = new Headers({ [MODE]: "api" });
  await assert.rejects(getSession(), digest("NEXT_HTTP_ERROR_FALLBACK;403"));
  // ปุ่มตั้งค่า + หน้าตั้งค่า
  assert.equal((await guard.requireAuthForTwoFactorSetup()).userId, userId);
  request.headers = new Headers({ [MODE]: "allow" });
  assert.equal((await guard.requireAuth()).userId, userId);
});

test("บริษัทบังคับเฉพาะบทบาท: บทบาทอื่นไม่โดน · เปิดเสร็จใช้ได้ทันทีทั้งสองด่าน", async () => {
  db.companyRoles = ["HR"];
  db.role = "STAFF";
  await signIn();
  assert.ok(passed(await send("/hr")));
  assert.ok(await getSession());
  userId = `u${++n}`;
  db.role = "HR";
  await signIn();
  assert.equal((await send("/hr")).status, 307);
  await assert.rejects(getSession(), digest("/account/security"));
  db.totpEnabledAt = new Date(); // แคชผู้ใช้ 2 วินาทียังบอกว่าไม่ได้เปิด
  assert.ok(await getSession());
  assert.ok(passed(await send("/hr")));
});

test("เพิ่งถูกถอดบทบาทที่บังคับ: บัตรผ่านเก่ายังเขียนบทบาทเดิม แต่ไม่โดนกัน", async () => {
  db.companyRoles = ["HR"];
  db.role = "HR";
  await signIn();
  db.role = "STAFF";
  assert.ok(passed(await send("/hr")));
  assert.ok(await getSession());
});

test("ผู้ดูแลสูงสุดที่ไม่มีบริษัท: โดนเมื่อแพลตฟอร์มบังคับ · TOR_STRICT บังคับด้วย และค่ารายตัวชนะ", async () => {
  db.orgId = null;
  await signIn();
  assert.ok(passed(await send("/platform-settings")));
  process.env.TOR_STRICT = "1";
  assert.equal((await send("/platform-settings")).status, 307);
  process.env.PLATFORM_SUPERADMIN_2FA = "0";
  assert.ok(passed(await send("/platform-settings")));
});

test("ฐานข้อมูลสะดุด: คนที่ไม่ถูกบังคับไม่โดนกัน · ผู้ดูแลสูงสุดที่ถูกบังคับยังโดนกัน", async (t) => {
  t.mock.method(console, "error", () => {});
  db.down = true;
  assert.ok(await getSession());
  process.env.PLATFORM_SUPERADMIN_2FA = "1";
  await assert.rejects(getSession(), digest("/account/security"));
});
