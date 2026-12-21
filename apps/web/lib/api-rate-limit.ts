import { torStrict } from "./tor-strict";

/**
 * จำกัดคำขอ API ต่อ IP ต่อวินาที — TOR แถว 134
 *
 * นับในหน่วยความจำของโปรเซสเว็บ (prod มีโปรเซสเดียว) จึงไม่พึ่ง Redis
 * การโหลดรูป/ไฟล์ (/api/files) ไม่นับ เพราะหน้าเดียวยิงได้หลายสิบครั้ง
 *   API_RATE_LIMIT_PER_SEC=100   (0 = ปิด)
 *   API_RATE_LIMIT_ENFORCE=1     ตอบ 429 จริง (TOR_STRICT=1 เปิดให้เอง · ตั้ง 0 เพื่อจดอย่างเดียว)
 *
 * TOR แถว 134: จำกัด 100 คำขอ/วินาที/IP · แนะนำ: ดู log "[rate-limit]" ก่อนเปิดบล็อก และย้ายไปให้ WAF จำกัด
 * เพราะทั้งออฟฟิศออกเน็ตด้วย IP เดียว แต่ละแท็บเช็กข้อมูลทุก 4 วินาที จึงชนเพดานได้โดยไม่ได้ถูกโจมตี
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
  const enforce = env.API_RATE_LIMIT_ENFORCE ? env.API_RATE_LIMIT_ENFORCE === "1" : torStrict(env);
  return enforce ? "block" : "log";
}

export const countsForRateLimit = (pathname: string) => pathname.startsWith("/api/") && !pathname.startsWith("/api/files/") && !pathname.startsWith("/api/data/"); // /api/data = เซิร์ฟเวอร์เว็บเรียกตัวเอง ตรวจรหัสภายในอยู่แล้ว

/** Caddy เขียนทับ X-Forwarded-For จากภายนอก ตัวแรกจึงเป็น IP จริงของผู้เรียก */
export function clientIp(headers: { get(name: string): string | null }): string | null {
  return headers.get("x-forwarded-for")?.split(",")[0]?.trim() || null;
}
