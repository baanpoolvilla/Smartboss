import { requireOrg } from "@smartboss/auth";
import { loadShellNav } from "@/lib/nav";
import { askAssistant, assistantView, clearAssistant, rateAnswer } from "@/modules/report_task/lib/boss-brief/assistant";
import { assistantAccess } from "@/modules/report_task/lib/boss-brief/assistant-access";

export const dynamic = "force-dynamic";

/**
 * ผู้ช่วย AI ลอยทุกหน้า (น้อง SmartBoss) — Boss (CEO) · พนักงานเมื่อบริษัทเปิดสวิตช์ · ข้อมูลเฉพาะบริษัทนั้น
 * GET            แชทของฉัน (allowed=false = ไม่ต้องแสดงปุ่ม)
 * POST {action:"ask", question, path, stream?}  ถาม · stream=true ตอบเป็นบรรทัด JSON ทีละส่วน
 *        {t:"delta",v} ข้อความที่พิมพ์ต่อ · {t:"reset"} ทิ้งที่พิมพ์ไว้ · {t:"done",messages,drafts} · {t:"error",v}
 * POST {action:"rate", at, value}       ถูกใจ 1 / ไม่ถูกใจ -1 / เอาออก 0
 * POST {action:"clear"}                 ล้างแชทของฉัน
 * การกดยืนยันร่างอยู่ที่ ./draft/route.ts
 */
export async function GET() {
  const session = await requireOrg();
  return Response.json(await assistantView(await assistantAccess(session)));
}

export async function POST(req: Request) {
  const session = await requireOrg();
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const access = await assistantAccess(session);
  const boss = session.roles.includes("CEO");
  if (!access && !boss) return Response.json({ error: "เฉพาะ CEO" }, { status: 403 });
  if (body.action === "clear") {
    await clearAssistant(session.orgId, session.userId);
    return Response.json({ ok: true, messages: [] });
  }
  if (!access) return Response.json({ error: "ปิดผู้ช่วย AI ไว้ หรือแพ็กเกจของบริษัทใช้ไม่ได้" }, { status: 400 });
  if (body.action === "rate") {
    const ok = await rateAnswer(access, String(body.at ?? ""), Number(body.value));
    return ok ? Response.json({ ok: true }) : Response.json({ error: "ไม่พบข้อความนี้" }, { status: 400 });
  }
  if (body.action !== "ask") return Response.json({ error: "ไม่รู้จักคำสั่ง" }, { status: 400 });

  // หน้าที่คนถามเปิดได้ — จากเมนูของคนนี้เอง (พาไปได้เฉพาะหน้าที่มีสิทธิ์)
  const nav = await loadShellNav();
  const pages = (nav?.modules ?? []).flatMap((m) => m.menus.filter((menu) => !menu.parent).map((menu) => ({ label: `${m.name} › ${menu.label}`, path: menu.path })));
  const question = String(body.question ?? "");
  const path = String(body.path ?? "");
  if (body.stream !== true) {
    const r = await askAssistant(access, question, path, pages);
    return r.ok ? Response.json(r) : Response.json({ error: r.error }, { status: 400 });
  }

  const encoder = new TextEncoder();
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  let open = true;
  const stream = new ReadableStream<Uint8Array>({
    start(c) {
      controller = c;
    },
    cancel() {
      open = false;
    },
  });
  // ปิดหน้าไปกลางคัน = เลิกส่ง แต่ให้ทำต่อจนบันทึกแชทและยอดใช้
  const send = (event: Record<string, unknown>) => {
    if (!open) return;
    try {
      controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
    } catch {
      open = false;
    }
  };
  void askAssistant(access, question, path, pages, { onDelta: (v) => send({ t: "delta", v }), onReset: () => send({ t: "reset" }) })
    .then((r) => send(r.ok ? { t: "done", messages: r.messages, drafts: r.drafts } : { t: "error", v: r.error }))
    .catch((e) => {
      console.error("[ai-assistant] stream", e instanceof Error ? e.message : e);
      send({ t: "error", v: "AI ตอบไม่สำเร็จ ลองใหม่อีกครั้ง" });
    })
    .finally(() => {
      if (open) controller.close();
      open = false;
    });
  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      // no-transform = ไม่ให้ proxy บีบอัด/พักข้อมูลไว้ก่อนส่ง (แบบเดียวกับ /api/realtime)
      "Cache-Control": "no-cache, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
}
