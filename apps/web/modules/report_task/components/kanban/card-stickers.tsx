"use client";

import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { SmilePlus, X } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/modules/report_task/components/ui/popover";
import { StickerConfirmDialog, StickerUndoDialog, type StickerUndo } from "@/modules/report_task/components/shared/sticker-confirm-dialog";
import { showStickerToast } from "@/modules/report_task/lib/sticker-toast";
import type { WorkOrderReaction } from "@/modules/report_task/lib/maintenance-board";
import type { Sticker } from "@/modules/report_task/types";
import { useBoardTx } from "@/lib/area-tx/board";

/**
 * สติกเกอร์บนการ์ดใบงานซ่อม / PR-PO — ชิ้นเดียวใช้ทั้งบอร์ดงานและบอร์ดแจ้งซ่อม (ผู้ใช้ 13/12/2569)
 * คืน: chips = สติกเกอร์ที่ติดแล้ว (แถวความสำคัญ แบบการ์ดงาน) · button = ปุ่มติด (วางนอกลิงก์การ์ด) · dialog = ยืนยัน
 * ให้คะแนนได้เฉพาะหัวหน้า (canSticker) · ฝั่ง server ตรวจซ้ำ (lib/db/work-order-reactions.ts)
 */
export function useCardStickers({
  reactions,
  canSticker,
  stickers,
  viewerId,
  recipientName,
  noRecipientText,
  title,
  itemLabel,
  onReact,
  onUnreact,
  onGiven,
}: {
  reactions: WorkOrderReaction[];
  canSticker: boolean;
  stickers: Sticker[];
  viewerId: string;
  /** ชื่อคนที่ได้/โดนคะแนน · null = ยังไม่มีผู้รับผิดชอบ (ติดไม่ได้) */
  recipientName: string | null;
  noRecipientText: string;
  title: string;
  /** "ใบงาน" / "PR/PO" — ในข้อความยืนยันและแจ้งผล */
  itemLabel: "ใบงาน" | "PR/PO";
  onReact: (stickerId: string) => Promise<string | null>;
  onUnreact: (reactionId: string) => Promise<string | null>;
  onGiven?: (sticker: Sticker) => void;
}): { chips?: ReactNode; button?: ReactNode; dialog: ReactNode } {
  const tx = useBoardTx();
  const [pending, setPending] = useState<Sticker | null>(null);
  const [undoing, setUndoing] = useState<StickerUndo | null>(null);
  const [busy, setBusy] = useState(false);
  const counts = new Map<string, number>();
  for (const r of reactions) counts.set(r.stickerId, (counts.get(r.stickerId) ?? 0) + 1);
  const mine = reactions.filter((r) => r.byUserId === viewerId);

  async function confirm() {
    if (!pending || busy) return;
    const sticker = pending;
    setPending(null);
    setBusy(true);
    const err = await onReact(sticker.id);
    setBusy(false);
    if (err) {
      toast.error(tx.label(err));
      return;
    }
    showStickerToast(sticker, title, itemLabel);
    onGiven?.(sticker);
  }

  async function undo(reactionId: string) {
    setBusy(true);
    const err = await onUnreact(reactionId);
    setBusy(false);
    if (err) toast.error(tx.label(err));
    else toast.success(tx.raw("k5"));
  }

  const chips =
    counts.size > 0 ? (
      <span className="flex shrink-0 flex-nowrap items-center justify-end gap-1.5" data-testid="wo-card-stickers">
        {[...counts].slice(0, 3).map(([stickerId, count]) => {
          const sticker = stickers.find((s) => s.id === stickerId);
          if (!sticker) return null;
          return (
            <span
              key={stickerId}
              title={`${sticker.label} (${sticker.points > 0 ? `+${sticker.points}` : sticker.points})`}
              className="-my-0.5 flex h-3.5 items-center gap-0.5 text-[12px] leading-none"
            >
              <span className="leading-none">{sticker.emoji}</span>
              {count > 1 && <span className="text-[10px] font-semibold text-[var(--ink-soft)]">{count}</span>}
            </span>
          );
        })}
        {counts.size > 3 && <span className="text-[10px] font-semibold text-[var(--ink-soft)]">+{counts.size - 3}</span>}
      </span>
    ) : undefined;

  const button = canSticker ? (
    <Popover>
      <PopoverTrigger
        render={
          <button
            type="button"
            disabled={busy}
            data-testid="card-sticker-button"
            className="flex h-6 w-6 items-center justify-center rounded-full bg-white text-[var(--ink-soft)] ring-1 ring-inset ring-[var(--line)] transition-colors hover:bg-[var(--accent)] hover:text-[var(--brand-green-dark)] hover:ring-[var(--brand-green)] disabled:opacity-50 data-[popup-open]:bg-[var(--accent)]"
            title={recipientName ? tx("k6", { p0: String(recipientName) }) : tx.raw("k7")}
            aria-label={tx.raw("k7")}
          >
            <SmilePlus className="h-3.5 w-3.5" />
          </button>
        }
      />
      <PopoverContent align="end" className="w-auto p-1.5">
        {!recipientName ? (
          <p className="max-w-56 px-1.5 py-1 text-xs text-[var(--ink-soft)]">{noRecipientText}</p>
        ) : (
          <>
            <div className="flex gap-1">
              {stickers.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setPending(s)}
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-base transition-colors hover:bg-[var(--bg-soft)]"
                  title={`${s.label} (${s.points > 0 ? `+${s.points}` : s.points})`}
                >
                  {s.emoji}
                </button>
              ))}
            </div>
            {/* ยกเลิกของที่ตัวเองติดไว้ (กดผิด) — คืนคะแนนให้ */}
            {mine.length > 0 && (
              <div className="mt-1.5 flex flex-col gap-0.5 border-t border-[var(--line)] pt-1.5">
                <span className="px-1 text-[10.5px] text-[var(--ink-soft)]">{tx.raw("k8")}</span>
                {mine.map((r) => {
                  const s = stickers.find((x) => x.id === r.stickerId);
                  return (
                    <button
                      key={r.id}
                      type="button"
                      disabled={busy}
                      onClick={() => setUndoing({ sticker: s, name: recipientName ?? tx.raw("k9"), run: () => void undo(r.id) })}
                      className="flex items-center justify-between gap-2 rounded-md px-1.5 py-1 text-xs hover:bg-[var(--bg-soft)] disabled:opacity-50"
                    >
                      <span>
                        {s?.emoji} {s?.label ?? r.stickerId}
                      </span>
                      <span className="inline-flex items-center gap-0.5 text-[var(--chart-red)]">
                        <X className="h-3 w-3" />{tx.raw("k10")}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </>
        )}
      </PopoverContent>
    </Popover>
  ) : undefined;

  const dialog = (
    <>
    <StickerUndoDialog target={undoing} onClose={() => setUndoing(null)} />
    <StickerConfirmDialog
      open={!!pending}
      onOpenChange={(open) => !open && setPending(null)}
      sticker={pending}
      recipientName={recipientName ?? tx.raw("k9")}
      taskTitle={title}
      itemLabel={itemLabel}
      onConfirm={() => void confirm()}
    />
    </>
  );

  return { chips, button, dialog };
}

/** ที่ว่างข้างรูปคนให้ปุ่มสติกเกอร์ที่วางทับ (ปุ่มอยู่นอกลิงก์การ์ด กดแล้วไม่ทะลุไปเปิดหน้าใบ) */
export const STICKER_SLOT = <span className="inline-block h-6 w-6" aria-hidden="true" />;
export const STICKER_OVERLAY_CLASS = "absolute bottom-3 right-[46px] sm:right-[54px]";
