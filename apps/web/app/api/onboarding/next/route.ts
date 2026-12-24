import { NextResponse } from "next/server";
import { getSession } from "@smartboss/auth";
import { callData } from "@/lib/data-api/call";

export const runtime = "nodejs";

/** แถบ "เสร็จแล้ว ไปขั้นต่อไป" ถามว่าข้อที่กำลังทำเสร็จหรือยัง (components/shell/step-done-bar.tsx) */
export async function GET(request: Request) {
  const session = await getSession();
  if (!session?.orgId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const from = new URL(request.url).searchParams.get("from")?.slice(0, 300);
  if (!from) return NextResponse.json({ error: "bad request" }, { status: 400 });
  return NextResponse.json(await callData("stepAfter", from), { headers: { "Cache-Control": "no-store" } });
}
