/**
 * ตัววัดความเร็วฝั่งเซิร์ฟเวอร์ (Node runtime เท่านั้น) — เรียกจาก instrumentation.ts
 * แยกไฟล์ไว้เพื่อไม่ให้ Next.js เอาไป build เป็น Edge แล้วเตือน process.memoryUsage / node:perf_hooks
 * รายละเอียดดูหัวไฟล์ instrumentation.ts
 */
import { monitorEventLoopDelay } from "node:perf_hooks";

export function startPerfMonitor() {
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
