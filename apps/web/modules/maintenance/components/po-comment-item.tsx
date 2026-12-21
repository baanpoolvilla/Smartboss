"use client";

import { useState, type ReactNode } from "react";
import { History, Pencil, X } from "lucide-react";
import { Button } from "@smartboss/ui/components/button";
import { EditedBadge } from "@/components/edited-badge";
import { CommentTextarea } from "./comment-textarea";
import { MentionText } from "./mention-text";
import { PhotoStrip } from "./photos";
import { useTranslations } from "next-intl";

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
  canEdit,
  editAction,
  deleteButton,
  mentionPeople,
  kind,
}: {
  commentId: string;
  author: string;
  timeLabel: string;
  content: string;
  imageUrls: string[];
  editedAt: string | null;
  canEdit: boolean;
  editAction: Action;
  /** ปุ่มลบเดิม (ฝั่งเซิร์ฟเวอร์ตัดสินว่าใครลบได้) */
  deleteButton?: ReactNode;
  mentionPeople: { id: string; name: string }[];
  /** "log" = บรรทัดบันทึกระบบสีเทา แก้/ลบไม่ได้ (หน้าตาเดียวกับใบแจ้งซ่อม) */
  kind?: string | null;
}) {
  const tx = useTranslations("maint");
  const [editing, setEditing] = useState(false);
  const isPhotoOnly = content === "📷";
  if (kind === "log") {
    return (
      <div className="flex flex-wrap items-center gap-1.5 text-xs text-(--ink-soft)" data-testid="po-comment-log">
        <History className="h-3.5 w-3.5" />
        <b className="font-semibold">{author}</b>
        <span className="min-w-0 break-words">{content}</span>
        <span>· {timeLabel}</span>
      </div>
    );
  }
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
            <EditedBadge editedAt={editedAt} className="text-[11px] text-(--ink-soft)" />
          )}
          {canEdit && !editing && (
            <button
              type="button"
              onClick={() => setEditing(true)}
              aria-label={tx.raw("k22")}
              className="shrink-0 rounded p-1 text-(--ink-soft) opacity-50 hover:bg-(--bg-soft) hover:text-(--ink) hover:opacity-100"
            >
              <Pencil className="h-3.5 w-3.5" />
            </button>
          )}
          {editing ? (
            <button
              type="button"
              onClick={() => setEditing(false)}
              aria-label={tx.raw("k23")}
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
              <CommentTextarea defaultValue={isPhotoOnly ? "" : content} autoFocus ariaLabel={tx.raw("k24")} mentionPeople={mentionPeople} />
              <div className="flex items-center gap-2">
                <Button type="submit" size="sm">{tx.raw("k25")}</Button>
                <span className="text-xs text-(--ink-soft)">{tx.raw("k26")}</span>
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
