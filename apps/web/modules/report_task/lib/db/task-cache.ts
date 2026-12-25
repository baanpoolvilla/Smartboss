import "server-only";

import { LruMap } from "@/lib/lru-map";
import { readTasks, readTasksVersion, type TaskCollection } from "@/modules/report_task/lib/db/task-repo";

/**
 * อ่านงานทั้งบริษัทสำหรับงานเบื้องหลัง (แจ้งเตือนใกล้ถึงกำหนด · หักคะแนนงานส่งช้า) — ใช้ชุดที่จำไว้ถ้าเลขรุ่นยังเท่าเดิม
 *
 * ผู้ใช้ 10/11/2569 (slow-pages: reminders/sweep ช้าสุด 4.1 วิ เรียก 91 ครั้ง) — ทุกแท็บที่เปิดอยู่สั่งงานพวกนี้ทุก 60 วิ
 * แต่ละรอบอ่านงานทุกใบจากฐานข้อมูลใหม่ ทั้งที่ส่วนใหญ่ไม่มีใครแก้อะไร · ตอนนี้ถามแค่เลขรุ่น (แถวเดียว)
 *
 * ถูกต้องเพราะ: ทุกทางที่เขียนงาน (writeTasks / clearTasks) ขยับเลขรุ่นใน transaction เดียวกับที่เขียน
 * และเก็บชุดที่อ่านไว้ใต้เลขรุ่นที่อ่าน "ก่อน" อ่านงาน — ถ้ามีการเขียนแทรกระหว่างนั้น เลขรุ่นจะไม่ตรงในรอบหน้า → อ่านใหม่
 * ส่งสำเนาออกไปทุกครั้ง ผู้เรียกแก้ข้อมูลที่ได้ไปได้ (ตัวหักคะแนนแก้แล้วบันทึกกลับ) โดยไม่กระทบชุดที่จำไว้
 */
type Entry = { version: number; tasks: TaskCollection["tasks"]; json?: string[] };
const g = globalThis as unknown as { __taskCache?: Map<string, Entry> };
const cache = (g.__taskCache ??= new LruMap(300));
/** กำลังอ่านอยู่ — เอาออกทันทีที่อ่านเสร็จ (ไม่ถือ Promise ของคำขอค้างไว้) */
const loading = new Map<string, Promise<Entry>>();

/** บันทึกงานแล้วทุกแท็บดึงพร้อมกัน — อ่านฐานข้อมูลชุดเดียวใช้ร่วมกันต่อรุ่น */
function loadEntry(orgId: string, version: number): Promise<Entry> {
  const id = `${orgId}:${version}`;
  let pending = loading.get(id);
  if (!pending) {
    pending = readTasks(orgId)
      .then(({ tasks }) => {
        const entry: Entry = { version, tasks };
        const cur = cache.get(orgId);
        if (!cur || version >= cur.version) cache.set(orgId, entry);
        return entry;
      })
      .finally(() => loading.delete(id));
    loading.set(id, pending);
  }
  return pending;
}

export async function readTasksCached(orgId: string): Promise<TaskCollection> {
  const version = await readTasksVersion(orgId);
  const hit = cache.get(orgId);
  if (hit && hit.version === version) return { tasks: structuredClone(hit.tasks), version };
  const fresh = await readTasks(orgId);
  cache.set(orgId, { version, tasks: structuredClone(fresh.tasks) });
  return fresh;
}

/**
 * รายการงานเป็นข้อความ JSON พร้อมส่ง สำหรับ GET /api/report-task/tasks (TOR แถว 159 · prod 24/12/2569 p95 366 ms)
 * งานที่ไม่มีใครแก้ไม่ต้องอ่านทุกแถวและแปลงเป็น JSON ใหม่ทุกครั้งที่มีคนเปิดหน้า · bodyFor คัดงานที่ผู้ขอเห็นได้ทุกคำขอ ไม่จำผลไว้
 * เลขรุ่นที่ส่งออกคือเลขที่อ่าน "ก่อน" อ่านงาน — ข้อมูลใหม่กว่าเลขได้ แต่เก่ากว่าเลขไม่ได้ (บันทึกกลับจะไม่ทับของคนอื่น)
 */
export async function readTasksJson(
  orgId: string,
): Promise<{ version: number; bodyFor: (visible: (task: TaskCollection["tasks"][number]) => boolean) => string }> {
  const version = await readTasksVersion(orgId);
  let entry = cache.get(orgId);
  if (!entry || entry.version !== version) entry = await loadEntry(orgId, version);
  const { tasks } = entry;
  const json = (entry.json ??= tasks.map((t) => JSON.stringify(t)));
  return { version, bodyFor: (visible) => `[${json.filter((_, i) => visible(tasks[i]!)).join(",")}]` };
}
