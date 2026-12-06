import type { Comment } from "@/modules/report_task/types";

export const MAX_COMMENT_EDITS = 20;

/**
 * แก้ข้อความความเห็นในงาน — เฉพาะเจ้าของ · ข้อความเหมือนเดิม/ว่างทั้งที่ไม่มีไฟล์ = ไม่เปลี่ยน (คืน array เดิม)
 * เก็บข้อความก่อนแก้ไว้ใน edits (ไม่เกิน 20 ครั้งล่าสุด) ให้ป้าย "แก้ไขแล้ว" เปิดดูได้
 */
export function applyCommentEdit(comments: Comment[], commentId: string, editorId: string, message: string, at: string): Comment[] {
  const next = message.trim();
  let changed = false;
  const out = comments.map((c) => {
    if (c.id !== commentId || c.authorId !== editorId) return c;
    if (next === c.message.trim()) return c;
    if (!next && !(c.attachments?.length)) return c;
    changed = true;
    const edits = [...(c.edits ?? []), { at, body: c.message || null }].slice(-MAX_COMMENT_EDITS);
    return { ...c, message: next, editedAt: at, edits };
  });
  return changed ? out : comments;
}
