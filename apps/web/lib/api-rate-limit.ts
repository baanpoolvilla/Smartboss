/**
 * จำกัดคำขอ API ต่อ IP ต่อวินาที — TOR แถว 134
 *
 * นับในหน่วยความจำของโปรเซสเว็บ (prod มีโปรเซสเดียว) จึงไม่พึ่ง Redis
 * เกินเพดานตอบ 429 · การโหลดรูป/ไฟล์ (/api/files) ไม่นับ เพราะหน้าเดียวยิงได้หลายสิบครั้ง และทั้งออฟฟิศใช้ IP เดียวได้
 *   API_RATE_LIMIT_PER_SEC=100   (0 = ปิด)
 *   API_RATE_LIMIT_ENFORCE=0     จดอย่างเดียว ไม่บล็อก
 */
const windows = new Map<string, { second: number; count: number }>();

export function apiRateDecision(
  ip: string | null,
  env: Record<string, string | undefined> = process.env,
  nowMs: number = Date.now(),
): "ok" | "log" | "block" {
  const limit = Number(env.API_RATE_LIMIT_PER_SEC || 100);
  // ไม่มี IP / เรียกจากในเครื่อง (cron, health check) ไม่นับ
  if (!(limit > 0) || !ip || ip === "127.0.0.1" || ip === "::1") return "ok";

  const second = Math.floor(nowMs / 1000);
  if (windows.size > 10_000) {
    for (const [k, w] of windows) if (w.second < second) windows.delete(k);
  }
  let w = windows.get(ip);
  if (!w || w.second !== second) {
    w = { second, count: 0 };
    windows.set(ip, w);
  }
  w.count += 1;
  if (w.count <= limit) return "ok";
  // จดครั้งเดียวต่อวินาทีต่อ IP กัน log ท่วม
  if (w.count === limit + 1) console.warn(`[rate-limit] ip=${ip} เกิน ${limit} คำขอ/วินาที`);
  return env.API_RATE_LIMIT_ENFORCE === "0" ? "log" : "block";
}

export const countsForRateLimit = (pathname: string) => pathname.startsWith("/api/") && !pathname.startsWith("/api/files/");

/** Caddy เขียนทับ X-Forwarded-For จากภายนอก ตัวแรกจึงเป็น IP จริงของผู้เรียก */
export function clientIp(headers: { get(name: string): string | null }): string | null {
  return headers.get("x-forwarded-for")?.split(",")[0]?.trim() || null;
}
