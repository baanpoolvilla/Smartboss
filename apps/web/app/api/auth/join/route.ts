import { NextResponse, type NextRequest } from "next/server";
import { rateLimit } from "@smartboss/auth";
import { InviteError, acceptInvite, lookupInvite } from "@/modules/admin/data/invites";
import { startSession } from "@/lib/onboarding/start-session";
import { clientIp, jsonError, userAgent } from "../_lib";

export const runtime = "nodejs";

/** รับคำเชิญ (13/12/2569): สร้างบัญชีตามบทบาทที่เชิญ แล้วเข้าระบบให้ทันที */
export async function POST(req: NextRequest) {
  const ip = clientIp(req);
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const token = typeof body?.token === "string" ? body.token : "";
  if (!body || !token) return jsonError("ข้อมูลไม่ครบ", 400);
  // ทั้งร้านใช้ Wi-Fi เดียวกันเข้าร่วมพร้อมกันได้ (23/12/2569) — เฉพาะลิงก์ที่ยังใช้ได้ของบริษัทที่สมัครเอง ที่เหลือจำกัดเท่าเดิม
  const invite = await lookupInvite(token);
  const rl = invite.ok && invite.team ? await rateLimit(`join-team:${ip}`, 120, 600) : await rateLimit(`join:${ip}`, 10, 600);
  if (!rl.allowed) return jsonError("ลองบ่อยเกินไป กรุณารอสักครู่", 429);
  const str = (k: string) => (typeof body[k] === "string" ? (body[k] as string) : "");
  try {
    const userId = await acceptInvite(
      token,
      { name: str("name"), email: str("email"), password: str("password"), firstName: str("firstName"), lastName: str("lastName"), departmentId: str("departmentId"), hiredOn: str("hiredOn") },
      ip,
    );
    await startSession(userId, ip, userAgent(req), "LOGIN_SUCCESS");
    return NextResponse.json({ ok: true, next: "/welcome" });
  } catch (e) {
    if (e instanceof InviteError) return jsonError(e.message, 400);
    throw e;
  }
}
