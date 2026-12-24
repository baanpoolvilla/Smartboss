"use client";

import { useEffect, useRef, useState } from "react";
import { editMessageBody } from "../lib/chat-actions";
import { useChatTx } from "@/lib/area-tx/chat";

export { formatEditWhen } from "@/components/edited-badge";

/**
 * กล่องแก้ข้อความในฟองเอง (ผู้ใช้ 6/12/2569) — Enter บันทึก (คอม) · Shift+Enter ขึ้นบรรทัดใหม่ · Esc ยกเลิก
 * มือถือ: Enter = ขึ้นบรรทัดใหม่ ใช้ปุ่ม "บันทึก" · ข้อความที่ไม่เปลี่ยนกดบันทึกไม่ได้
 */
export function MessageEditBox({
  channelId,
  messageId,
  initial,
  hasFiles,
  onDone,
}: {
  channelId: string;
  messageId: string;
  initial: string;
  /** ข้อความนี้มีรูป/ไฟล์ — ลบข้อความทั้งหมดเหลือแต่ไฟล์ได้ */
  hasFiles: boolean;
  onDone: () => void;
}) {
  const tx = useChatTx();
  const [text, setText] = useState(initial);
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLTextAreaElement>(null);
  const changed = text.trim() !== initial.trim();
  const canSave = changed && !busy && (text.trim().length > 0 || hasFiles);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, []);
  // สูงตามข้อความ (ไม่เกินครึ่งจอ)
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, Math.round(window.innerHeight * 0.45))}px`;
  }, [text]);

  async function save() {
    if (!canSave) return;
    setBusy(true);
    const ok = await editMessageBody(channelId, messageId, text);
    setBusy(false);
    if (ok) onDone();
  }

  return (
    <div className="flex w-[min(70vw,26rem)] min-w-[13rem] max-w-full flex-col gap-1.5 text-(--ink)">
      <textarea
        ref={ref}
        value={text}
        rows={1}
        maxLength={5000}
        aria-label={tx.raw("k362")}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            onDone();
          } else if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && !window.matchMedia("(pointer: coarse)").matches) {
            e.preventDefault();
            void save();
          }
        }}
        className="w-full resize-none rounded-lg border border-(--line) bg-white px-2.5 py-2 text-[length:var(--chat-text-size,14.5px)] leading-relaxed text-(--ink) outline-none focus:border-(--chat-accent)"
      />
      <div className="flex items-center justify-end gap-1.5">
        <span className="mr-auto text-[11px] opacity-70">{tx.raw("k363")}</span>
        <button type="button" onClick={onDone} disabled={busy} className="h-8 rounded-lg px-3 text-xs font-medium hover:bg-black/10">{tx.raw("k18")}</button>
        <button
          type="button"
          onClick={() => void save()}
          disabled={!canSave}
          className="h-8 rounded-lg bg-(--chat-accent-strong) px-3 text-xs font-semibold text-white disabled:opacity-40"
        >
          {busy ? tx.raw("k304") : tx.raw("k31")}
        </button>
      </div>
    </div>
  );
}

export { EditedBadge } from "@/components/edited-badge";
