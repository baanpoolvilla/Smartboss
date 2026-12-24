#!/usr/bin/env node
// TOR แถว 32, 71 — ตรวจ manifest แบบไม่ต้องมีคลัสเตอร์:  node scripts/tor/check-k8s.mjs
import { existsSync, readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(`../../deploy/${p}`, import.meta.url), "utf8").replace(/\r/g, "");
let failed = 0;
const check = (ok, name) => {
  console.log(`${ok ? "ผ่าน " : "ไม่ผ่าน"} ${name}`);
  if (!ok) failed++;
};

const tab = read("smartboss.crontab")
  .split("\n")
  .filter((l) => /^[\d*]/.test(l))
  .map((l) => {
    const m = l.match(/^(\S+ \S+ \S+ \S+ \S+) .*cron-run\.sh ([\w&=-]+)(?: ([\w-]+))? /);
    return m ? `${m[1]} | ${m[3] ?? "maintenance"}?task=${m[2]}` : `อ่านไม่ออก: ${l}`;
  })
  .sort();
const jobs = read("k8s/cronjobs.yaml")
  .split("\n---\n")
  .filter((d) => d.includes("kind: CronJob"))
  .map((d) => `${d.match(/schedule: "([^"]+)"/)?.[1]} | ${d.match(/"([^"]+\?task=[^"]+)"\]/)?.[1]}`)
  .sort();
check(tab.length > 0 && JSON.stringify(tab) === JSON.stringify(jobs), `CronJob ตรงกับ crontab (${tab.length} งาน)`);
if (JSON.stringify(tab) !== JSON.stringify(jobs)) console.log({ crontab: tab, cronjobs: jobs });

const unknown = jobs.map((j) => j.split(" | ")[1]?.split("?")[0]).filter((ep) => !existsSync(new URL(`../../apps/web/app/api/cron/${ep}/route.ts`, import.meta.url)));
check(unknown.length === 0, `ปลายทาง /api/cron มีจริง${unknown.length ? `: ไม่พบ ${unknown}` : ""}`);

for (const name of ["web", "api", "gateway", "worker"]) {
  const y = read(`k8s/${name}.yaml`);
  check(/maxUnavailable: 0/.test(y) && /replicas: 1\b/.test(y), `${name}: replicas 1 และ maxUnavailable 0`);
  if (name !== "worker") check(["startupProbe", "livenessProbe", "readinessProbe"].every((p) => y.includes(`${p}:`)), `${name}: probe ครบ`);
}
process.exit(failed ? 1 : 0);
