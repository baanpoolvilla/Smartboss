import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@smartboss/database";
import { audit, loadAuthUser, rateLimit } from "@smartboss/auth";

import { clientIp, userAgent, isNewDevice, announceNewDevice } from "../../_lib";
import { emailFromIdToken, googleConfig, publicOrigin, STATE_COOKIE } from "@/lib/google-oauth";
import { startSession } from "@/lib/onboarding/start-session";

export const runtime = "nodejs";

/** หน้าเปลี่ยนทางเอง (ไม่ใช่ 302) — cookie แบบ SameSite=Strict จะถูกส่งหลังมาจากเว็บ Google */
function go(path: string) {
  return new NextResponse(`<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=${path}">`, {
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
  });
}
const fail = (code: string) => go(`/login?oauth=${code}`);

export async function GET(req: NextRequest) {
  const config = googleConfig();
  if (!config) return new NextResponse("Not found", { status: 404 });
  const ip = clientIp(req);
  const ua = userAgent(req);
  if (!(await rateLimit(`login:${ip}`, 10, 60)).allowed) return fail("busy");

  const { searchParams } = req.nextUrl;
  const code = searchParams.get("code");
  const state = searchParams.get("state");
  if (!code || !state || state !== req.cookies.get(STATE_COOKIE)?.value) return fail("failed");

  const origin = publicOrigin(req.headers, req.nextUrl.origin);
  const token = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: config.clientId,
      client_secret: config.clientSecret,
      redirect_uri: `${origin}/api/auth/google/callback`,
      grant_type: "authorization_code",
    }),
    signal: AbortSignal.timeout(10_000),
  })
    .then((r) => (r.ok ? (r.json() as Promise<{ id_token?: string }>) : null))
    .catch(() => null);
  const email = token?.id_token ? emailFromIdToken(token.id_token, config.clientId) : null;
  if (!email) return fail("failed");

  // หาแบบเดียวกับหน้าเข้าสู่ระบบ (email unique ทั้งระบบ และเก็บเป็นตัวพิมพ์เล็ก)
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user || !user.isActive) {
    await audit({ action: "LOGIN_FAILED", ip, userAgent: ua, detail: { email, via: "google" } });
    return fail("nouser");
  }
  if (user.lockedUntil && user.lockedUntil.getTime() > Date.now()) return fail("locked");
  // บัญชีที่เปิด 2 ชั้นไว้ต้องเข้าด้วยรหัสผ่าน + รหัส 6 หลักตามเดิม — Google ข้ามชั้นที่สองไม่ได้
  if (user.totpEnabledAt) return fail("twofactor");

  const newDevice = await isNewDevice(user.id, ua);
  if (!(await startSession(user.id, ip, ua, "LOGIN_SUCCESS"))) return fail("nouser");
  const authUser = newDevice ? await loadAuthUser(user.id) : null;
  if (authUser) await announceNewDevice(authUser, ua, ip);
  return go("/");
}
