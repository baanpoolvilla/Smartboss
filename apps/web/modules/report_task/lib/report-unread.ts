import type { ReportPost } from "@/modules/report_task/store/report-feed-store";

/** เปิดห้องแล้วย้อนขึ้นไปหาของที่ยังไม่อ่านได้ไกลสุดกี่โพสต์ — ไกลกว่านี้ใช้ปุ่ม "ตอบกลับใหม่ในโพสต์เก่า" (กางหลายร้อยโพสต์แล้วหน้าค้าง) */
export const UNREAD_REACH = 100;

export interface UnreadTarget {
  postId: string;
  /** null = ตัวโพสต์ยังไม่อ่าน · มีค่า = คำตอบแรกที่ยังไม่อ่านของโพสต์ที่อ่านแล้ว */
  replyId: string | null;
}

export interface UnreadSnapshot {
  /** เรียงตามลำดับบนจอ (โพสต์เก่า → ใหม่) โพสต์ละ 1 จุด */
  targets: UnreadTarget[];
  /** โพสต์/คำตอบที่ยังไม่อ่านจริง */
  unreadIds: Set<string>;
  /** จุดที่เปิดห้องมาต้องเจอ และที่เดียวที่มีป้าย NEW */
  first: UnreadTarget | null;
}

/**
 * อะไรในห้องนี้ที่ยังไม่อ่านจริง ๆ — มีคนตอบแล้วระบบตั้งทั้งโพสต์เป็น "ยังไม่อ่าน" ด้วย (ใช้กับจุดแดงข้างห้อง)
 * จึงต้องแยกว่า "โพสต์ใหม่" หรือ "โพสต์ที่อ่านแล้วแต่มีคำตอบใหม่" (ผู้ใช้ 3/12/2569 — NEW ขึ้นสองที่)
 * เปิดห้อง = อ่านทั้งห้อง ⇒ อะไรที่เก่ากว่าสิ่งล่าสุดที่อ่าน/เขียนเอง คืออ่านแล้ว
 */
export function unreadSnapshot(posts: ReportPost[], me: string): UnreadSnapshot {
  let lastSeen = 0;
  const seen = (at: string) => { lastSeen = Math.max(lastSeen, new Date(at).getTime()); };
  for (const p of posts) {
    if (p.authorId === me || !p.unreadFor.includes(me)) seen(p.createdAt);
    for (const r of p.replies) if (r.authorId === me || !r.unreadFor?.includes(me)) seen(r.createdAt);
  }
  const targets: UnreadTarget[] = [];
  const unreadIds = new Set<string>();
  let first: UnreadTarget | null = null;
  posts.forEach((p, i) => {
    // ตอบเองในโพสต์นี้แล้ว = เห็นคำตอบก่อนหน้านั้นหมด
    const mine = p.replies.reduce((last, r, n) => (r.authorId === me ? n : last), -1);
    const fresh = p.replies.filter((r, n) => n > mine && r.authorId !== me && r.unreadFor?.includes(me));
    const postNew =
      p.authorId !== me && mine < 0 && p.unreadFor.includes(me) && (fresh.length === 0 || new Date(p.createdAt).getTime() > lastSeen);
    if (postNew) unreadIds.add(p.id);
    for (const r of fresh) unreadIds.add(r.id);
    if (!postNew && fresh.length === 0) return;
    const target = { postId: p.id, replyId: postNew ? null : fresh[0]!.id };
    targets.push(target);
    if (!first && posts.length - i <= UNREAD_REACH) first = target;
  });
  return { targets, unreadIds, first };
}

/** ตอบ/โพสต์ต่อจากจุด NEW แล้ว = อ่านแล้ว ป้ายหายไป (แบบเดียวกับห้องแชท) */
export function answeredAfter(posts: ReportPost[], first: UnreadTarget, me: string): boolean {
  const at = posts.findIndex((p) => p.id === first.postId);
  if (at < 0) return false;
  const post = posts[at]!;
  const from = first.replyId ? post.replies.findIndex((r) => r.id === first.replyId) : -1;
  return post.replies.slice(from + 1).some((r) => r.authorId === me) || posts.slice(at + 1).some((p) => p.authorId === me);
}
