import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { audit, rateLimit } from "@smartboss/auth";
import { lineLoginConfigured, verifyLineIdToken } from "@/lib/line";
import { redeemLineInvite } from "@/lib/line-invite";
import { clientIp, establishSession, jsonError, userAgent } from "../../_lib";

export const runtime = "nodejs";

const bodySchema = z.object({
  token: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  idToken: z.string().min(20).max(8000),
  last4: z.string().regex(/^\d{4}$/),
});

/** ผูกบัญชี LINE ด้วยลิงก์จากฝ่ายบุคคล + เลขท้ายเบอร์โทร แล้วออกเซสชันแบบเดียวกับเข้าผ่าน LINE (lib/line-invite.ts) */
export async function POST(req: NextRequest) {
  const ip = clientIp(req);
  const ua = userAgent(req);

  if (!lineLoginConfigured()) {
    return jsonError("ยังไม่ได้เปิดใช้การเข้าสู่ระบบผ่าน LINE", 503, { code: "LINE_NOT_CONFIGURED" });
  }
  const rl = await rateLimit(`line-invite:${ip}`, 10, 60);
  if (!rl.allowed) {
    return jsonError("พยายามผูกบัญชีบ่อยเกินไป กรุณารอสักครู่", 429, { retryAfter: rl.resetSeconds });
  }

  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return jsonError("ข้อมูลไม่ถูกต้อง", 400);

  const verified = await verifyLineIdToken(parsed.data.idToken);
  if (!verified.ok) {
    if (verified.reason === "unreachable") return jsonError("ติดต่อ LINE ไม่ได้ กรุณาลองใหม่อีกครั้ง", 502);
    return jsonError("ยืนยันตัวตนกับ LINE ไม่สำเร็จ", 401, { code: "LINE_TOKEN_INVALID" });
  }

  const result = await redeemLineInvite({
    token: parsed.data.token,
    last4: parsed.data.last4,
    lineUserId: verified.identity.userId,
    ip,
    userAgent: ua,
  });
  if (!result.ok) return jsonError(result.error, result.status, { code: result.code });

  const authUser = await establishSession(result.userId, ua, ip);
  if (!authUser) return jsonError("บัญชีนี้ถูกปิดใช้งาน", 401);
  await audit({ userId: result.userId, action: "LOGIN_SUCCESS_LINE", ip, userAgent: ua });

  return NextResponse.json({ user: { id: authUser.id, name: authUser.name, avatarUrl: authUser.avatarUrl } });
}
