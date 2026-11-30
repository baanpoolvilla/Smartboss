import { projectRoomUnread } from "@/modules/chat/data/channels";
import { chatActor, chatErrorResponse } from "@/modules/chat/data/route-helpers";

export const dynamic = "force-dynamic";

/** เลขยังไม่อ่านของห้องแชทโปรเจกต์/ห้องรวมของหัวข้อ ที่เราอยู่ — หน้าโปรเจกต์ใช้โชว์ 💬 ตัวเลข · { rooms: { [channelId]: { unread, mentions } } } */
export async function GET() {
  try {
    const actor = await chatActor();
    return Response.json({ rooms: await projectRoomUnread(actor.orgId, actor.userId) });
  } catch (err) {
    return chatErrorResponse(err, "project-rooms");
  }
}
