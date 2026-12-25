import { unreadSummaryForUser } from "@/modules/chat/data/channels";
import { chatActor, chatErrorResponse } from "@/modules/chat/data/route-helpers";

export const dynamic = "force-dynamic";

/** ตัวเลขบนเมนู "แชท" — รวมยังไม่อ่านทุกห้องที่ไม่ได้ปิดเสียง (ปิดเสียงนับเฉพาะที่ถูกแท็ก) */
export async function GET() {
  try {
    const actor = await chatActor();
    // mutedIds = ห้องที่ปิดเสียงไว้ — ตัวเด้งแจ้งเตือนในเว็บจะได้ไม่เด้งห้องพวกนี้
    const { unread, mutedIds } = await unreadSummaryForUser(actor.orgId, actor.userId);
    return Response.json({ unread, userId: actor.userId, mutedIds });
  } catch (err) {
    return chatErrorResponse(err, "unread");
  }
}
