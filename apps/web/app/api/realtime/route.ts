import { cookies } from "next/headers";
import { COOKIE_ACCESS, loadAuthUser, mustSetupTwoFactor, requireOrg, verifyAccessToken } from "@smartboss/auth";

import { clearPresenceIfIdle, subscribeUser, touchPresence, type RealtimeEvent } from "@/lib/realtime/server";
import { isWorkerUser } from "@/lib/worker-role";
import { orgChannelId } from "@/modules/chat/data/channels";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** heartbeat ถี่กว่า timeout ของ proxy ทั่วไป (Caddy/เบราว์เซอร์ ~60 วิ) และใช้ต่ออายุ "ออนไลน์" */
const HEARTBEAT_MS = 25_000;

/**
 * ท่อสดของผู้ใช้ (Server-Sent Events) — เบราว์เซอร์ต่อค้างไว้หนึ่งเส้นต่อแท็บ
 * (lib/realtime-client.ts) แล้วรับเหตุการณ์ทุกโมดูลผ่านเส้นเดียว
 *
 * ใช้ SSE ไม่ใช่ WebSocket: ทางเดียว (เซิร์ฟเวอร์ → เครื่อง) พอสำหรับงานนี้ ส่งข้อความ
 * ยังเป็น HTTP POST ปกติ, ทำงานผ่าน Caddy/Next route handler ได้ตรง ๆ ไม่ต้องมี
 * โปรเซสแยก และ EventSource ต่อใหม่เองเมื่อหลุด
 */
export async function GET(request: Request) {
  const session = await requireOrg();
  const userId = session.userId;
  const encoder = new TextEncoder();
  const worker = await isWorkerUser(userId);
  const orgChan = orgChannelId(session.orgId);
  // คนงาน: เครื่องเก่าต้องหยุดได้รับข้อความทันทีที่สแกน QR เครื่องใหม่/ปิดแชท/เลิกจ้าง (23/12/2569)
  const issuedAt = worker ? ((await verifyAccessToken((await cookies()).get(COOKIE_ACCESS)?.value ?? ""))?.iat ?? 0) : 0;
  const stillIn = async () => {
    const user = await loadAuthUser(userId);
    return !!user && !(user.sessionsFrom && issuedAt < Math.floor(user.sessionsFrom.getTime() / 1000));
  };

  let cleanup = () => {};
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;
      const send = (chunk: string) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          cleanup();
        }
      };

      // บอกเบราว์เซอร์ให้รอ 3 วิก่อนต่อใหม่เมื่อหลุด แล้วส่ง "ready" ให้ฝั่งเครื่องรู้ว่าต่อสำเร็จ
      send(`retry: 3000\nevent: ready\ndata: {}\n\n`);
      touchPresence(userId);

      const unsubscribe = subscribeUser(userId, session.orgId, (event: RealtimeEvent) => {
        if (event.type === "session.ended") {
          // บอกเครื่องนั้นก่อนปิดท่อ ให้หน้าจอออกจากแชทที่ค้างอยู่ (lib/realtime-client.ts)
          const end = () => {
            send(`data: ${JSON.stringify({ type: "session.ended" })}\n\n`);
            cleanup();
          };
          if (worker) stillIn().then((ok) => ok || end(), end);
          return;
        }
        // คนงานไม่อยู่ในห้องรวมทั้งบริษัท — ไม่ส่งเหตุการณ์ของห้องนั้น (ข้อความ/พิมพ์อยู่/อ่านแล้ว) ให้คนงาน
        if (worker && (event as { channelId?: string }).channelId === orgChan) return;
        send(`data: ${JSON.stringify(event)}\n\n`);
      });
      // เป็น event จริง (ไม่ใช่ comment) ให้เบราว์เซอร์เห็น — เงียบเกิน ~60 วิ = ท่อตาย/ค้าง
      // (เช่น proxy พักข้อมูลไว้) ฝั่งเครื่องจะต่อใหม่แล้วดึงของที่พลาดเอง (lib/realtime-client.ts)
      const heartbeat = setInterval(() => {
        // เพิ่งถูกบังคับ 2 ชั้นระหว่างต่อท่อค้างไว้ → ปิดท่อ (ต่อใหม่ไม่ได้จนกว่าจะเปิด) · ไม่มีใครบังคับ = ไม่ query เพิ่ม (TOR แถว 136)
        void mustSetupTwoFactor(session).then((blocked) => blocked && cleanup());
        touchPresence(userId);
        send(`event: ping\ndata: {}\n\n`);
      }, HEARTBEAT_MS);

      cleanup = () => {
        if (closed) return;
        closed = true;
        clearInterval(heartbeat);
        unsubscribe();
        clearPresenceIfIdle(userId);
        try {
          controller.close();
        } catch {
          // ปิดไปแล้ว
        }
      };
      request.signal.addEventListener("abort", () => cleanup());
    },
    cancel() {
      cleanup();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      // no-transform = ไม่ให้ Caddy (encode gzip) กับ proxy อื่นบีบอัด/พักข้อมูลไว้ก่อนส่ง
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
