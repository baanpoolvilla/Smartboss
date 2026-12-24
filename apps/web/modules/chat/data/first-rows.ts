import "server-only";
import { prisma } from "@smartboss/database";

import type { ChatFirstRows } from "../types";
import { collapseGroups } from "../lib/project-group-rooms";
import { listChannelsForUser } from "./channels";

/** จอมือถือเห็นราว 8 แถว */
const FIRST_ROWS = 10;

/**
 * แถวห้องชุดแรกที่ส่งมากับหน้าแชท (TOR แถว 156) — เดิมรายการห้องเริ่มโหลดหลังสคริปต์ทั้งหน้าพร้อม
 * มือถือบนเว็บจริงเห็นห้องแรกที่ 2.93 วิ (24/12/2569) · ใช้แสดงระหว่างรอเท่านั้น รายการจริงมาแล้วแทนที่ทันที
 */
export async function chatFirstRows(orgId: string, userId: string): Promise<ChatFirstRows> {
  const channels = (await listChannelsForUser(orgId, userId)).sort((a, b) =>
    a.pinned !== b.pinned ? (a.pinned ? -1 : 1) : b.activityAt.localeCompare(a.activityAt),
  );
  const items = collapseGroups(channels).slice(0, FIRST_ROWS);
  // ชื่อที่ใช้ในแถว: อีกฝั่งของแชทส่วนตัว + คนที่ส่งข้อความล่าสุด
  const ids = new Set<string>();
  for (const item of items) {
    const c = item.kind === "group" ? item.latest : item.channel;
    if (c.type === "dm") c.memberIds.forEach((id) => ids.add(id));
    if (c.lastMessage) ids.add(c.lastMessage.authorId);
  }
  const users = await prisma.user.findMany({ where: { orgId, id: { in: [...ids] } }, select: { id: true, name: true, avatarUrl: true } });
  return { items, users: Object.fromEntries(users.map((u) => [u.id, u])) };
}
