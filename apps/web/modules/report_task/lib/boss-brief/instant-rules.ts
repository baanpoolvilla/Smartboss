/** กติกาของการตรวจรายงานทันที (ฟังก์ชันล้วน ทดสอบได้) — TOR แถว 57, 118 */
type Post = { id: string; topicId: string };

/** โพสต์ที่เพิ่งส่งใหม่ในห้องที่เปิดไว้ · ก้อนเก่าไม่มี = ไม่รู้ว่าอะไรใหม่ ไม่ตรวจ (กันยิงทั้งฟีด) */
export function newPostsForReview<T extends Post>(before: { posts?: Post[] } | null | undefined, after: { posts?: T[] } | null | undefined, topicIds: string[], max = 3): T[] {
  if (!before?.posts) return [];
  const known = new Set(before.posts.map((p) => p.id));
  return (after?.posts ?? []).filter((p) => !known.has(p.id) && topicIds.includes(p.topicId)).slice(0, max);
}

/** โพสต์ที่ถูกลบในการบันทึกครั้งนี้ */
export function removedPostIds(before: { posts?: Post[] } | null | undefined, after: { posts?: Post[] } | null | undefined): string[] {
  if (!before?.posts || !after?.posts) return [];
  const kept = new Set(after.posts.map((p) => p.id));
  return before.posts.filter((p) => !kept.has(p.id)).map((p) => p.id);
}

/** เกรดที่ AI เสนอ เก็บต่อโพสต์ — ข้อเสนอเท่านั้น */
export interface AiGrade {
  grade: string;
  reason: string;
  /** เวลาที่ตรวจ */
  at: string;
}

export interface InstantVerdict {
  attention: boolean;
  grade: string;
  reason: string;
}

export function parseVerdict(text: string): InstantVerdict | null {
  try {
    const o = JSON.parse(text) as { attention?: unknown; grade?: unknown; reason?: unknown };
    const grade = String(o.grade ?? "").trim().toUpperCase();
    if (!/^[A-DF]$/.test(grade)) return null;
    return { attention: o.attention === true || grade === "D" || grade === "F", grade, reason: String(o.reason ?? "").trim().slice(0, 200) };
  } catch {
    return null;
  }
}

/** คำขอเงิน/OT ไม่มีเกรด — บอกแค่ว่าควรดูไหม เพราะอะไร */
export function parseRequestVerdict(text: string): { attention: boolean; reason: string } | null {
  try {
    const o = JSON.parse(text) as { attention?: unknown; reason?: unknown };
    const reason = String(o.reason ?? "").trim().slice(0, 200);
    return typeof o.attention === "boolean" && reason ? { attention: o.attention, reason } : null;
  } catch {
    return null;
  }
}
