/**
 * ด่านสุดท้ายก่อนเขียนฟีดรายงานทั้งก้อน — ของจากเครื่องที่ถือข้อมูลไม่ครบต้องไม่ทับรีพอตจริง
 */
type Obj = Record<string, unknown>;
const listOf = (data: unknown, key: string): Obj[] => {
  const v = (data as Obj | null | undefined)?.[key];
  return Array.isArray(v) ? (v.filter((x) => typeof x === "object" && x !== null) as Obj[]) : [];
};

/** หายรวดเดียวตั้งแต่เท่านี้ และเกินครึ่ง = ไม่ใช่คนกดลบ (หน้าจอลบได้ทีละโพสต์ หรือลบทั้งห้อง) */
const MASS_DELETE_MIN = 5;

/** โพสต์ย่อ (FEED_WINDOW, feed-index.ts) ไม่มีชื่อเรื่อง ข้อความ และไฟล์แนบ */
export function hasLightPost(data: unknown): boolean {
  return listOf(data, "posts").some((p) => Boolean(p.light));
}

/** โพสต์หายยกชุดทั้งที่ห้องยังอยู่ — `next` ต้องคำนวณจากรุ่นเดียวกับ `before` */
export function isMassPostDelete(before: unknown, next: unknown): boolean {
  const rooms = new Set(listOf(next, "topics").map((t) => t.id));
  const kept = new Set(listOf(next, "posts").map((p) => p.id));
  const had = listOf(before, "posts").filter((p) => rooms.has(p.topicId));
  const removed = had.filter((p) => !kept.has(p.id)).length;
  return removed >= MASS_DELETE_MIN && removed * 2 > had.length;
}
