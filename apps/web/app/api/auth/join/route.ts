import { NextResponse, type NextRequest } from "next/server";
import { rateLimit } from "@smartboss/auth";
import { InviteError, acceptInvite } from "@/modules/admin/data/invites";
import { startSession } from "@/lib/onboarding/start-session";
import { clientIp, jsonError, userAgent } from "../_lib";

export const runtime = "nodejs";

/** รับคำเชิญ (13/12/2569): สร้างบัญชีตามบทบาทที่เชิญ แล้วเข้าระบบให้ทันที */
export async function POST(req: NextRequest) {
  const ip = clientIp(req);
  const rl = await rateLimit(`join:${ip}`, 10, 600);
  if (!rl.allowed) return jsonError("ลองบ่อยเกินไป กรุณารอสักครู่", 429);
  const body = (await req.json().catch(() => null)) as { token?: string; name?: string; email?: string; password?: string } | null;
  if (!body?.token) return jsonError("ข้อมูลไม่ครบ", 400);
  try {
    const userId = await acceptInvite(body.token, { name: String(body.name ?? ""), email: String(body.email ?? ""), password: String(body.password ?? "") }, ip);
    await startSession(userId, ip, userAgent(req), "LOGIN_SUCCESS");
    return NextResponse.json({ ok: true, next: "/welcome" });
  } catch (e) {
    if (e instanceof InviteError) return jsonError(e.message, 400);
    throw e;
  }
}
