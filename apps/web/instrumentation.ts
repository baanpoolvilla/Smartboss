/**
 * ตัววัดความเร็วฝั่งเซิร์ฟเวอร์ — เขียนลง log อย่างเดียว ไม่แตะหน้าจอหรือข้อมูลใด ๆ
 * (ผู้ใช้ 18/11/2569 "ย้ายหน้าหน่วง โหลดข้อมูลช้า" · ฐานข้อมูลตอบ 1–3 ms แต่ API เล็ก ๆ ใช้ 0.8 วิ
 *  ⇒ สงสัยว่า next-server ตัวเดียวติดคิวจากงานหนัก ต้องวัดก่อนแก้)
 *
 * ทุก 60 วินาที: ถ้า event loop หน่วง (p99 ≥ 100 ms) เขียน "[perf] event-loop …" ลง journal
 * คิวรีที่ช้า ≥ 300 ms เขียนแยกจาก packages/database/client.ts ("[perf] slow query …")
 * ดู: journalctl -u smartboss-web --since today | grep '\[perf\]'
 */
export async function register() {
  // โค้ด Node อยู่ใน instrumentation-node.ts — import ภายในเงื่อนไขนี้ Next.js จะไม่ build ให้ Edge (ไม่มีคำเตือน)
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { startPerfMonitor } = await import("./instrumentation-node");
    startPerfMonitor();
  }
}

/** error ของคำขอฝั่งเซิร์ฟเวอร์ → Sentry (TOR แถว 145) · ไม่ตั้ง SENTRY_DSN = ไม่ทำอะไร */
export async function onRequestError(error: unknown, request: { path: string }) {
  if (process.env.NEXT_RUNTIME !== "nodejs" || !process.env.SENTRY_DSN) return;
  const { reportError } = await import("./lib/sentry-lite");
  await reportError(error, request.path);
}
