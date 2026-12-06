"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { cn } from "@smartboss/ui/cn";
import type { ChatMessageEdit } from "../types";
import { editMessageBody } from "../lib/chat-actions";

const WHEN = new Intl.DateTimeFormat("th-TH", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Bangkok" });
/** "6 ธ.ค. 10:12" — เวลาไทยเสมอ (ไม่ขึ้นกับเขตเวลาเครื่อง) */
export function formatEditWhen(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : WHEN.format(d);
}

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
        aria-label="แก้ไขข้อความ"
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
        <span className="mr-auto text-[11px] opacity-70">Esc ยกเลิก · Enter บันทึก</span>
        <button type="button" onClick={onDone} disabled={busy} className="h-8 rounded-lg px-3 text-xs font-medium hover:bg-black/10">
          ยกเลิก
        </button>
        <button
          type="button"
          onClick={() => void save()}
          disabled={!canSave}
          className="h-8 rounded-lg bg-(--chat-accent-strong) px-3 text-xs font-semibold text-white disabled:opacity-40"
        >
          {busy ? "กำลังบันทึก…" : "บันทึก"}
        </button>
      </div>
    </div>
  );
}

/** ป้าย "แก้ไขแล้ว" ใต้ข้อความ — กดดูว่าแก้เมื่อไร และข้อความเดิมก่อนแก้แต่ละครั้งเป็นอย่างไร */
export function EditedBadge({ editedAt, edits, current }: { editedAt: string; edits: ChatMessageEdit[]; current: string | null }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="hover:underline" title={`แก้ไขล่าสุด ${formatEditWhen(editedAt)}`}>
        แก้ไขแล้ว
      </button>
      {open &&
        createPortal(
          <div className="fixed inset-0 z-[70] flex items-end justify-center bg-black/40 sm:items-center" onClick={() => setOpen(false)}>
            <div
              role="dialog"
              aria-label="ประวัติการแก้ไข"
              className="flex max-h-[80dvh] w-full max-w-md flex-col overflow-hidden rounded-t-2xl bg-(--bg) text-(--ink) shadow-xl sm:rounded-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between border-b border-(--line) px-4 py-3">
                <h3 className="text-sm font-semibold">ประวัติการแก้ไข ({edits.length} ครั้ง)</h3>
                <button type="button" onClick={() => setOpen(false)} aria-label="ปิด" className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-(--bg-soft)">
                  <X className="h-4 w-4" />
                </button>
              </div>
              <ol className="flex flex-col gap-3 overflow-y-auto p-4 text-sm">
                <li className="rounded-lg border border-(--line) p-3">
                  <p className="mb-1 text-[11.5px] font-semibold text-(--ink-soft)">ตอนนี้ · แก้ไขล่าสุด {formatEditWhen(editedAt)}</p>
                  <p className={cn("whitespace-pre-wrap [overflow-wrap:anywhere]", !current && "text-(--ink-soft)")}>{current || "(ไม่มีข้อความ)"}</p>
                </li>
                {[...edits].reverse().map((e, i) => (
                  <li key={`${e.at}-${i}`} className="rounded-lg bg-(--bg-soft) p-3">
                    <p className="mb-1 text-[11.5px] font-semibold text-(--ink-soft)">
                      {i === edits.length - 1 ? "ข้อความแรกที่ส่ง" : "ก่อนแก้"} · แก้เมื่อ {formatEditWhen(e.at)}
                    </p>
                    <p className={cn("whitespace-pre-wrap [overflow-wrap:anywhere]", !e.body && "text-(--ink-soft)")}>{e.body || "(ไม่มีข้อความ มีแต่ไฟล์)"}</p>
                  </li>
                ))}
              </ol>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
