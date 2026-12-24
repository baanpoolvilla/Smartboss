/**
 * หัว HTTP ด้านความปลอดภัย (TOR แถว 31) — ใช้โดย next.config.mjs · ทดสอบใน modules/security/security-headers.test.ts
 *
 * แยก 2 ชั้น:
 *  - CSP บังคับจริง: เฉพาะข้อที่ไม่กระทบอะไรในระบบ (base-uri, object-src, frame-ancestors)
 *  - CSP แบบ Report-Only: นโยบายเต็ม เบราว์เซอร์แค่บันทึกใน console ไม่บล็อก — ดูให้ครบก่อนค่อยย้ายมาบังคับ
 *
 * ไม่ใส่ CSP ให้ /api/*: หัวที่ตั้งใน next.config มาก่อน แล้ว Next จะ "ทิ้ง" หัวชื่อเดียวกันของ route
 * (next/dist/server/send-response.js) — sandbox ของ /api/file-preview และไฟล์ .html จะหายไป
 */

const BASE = ["base-uri 'self'", "object-src 'none'"];

/** นโยบายเต็ม — โดเมนไฟล์/แอปที่ฝังต่างกันตามการติดตั้ง จึงอนุญาต https: กว้าง ๆ ในรูป/เฟรม */
const FULL_POLICY = [
  "default-src 'self'",
  // Next และสคริปต์ธีมใน layout เป็น inline · LIFF SDK ของ LINE
  "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' blob: https://static.line-scdn.net",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "media-src 'self' data: blob: https:",
  "font-src 'self' data:",
  "connect-src 'self' data: blob: https: wss:",
  "worker-src 'self' blob:",
  "frame-src 'self' data: blob: https:",
  "form-action 'self' https:",
  ...BASE,
].join("; ");

const COMMON = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    // ปิดเฉพาะที่ไม่มีหน้าไหนใช้ · กล้อง/ไมค์/ตำแหน่ง/คลิปบอร์ด/แชร์จอ ไม่แตะ (แชท ลงเวลา แอปที่ฝัง)
    key: "Permissions-Policy",
    value: "bluetooth=(), browsing-topics=(), hid=(), midi=(), payment=(), serial=(), usb=()",
  },
];

const csp = (/** @type {string[]} */ parts) => [
  { key: "Content-Security-Policy", value: parts.join("; ") },
  { key: "Content-Security-Policy-Report-Only", value: FULL_POLICY },
];

/** กฎตาม path (รูปแบบของ headers() ใน next.config) — แต่ละ path เข้ากฎ CSP ข้อเดียว */
export const securityHeaderRules = [
  { source: "/(.*)", headers: COMMON },
  // ห้ามเว็บอื่นฝัง — ตรงกับ X-Frame-Options: DENY ใน proxy.ts
  { source: "/((?!api/|m/|m$).*)", headers: csp([...BASE, "frame-ancestors 'none'"]) },
  // LINE Mini App ต้องถูกฝังในเว็บวิวของ LINE ได้ จึงไม่มี frame-ancestors
  { source: "/m/:path*", headers: csp(BASE) },
];
