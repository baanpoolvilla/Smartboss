import { after, NextResponse, type NextRequest } from "next/server";

import { lineEventTypes, verifyLineSignature } from "@/lib/line-webhook";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BYTES = 1024 * 1024;

/**
 * LINE → SmartBoss: รับเหตุการณ์จาก LINE Messaging API (TOR แถว 105)
 * ยืนยันด้วยลายเซ็น x-line-signature (LINE_CHANNEL_SECRET) · ไม่ตั้งรหัส = 404 · อยู่ใต้ /api/webhooks/ ที่ proxy.ts ปล่อยผ่านโดยไม่ต้องมี session
 * ข้อความเก็บเฉพาะจากกลุ่มที่บริษัทเชื่อมไว้เอง (modules/line_inbox, TOR แถว 20) · แชทส่วนตัวกับ OA ไม่เก็บ
 */
export async function POST(req: NextRequest) {
  const secret = process.env.LINE_CHANNEL_SECRET?.trim();
  if (!secret) return NextResponse.json({ ok: false }, { status: 404 });
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BYTES) return NextResponse.json({ ok: false }, { status: 413 });

  const raw = await req.text();
  if (!verifyLineSignature(raw, req.headers.get("x-line-signature"), secret)) return NextResponse.json({ ok: false }, { status: 401 });

  const types = lineEventTypes(raw);
  if (!types) return NextResponse.json({ ok: false }, { status: 400 });
  // ปุ่ม Verify ของ LINE ส่ง events ว่างมา ต้องตอบ 200
  if (types.length) console.info("[line-webhook]", types.join(","));

  // โหลดโค้ดแชทกลุ่ม (และแตะฐานข้อมูล) เฉพาะเมื่อมีเหตุการณ์จากกลุ่ม
  const events = (JSON.parse(raw) as { events: { source?: { type?: string } }[] }).events;
  if (events.some((e) => e?.source?.type === "group")) {
    try {
      const { handleLineGroupEvents } = await import("@/modules/line_inbox/lib/ingest");
      const jobs = await handleLineGroupEvents(events);
      if (jobs.length) after(async () => void (await Promise.allSettled(jobs.map((job) => job()))));
    } catch (err) {
      console.error("[line-webhook] group", err instanceof Error ? err.message : err);
      return NextResponse.json({ ok: false }, { status: 500 });
    }
  }
  return NextResponse.json({ ok: true });
}
