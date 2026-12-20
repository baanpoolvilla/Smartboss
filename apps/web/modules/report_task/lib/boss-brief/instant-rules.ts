/** กติกาของการตรวจรายงานทันที (ฟังก์ชันล้วน ทดสอบได้) — TOR แถว 57, 118 */
type Post = { id: string; topicId: string };

/** โพสต์ที่เพิ่งส่งใหม่ในห้องที่เปิดไว้ · ก้อนเก่าไม่มี = ไม่รู้ว่าอะไรใหม่ ไม่ตรวจ (กันยิงทั้งฟีด) */
export function newPostsForReview<T extends Post>(before: { posts?: Post[] } | null | undefined, after: { posts?: T[] } | null | undefined, topicIds: string[], max = 3): T[] {
  if (!before?.posts) return [];
  const known = new Set(before.posts.map((p) => p.id));
  return (after?.posts ?? []).filter((p) => !known.has(p.id) && topicIds.includes(p.topicId)).slice(0, max);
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
