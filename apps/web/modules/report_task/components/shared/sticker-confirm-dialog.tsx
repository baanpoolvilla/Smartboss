"use client";

import { useState } from "react";
import { Check, User, Users } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/modules/report_task/components/ui/alert-dialog";
import { cn } from "@/modules/report_task/lib/utils";
import type { Sticker } from "@/modules/report_task/types";
import { useBoardTx } from "@/lib/area-tx/board";

export interface StickerTarget {
  id: string;
  name: string;
}

/**
 * §6 — every sticker send goes through this confirm step first instead of
 * firing on click. Shared across every send point (task card, task detail
 * sheet, escalations panel) so the copy/behavior never drifts between them.
 *
 * งานกลุ่ม (ส่ง \`targets\` มา 2 คนขึ้นไป): ถามก่อนว่าจะส่งให้ "ทั้งกลุ่ม" หรือ "รายคน" (แล้วเลือกชื่อ)
 * ต้องเลือกก่อนถึงกดยืนยันได้ — สติกเกอร์นี้มีผลกับคะแนน (เช่น หัวร้อน -5) จึงไม่เดาให้
 * รายคนเลือกได้หลายคนในครั้งเดียว — onConfirm ได้รายการ id ที่เลือก (รายคน) หรือ undefined (ทั้งกลุ่ม /
 * งานที่ไม่ต้องเลือก) ผู้เรียกติดสติกเกอร์ให้ทีละคนตามรายการ
 */
export function StickerConfirmDialog({
  open,
  onOpenChange,
  sticker,
  recipientName,
  taskTitle,
  /** "งาน" (Kanban's own tasks) or "โพสต์" (a report-feed post gets a
   * scored sticker too now — same set, same confirm step, just different
   * noun so the copy reads right for either sender). */
  itemLabel = "งาน",
  targets,
  pickPeople,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  sticker: Sticker | null;
  recipientName: string;
  taskTitle: string;
  itemLabel?: "งาน" | "โพสต์" | "ใบงาน" | "PR/PO";
  targets?: StickerTarget[];
  /** เลือกคนอย่างเดียว ไม่มี "ทั้งกลุ่ม" (โพสต์ — เลือกจากเจ้าของโพสต์/คนที่ถูกแท็ก/คนที่ตอบ) · defaultIds = ติ๊กไว้ก่อน */
  pickPeople?: { defaultIds: string[] };
  onConfirm: (targetUserIds?: string[]) => void;
}) {
  return (
    <AlertDialog open={open && !!sticker} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        {/* key: เปิดใหม่ทุกครั้งเริ่มจากยังไม่ได้เลือก (ไม่จำตัวเลือกครั้งก่อน) */}
        <StickerConfirmBody
          key={open ? "open" : "closed"}
          sticker={sticker}
          recipientName={recipientName}
          taskTitle={taskTitle}
          itemLabel={itemLabel}
          targets={targets}
          pickPeople={pickPeople}
          onConfirm={onConfirm}
        />
      </AlertDialogContent>
    </AlertDialog>
  );
}

function StickerConfirmBody({
  sticker,
  recipientName,
  taskTitle,
  itemLabel,
  targets,
  pickPeople,
  onConfirm,
}: {
  sticker: Sticker | null;
  recipientName: string;
  taskTitle: string;
  itemLabel: "งาน" | "โพสต์" | "ใบงาน" | "PR/PO";
  targets?: StickerTarget[];
  pickPeople?: { defaultIds: string[] };
  onConfirm: (targetUserIds?: string[]) => void;
}) {
  const tx = useBoardTx();
  const hasChoice = (targets?.length ?? 0) > 1;
  const [mode, setMode] = useState<"all" | "one" | null>(pickPeople ? "one" : null);
  const [personIds, setPersonIds] = useState<string[]>(pickPeople?.defaultIds ?? []);

  const picked = (targets ?? []).filter((t) => personIds.includes(t.id));
  // 1 คน = ชื่อ, 2-3 คน = ชื่อคั่นด้วยจุลภาค, มากกว่านั้น = ย่อ "และอีก N คน"
  const pickedLabel =
    picked.length <= 3 ? picked.map((p) => p.name).join(", ") : tx("k493", { p0: String(picked.slice(0, 2).map((p) => p.name).join(", ")), p1: String(picked.length - 2) });
  const recipient = !hasChoice ? recipientName : mode === "all" ? tx.raw("k494") : mode === "one" && picked.length > 0 ? pickedLabel : "…";
  const canConfirm = !hasChoice || mode === "all" || (mode === "one" && picked.length > 0);
  const togglePerson = (id: string) => setPersonIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  return (
    <>
      <AlertDialogHeader>
        <AlertDialogTitle className="flex items-center gap-2">
          <span className="text-xl">{sticker?.emoji}</span>{tx.raw("k495")}</AlertDialogTitle>
        <AlertDialogDescription>{tx.raw("k496")}{sticker?.emoji} {sticker?.label}{tx.raw("k497")}<span className="font-medium text-[var(--ink)]">{recipient}</span>{tx.raw("k498")}{itemLabel === "PR/PO" ? " PR/PO " : tx.label(itemLabel)}
          &ldquo;{taskTitle}&rdquo;?
          {!!sticker && sticker.points !== 0 && (
            <span className="block mt-2 text-[var(--chart-red-dark)]">{tx.raw("k499")}{sticker.points < 0 ? tx("k500", { p0: String(Math.abs(sticker.points)) }) : tx("k501", { p0: String(sticker.points) })}
              {hasChoice
                ? mode === "one" && picked.length > 0
                  ? picked.length > 1
                    ? tx("k502", { p0: String(pickedLabel) })
                    : tx("k503", { p0: String(pickedLabel) })
                  : mode === "all"
                    ? tx.raw("k504")
                    : tx.raw("k505")
                : tx.raw("k506")}
            </span>
          )}
        </AlertDialogDescription>
      </AlertDialogHeader>

      {hasChoice && (
        <div className="space-y-2">
          <p className="text-xs font-medium text-[var(--ink-soft)]">
            {pickPeople ? tx.raw("k507") : tx.raw("k508")}
          </p>
          {!pickPeople && (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <ChoiceButton
              selected={mode === "all"}
              onClick={() => {
                setMode("all");
                setPersonIds([]);
              }}
              icon={<Users className="h-4 w-4" />}
              title={tx.raw("k509")}
              sub={tx("k510", { p0: String(targets!.length) })}
            />
            <ChoiceButton
              selected={mode === "one"}
              onClick={() => setMode("one")}
              icon={<User className="h-4 w-4" />}
              title={tx.raw("k511")}
              sub={mode === "one" && picked.length > 0 ? tx("k512", { p0: String(picked.length) }) : tx.raw("k513")}
            />
          </div>
          )}
          {mode === "one" && (
            <div className="flex flex-wrap gap-1.5" role="group" aria-label={tx.raw("k514")}>
              {targets!.map((t) => {
                const on = personIds.includes(t.id);
                return (
                  <button
                    key={t.id}
                    type="button"
                    aria-pressed={on}
                    onClick={() => togglePerson(t.id)}
                    className={cn(
                      "inline-flex max-w-full items-center gap-1 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors",
                      on
                        ? "border-[var(--brand-green)] bg-[var(--accent)] text-[var(--brand-green-dark)]"
                        : "border-[var(--line)] bg-white text-[var(--ink)] hover:border-[var(--brand-green)]"
                    )}
                  >
                    {on && <Check className="h-3 w-3 shrink-0" />}
                    <span className="truncate">{t.name}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      <AlertDialogFooter>
        <AlertDialogCancel>{tx.raw("k209")}</AlertDialogCancel>
        <AlertDialogAction disabled={!canConfirm} onClick={() => onConfirm(mode === "one" ? picked.map((p) => p.id) : undefined)}>{tx.raw("k515")}</AlertDialogAction>
      </AlertDialogFooter>
    </>
  );
}

function ChoiceButton({
  selected,
  onClick,
  icon,
  title,
  sub,
}: {
  selected: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  title: string;
  sub: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      className={cn(
        "flex items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left transition-colors",
        selected ? "border-[var(--brand-green)] bg-[var(--accent)]" : "border-[var(--line)] bg-white hover:border-[var(--brand-green)]"
      )}
    >
      <span className={cn("shrink-0", selected ? "text-[var(--brand-green-dark)]" : "text-[var(--ink-soft)]")}>{icon}</span>
      <span className="min-w-0">
        <span className="block text-sm font-semibold text-[var(--ink)]">{title}</span>
        <span className="block text-[11px] text-[var(--ink-soft)]">{sub}</span>
      </span>
    </button>
  );
}

/** สติกเกอร์ที่กำลังจะถอด · name = คนที่ได้/โดนคะแนน */
export interface StickerUndo {
  sticker: Sticker | undefined;
  name: string;
  run: () => void;
}

/**
 * ถามก่อนถอดสติกเกอร์ทุกจุด (ผู้ใช้ 15/12/2569 "กดยกเลิกให้ถามก่อน") — เดิมคลิกที่ป้ายทีเดียวถอด + คืนคะแนนเลย
 * เจอจริง: กดป้ายเพื่อดูว่าให้คะแนนหรือยัง แล้วสติกเกอร์หายไป
 */
export function StickerUndoDialog({ target, onClose }: { target: StickerUndo | null; onClose: () => void }) {
  const tx = useBoardTx();
  const points = target?.sticker?.points ?? 0;
  return (
    <AlertDialog open={!!target} onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle className="flex items-center gap-2">
            <span className="text-xl">{target?.sticker?.emoji}</span>{tx.raw("k516")}</AlertDialogTitle>
          <AlertDialogDescription>{tx.raw("k517")}{target?.sticker?.label ?? tx.raw("k518")}{tx.raw("k519")}<span className="font-medium text-[var(--ink)]">{target?.name}</span>
            {points !== 0 && (
              <span className="block mt-2">
                {points < 0 ? tx("k520", { p0: String(Math.abs(points)) }) : tx("k521", { p0: String(points) })}
              </span>
            )}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{tx.raw("k522")}</AlertDialogCancel>
          <AlertDialogAction
            onClick={() => {
              target?.run();
              onClose();
            }}
          >{tx.raw("k523")}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
