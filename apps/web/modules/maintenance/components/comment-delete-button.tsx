"use client";

import { useState } from "react";
import { Trash2 } from "lucide-react";
import { Button } from "@smartboss/ui/components/button";
import { Modal } from "./dialog";
import { useTranslations } from "next-intl";

/**
 * ลบความเห็นทีละอัน — ถามยืนยันก่อนเสมอ
 *
 * ปุ่มเล็กและกลืนไปกับพื้นหลังจนกว่าจะเอาเมาส์ไปวาง เพราะการลบเป็นสิ่งที่
 * นาน ๆ ทำที ถ้าเด่นเท่าปุ่มอื่นจะกดโดนโดยไม่ตั้งใจบนมือถือ
 *
 * ⚠ PO: รูปที่แนบมาถูกลบออกจาก storage ด้วย ไม่ใช่แค่ซ่อนแถว — กู้ไม่ได้
 * ใบงาน (`logged`): มีบันทึกการลบในความคิดเห็น รูปเก็บไว้ให้คนจัดการใบงานดูย้อนหลัง
 * `imageUrl` = ลบเฉพาะรูปนั้น ไม่ใช่ทั้งความคิดเห็น
 */
export function CommentDeleteButton({
  commentId,
  action,
  hasImages,
  imageUrl,
  logged = false,
}: {
  commentId: string;
  action: (formData: FormData) => void | Promise<void>;
  hasImages: boolean;
  imageUrl?: string;
  logged?: boolean;
}) {
  const tx = useTranslations("maint");
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={imageUrl ? tx.raw("k62") : tx.raw("k63")}
        className="shrink-0 rounded p-1 text-(--ink-soft) opacity-50 hover:bg-[#FEF2F2] hover:text-[#DC2626] hover:opacity-100"
      >
        <Trash2 className="h-3.5 w-3.5" />
      </button>

      {open && (
        <Modal
          title={imageUrl ? tx.raw("k64") : tx.raw("k65")}
          onClose={() => setOpen(false)}
          actions={
            <>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setOpen(false)}
              >{tx.raw("k66")}</Button>
              <form action={action}>
                <input type="hidden" name="commentId" value={commentId} />
                {imageUrl && <input type="hidden" name="imageUrl" value={imageUrl} />}
                <Button type="submit" variant="danger" size="sm">{tx.raw("k67")}</Button>
              </form>
            </>
          }
        >
          {logged ? (
            <p className="text-sm text-(--ink)">
              {imageUrl ? tx.raw("k68") : tx.raw("k69")}{tx.raw("k70")}</p>
          ) : (
            <p className="text-sm text-(--ink)">{tx.raw("k71")}{hasImages && tx.raw("k72")}
              {"\n\n"}{tx.raw("k73")}</p>
          )}
        </Modal>
      )}
    </>
  );
}
