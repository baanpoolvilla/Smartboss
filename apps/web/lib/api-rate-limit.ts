import { INTERNAL_HEADER, internalKey } from "./data-api/internal";
import { torStrict } from "./tor-strict";

/**
 * จำกัดคำขอต่อ IP ต่อวินาที — TOR แถว 134
 *
 * นับในหน่วยความจำของโปรเซสเว็บ (prod มีโปรเซสเดียว) จึงไม่พึ่ง Redis · แยก 2 ถัง:
 *   api   = /api/* + ทุกคำขอที่ไม่ใช่ GET ของหน้าเว็บ (server action) + ลิงก์ส่งออกไฟล์ (.../export)
 *   files = /api/files/* (รูป/ไฟล์แนบ)
 *
 *   API_RATE_LIMIT_PER_SEC=100        (0 = ปิด)
 *   API_FILES_RATE_LIMIT_PER_SEC=600  (0 = ปิด)
 *   API_RATE_LIMIT_ENFORCE=1          ตอบ 429 จริง (TOR_STRICT=1 เปิดให้เอง · ตั้ง 0 เพื่อจดอย่างเดียว)
 *
 * ทำไมไฟล์ไม่ใช่ 100: หน้าเดียว (อัลบั้ม/แกลเลอรีรายงาน) เบราว์เซอร์ขอรูปล่วงหน้าได้ราว 100 ใบพร้อมกันบน HTTP/2
 * และทั้งออฟฟิศใช้ IP เดียว — ที่ 100 รูปจะแตกให้คนใช้จริงเห็น (เบราว์เซอร์ไม่ลองโหลดรูปที่ได้ 429 ใหม่)
 * 600 = ราว 5 คนเปิดหน้ารูปเต็มจอในวินาทีเดียวกัน
 *
 * หลัง Cloudflare: deploy/Caddyfile ตั้ง trusted_proxies และส่ง IP จริงของผู้ใช้มาใน X-Forwarded-For (docs/tor-cloudflare.md)
 */
type Bucket = "api" | "files";
const DEFAULT_LIMIT: Record<Bucket, number> = { api: 100, files: 600 };

/** ขึ้นวินาทีใหม่ล้างทั้งชุด — หน่วยความจำไม่เกินจำนวน IP ที่ยิงมาในวินาทีเดียว */
let currentSecond = -1;
const counts = new Map<string, number>();

export function apiRateDecision(
  ip: string | null,
  env: Record<string, string | undefined> = process.env,
  nowMs: number = Date.now(),
  bucket: Bucket = "api",
): "ok" | "log" | "block" {
  const limit = Number((bucket === "files" ? env.API_FILES_RATE_LIMIT_PER_SEC : env.API_RATE_LIMIT_PER_SEC) || DEFAULT_LIMIT[bucket]);
  // ไม่มี IP / เรียกจากในเครื่อง (cron, health check) ไม่นับ
  if (!(limit > 0) || !ip || ip === "127.0.0.1" || ip === "::1") return "ok";

  const second = Math.floor(nowMs / 1000);
  if (second !== currentSecond) {
    currentSecond = second;
    counts.clear();
  }
  const key = `${bucket} ${ip}`;
  const count = (counts.get(key) ?? 0) + 1;
  counts.set(key, count);
  if (count <= limit) return "ok";
  // จดครั้งเดียวต่อวินาทีต่อ IP กัน log ท่วม
  if (count === limit + 1) console.warn(`[rate-limit] ip=${ip} (${bucket}) เกิน ${limit} คำขอ/วินาที`);
  const enforce = env.API_RATE_LIMIT_ENFORCE ? env.API_RATE_LIMIT_ENFORCE === "1" : torStrict(env);
  return enforce ? "block" : "log";
}

/** คำขอนี้นับในถังไหน — null = ไม่นับ (เปิดหน้าเว็บ/ไฟล์ static) */
export function rateBucket(method: string, pathname: string, headers: { get(name: string): string | null }): Bucket | null {
  if (pathname.startsWith("/api/files/")) return "files";
  // เซิร์ฟเวอร์เว็บเรียกตัวเอง (ส่ง IP ผู้ใช้ต่อมาด้วย) ไม่นับซ้ำ — ต้องมีรหัสภายในถูกต้องเท่านั้น
  if (pathname.startsWith("/api/data/")) return headers.get(INTERNAL_HEADER) === internalKey() ? null : "api";
  if (pathname.startsWith("/api/")) return "api";
  if (method !== "GET" && method !== "HEAD") return "api";
  return pathname.endsWith("/export") ? "api" : null;
}

/** หัวบอกว่า 429 มาจากตัวจำกัดนี้ (คำขอยังไม่ได้ทำงาน ส่งซ้ำได้) — lib/auth-fetch.ts ใช้ลองใหม่ให้เอง */
export const RATE_LIMITED_HEADER = "x-sb-rate-limited";

/** ใช้ใน proxy.ts: ได้ Response = ตอบกลับทันที · null = ปล่อยผ่าน */
export function rateLimitResponse(
  method: string,
  pathname: string,
  headers: { get(name: string): string | null },
  env: Record<string, string | undefined> = process.env,
  nowMs: number = Date.now(),
): Response | null {
  const bucket = rateBucket(method, pathname, headers);
  if (!bucket || apiRateDecision(clientIp(headers), env, nowMs, bucket) !== "block") return null;
  return Response.json({ error: "คำขอถี่เกินไป ลองใหม่อีกครั้ง" }, { status: 429, headers: { "Retry-After": "1", [RATE_LIMITED_HEADER]: "1" } });
}

/** Caddy เขียนทับ X-Forwarded-For จากภายนอก ตัวแรกจึงเป็น IP จริงของผู้เรียก */
export function clientIp(headers: { get(name: string): string | null }): string | null {
  return headers.get("x-forwarded-for")?.split(",")[0]?.trim() || null;
}
