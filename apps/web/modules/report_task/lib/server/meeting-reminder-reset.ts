import "server-only";

import { readStore, writeStore } from "@/modules/report_task/lib/db/org-store";

const SENT_LOG_KEY = "reminder-sent-log";

type M = { id?: unknown; start?: unknown };

/**
 * เลื่อนเวลาประชุมหลังจากเตือนล่วงหน้าไปแล้ว → ลืมว่าเคยเตือน จะได้เตือนใหม่ตามเวลาใหม่
 * ลบเฉพาะคีย์เตือนล่วงหน้า `meeting:<id>:<นาที>` · คีย์ตอนถึงเวลามีเวลาเริ่มอยู่ในคีย์แล้ว ไม่ต้องแตะ
 */
export async function resetRemindersForMovedMeetings(orgId: string, before: unknown[], after: unknown[]): Promise<void> {
  try {
    const old = new Map((before as M[]).map((m) => [m?.id, m?.start]));
    const moved = (after as M[])
      .filter((m) => typeof m?.id === "string" && old.has(m.id) && old.get(m.id) !== m.start)
      .map((m) => m.id as string);
    if (moved.length === 0) return;
    const stale = (key: string) =>
      moved.some((id) => key.startsWith(`meeting:${id}:`) && /^\d+(\.\d+)?$/.test(key.slice(`meeting:${id}:`.length)));
    // cron เขียนคีย์เดียวกันทุกนาที — ชนกันก็อ่านใหม่แล้วลองอีกรอบ
    for (let attempt = 0; attempt < 3; attempt++) {
      const { data, version } = await readStore<string[]>(orgId, SENT_LOG_KEY);
      if (!Array.isArray(data) || !data.some(stale)) return;
      const res = await writeStore(orgId, SENT_LOG_KEY, data.filter((k) => !stale(k)), version);
      if (res.ok) return;
    }
  } catch (err) {
    console.error("[meeting] reset reminders failed", err);
  }
}
