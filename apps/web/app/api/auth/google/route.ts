import { randomBytes } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";

import { googleAuthUrl, googleConfig, publicOrigin, STATE_COOKIE } from "@/lib/google-oauth";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const config = googleConfig();
  if (!config) return new NextResponse("Not found", { status: 404 });
  const origin = publicOrigin(req.headers, req.nextUrl.origin);
  const state = randomBytes(24).toString("hex");
  const res = NextResponse.redirect(googleAuthUrl(config, `${origin}/api/auth/google/callback`, state));
  res.cookies.set(STATE_COOKIE, state, { httpOnly: true, sameSite: "lax", secure: origin.startsWith("https:"), path: "/api/auth/google", maxAge: 600 });
  return res;
}
