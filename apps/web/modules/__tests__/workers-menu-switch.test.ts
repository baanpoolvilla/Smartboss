import test from "node:test";
import assert from "node:assert/strict";
import { getVisibleModules } from "@/module-registry";
import { DW_PERMS, WORKERS_MENU_CODE, WORKER_ROLE_CODE } from "@/modules/daily_worker/permissions";
import { HR_PERMS } from "@/modules/hr/permissions";

const paths = (enabledCodes: string[], roles: string[], permissions: string[]) =>
  getVisibleModules({ enabledCodes, roles, permissions }).flatMap((m) => m.menus.map((x) => x.path));
const boss = [HR_PERMS.access, HR_PERMS.employeeView, DW_PERMS.view];

test("ปิดเมนูคนงาน = หายเฉพาะเมนูคนงาน เมนูอื่นของระบบบุคคลเหมือนเดิม", () => {
  const on = paths(["hr", WORKERS_MENU_CODE], ["CEO"], boss);
  const off = paths(["hr"], ["CEO"], boss);
  assert.ok(on.includes("/daily-workers/today"));
  assert.deepEqual(off, on.filter((p) => p !== "/daily-workers/today"));
});

test("คนงานยังมีหน้าลงเวลาเสมอ ไม่ขึ้นกับสวิตช์", () => {
  const off = paths(["hr"], [WORKER_ROLE_CODE], [HR_PERMS.access]);
  assert.ok(off.includes("/daily-workers/clock") && off.includes("/daily-workers/me"));
});

test("ไม่ได้เปิดระบบบุคคล = ไม่มีเมนูคนงาน แม้สวิตช์เปิดอยู่", () => {
  assert.ok(!paths([WORKERS_MENU_CODE], ["CEO"], boss).includes("/daily-workers/today"));
});
