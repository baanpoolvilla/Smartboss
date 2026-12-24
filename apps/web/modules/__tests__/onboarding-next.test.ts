import test from "node:test";
import assert from "node:assert/strict";
import { ROLE_GRANTS } from "@smartboss/database/defaults";
import { rightsOf } from "@/lib/onboarding/rights";
import { entitlementOf, lockFor } from "@/lib/billing/entitlement";
import { trialMessage, trialStage } from "@/lib/billing/trial-stage";

const end = new Date("2027-01-22T03:32:00Z");
const at = (days: number) => new Date(end.getTime() - days * 86_400_000);

test("ขั้นเตือนใช้ฟรี: 7 / 3 / 1 / หมดแล้วในช่วงผ่อนผัน — นอกนั้นไม่เตือน", () => {
  assert.deepEqual([8, 7.01, 7, 5, 3, 2, 1, 0.1, 0, -1, -2.99, -3, -40].map((d) => trialStage(end, at(d))), [null, null, 7, 7, 3, 3, 1, 1, 0, 0, 0, null, null]);
  assert.match(trialMessage(7, end, 5).title, /อีก 5 วัน/);
});

test("ผ่อนผัน 3 วันหลังหมดช่วงฟรี: ใช้ได้เหมือนช่วงทดลอง แล้วจึงล็อก · เคยจ่ายแล้วไม่มีผ่อนผัน", () => {
  const e = (d: number, paidUntil: Date | null = null, trial: Set<string> | null = null) => entitlementOf({ signupSource: "self", trialEndsAt: end, paidUntil, now: at(d), enforce: true, trial })!;
  assert.deepEqual([e(1).phase, e(-1).phase, e(-1).daysLeft, e(-3).phase], ["trial", "grace", 2, "expired"]);
  assert.equal(lockFor(e(-1), "/hr"), null);
  assert.equal(lockFor(e(-1, null, new Set(["chat"])), "/hr")?.kind, "module");
  assert.equal(e(-1, at(0.5)).phase, "expired");
});

const modules = ["report_task", "hr", "maintenance", "chat", "daily_worker"];
const of = (code: string, x: Partial<Parameters<typeof rightsOf>[0]> = {}) => rightsOf({ roles: [code], permissions: ROLE_GRANTS[code]!, modules, boss: "Boss", ...x });
const says = (list: string[], word: string) => list.some((r) => r.includes(word));

test("สิทธิ์ตั้งต้นของ 4 ตำแหน่งพูดตรงกับระบบ", () => {
  const [boss, it, lead, staff] = ["CEO", "ADMIN", "MANAGER", "STAFF"].map((c) => of(c));
  assert.ok(says(boss!.can, "เงินเดือนของทุกคน") && says(boss!.can, "อนุมัติ OT") && says(boss!.can, "อนุมัติการสั่งซื้อ") && says(boss!.can, "ทุกคนในบริษัท"));
  assert.ok(says(boss!.cannot, "ตั้งค่าบริษัท")); // Boss ที่ถูกเชิญ ยังไม่ได้รับเป็นเจ้าของ
  assert.ok(says(it!.can, "ตั้งค่าบริษัท") && says(it!.can, "สิทธิ์") === false && says(it!.can, "กำหนดว่าตำแหน่งไหน") && says(it!.cannot, "เงินเดือนของคนอื่น") && says(it!.cannot, "อนุมัติ OT"));
  assert.ok(says(lead!.can, "อนุมัติใบลา") && says(lead!.cannot, "อนุมัติ OT") && says(lead!.can, "เชิญคน") && says(lead!.cannot, "สิทธิ์ของตำแหน่ง"));
  assert.ok(says(staff!.cannot, "อนุมัติใบลา") && says(staff!.cannot, "มอบหมายงานซ่อม") && says(staff!.can, "แจ้งของเสีย") && says(staff!.cannot, "งานของคนอื่น") && says(staff!.can, "ลงเวลา"));
});

test("หัวหน้าที่ยังไม่ได้ตั้งแผนก = บอกว่ายังไม่เห็นงานของทีม · ปิดโมดูลแล้วไม่พูดถึง", () => {
  assert.ok(says(of("MANAGER", { headOf: [] }).cannot, "ตั้งให้เป็นหัวหน้าแผนกก่อน"));
  assert.ok(says(of("MANAGER", { headOf: ["ช่าง"] }).can, "แผนกช่าง"));
  const noMaint = of("STAFF", { modules: ["report_task", "hr"] });
  assert.ok(!says([...noMaint.can, ...noMaint.cannot], "ซ่อม"));
});
