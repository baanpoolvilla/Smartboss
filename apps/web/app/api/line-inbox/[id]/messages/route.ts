import { requireOrg } from "@smartboss/auth";

import { inboxActor, inboxErrorResponse } from "@/modules/line_inbox/lib/actor";
import { InboxError, MAX_OUT_FILE, sendReply } from "@/modules/line_inbox/lib/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** ตอบกลับเข้ากลุ่ม LINE — multipart: clientKey + (text | stickerId+packageId | file) */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const actor = await inboxActor(await requireOrg());
    if (Number(req.headers.get("content-length") ?? 0) > MAX_OUT_FILE + 2 * 1024 * 1024) throw new InboxError("ไฟล์ต้องไม่เกิน 10 MB", 413);
    const form = await req.formData().catch(() => null);
    if (!form) throw new InboxError("คำขอไม่ถูกต้อง");
    const file = form.get("file");
    const stickerId = String(form.get("stickerId") ?? "");
    if (file instanceof File && file.size > MAX_OUT_FILE) throw new InboxError("ไฟล์ต้องไม่เกิน 10 MB", 413);
    const result = await sendReply(actor, (await params).id, {
      clientKey: String(form.get("clientKey") ?? ""),
      text: String(form.get("text") ?? ""),
      sticker: stickerId ? { stickerId, packageId: String(form.get("packageId") ?? "") } : undefined,
      file: file instanceof File ? { name: file.name, data: Buffer.from(await file.arrayBuffer()) } : undefined,
    });
    return Response.json(result);
  } catch (err) {
    return inboxErrorResponse(err);
  }
}
