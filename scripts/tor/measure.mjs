#!/usr/bin/env node
// วัดผลตาม TOR แถว 129, 159 จากเครื่องใดก็ได้ (ไม่ต้องติดตั้งอะไรเพิ่ม)
//
//   node scripts/tor/measure.mjs https://app.example.com
//   COOKIE="sb_access=..." node scripts/tor/measure.mjs https://app.example.com /api/version /requests
//
// ยิงทีละไม่เกิน CONCURRENCY (ค่าเริ่มต้น 5) จำนวน REQUESTS ต่อเส้นทาง (100) — เบาพอสำหรับระบบที่ใช้งานอยู่
// ผลเป็น p95 ที่วัดจากเครื่องที่รัน (รวมเวลาเครือข่าย) · LCP/INP/CLS ใช้ Lighthouse แยก:
//   npx lighthouse https://app.example.com/login --preset=perf --form-factor=mobile --output=html --output-path=lighthouse.html
import tls from "node:tls";

const [base, ...paths] = process.argv.slice(2);
if (!base) {
  console.error("ใช้: node scripts/tor/measure.mjs <URL> [path ...]");
  process.exit(2);
}
const targets = paths.length ? paths : ["/login"];
const total = Number(process.env.REQUESTS || 100);
const concurrency = Number(process.env.CONCURRENCY || 5);
const headers = process.env.COOKIE ? { cookie: process.env.COOKIE } : {};
const url = new URL(base);

const tlsAccepts = (version) =>
  new Promise((resolve) => {
    const socket = tls.connect({ host: url.hostname, port: Number(url.port || 443), servername: url.hostname, minVersion: version, maxVersion: version }, () => {
      socket.end();
      resolve(true);
    });
    socket.on("error", () => resolve(false));
    socket.setTimeout(10_000, () => (socket.destroy(), resolve(false)));
  });

if (url.protocol === "https:") {
  console.log(`TLS 1.3: ${(await tlsAccepts("TLSv1.3")) ? "ต่อได้" : "ต่อไม่ได้"} · TLS 1.2: ${(await tlsAccepts("TLSv1.2")) ? "ยังรับ" : "ปฏิเสธ"}`);
}

let failed = false;
for (const path of targets) {
  const times = [];
  const statuses = {};
  let next = 0;
  await Promise.all(
    Array.from({ length: concurrency }, async () => {
      while (next++ < total) {
        const start = performance.now();
        try {
          const res = await fetch(new URL(path, url), { headers, redirect: "manual", signal: AbortSignal.timeout(15_000) });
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
  const bad = Object.keys(statuses).some((s) => s === "error" || Number(s) >= 400);
  const pass = !bad && at(0.95) <= 300;
  failed ||= !pass;
  console.log(`${pass ? "ผ่าน " : "ไม่ผ่าน"} ${path}  p50=${at(0.5)}ms p95=${at(0.95)}ms (เกณฑ์ ≤300) max=${at(1)}ms  ${JSON.stringify(statuses)}`);
}
process.exit(failed ? 1 : 0);
