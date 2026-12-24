#!/usr/bin/env node
// TOR แถว 159 — p95 ของ API ระบบบุคคล (apps/workforce-api) เส้นอ่านละ REQUESTS คำขอ (ค่าเริ่มต้น 100)
//   COOKIE="sb_access=..." node scripts/tor/measure-api.mjs        # หรือ TOKEN=...
//   ค่าเริ่มต้นยิง http://127.0.0.1:4100/api/workforce/v1 (BASE= เปลี่ยนได้ · นอกเครื่องต้องตั้ง ALLOW_REMOTE=1)
// ผ่าน = ทุกเส้นตอบ 2xx ครบ และ p95 ≤ P95_MS (300) · เส้นที่ไม่มีรหัสให้ลองจะขึ้น "ข้าม" และนับว่ายังไม่ครบ
const BASE = (process.env.BASE || "http://127.0.0.1:4100/api/workforce/v1").replace(/\/$/, "");
const TOTAL = Number(process.env.REQUESTS || 100);
const CONCURRENCY = Number(process.env.CONCURRENCY || 5);
const LIMIT_MS = Number(process.env.P95_MS || 300);
const token = process.env.TOKEN || /(?:^|;\s*)sb_access=([^;]+)/.exec(process.env.COOKIE || "")?.[1];
if (!["127.0.0.1", "localhost", "[::1]"].includes(new URL(BASE).hostname) && process.env.ALLOW_REMOTE !== "1") {
  console.error("BASE ไม่ใช่เครื่องนี้ — ถ้าเป็นเครื่องทดสอบจริง ๆ ตั้ง ALLOW_REMOTE=1");
  process.exit(2);
}
if (!token) {
  console.error('ต้องตั้ง COOKIE="sb_access=..." หรือ TOKEN=');
  process.exit(2);
}
const headers = { authorization: `Bearer ${token}` };
const get = (path) => fetch(BASE + path, { headers, redirect: "manual", signal: AbortSignal.timeout(15_000) });
const json = async (path) => {
  const res = await get(path);
  return res.ok ? res.json() : null;
};

const me = await get("/me");
if (!me.ok) {
  console.error(`เข้าใช้ไม่ได้ (/me ตอบ ${me.status}) — token หมดอายุ? (อายุ 15 นาที)`);
  process.exit(2);
}

const day = (offset) => new Date(Date.now() + offset * 86_400_000).toLocaleDateString("en-CA", { timeZone: "Asia/Bangkok" });
const today = day(0);
const range = `from=${day(-30)}&to=${today}`;
const year = today.slice(0, 4);

const first = async (path, key = "id") => (await json(path))?.items?.[0]?.[key];
const ids = {
  company: await first("/companies"),
  person: await first("/people"),
  employment: await first("/employments"),
  device: await first("/devices"),
  site: await first("/sites"),
  run: await first("/payroll-runs"),
  leaveType: await first("/leave-types"),
  period: await first("/timesheet-periods"),
  event: await first(`/time-events?date=${today}`),
};
ids.runEmployment = ids.run ? await first(`/payroll-runs/${ids.run}/employees`, "employment_id") : undefined;

const need = (path, ...keys) => {
  const missing = keys.filter((k) => !ids[k]);
  return missing.length ? { skip: `${path} (ไม่มีข้อมูล ${missing.join(",")})` } : { path: path.replace(/\{(\w+)\}/g, (_, k) => ids[k]) };
};

// ไม่รวม: device-ingestion (ใช้ลายเซ็นเครื่อง และ commands จองงาน) · download-url / verify / export (สร้างลิงก์หรือจดประวัติ)
const routes = [
  ...[
    "/health", "/health/ready", "/me", "/companies", "/org-units", "/sites", "/positions", "/people", "/employments",
    "/shifts", "/work-policies", "/roster-periods", `/shift-assignments?${range}`, "/recurring-work-patterns", `/holiday-calendars?${range}`,
    `/time-event-board?date=${today}`, `/time-events?date=${today}`, `/attendance-summary?${range}`, `/attendance-results?${range}`,
    "/attendance-exceptions", "/attendance-correction-requests", "/me/attendance-correction-requests", `/me/attendance-results?${range}`,
    "/audit-events", "/biometric-sync/overview", "/biometric-sync/jobs", "/biometric-sync/events", "/biometric-sync/mismatches",
    "/me/mobile-devices", "/me/checkin-sites", "/attendance-risk-assessments", "/attendance-policy-groups", "/attendance-policy-group-members",
    "/devices", `/raw-time-events?${range}`, "/biometric-enrollments", "/me/payslips", "/payroll-runs", "/payroll-periods",
    "/statutory-rule-sets", "/pay-items", "/leave-swaps/due", `/me/yearly-leave-balances?year=${year}`, `/me/holiday-allowances?${range}`,
    "/leave-types", `/leave-calendar?${range}`, "/me/leave-requests", "/leave-requests", "/overtime-requests", "/timesheet-periods",
  ].map((path) => ({ path })),
  need("/biometric-sync/settings?company_id={company}", "company"),
  need("/companies/{company}", "company"),
  need("/people/{person}", "person"),
  need("/employments/{employment}", "employment"),
  need("/employments/{employment}/assignments", "employment"),
  need("/employments/{employment}/biometric-access", "employment"),
  need("/compensation-rates?employment_id={employment}", "employment"),
  need(`/leave-balances?employment_id={employment}&period_year=${year}`, "employment"),
  need("/sites/{site}", "site"),
  need("/devices/{device}", "device"),
  need("/time-events/{event}/origin", "event"),
  need("/payroll-runs/{run}", "run"),
  need("/payroll-runs/{run}/employees", "run"),
  need("/payroll-runs/{run}/employees/{runEmployment}/trace", "run", "runEmployment"),
  need(`/leave-types/{leaveType}/yearly-entitlements?year=${year}`, "leaveType"),
  need(`/leave-types/{leaveType}/month-allowances?year=${year}`, "leaveType"),
  need(`/leave-types/{leaveType}/holiday-balances?month=${today.slice(0, 7)}`, "leaveType"),
  need("/timesheet-periods/{period}/timesheets", "period"),
];

let failed = 0;
let skipped = 0;
let worst = 0;
for (const route of routes) {
  if (route.skip) {
    skipped++;
    console.log(`ข้าม    ${route.skip}`);
    continue;
  }
  const times = [];
  const statuses = {};
  let next = 0;
  await Promise.all(
    Array.from({ length: CONCURRENCY }, async () => {
      while (next++ < TOTAL) {
        const start = performance.now();
        try {
          const res = await get(route.path);
          await res.arrayBuffer();
          statuses[res.status] = (statuses[res.status] || 0) + 1;
        } catch {
          statuses.error = (statuses.error || 0) + 1;
        }
        times.push(performance.now() - start);
      }
    }),
  );
  times.sort((a, b) => a - b);
  const at = (p) => Math.round(times[Math.min(times.length - 1, Math.ceil(times.length * p) - 1)]);
  const ok = Object.keys(statuses).every((s) => Number(s) >= 200 && Number(s) < 300) && at(0.95) <= LIMIT_MS;
  if (!ok) failed++;
  worst = Math.max(worst, at(0.95));
  console.log(`${ok ? "ผ่าน " : "ไม่ผ่าน"} ${route.path.split("?")[0]}  p50=${at(0.5)} p95=${at(0.95)} max=${at(1)} ms ${JSON.stringify(statuses)}`);
}
console.log(`สรุป: วัด ${routes.length - skipped} เส้น เส้นละ ${TOTAL} คำขอ · ไม่ผ่าน ${failed} · ข้าม ${skipped} · p95 สูงสุด ${worst} ms (เกณฑ์ ≤ ${LIMIT_MS})`);
process.exit(failed ? 1 : skipped ? 3 : 0);
