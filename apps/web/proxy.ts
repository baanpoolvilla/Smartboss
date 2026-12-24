import { NextResponse, type NextRequest } from "next/server";
import { verifyAccessToken } from "@smartboss/auth/jwt";
import { rateLimitResponse } from "./lib/api-rate-limit";
import { INTERNAL_HEADER, internalKey } from "./lib/data-api/internal";
import { twoFactorDenied } from "./lib/two-factor-proxy";
import { TWO_FACTOR_MODE_HEADER, TWO_FACTOR_SETUP_URL, twoFactorMode } from "@smartboss/auth/two-factor-policy";

/*
 * เดิมชื่อ middleware.ts — Next 16 เปลี่ยนชื่อ convention เป็น proxy
 * พฤติกรรมเหมือนเดิมทุกอย่าง เปลี่ยนแค่ชื่อไฟล์กับชื่อฟังก์ชันที่ export
 */

const COOKIE_ACCESS = "sb_access";

/**
 * path ที่เข้าถึงได้โดยไม่ต้อง login
 *
 * `/m` = LINE Mini App ซึ่ง **ต้องเปิดได้โดยยังไม่มี cookie** เพราะมันล็อกอินให้
 * ตัวเองผ่าน LIFF (ยืนยัน ID token กับ LINE → POST /api/auth/line → ได้ cookie)
 * ถ้าปล่อยให้ถูกเด้งไป /login ก่อน โค้ด LIFF จะไม่มีวันได้ทำงานเลย และพนักงาน
 * จะเจอหน้าล็อกอินของเว็บผู้บริหารแทนที่จะเป็นแอป
 *
 * ปลอดภัย เพราะตัวหน้าไม่ได้แสดงข้อมูลอะไรเอง — ข้อมูลทั้งหมดมาจาก `/api/m/*`
 * ซึ่งยังอยู่ใต้ `/api/` ที่ยังต้องมี session ตามเดิม
 */
// "/guide", "/install" = ลิงก์สั้นของคู่มือติดตั้ง (redirect ไป /guide.html ใน next.config) — พนักงานเปิดก่อนล็อกอิน
// "/worker-login" = คนงานไม่มีอีเมลสแกน QR จากหัวหน้า (23/12/2569) — รหัสอยู่หลัง # จึงไม่ถูกส่งมากับคำขอหน้าเว็บ
// "/signup", "/join", "/forgot-password" = สมัครใช้งานเอง / รับคำเชิญ / ลืมรหัสผ่าน (13/12/2569) — ยังไม่มีบัญชี
const PUBLIC_PATHS = ["/login", "/m", "/guide", "/install", "/signup", "/join", "/forgot-password", "/worker-login"];

function isPublic(pathname: string): boolean {
  if (PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`))) {
    return true;
  }
  // /api/* เปิดได้เฉพาะที่ระบุไว้ — ต้องตัดสินก่อนกฎนามสกุลไฟล์ด้านล่าง
  // ไม่งั้น /api/files/<key>.jpg จะถูกนับเป็น static แล้วหลุด auth ทั้งหมด
  if (pathname.startsWith("/api/")) {
    return (
      pathname.startsWith("/api/auth/") ||
      // API กลางของหน้าสาธารณะที่เข้าด้วยโทเคน (/join /s /u) — เรียกจากเซิร์ฟเวอร์เว็บเอง ตัวเส้นตรวจรหัสภายในเอง (lib/data-api/internal.ts)
      pathname.startsWith("/api/data/pub.") ||
      pathname.startsWith("/api/cron/") ||
      pathname.startsWith("/api/webhooks/") ||
      // n8n (Ads Agent) — ไม่มี session ทุก route ตรวจ Bearer token เองใน agentRoute (modules/ads/data/agent-auth.ts)
      pathname.startsWith("/api/agent/")
    );
  }

  // public upload link + Next internals + static
  return (
    pathname.startsWith("/u/") || // public external upload link
    pathname.startsWith("/_next/") ||
    pathname === "/favicon.ico" ||
    pathname.startsWith("/assets/") ||
    /\.[a-zA-Z0-9]+$/.test(pathname)
  );
}

/**
 * กัน clickjacking ทุกหน้า **ยกเว้น** `/m` — Mini App ต้องถูกฝังอยู่ในเว็บวิว
 * ของแอป LINE ได้ ถ้าส่ง DENY ไปด้วยจะโหลดไม่ขึ้นเลย ("This page couldn't
 * load" แบบไม่มี error ให้เห็น เพราะ webview เป็นฝ่ายปฏิเสธ render เอง)
 *
 * ⚠ ต้องตั้งที่นี่ ไม่ใช่ next.config.mjs — header ที่ตั้งใน next.config.mjs
 * เป็นชั้นที่ชนะเสมอไม่ว่า middleware จะพยายามตั้ง/ลบยังไงก็ตาม (ทดสอบจริง
 * แล้วตอนไล่บั๊กนี้) ⇒ ถ้าประกาศ DENY แบบ blanket ไว้ที่นั่น จะยกเว้นเส้นทาง
 * ไหนไม่ได้เลยไม่ว่าจะเขียน source pattern ยังไง
 */
function withFrameProtection(res: NextResponse, pathname: string): NextResponse {
  if (pathname !== "/m" && !pathname.startsWith("/m/")) {
    res.headers.set("X-Frame-Options", "DENY");
  }
  return res;
}

/**
 * redirect ไปโดเมนที่ผู้ใช้เปิดอยู่จริง (Host / X-Forwarded-Host ที่ Caddy ส่งต่อมา)
 * ห้ามใช้ new URL(path, req.url) ตรง ๆ: บนเซิร์ฟเวอร์ Next รันหลัง Caddy ที่ 127.0.0.1:3000
 * req.url จึงอาจเป็น https://localhost:3000/... ผู้ใช้โดนพาไป localhost แล้วเข้าไม่ได้
 * (เกิดตอน access token หมดอายุแล้วเปิดแอป/กดแจ้งเตือน — login ใหม่แล้วหาย)
 * ใช้ path ล้วนเป็น Location ไม่ได้ — proxy ของ Next โยน "Invalid URL"
 */
function redirectTo(req: NextRequest, url: URL): NextResponse {
  const first = (v: string | null) => v?.split(",")[0]?.trim() || null;
  const host = first(req.headers.get("x-forwarded-host")) ?? first(req.headers.get("host"));
  const proto = first(req.headers.get("x-forwarded-proto")) ?? req.nextUrl.protocol.replace(":", "");
  const origin = host ? `${proto}://${host}` : req.nextUrl.origin;
  return NextResponse.redirect(new URL(url.pathname + url.search, origin));
}

export async function proxy(req: NextRequest) {
  const { pathname, search } = req.nextUrl;

  const limited = rateLimitResponse(req.method, pathname, req.headers);
  if (limited) return limited;

  if (isPublic(pathname)) {
    // หัวนี้ proxy ตั้งเองเท่านั้น — ส่งมาจากข้างนอกต้องลบทิ้ง ไม่งั้นข้ามด่าน 2 ชั้นได้
    if (req.headers.has(TWO_FACTOR_MODE_HEADER)) {
      const clean = new Headers(req.headers);
      clean.delete(TWO_FACTOR_MODE_HEADER);
      return withFrameProtection(NextResponse.next({ request: { headers: clean } }), pathname);
    }
    return withFrameProtection(NextResponse.next(), pathname);
  }

  const token = req.cookies.get(COOKIE_ACCESS)?.value;
  const claims = token ? await verifyAccessToken(token) : null;

  if (!claims) {
    /*
     * เปิดหน้าเว็บ (ไม่ใช่ /api) ด้วย access token ที่หมดอายุ — ลองต่ออายุด้วย refresh
     * token ก่อน (อายุยาวกว่ามาก) แทนที่จะเด้งไปหน้า login ทันที เดิมเปิดแอปใหม่หลังปิดไป
     * เกิน 15 นาทีต้อง login ใหม่ทุกครั้ง ทั้งที่ session จริงยังไม่หมด เพราะตัวต่ออายุฝั่ง
     * หน้าเว็บ (SessionRefresher) ยังไม่ทันได้ทำงาน /api/auth/refresh ต่ออายุไม่ได้ค่อยพาไป
     * หน้า login เอง · คำขอ /api ปล่อยให้ตัวต่ออายุฝั่งหน้าเว็บจัดการเหมือนเดิม
     */
    // เปิดลิงก์ /api ตรง ๆ ในเบราว์เซอร์ (เช่น ดาวน์โหลดไฟล์) ก็ต่ออายุแล้วพากลับมาเหมือนหน้าเว็บ
    // server action (กดปุ่มบันทึก) ห้าม redirect: 307 พา POST ไปถึง /api/auth/refresh ซึ่งตอบ 200 — หน้าเว็บขึ้น
    // "สำเร็จ" ทั้งที่ action ไม่เคยรัน (เปิด PO ไม่ขึ้น / PR ต้องกด 2 ครั้ง 16/12/2569) ⇒ ตอบ 401 แบบ /api
    // แล้ว lib/auth-fetch.ts ต่ออายุและส่งซ้ำให้เอง
    const isServerAction = req.headers.has("next-action");
    if (!isServerAction && (!pathname.startsWith("/api/") || req.headers.get("sec-fetch-mode") === "navigate")) {
      const refreshUrl = new URL("/api/auth/refresh", req.url);
      refreshUrl.searchParams.set("next", pathname + search);
      return withFrameProtection(redirectTo(req, refreshUrl), pathname);
    }
    // /api ตอบ 401 เป็น JSON — เดิม redirect ไปหน้า login: fetch ตามไปได้ HTML แล้ว .json() พัง
    // หน้าเว็บขึ้น "โหลดข้อมูลไม่สำเร็จ" ทุกอันตอนกลับมาที่แท็บที่เปิดทิ้งไว้เกิน 15 นาที
    // ตอนนี้หน้าเว็บเห็น 401 → ต่ออายุแล้วลองใหม่เอง (lib/auth-fetch.ts)
    return withFrameProtection(
      NextResponse.json({ error: "session หมดอายุ" }, { status: 401 }),
      pathname
    );
  }

  // ถูกบังคับยืนยันตัวตน 2 ชั้นแต่ยังไม่เปิด (TOR แถว 136): เปิดหน้าเว็บ → หน้าตั้งค่า · /api และปุ่มบันทึก → 403
  const mode = twoFactorMode(req.method, pathname, pathname.startsWith("/api/data/") && req.headers.get(INTERNAL_HEADER) === internalKey());
  const denied = await twoFactorDenied(req, pathname, mode, claims);
  if (denied === "setup") return withFrameProtection(redirectTo(req, new URL(TWO_FACTOR_SETUP_URL, req.url)), pathname);
  if (denied) return withFrameProtection(denied, pathname);

  // ส่งเส้นทางต่อให้ layout (server component ไม่รู้เส้นทางเอง) — ใช้ตรวจสิทธิ์ตามค่าบริการตอนโหลดหน้า (lib/billing/entitlement.ts)
  const forward = new Headers(req.headers);
  forward.set("x-sb-path", pathname);
  forward.set(TWO_FACTOR_MODE_HEADER, mode);
  return withFrameProtection(NextResponse.next({ request: { headers: forward } }), pathname);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
