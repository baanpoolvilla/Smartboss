import { requireOrg } from "@smartboss/auth";

import { inboxActor, inboxErrorResponse } from "@/modules/line_inbox/lib/actor";
import { createClaimCode, deleteQuickReply, InboxError, saveQuickReply } from "@/modules/line_inbox/lib/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** รหัสเชื่อมกลุ่มและข้อความสำเร็จรูป — เฉพาะคนมีสิทธิ์จัดการ */
export async function POST(req: Request) {
  try {
    const actor = await inboxActor(await requireOrg(), "manage");
    const body = ((await req.json().catch(() => null)) ?? {}) as Record<string, string>;
    if (body.action === "code") return Response.json(await createClaimCode(actor, String(body.partnerName ?? "")));
    if (body.action === "quickAdd") await saveQuickReply(actor, String(body.title ?? ""), String(body.text ?? ""));
    else if (body.action === "quickDelete") await deleteQuickReply(actor, String(body.id ?? ""));
    else throw new InboxError("คำขอไม่ถูกต้อง");
    return Response.json({ ok: true });
  } catch (err) {
    return inboxErrorResponse(err);
  }
}
