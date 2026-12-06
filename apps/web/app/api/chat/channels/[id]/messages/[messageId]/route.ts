import { deleteMessage, editMessage } from "@/modules/chat/data/messages";
import { chatActor, chatErrorResponse } from "@/modules/chat/data/route-helpers";

export const dynamic = "force-dynamic";

/** แก้ไขข้อความของตัวเอง — เก็บข้อความเดิมไว้ในประวัติ */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string; messageId: string }> }) {
  try {
    const actor = await chatActor();
    const { id, messageId } = await params;
    const input = (await request.json().catch(() => ({}))) as { body?: unknown };
    const message = await editMessage(actor, id, messageId, input);
    return Response.json({ message });
  } catch (err) {
    return chatErrorResponse(err, "message");
  }
}

/** ยกเลิกข้อความ (ของตัวเอง หรือแอดมินห้อง) */
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string; messageId: string }> }) {
  try {
    const actor = await chatActor();
    const { id, messageId } = await params;
    await deleteMessage(actor, id, messageId);
    return Response.json({ ok: true });
  } catch (err) {
    return chatErrorResponse(err, "message");
  }
}
