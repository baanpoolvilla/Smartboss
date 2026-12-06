"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { cn } from "@smartboss/ui/cn";

/**
 * ป้าย "แก้ไขแล้ว" กลางของทั้งระบบ (แชท · ความเห็นในงาน/โปรเจกต์ · ความเห็นใบแจ้งซ่อม/ใบสั่งซื้อ)
 * ผู้ใช้ 6/12/2569 "ให้แก้ไขได้หมดเลย แต่ก็มีบอกนะว่าแก้ตอนไหนแบบไหน" — กดแล้วเห็นเวลาที่แก้ และข้อความเดิมก่อนแก้ทุกครั้ง
 * มือถือขึ้นเป็นแผ่นจากล่าง · คอม/โน้ตบุ๊กเป็นกล่องกลางจอ
 */
export interface EditRecord {
  /** เวลาที่แก้ (ISO) */
  at: string;
  /** ข้อความก่อนแก้ครั้งนั้น */
  body: string | null;
}

const WHEN = new Intl.DateTimeFormat("th-TH", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Bangkok" });
/** "6 ธ.ค. 10:12" — เวลาไทยเสมอ (ไม่ขึ้นกับเขตเวลาเครื่อง) */
export function formatEditWhen(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : WHEN.format(d);
}

/** ป้าย "แก้ไขแล้ว" ใต้ข้อความ — กดดูว่าแก้เมื่อไร และข้อความเดิมก่อนแก้แต่ละครั้งเป็นอย่างไร */
export function EditedBadge({ editedAt, edits, current, className }: { editedAt: string; edits: EditRecord[]; current: string | null; className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={cn("hover:underline", className)} title={`แก้ไขล่าสุด ${formatEditWhen(editedAt)}`}>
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
