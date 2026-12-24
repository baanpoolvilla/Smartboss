import { NextResponse, type NextRequest } from "next/server";
import { WORKER_SESSION_SECONDS, getSession, rateLimit } from "@smartboss/auth";
import { startSession } from "@/lib/onboarding/start-session";
import { redeemWorkerQr } from "@/modules/daily_worker/lib/worker-account";
import { clientIp, jsonError, userAgent } from "../_lib";

export const runtime = "nodejs";

/** คนงานสแกน QR ที่หัวหน้าเปิดให้ (23/12/2569) — ใช้ได้ครั้งเดียว หมดอายุใน 5 นาที เครื่องเก่าหลุดทันที */
export async function POST(req: NextRequest) {
  const ip = clientIp(req);
  const rl = await rateLimit(`worker-qr:${ip}`, 60, 600);
  if (!rl.allowed) return jsonError("busy", 429);
  const body = (await req.json().catch(() => null)) as { token?: unknown } | null;
  const token = typeof body?.token === "string" ? body.token : "";
  // หัวหน้าลองสแกนด้วยเครื่องตัวเอง: ไม่ทับบัญชีที่เข้าอยู่ และไม่ทำให้ QR ของคนงานเสียไป
  const session = await getSession({ twoFactorSetup: true });
  if (session && !session.roles.includes("WORKER")) return jsonError("other", 409);
  const userId = await redeemWorkerQr(token);
  if (!userId || !(await startSession(userId, ip, userAgent(req), "WORKER_QR_LOGIN", WORKER_SESSION_SECONDS))) return jsonError("bad", 400);
  return NextResponse.json({ ok: true });
}
