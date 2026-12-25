"use client";

import { useState } from "react";
import { toast } from "sonner";
import { X, FileText, Loader2, Pencil } from "lucide-react";
import { uploadIssueAttachment } from "@/modules/report_task/lib/attachment-upload";
import type { IssueAttachment } from "@/modules/report_task/types/issue";
import { cn } from "@/modules/report_task/lib/utils";
import { AttachMenu } from "@/modules/report_task/components/shared/attach-menu";
import { fileForEditing, hasClipboardText, openAnnotator, rememberOriginal } from "@/lib/annotate/annotate";
import { useReportSharedTx } from "@/lib/area-tx/report-shared";

const MAX_FILES = 10;

/**
 * Drag-and-drop + clipboard-paste + picker-button attachment zone, shared by
 * the report dialog and the ticket detail composer (spec §5.2 point 1: "Ctrl+V
 * ต้องวางรูปได้เลย" is called out as the single most important bit of this UI).
 */
export function AttachmentPicker({
  attachments,
  onChange,
  uploadedBy,
  disabled,
}: {
  attachments: IssueAttachment[];
  onChange: (next: IssueAttachment[]) => void;
  uploadedBy: string;
  disabled?: boolean;
}) {
  const tx = useReportSharedTx();
  const [dragOver, setDragOver] = useState(false);
  const [uploading, setUploading] = useState(0);

  async function addFiles(files: FileList | File[]) {
    const list = Array.from(files);
    if (list.length === 0) return;
    if (attachments.length + list.length > MAX_FILES) {
      toast.error(tx("k89", { p0: String(MAX_FILES) }));
      return;
    }
    setUploading((n) => n + list.length);
    try {
      const uploaded = await Promise.all(
        list.map(async (file) => {
          try {
            const up = await uploadIssueAttachment(file, uploadedBy);
            // จำไฟล์ต้นฉบับไว้ — ปุ่มดินสอวาดบนไฟล์ในเครื่องได้เลย (รูปจากโดเมนไฟล์ส่งออกจาก canvas ไม่ได้)
            rememberOriginal(up.url, file);
            return up;
          } catch (err) {
            toast.error(err instanceof Error ? tx.label(err.message) : tx.raw("k90"));
            return null;
          }
        })
      );
      const ok = uploaded.filter((a): a is IssueAttachment => a !== null);
      if (ok.length > 0) onChange([...attachments, ...ok]);
    } finally {
      setUploading((n) => n - list.length);
    }
  }

  /**
   * ดินสอบนรูปที่แนบ — วง/ขีด/เขียนบนรูป (หน้าต่างวาดเดียวกับแชท) แล้วรูปที่แก้แทนที่รูปเดิมในตำแหน่งเดิม
   * (แจ้งบัค 24/11/2569 "แคปรูปจะวงยังทำไม่ได้")
   */
  async function annotate(a: IssueAttachment) {
    try {
      const edited = await openAnnotator(await fileForEditing(a.url, a.name));
      if (!edited) return;
      setUploading((n) => n + 1);
      try {
        const up = await uploadIssueAttachment(edited, uploadedBy);
        rememberOriginal(up.url, edited);
        onChange(attachments.map((x) => (x.id === a.id ? up : x)));
      } finally {
        setUploading((n) => n - 1);
      }
    } catch (err) {
      toast.error(err instanceof Error ? tx.label(err.message) : tx.raw("k91"));
    }
  }

  return (
    <div
      className={cn(
        "flex flex-col gap-2 rounded-lg border border-dashed p-3 transition-colors",
        dragOver ? "border-[var(--brand-green)] bg-[var(--accent)]/40" : "border-[var(--line)]"
      )}
      onDragOver={(e) => {
        e.preventDefault();
        if (!disabled) setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        if (!disabled && e.dataTransfer.files.length) void addFiles(e.dataTransfer.files);
      }}
      onPaste={(e) => {
        if (disabled || hasClipboardText(e.clipboardData)) return;
        const files = Array.from(e.clipboardData?.files ?? []);
        if (files.length) {
          void addFiles(files);
          toast.success(tx("k92", { p0: String(files.length) }), { id: "attach-ok" });
        }
      }}
      tabIndex={-1}
    >
      <div className="flex items-center justify-between gap-2">
        <AttachMenu
          onFiles={(files) => void addFiles(files)}
          disabled={disabled}
          label={tx.raw("k93")}
        />
      </div>

      {(attachments.length > 0 || uploading > 0) && (
        <div className="flex flex-wrap gap-2">
          {attachments.map((a) => (
            <div key={a.id} className="relative group">
              {a.isPreviewable ? (
                <img src={a.url} alt={a.name} className="h-16 w-16 rounded-md object-cover border border-[var(--line)]" />
              ) : (
                <a
                  href={a.url}
                  target="_blank"
                  rel="noreferrer"
                  className="flex h-16 w-28 flex-col items-center justify-center gap-1 rounded-md border border-[var(--line)] bg-[var(--bg-soft)] px-1 text-center"
                >
                  <FileText className="h-4 w-4 text-[var(--ink-soft)]" />
                  <span className="text-[10px] text-[var(--ink-soft)] truncate w-full">{a.name}</span>
                </a>
              )}
              {!disabled && a.isPreviewable && (
                <button
                  type="button"
                  onClick={() => void annotate(a)}
                  title={tx.raw("k94")}
                  aria-label={tx("k95", { p0: String(a.name) })}
                  className="absolute -bottom-1.5 -right-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-[var(--brand-navy)] text-white shadow ring-2 ring-white"
                >
                  <Pencil className="h-3 w-3" />
                </button>
              )}
              {!disabled && (
                <button
                  type="button"
                  onClick={() => onChange(attachments.filter((x) => x.id !== a.id))}
                  // จอสัมผัสไม่มี hover — ปุ่มลบโผล่ตลอด
                  className="absolute -top-1.5 -right-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-[var(--ink)] text-white opacity-0 group-hover:opacity-100 [@media(pointer:coarse)]:opacity-100 transition-opacity"
                  aria-label={tx("k96", { p0: String(a.name) })}
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>
          ))}
          {uploading > 0 &&
            Array.from({ length: uploading }).map((_, i) => (
              <div key={i} className="flex h-16 w-16 items-center justify-center rounded-md border border-[var(--line)] bg-[var(--bg-soft)]">
                <Loader2 className="h-4 w-4 animate-spin text-[var(--ink-soft)]" />
              </div>
            ))}
        </div>
      )}
    </div>
  );
}
