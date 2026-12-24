import "server-only";

import { queuedWebPush } from "@/lib/queue";

import { LINE_INBOX_PATH } from "../constants";

/** เตือนผู้รับผิดชอบทางมือถือ — พลาดต้องไม่ทำให้งานหลักล้ม */
export async function notifyAssignee(orgId: string, userId: string, title: string, groupId: string): Promise<void> {
  try {
    await queuedWebPush({ orgId, userIds: [userId], payload: { title, url: `${LINE_INBOX_PATH}?g=${groupId}`, tag: `line-inbox:${groupId}` } });
  } catch (err) {
    console.error("[line-inbox] notify", err instanceof Error ? err.message : err);
  }
}
