"use client";

import { useState } from "react";
import { AlarmClockOff } from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/modules/report_task/components/ui/tooltip";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/modules/report_task/components/ui/dialog";
import { Textarea } from "@/modules/report_task/components/ui/textarea";
import { Button } from "@/modules/report_task/components/ui/button";
import { getUser } from "@/modules/report_task/lib/directory";
import { formatShortDate } from "@/modules/report_task/lib/format";
import { dueUrgency } from "@/modules/report_task/lib/task-flags";
import { cn } from "@/modules/report_task/lib/utils";
import { useTaskStore, SYSTEM_USER_ID } from "@/modules/report_task/store/task-store";
import { usePenaltySettingsStore } from "@/modules/report_task/store/penalty-settings-store";
import { useIdentityStore } from "@/modules/report_task/store/identity-store";
import { canOverrideAutoPenalty, canSeePenaltyStatus } from "@/modules/report_task/lib/permissions";
import { isScoreFreeTask } from "@/modules/report_task/lib/personal-task";
import type { Task } from "@/modules/report_task/types";
import { toast } from "sonner";
import { useBoardTx } from "@/lib/area-tx/board";

/**
 * The missed-deadline dock shown as a task *status* — not a sticker. Every
 * task is docked automatically the instant it goes overdue, nothing to click
 * for anyone else. Only the owner can cancel one (with a stated reason) or
 * manually reinstate it afterward if it turns out the work genuinely wasn't
 * done — no case-by-case manual dock exists anymore.
 */
export function PenaltyChip({
  task,
  className,
  variant = "full",
}: {
  task: Task;
  className?: string;
  /** "card" keeps the un-docked state to a tiny hover-only icon to avoid clutter. */
  variant?: "full" | "card";
}) {
  const tx = useBoardTx();
  const applyPenalty = useTaskStore((s) => s.applyPenalty);
  const overrideAutoPenalty = useTaskStore((s) => s.overrideAutoPenalty);
  const defaultPoints = usePenaltySettingsStore((s) => s.defaultPoints);
  const viewingAsUserId = useIdentityStore((s) => s.viewingAsUserId);
  const [overrideOpen, setOverrideOpen] = useState(false);
  const [overrideReason, setOverrideReason] = useState("");
  const [confirmDockOpen, setConfirmDockOpen] = useState(false);

  const isOverdue = dueUrgency(task) === "overdue";
  const penalty = task.penalty;
  const canOverride = canOverrideAutoPenalty(viewingAsUserId);
  // After an owner cancels an auto-dock, the chip shouldn't just go dark —
  // if it turns out the work really wasn't done, the owner can reinstate the
  // standard dock directly (no reason needed to re-apply, only to undo).
  const canManualRedock = !penalty && isOverdue && canOverride;

  // An existing penalty is a fact everyone sees; an *offer* to dock one is an
  // action affordance hidden from anyone who can't actually use it (see
  // canSeePenaltyStatus).
  if (!canSeePenaltyStatus(task, viewingAsUserId)) return null;
  // งานส่วนตัว (เปิดให้ตัวเอง) ไม่มีผลกับคะแนน — ระบบไม่หักอัตโนมัติอยู่แล้ว (task-penalty-sweep.ts) จึงไม่เสนอปุ่ม
  // "กดเพื่อหักเอง" ด้วย (ผู้ใช้ถาม 21/10/2569) · ถ้าเคยถูกหักไว้ก่อนแล้วยังแสดง ให้เจ้าของระบบกดยกเลิกได้
  if (!penalty && isScoreFreeTask(task)) return null;
  // ยกเว้นแล้ว (เจ้าของระบบกดยกเลิก / คำขอแก้คะแนนได้รับอนุมัติ) — คะแนนคืนแล้ว ไม่มีอะไรให้กดต่อ
  if (penalty?.waived) {
    // การ์ดบนบอร์ดไม่ต้องโชว์ "คืน +N" (ผู้ใช้ 27/11/2569 "ไปแสดงในรายละเอียดสิ") — ดูได้ในหน้ารายละเอียดงาน
    if (variant === "card") return null;
    const who = penalty.waived.byUserId === SYSTEM_USER_ID ? tx.raw("k443") : (getUser(penalty.waived.byUserId)?.name ?? "—");
    return (
      <Tooltip>
        <TooltipTrigger
          render={
            <span
              onPointerDown={(e) => e.stopPropagation()}
              className={cn(
                "inline-flex h-5 items-center gap-1 whitespace-nowrap rounded-md bg-emerald-50 px-1.5 text-[10px] font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-200",
                className
              )}
            >
              {tx("k444", { p0: String(Math.abs(penalty.points)) })}
            </span>
          }
        />
        <TooltipContent className="text-xs">
          <p className="font-medium">{tx.raw("k445")}{Math.abs(penalty.points)}{tx.raw("k446")}</p>
          <p className="opacity-80">{tx.raw("k447")}{penalty.waived.reason}</p>
          <p className="opacity-80">{tx.raw("k448")}{who} · {formatShortDate(penalty.waived.at)}</p>
        </TooltipContent>
      </Tooltip>
    );
  }

  function submitOverride() {
    const reason = overrideReason.trim();
    if (!reason) return;
    overrideAutoPenalty(task.id, viewingAsUserId, reason);
    toast.success(tx("k449", { p0: String(task.title) }));
    setOverrideOpen(false);
    setOverrideReason("");
  }

  function confirmManualRedock() {
    applyPenalty(task.id, defaultPoints, viewingAsUserId, "หักคะแนนโดยเจ้าของระบบ (ตรวจสอบแล้วว่างานไม่เสร็จจริง)");
    toast.error(tx("k450", { p0: String(defaultPoints), p1: String(task.title) }));
    setConfirmDockOpen(false);
  }

  function toggle(e: React.MouseEvent) {
    e.stopPropagation();
    if (penalty) {
      if (!canOverride) {
        toast.error(tx.raw("k451"));
        return;
      }
      setOverrideReason("");
      setOverrideOpen(true);
      return;
    }
    // No penalty yet on an overdue task — either it hasn't been swept yet,
    // or an owner already cancelled it. Only the owner can manually put it
    // back.
    if (!canManualRedock) return;
    setConfirmDockOpen(true);
  }

  const by = penalty
    ? penalty.byUserId === SYSTEM_USER_ID
      ? tx.raw("k452")
      : getUser(penalty.byUserId)?.name
    : null;

  const interactive = penalty ? canOverride : canManualRedock;

  // On the card, an un-docked overdue task shows only a tiny hover-revealed icon
  // (no wide "ยังไม่หักคะแนน" pill) to keep dense boards clean.
  const trigger =
    variant === "card" && !penalty ? (
      <button
        onPointerDown={(e) => e.stopPropagation()}
        onClick={toggle}
        title={canManualRedock ? tx("k453", { p0: String(defaultPoints) }) : tx.raw("k454")}
        aria-label={tx("k453", { p0: String(defaultPoints) })}
        className={cn(
          "h-5 w-5 rounded-md flex items-center justify-center text-[var(--ink-soft)] opacity-0 group-hover:opacity-100 focus:opacity-100 transition-all",
          canManualRedock ? "hover:bg-red-50 hover:text-red-600" : "cursor-not-allowed",
          className
        )}
      >
        <AlarmClockOff className="h-3.5 w-3.5" />
      </button>
    ) : (
      <button
        onPointerDown={(e) => e.stopPropagation()}
        onClick={toggle}
        className={cn(
          "inline-flex items-center gap-1 h-5 rounded-md px-1.5 text-[10px] font-semibold whitespace-nowrap transition-all",
          penalty
            ? cn(
                "bg-red-600 text-white shadow-[0_1px_2px_rgba(220,38,38,0.4)]",
                interactive ? "hover:bg-red-700" : "cursor-not-allowed opacity-80"
              )
            : cn(
                "bg-white text-[var(--ink-soft)] ring-1 ring-inset ring-[var(--line)]",
                interactive ? "hover:ring-red-300 hover:text-red-600" : "cursor-not-allowed opacity-60"
              ),
          className
        )}
      >
        {penalty ? (
          <>
            <span className="h-1.5 w-1.5 rounded-full bg-white/80" />
            {variant === "card" ? `−${Math.abs(penalty.points)}` : tx("k455", { p0: String(Math.abs(penalty.points)) })}
          </>
        ) : (
          <>
            <span className="h-1.5 w-1.5 rounded-full bg-[var(--line)]" />{tx.raw("k456")}{defaultPoints}
          </>
        )}
      </button>
    );

  return (
    <>
      <Tooltip>
        <TooltipTrigger render={trigger} />
        <TooltipContent className="text-xs">
          {penalty ? (
            <>
              <p className="font-medium">{tx.raw("k457")}{Math.abs(penalty.points)}{tx.raw("k458")}</p>
              {penalty.reason && <p className="opacity-80">{tx.raw("k447")}{penalty.reason}</p>}
              <p className="opacity-80">{tx.raw("k448")}{by ?? "—"} · {formatShortDate(penalty.appliedAt)}</p>
              <p className="opacity-80 mt-0.5">
                {canOverride ? tx.raw("k459") : tx.raw("k460")}
              </p>
            </>
          ) : (
            <>
              <p className="font-medium">
                {isOverdue ? tx.raw("k461") : tx("k462", { p0: String(task.revisions.length) })}
              </p>
              <p className="opacity-80">
                {canManualRedock ? tx("k463", { p0: String(defaultPoints) }) : tx.raw("k464")}
              </p>
            </>
          )}
        </TooltipContent>
      </Tooltip>

      <Dialog open={overrideOpen} onOpenChange={setOverrideOpen}>
        <DialogContent className="sm:max-w-lg" onClick={(e) => e.stopPropagation()}>
          <DialogHeader>
            <DialogTitle>{tx.raw("k465")}</DialogTitle>
            <DialogDescription>{tx.raw("k466")}</DialogDescription>
          </DialogHeader>
          <Textarea
            autoFocus
            rows={3}
            value={overrideReason}
            onChange={(e) => setOverrideReason(e.target.value)}
            placeholder={tx.raw("k467")}
          />
          <DialogFooter>
            <Button variant="ghost" onClick={() => setOverrideOpen(false)}>{tx.raw("k209")}</Button>
            <Button
              className="bg-[var(--chart-red)] hover:bg-red-700 text-white"
              onClick={submitOverride}
              disabled={!overrideReason.trim()}
            >{tx.raw("k468")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={confirmDockOpen} onOpenChange={setConfirmDockOpen}>
        <DialogContent className="sm:max-w-lg" onClick={(e) => e.stopPropagation()}>
          <DialogHeader>
            <DialogTitle>{tx.raw("k456")}{defaultPoints}?</DialogTitle>
            <DialogDescription>{tx.raw("k469")}{defaultPoints}{tx.raw("k470")}{task.title}{tx.raw("k471")}{" "}
              {task.assigneeIds.length > 1 ? tx.raw("k472") : tx.raw("k9")}{tx.raw("k473")}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setConfirmDockOpen(false)}>{tx.raw("k209")}</Button>
            <Button
              className="bg-[var(--chart-red)] hover:bg-red-700 text-white"
              onClick={confirmManualRedock}
            >{tx.raw("k474")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

/**
 * งานกลุ่ม: ปุ่มคืนคะแนนของคนหนึ่ง (แถว "สถานะการหักคะแนน (รายคน)") — เจ้าของระบบเท่านั้น ต้องใส่เหตุผล
 * เหมือน PenaltyChip ของงานเดี่ยว แต่ยกเว้นเฉพาะ `penalties[userId]` คนอื่นในงานยังถูกหักตามเดิม
 */
export function MemberPenaltyWaiveButton({ task, userId, name }: { task: Task; userId: string; name: string }) {
  const tx = useBoardTx();
  const overrideMemberPenalty = useTaskStore((s) => s.overrideMemberPenalty);
  const viewingAsUserId = useIdentityStore((s) => s.viewingAsUserId);
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const penalty = task.penalties?.[userId];
  if (!penalty || penalty.waived || !canOverrideAutoPenalty(viewingAsUserId)) return null;

  function submit() {
    const text = reason.trim();
    if (!text) return;
    overrideMemberPenalty(task.id, userId, viewingAsUserId, text);
    toast.success(tx("k475", { p0: String(name), p1: String(Math.abs(penalty!.points)) }));
    setOpen(false);
    setReason("");
  }

  return (
    <>
      <Button
        variant="ghost"
        className="h-6 px-2 text-[11px]"
        onClick={() => {
          setReason("");
          setOpen(true);
        }}
      >{tx.raw("k476")}</Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-lg" onClick={(e) => e.stopPropagation()}>
          <DialogHeader>
            <DialogTitle>{tx.raw("k477")}{name}</DialogTitle>
            <DialogDescription>{tx.raw("k478")}{Math.abs(penalty.points)}{tx.raw("k479")}{name}{tx.raw("k480")}</DialogDescription>
          </DialogHeader>
          <Textarea
            autoFocus
            rows={3}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder={tx.raw("k467")}
          />
          <DialogFooter>
            <Button variant="ghost" onClick={() => setOpen(false)}>{tx.raw("k209")}</Button>
            <Button
              className="bg-[var(--chart-red)] hover:bg-red-700 text-white"
              onClick={submit}
              disabled={!reason.trim()}
            >{tx.raw("k481")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
