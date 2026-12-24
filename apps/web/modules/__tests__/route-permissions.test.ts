import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

/**
 * Fix-list ข้อ 2 track A (Claude outputs/SmartBoss-Fix-List-2026-09-11.md) —
 * "proxy.ts เช็คแค่ล็อกอินหรือยัง สิทธิ์จริงอยู่ที่ handler แต่ละตัว —
 * handler ไหนลืมเรียก = เปิดโล่ง"
 *
 * เทสต์นี้เป็น static audit — อ่านซอร์สโค้ดของทุก route.ts เป็นข้อความ (ไม่
 * import/เรียกจริง เพราะ route handler พึ่ง next/headers's cookies() ซึ่งต้อง
 * มี request context จริงของ Next server เท่านั้น stub ไม่ได้ — ดู track B)
 * แล้ว assert ว่าทุกไฟล์เรียก guard function ที่รู้จัก หรืออยู่ใน allowlist
 * public/secret ที่ประกาศไว้ชัดเจนด้านล่าง route ใหม่ที่ไม่เข้าเงื่อนไขทั้งคู่
 * = เทสต์นี้แดงทันที (จับ "ลืมเรียก guard" ได้ — จับไม่ได้ว่า "เรียกถูก level
 * ไหม", นั่นคือหน้าที่ของมิติที่สองด้านล่าง + การรีวิวมือ)
 */

const API_DIR = join(__dirname, "..", "..", "app", "api");

/** ชื่อฟังก์ชัน/แพตเทิร์นที่นับว่า "มี guard" — requireAuth/requireOrg/
 * requirePermission เป็นแบบ Server Component (redirect เมื่อไม่ผ่าน) ส่วน
 * getSession() คือแพตเทิร์นของ API route เอง (คืน JSON error เอง เพราะ
 * endpoint แบบ JSON ไม่ควร redirect) — ทั้งคู่นับเป็น guard ที่ถูกต้อง */
const GUARD_PATTERNS = [
  /requireAuth\s*\(/,
  /requireOrg\s*\(/,
  /requirePermission\s*\(/,
  /getSession\s*\(/,
  /CRON_SECRET/,
  // แชท: modules/chat/data/route-helpers.ts chatActor() = requireOrg() + สิทธิ์ chat.access
  /chatActor\s*\(/,
  // Google Ads: modules/ads/data/access.ts adsRoute(permission, ...) = requireAdsApi() →
  // getSession() + ต้องมีบริษัท + บริษัทเปิดโมดูล Ads + hasPermission(permission) (null = ผู้เรียกเช็คเอง เช่น สมาชิกกลุ่ม Ads Agent)
  /adsRoute\s*(<[^>]*>)?\s*\(/,
  // n8n: modules/ads/data/agent-auth.ts agentRoute() = Bearer token ที่ผูกกับบริษัท (ไม่มี session — /api/agent/* ยกเว้นใน proxy.ts)
  /agentRoute\s*(<[^>]*>)?\s*\(/,
];

/** route ที่ตั้งใจไม่มี guard ตัวไหนเลยข้างบน — ต้องมีเหตุผลกำกับทุกตัว เพิ่ม
 * ใหม่ = ต้องมาแก้ที่นี่โดยตั้งใจ (เหมือน CROSS_ORG_REASONS) ห้ามเงียบ ๆ */
const PUBLIC_OR_SECRET_ROUTES: Record<string, string> = {
  "auth/google/route.ts": "เริ่มล็อกอินด้วย Google (ก่อนมี session) — แค่สร้าง state แล้วพาไป Google · ปิดเป็น 404 เมื่อไม่ตั้ง client id",
  "auth/google/callback/route.ts": "รับผลจาก Google — ตรวจ state กับ cookie, จำกัดความถี่, แลก code กับ Google โดยตรง, เข้าได้เฉพาะบัญชีที่มีอยู่และไม่ได้เปิด 2 ชั้น",
  "auth/join/route.ts": "pre-login: รับคำเชิญด้วย token เฉพาะใบ (acceptInvite ตรวจเอง), rate-limited — ยังไม่มีบัญชีให้เช็ค",
  "auth/reset/route.ts": "pre-login: ลืมรหัสผ่าน ยืนยันด้วยรหัสทางอีเมล (ผิดได้ 5 ครั้ง), rate-limited",
  "auth/signup/route.ts": "pre-login: สมัครใช้งานเอง ยืนยันอีเมลด้วยรหัส + ticket, rate-limited",
  "auth/line/invite/route.ts": "pre-login: ยืนยัน LINE ID token + รหัสครั้งเดียวจากฝ่ายบุคคล + เลขท้ายเบอร์โทร, rate-limited",
  "auth/line/link/route.ts":
    "pre-login: ยืนยัน LINE ID token + รหัสผ่านเอง, rate-limited — ยังไม่มี session ให้เช็ค",
  "auth/line/route.ts":
    "pre-login: ยืนยัน LINE ID token เอง, rate-limited — ยังไม่มี session ให้เช็ค",
  "auth/login/route.ts": "จุดเข้าสู่ระบบเอง — บังคับ session ก่อนก็ล็อกอินไม่ได้เลย",
  "auth/logout/route.ts": "เรียกได้แม้ไม่มี session (เพิกถอน token ถ้ามี ไม่มีก็ no-op ปลอดภัย)",
  "auth/refresh/route.ts": "จุดขอ token ใหม่เอง — access token อาจหมดอายุไปแล้วตอนเรียก",
  "auth/refresh/current/route.ts":
    "อ่าน refresh cookie ของเครื่องนี้เอง (cookie ส่งมาเฉพาะ path /api/auth/refresh) คืนแค่ id แถว ไม่มีข้อมูลบริษัท ไม่มี cookie = คืน null",
  "auth/refresh/logout/route.ts":
    "ออกจากระบบ: เพิกถอน refresh token จาก cookie ของผู้เรียกเอง ไม่มี cookie ก็ no-op ปลอดภัย (เหตุผลเดียวกับ auth/logout)",
  "webhooks/line/media/[id]/route.ts":
    "LINE/พาร์ทเนอร์เปิดรูป-ไฟล์ที่ตอบกลับไป ไม่มี session — ต้องมีลายเซ็น HMAC พร้อมวันหมดอายุในลิงก์ เฉพาะข้อความขาออก และบริษัทต้องเปิดสวิตช์อยู่",
  "webhooks/line/route.ts":
    "LINE เรียกเข้ามา ไม่มี session — ตรวจลายเซ็น HMAC (x-line-signature) กับ LINE_CHANNEL_SECRET ไม่ผ่าน = 401 ไม่ตั้งรหัส = 404 และไม่แตะข้อมูลใด ๆ",
  "webhooks/stripe/route.ts":
    "webhook จาก Stripe: ยืนยันด้วยลายเซ็น HMAC ของ Stripe (STRIPE_WEBHOOK_SECRET, verifyStripeSignature, เวลาห่างเกิน 5 นาทีไม่รับ) ไม่ใช่ session ผู้ใช้ · ปิด (404) จนกว่าจะตั้งกุญแจ",
  "webhooks/multipost/notify/route.ts":
    "webhook จาก Multi Post: ยืนยันด้วย token ที่เซ็นด้วย SSO_MULTIPOST_SECRET (verifyAppToken, อายุ 60 วินาที) ไม่ใช่ session ผู้ใช้",
  "report-task/holidays/route.ts":
    "proxy ไป public API ของบุคคลที่สาม ไม่มีข้อมูลบริษัทเลย — ยังต้อง login ผ่าน proxy.ts อยู่ดี (ไม่อยู่ใต้ /api/auth|cron|webhooks) แค่ไม่ต้องเช็คสิทธิ์เพิ่มในนี้",
  "report-task/holidays/countries/route.ts":
    "เหตุผลเดียวกับ holidays/route.ts ข้างบน",
  "version/route.ts":
    "คืนแค่รหัส build ของเว็บ (ไม่มีข้อมูลบริษัท/ผู้ใช้) — ยังต้อง login ผ่าน proxy.ts อยู่ดี",
};

function listRouteFiles(dir: string, base = ""): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const rel = base ? `${base}/${entry}` : entry;
    if (statSync(full).isDirectory()) {
      out.push(...listRouteFiles(full, rel));
    } else if (entry === "route.ts") {
      out.push(rel);
    }
  }
  return out;
}

test("ทุก apps/web/app/api/**/route.ts เรียก guard ที่รู้จัก หรืออยู่ใน allowlist public/secret", () => {
  const routes = listRouteFiles(API_DIR);
  assert.ok(routes.length > 0, `ไม่เจอไฟล์ route.ts เลยใน ${API_DIR} — path ผิดหรือเปล่า`);

  const missing: string[] = [];
  for (const rel of routes) {
    if (rel in PUBLIC_OR_SECRET_ROUTES) continue;
    const src = readFileSync(join(API_DIR, rel), "utf8");
    const hasGuard = GUARD_PATTERNS.some((p) => p.test(src));
    if (!hasGuard) missing.push(rel);
  }

  assert.deepEqual(
    missing,
    [],
    `route นี้ไม่เรียก guard ที่รู้จักเลย (requireAuth/requireOrg/requirePermission/ ` +
      `getSession/CRON_SECRET) และไม่อยู่ใน PUBLIC_OR_SECRET_ROUTES — ถ้าตั้งใจให้เข้าถึง ` +
      `ได้โดยไม่ต้องมีสิทธิ์ ให้เพิ่มเข้า allowlist พร้อมเหตุผล ไม่งั้นแก้ route ให้เรียก ` +
      `guard: ${missing.join(", ")}`
  );

  // allowlist ต้องไม่มีรายการค้างที่ไฟล์ถูกลบ/ย้ายไปแล้ว (กันเหมือนที่ discord-ingest
  // เคยอยู่ในนี้ก่อนถูกลบทั้งฟีเจอร์ — ต้องมาเอาออกจาก allowlist ด้วย ไม่ใช่แค่ลบไฟล์)
  const routeSet = new Set(routes);
  const stalePublicEntries = Object.keys(PUBLIC_OR_SECRET_ROUTES).filter((p) => !routeSet.has(p));
  assert.deepEqual(
    stalePublicEntries,
    [],
    `PUBLIC_OR_SECRET_ROUTES มีรายการที่ route.ts ไม่มีอยู่จริงแล้ว — เอาออก: ${stalePublicEntries.join(", ")}`
  );
});

test("รายงาน route ที่ทำ mutation แต่เช็คแค่ auth ไม่เช็ค permission (ไว้รีวิวมือ ไม่ fail)", (t) => {
  const routes = listRouteFiles(API_DIR);
  const MUTATING_METHOD = /export\s+(?:async\s+)?function\s+(POST|PUT|PATCH|DELETE)\b/;
  const HAS_PERMISSION_CHECK = /requirePermission\s*\(|hasPermission\s*\(/;
  const HAS_AUTH_ONLY = /requireAuth\s*\(|requireOrg\s*\(|getSession\s*\(/;

  const flagged: string[] = [];
  for (const rel of routes) {
    if (rel in PUBLIC_OR_SECRET_ROUTES) continue;
    const src = readFileSync(join(API_DIR, rel), "utf8");
    if (!MUTATING_METHOD.test(src)) continue;
    if (HAS_PERMISSION_CHECK.test(src)) continue;
    if (HAS_AUTH_ONLY.test(src)) flagged.push(rel);
  }

  t.diagnostic(
    flagged.length === 0
      ? "ไม่มี route ที่ต้องรีวิวเพิ่ม"
      : `route ที่ทำ write แต่เช็คแค่ล็อกอิน ไม่เช็ค permission เจาะจง (${flagged.length} จุด) — ` +
          `ไม่ได้แปลว่าผิด (หลายจุดเป็นแค่ "แก้ข้อมูลของตัวเอง" ซึ่งไม่ต้องมี permission พิเศษ) ` +
          `แต่ควรรีวิวมือทีละจุด: ${flagged.join(", ")}`
  );
});
