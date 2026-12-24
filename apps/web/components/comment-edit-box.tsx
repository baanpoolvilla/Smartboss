"use client";

import { useEffect, useRef, useState } from "react";
import { useCommonTx } from "@/lib/area-tx/common";

/**
 * กล่องแก้ความเห็นในที่ (งาน/โปรเจกต์ · ความเห็นใต้โน้ตแชท) — คอม/โน้ตบุ๊ก: Enter บันทึก · Shift+Enter ขึ้นบรรทัดใหม่ · Esc ยกเลิก
 * มือถือ: Enter = ขึ้นบรรทัดใหม่ กดปุ่ม "บันทึก" · ไม่เปลี่ยนอะไร/ว่างทั้งที่ไม่มีไฟล์ = กดบันทึกไม่ได้
 */
export function CommentEditBox({
  initial,
  hasFiles,
  onSave,
  onCancel,
}: {
  initial: string;
  hasFiles: boolean;
  onSave: (text: string) => void;
  onCancel: () => void;
}) {
  const tx = useCommonTx();
  const [text, setText] = useState(initial);
  const ref = useRef<HTMLTextAreaElement>(null);
  const canSave = text.trim() !== initial.trim() && (text.trim().length > 0 || hasFiles);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, []);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, Math.round(window.innerHeight * 0.4))}px`;
  }, [text]);

  const save = () => canSave && onSave(text);

  return (
    <div className="mt-1 flex flex-col gap-1.5">
      <textarea
        ref={ref}
        value={text}
        rows={1}
        maxLength={5000}
        aria-label={tx.raw("k76")}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation(); // ไม่ให้ Esc ปิดหน้างานทั้งหน้า
            onCancel();
          } else if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && !window.matchMedia("(pointer: coarse)").matches) {
            e.preventDefault();
            save();
          }
        }}
        className="w-full min-w-[12rem] resize-none rounded-md border border-[var(--line)] bg-white px-2 py-1.5 text-sm leading-relaxed outline-none focus:border-[var(--brand-navy)]"
      />
      <div className="flex items-center justify-end gap-1.5">
        <button type="button" onClick={onCancel} className="h-7 rounded-md px-2.5 text-xs hover:bg-black/5">{tx.raw("k56")}</button>
        <button
          type="button"
          onClick={save}
          disabled={!canSave}
          className="h-7 rounded-md bg-[var(--brand-navy)] px-3 text-xs font-semibold text-white disabled:opacity-40"
        >{tx.raw("k77")}</button>
      </div>
    </div>
  );
}
