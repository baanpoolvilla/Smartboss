/**
 * ตัววัดความเร็วฝั่งเซิร์ฟเวอร์ (Node runtime เท่านั้น) — เรียกจาก instrumentation.ts
 * แยกไฟล์ไว้เพื่อไม่ให้ Next.js เอาไป build เป็น Edge แล้วเตือน process.memoryUsage / node:perf_hooks
 * รายละเอียดดูหัวไฟล์ instrumentation.ts
 */
import { monitorEventLoopDelay } from "node:perf_hooks";
import { captureConsoleErrors } from "./lib/error-capture";
import { releaseAbortedRequests } from "./lib/release-aborted-requests";

export function startPerfMonitor() {
  releaseAbortedRequests();
  captureConsoleErrors();
  // ค่าตั้งจากหน้า /platform-settings ทับ env — โหลดตอนสตาร์ตและทุก 30 วินาที · ยังไม่มีตาราง/ฐานล่ม = ใช้ env ตามเดิม
  const load = () =>
    void import("./lib/platform-settings")
      .then((m) => m.applyPlatformSettings())
      .catch(() => {})
      // เปิดคิว Bull อยู่ = ให้ตัวรับงานทำงานที่ค้างก่อนรีสตาร์ตต่อ (ปิดอยู่ไม่โหลดอะไรเพิ่ม)
      .then(() => (process.env.QUEUE_BULL === "1" ? import("./lib/queue").then((m) => m.startQueues()) : undefined))
      .catch((error) => console.error("[queue] เปิดตัวรับงานไม่ได้", error));
  load();
  setInterval(load, 30_000).unref();

  // ให้ proxy.ts ถามได้ว่าใครยังไม่เปิด 2 ชั้นทั้งที่ถูกบังคับ (TOR แถว 136) — proxy ไม่ต่อฐานข้อมูลเอง · โหลดไม่ได้ = getSession ยังกันอยู่
  void import("@smartboss/auth/two-factor-gate")
    .then((m) => void ((globalThis as { __sbTwoFactorBlocked?: typeof m.proxyTwoFactorBlocked }).__sbTwoFactorBlocked = m.proxyTwoFactorBlocked))
    .catch((error) => console.error("[auth] โหลดด่าน 2 ชั้นของ proxy ไม่ได้", error));

  const h = monitorEventLoopDelay({ resolution: 20 });
  h.enable();
  const ms = (ns: number) => Math.round(ns / 1e6);
  const timer = setInterval(() => {
    const p99 = ms(h.percentile(99));
    if (p99 >= 100) {
      const mem = process.memoryUsage();
      console.warn(
        `[perf] event-loop p50=${ms(h.percentile(50))}ms p99=${p99}ms max=${ms(h.max)}ms heap=${Math.round(mem.heapUsed / 1048576)}MB rss=${Math.round(mem.rss / 1048576)}MB`,
      );
    }
    h.reset();
  }, 60_000);
  timer.unref();
}
