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
type Entry = { version: number; tasks: TaskCollection["tasks"]; json?: string[]; bytes?: Buffer };
const g = globalThis as unknown as { __taskCache?: Map<string, Entry> };
const cache = (g.__taskCache ??= new LruMap(300));
/** กำลังอ่านอยู่ — เอาออกทันทีที่อ่านเสร็จ (ไม่ถือ Promise ของคำขอค้างไว้) */
// บน globalThis เหมือน cache — Next แยกชุดโค้ดต่อเส้นทาง ตัวแปรในไฟล์จะมีหลายชุด
const gl = globalThis as unknown as { __taskLoading?: Map<string, Promise<Entry>> };
const loading = (gl.__taskLoading ??= new Map<string, Promise<Entry>>());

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

/** ชุดของเลขรุ่นปัจจุบัน — เลขรุ่นอ่าน "ก่อน" อ่านงานเสมอ */
async function currentEntry(orgId: string): Promise<{ version: number; entry: Entry; json: string[] }> {
  const version = await readTasksVersion(orgId);
  let entry = cache.get(orgId);
  if (!entry || entry.version !== version) entry = await loadEntry(orgId, version);
  return { version, entry, json: (entry.json ??= entry.tasks.map((t) => JSON.stringify(t))) };
}

/**
 * สำเนาสร้างจากข้อความ JSON ที่จำไว้ (เร็วกว่า structuredClone ราว 2 เท่า — ระหว่างทำสำเนาเซิร์ฟเวอร์รับคำขออื่นไม่ได้ · TOR แถว 159)
 * ได้ค่าเท่ากัน เพราะงานมาจาก jsonb อยู่แล้ว
 */
export async function readTasksCached(orgId: string): Promise<TaskCollection> {
  const { version, json } = await currentEntry(orgId);
  return { tasks: json.map((s) => JSON.parse(s) as TaskCollection["tasks"][number]), version };
}

/**
 * รายการงานเป็นข้อความ JSON พร้อมส่ง สำหรับ GET /api/report-task/tasks (TOR แถว 159 · prod 24/12/2569 p95 366 ms)
 * งานที่ไม่มีใครแก้ไม่ต้องอ่านทุกแถวและแปลงเป็น JSON ใหม่ทุกครั้งที่มีคนเปิดหน้า · bodyFor คัดงานที่ผู้ขอเห็นได้ทุกคำขอ ไม่จำผลไว้
 * เลขรุ่นที่ส่งออกคือเลขที่อ่าน "ก่อน" อ่านงาน — ข้อมูลใหม่กว่าเลขได้ แต่เก่ากว่าเลขไม่ได้ (บันทึกกลับจะไม่ทับของคนอื่น)
 */
export async function readTasksJson(orgId: string): Promise<{
  version: number;
  bodyFor: (visible: (task: TaskCollection["tasks"][number]) => boolean) => string;
  /** เนื้อหาเดียวกับ bodyFor เป็นไบต์ UTF-8 — คนที่เห็นครบทุกใบใช้ชุดที่แปลงไว้แล้วร่วมกันต่อรุ่น */
  bytesFor: (visible: (task: TaskCollection["tasks"][number]) => boolean) => Buffer<ArrayBuffer>;
}> {
  const { version, entry, json } = await currentEntry(orgId);
  const { tasks } = entry;
  const bodyFor = (visible: (task: TaskCollection["tasks"][number]) => boolean) => `[${json.filter((_, i) => visible(tasks[i]!)).join(",")}]`;
  return {
    version,
    bodyFor,
    // บริษัทใหญ่ ~19 MB: แปลงข้อความเป็นไบต์ใหม่ทุกคำขอคือเวลาส่วนใหญ่ของเส้นนี้ (วัด 25/12/2569)
    bytesFor: (visible) => {
      let all = true;
      const shown = json.filter((_, i) => visible(tasks[i]!) || (all = false));
      if (all) return (entry.bytes ??= Buffer.from(`[${shown.join(",")}]`)) as Buffer<ArrayBuffer>;
      return Buffer.from(`[${shown.join(",")}]`) as Buffer<ArrayBuffer>;
    },
  };
}
