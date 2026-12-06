"use client";

import { useState, type ReactNode } from "react";
import { Pencil, X } from "lucide-react";
import { Button } from "@smartboss/ui/components/button";
import { EditedBadge, type EditRecord } from "@/components/edited-badge";
import { CommentTextarea } from "./comment-textarea";
import { MentionText } from "./mention-text";
import { PhotoStrip } from "./photos";

type Action = (formData: FormData) => void | Promise<void>;

/**
 * ความเห็น 1 อันในใบสั่งซื้อ — หน้าตาเดิมของ PO (วงชื่อ + กล่องเทา) เพิ่มปุ่มแก้ของตัวเอง + ป้าย "แก้ไขแล้ว"
 * (ผู้ใช้ 6/12/2569 "แก้ไขได้หมดเลย แต่ก็มีบอกนะว่าแก้ตอนไหนแบบไหน") · กติกาเดียวกับความเห็นใบแจ้งซ่อม
 */
export function PoCommentItem({
  commentId,
  author,
  timeLabel,
  content,
  imageUrls,
  editedAt,
  edits,
  canEdit,
  editAction,
  deleteButton,
  mentionPeople,
}: {
  commentId: string;
  author: string;
  timeLabel: string;
  content: string;
  imageUrls: string[];
  editedAt: string | null;
  edits: EditRecord[];
  canEdit: boolean;
  editAction: Action;
  /** ปุ่มลบเดิม (ฝั่งเซิร์ฟเวอร์ตัดสินว่าใครลบได้) */
  deleteButton?: ReactNode;
  mentionPeople: { id: string; name: string }[];
}) {
  const [editing, setEditing] = useState(false);
  const isPhotoOnly = content === "📷";
  return (
    <div className="flex items-start gap-2">
      <span
        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold"
        style={{ backgroundColor: "#0D948826", color: "#0D9488" }}
      >
        {author.charAt(0).toUpperCase() || "?"}
      </span>
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-x-2">
          <span className="text-sm font-bold text-(--ink)">{author}</span>
          <span className="text-[11px] text-(--ink-soft)">{timeLabel}</span>
          {editedAt && !editing && (
            <EditedBadge editedAt={editedAt} edits={edits} current={isPhotoOnly ? null : content} className="text-[11px] text-(--ink-soft)" />
          )}
          {canEdit && !editing && (
            <button
              type="button"
              onClick={() => setEditing(true)}
              aria-label="แก้ไขความเห็นนี้"
              className="shrink-0 rounded p-1 text-(--ink-soft) opacity-50 hover:bg-(--bg-soft) hover:text-(--ink) hover:opacity-100"
            >
              <Pencil className="h-3.5 w-3.5" />
            </button>
          )}
          {editing ? (
            <button
              type="button"
              onClick={() => setEditing(false)}
              aria-label="ยกเลิกการแก้ไข"
              className="shrink-0 rounded p-1 text-(--ink-soft) hover:bg-(--bg-soft) hover:text-(--ink)"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          ) : (
            deleteButton
          )}
        </p>
        <div className="mt-1 rounded-[8px] bg-(--bg-soft) px-2.5 py-2">
          {editing ? (
            <form
              action={(formData) => {
                setEditing(false);
                return editAction(formData);
              }}
              className="flex flex-col gap-2"
            >
              <input type="hidden" name="commentId" value={commentId} />
              <CommentTextarea defaultValue={isPhotoOnly ? "" : content} autoFocus ariaLabel="แก้ไขความเห็น" mentionPeople={mentionPeople} />
              <div className="flex items-center gap-2">
                <Button type="submit" size="sm">
                  บันทึก
                </Button>
                <span className="text-xs text-(--ink-soft)">Shift+Enter ขึ้นบรรทัดใหม่</span>
              </div>
            </form>
          ) : (
            !isPhotoOnly && <MentionText text={content} names={mentionPeople.map((p) => p.name)} />
          )}
          {imageUrls.length > 0 && (
            <div className="mt-1.5">
              <PhotoStrip urls={imageUrls} size={160} />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
