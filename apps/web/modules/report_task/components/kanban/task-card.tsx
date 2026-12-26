"use client";

import { memo, useMemo, useState, type CSSProperties, type KeyboardEvent } from "react";
import { isAwaitingReview } from "@/modules/report_task/lib/personal-task";
import { Avatar, AvatarFallback, AvatarImage } from "@/modules/report_task/components/ui/avatar";
import { Progress } from "@/modules/report_task/components/ui/progress";
import { Popover, PopoverContent, PopoverTrigger } from "@/modules/report_task/components/ui/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/modules/report_task/components/ui/tooltip";
import { DueDateBadge } from "@/modules/report_task/components/shared/due-date-badge";
import { PenaltyChip } from "@/modules/report_task/components/shared/penalty-chip";
import { getUser, getDepartment, isOwner } from "@/modules/report_task/lib/directory";
import { priorityMeta, statusMeta } from "@/modules/report_task/lib/task-meta";
import { chartColors } from "@/modules/report_task/lib/chart-colors";
import { isSuspiciousRevision, reactionCounts } from "@/modules/report_task/lib/task-flags";
import { completedAssigneeIdsOf, isSharedItem, isTaskFullyDone, remainingChecklistCount } from "@/modules/report_task/lib/task-completion";
import { toast } from "sonner";
import { submittedOnServer } from "@/modules/report_task/lib/confirm-submitted";
import { daysUntil } from "@/modules/report_task/lib/format";
import { cn } from "@/modules/report_task/lib/utils";
import type { Task } from "@/modules/report_task/types";
import { useTaskStore } from "@/modules/report_task/store/task-store";
import { useStickerStore } from "@/modules/report_task/store/sticker-store";
import { useIdentityStore } from "@/modules/report_task/store/identity-store";
import { useNotificationStore } from "@/modules/report_task/store/notification-store";
import { unreadTaskAssignmentCounts, unreadTaskAttachmentCounts, unreadTaskCommentCounts } from "@/modules/report_task/lib/task-comment-activity";
import { canReviewTaskRecord } from "@/modules/report_task/lib/permissions";
import { dueRequestWaitsFor, pendingDueRequestsOf } from "@/modules/report_task/lib/pending-due-request";
import { useTaskReviewSettingsStore } from "@/modules/report_task/store/task-review-settings-store";
import { MessageSquare, Paperclip, SmilePlus, SearchCheck, Check, Circle, Star, Clock, Eye, Lock, Repeat } from "lucide-react";
import { describeRule, freqLabel, totalOccurrences } from "@/modules/report_task/lib/task-recurrence";
import { ParentTaskLink, SubtaskCountChip } from "@/modules/report_task/components/kanban/subtasks-section";
import { useProjectStore } from "@/modules/report_task/store/project-store";

/** ป้ายบอกว่างานนี้อยู่โปรเจกต์ไหน ช่วงไหน — กดแล้วไปที่ Timeline ของโปรเจกต์ (ไม่เปิดการ์ด) */
function ProjectChip({ projectId, sectionId }: { projectId: string; sectionId: string }) {
  const tx = useTaskUiTx();
  const name = useProjectStore((s) => {
    const p = s.projects.find((x) => x.id === projectId);
    if (!p) return null;
    const sec = p.sections.find((x) => x.id === sectionId)?.name;
    return sec ? `${p.name} · ${sec}` : p.name;
  });
  if (!name) return null;
  return (
    <a
      href={`/report-task/projects/${projectId}`}
      onClick={(e) => e.stopPropagation()}
      className="inline-flex h-5 max-w-[180px] items-center gap-0.5 truncate rounded-md bg-[var(--accent)] px-1.5 text-[10px] font-semibold text-[var(--brand-green-dark)] hover:underline"
      title={tx("k240", { p0: String(name) })}
    >
      ◧ <span className="truncate">{name}</span>
    </a>
  );
}
import { isPersonalTask } from "@/modules/report_task/lib/personal-task";
import { SoloProjectBadge } from "@/modules/report_task/components/shared/solo-project-badge";
import { useCeoTitle } from "@/lib/ceo-title-client";
import { showStickerToast } from "@/modules/report_task/lib/sticker-toast";
import { StickerConfirmDialog } from "@/modules/report_task/components/shared/sticker-confirm-dialog";
import type { Sticker } from "@/modules/report_task/types";
import { useTaskUiTx } from "@/lib/area-tx/task-ui";

interface CardBodyProps {
  hideProjectChip?: boolean;
  task: Task;
  onOpen?: (id: string) => void;
  /** True inside the derived "เลยกำหนด" column — tags the card with its real
   * underlying status (รอดำเนินการ/กำลังทำ) so it's still clear which late
   * tasks have someone actively on them and which are untouched, since the
   * column itself no longer distinguishes the two. */
  showOriginalStatus?: boolean;
  /** True when the board is grouped by "ความสำคัญ" — the column header
   * already carries priority then, so the top-left badge switches to status
   * instead of repeating it (mirrors groupBy==="status", where this same
   * badge shows priority since status is the one already on the header). */
  groupedByPriority?: boolean;
  /** Whether a done task should fade to look "settled" next to open ones —
   * only meaningful in a column that actually mixes statuses. Defaults to
   * true (the old always-fade behavior) since most callers pass it. */
  dimWhenDone?: boolean;
}

function TaskCardBody({ task, onOpen, showOriginalStatus, groupedByPriority, dimWhenDone = true, hideProjectChip }: CardBodyProps) {
  const tx = useTaskUiTx();
  const addReaction = useTaskStore((s) => s.addReaction);
  const moveTask = useTaskStore((s) => s.moveTask);
  const toggleAssigneeChecklist = useTaskStore((s) => s.toggleAssigneeChecklist);
  const stickers = useStickerStore((s) => s.stickers);
  const viewingAsUserId = useIdentityStore((s) => s.viewingAsUserId);
  const ceo = useCeoTitle();
  const notifications = useNotificationStore((s) => s.notifications);
  const unreadComments = useMemo(
    () => unreadTaskCommentCounts(notifications, viewingAsUserId).get(task.id) ?? 0,
    [notifications, viewingAsUserId, task.id]
  );
  const unreadAttachments = useMemo(
    () => unreadTaskAttachmentCounts(notifications, viewingAsUserId).get(task.id) ?? 0,
    [notifications, viewingAsUserId, task.id]
  );
  // "ติ๊กติดตามไว้ก็ต้องเห็นด้วยว่าติดตามอะไรแบบนี้" — เดิมสถานะติดตามเห็น
  // ได้แค่ตอนเปิดหน้ารายละเอียดงาน มองจากการ์ดบนบอร์ดเลยไม่รู้เลยว่าตัวเอง
  // ติดตามงานไหนอยู่บ้าง เห็นเฉพาะของตัวเอง (viewingAsUserId) ไม่ใช่บอกว่ามี
  // ใครติดตามอยู่บ้างทั้งหมด — ตรงกับที่ปุ่มติดตามในหน้ารายละเอียดก็ผูกกับ
  // ตัวเองเป็นหลักเหมือนกัน
  const isWatching = (task.watcherIds ?? []).includes(viewingAsUserId);
  const isDone = task.status === "done";
  // Strikethrough specifically means "confirmed finished" — a done-but-
  // unreviewed card ("รอตรวจสอบ") still needs someone to actually check it,
  // so crossing the title out already read as more final than it really is.
  const isReviewedDone = isDone && !isAwaitingReview(task);
  // Same "รอตรวจสอบ" state the pill above renders for — reused to recolor
  // this card's own checklist-progress bar (below) to the same greenPale so
  // it doesn't clash with the pill sitting right above it.
  const isPendingReview = isAwaitingReview(task);
  // การ์ดที่มีเรื่องรอเรา (นับแบบเดียวกับเลขแดงที่เมนู — task-review-nav-badge.tsx) = พื้นแดงอ่อน + ป้ายบอกเรื่อง
  // แทนกล่อง "แจ้งเตือนที่รอคุณ" ด้านบนบอร์ด (ผู้ใช้ขอ 18/10/2569 "พื้นการ์ดพวกนี้ให้เป็นสีแดง")
  const reviewSettings = useTaskReviewSettingsStore((s) => s.settings);
  const unreadAssigned = useMemo(
    () => unreadTaskAssignmentCounts(notifications, viewingAsUserId).get(task.id) ?? 0,
    [notifications, viewingAsUserId, task.id]
  );
  const reviewWaiting = isPendingReview && canReviewTaskRecord(task, viewingAsUserId, reviewSettings);
  // แถบแดงขอบบนการ์ด บอกตรง ๆ ว่าแดงเพราะ "ยังไม่ได้อ่าน" (ผู้ใช้ขอ 18/10/2569) ไม่ใช่งานมีปัญหา
  // เปิดดูงานแล้ว (markTaskActivityRead) แถบ + พื้นแดงหายเอง · รอตรวจหายเมื่อกด ผ่าน/ไม่ผ่าน
  // คอมเมนต์ใหม่ไม่ทำให้ทั้งการ์ดแดงแล้ว — ขึ้นแค่ป้ายแดง "N ใหม่" ตรงตัวนับคอมเมนต์ (ผู้ใช้ขอ 20/10/2569 "ขึ้นสีแดงอะไรแบบนั้นพอ")
  const unreadParts = [
    unreadAttachments > 0 ? tx("k241", { p0: String(unreadAttachments) }) : null,
    unreadAssigned > 0 ? tx.raw("k242") : null,
  ].filter(Boolean);
  // ขอเลื่อนกำหนดส่งที่รออนุมัติ — คนที่ต้องกดอนุมัติเห็นแถบแดง "รอคุณอนุมัติ" · คนอื่นเห็นป้ายแดงข้างคอมเมนต์ (ผู้ใช้ขอ 29/10/2569)
  const pendingDue = pendingDueRequestsOf(task);
  const dueWaitingMe = dueRequestWaitsFor(task, viewingAsUserId);
  const dueTo = (d: string) => `${Number(d.slice(8, 10))}/${Number(d.slice(5, 7))}`;
  const dueLabel = pendingDue.length > 1 ? tx("k243", { p0: String(pendingDue.length) }) : pendingDue[0] ? tx("k244", { p0: String(dueTo(pendingDue[0].newDate)) }) : "";
  const pendingBand =
    unreadParts.length > 0
      ? tx("k245", { p0: String(unreadParts.join(" · ")) })
      : dueWaitingMe
        ? tx("k246", { p0: String(dueLabel) })
        : reviewWaiting
          ? tx.raw("k247")
          : null;
  const pendingHint =
    unreadParts.length > 0
      ? tx.raw("k248")
      : dueWaitingMe
        ? tx.raw("k249")
        : tx.raw("k250");
  const pendingForMe = reviewWaiting || dueWaitingMe || unreadAssigned > 0 || unreadAttachments > 0;
  // A group task tracks each assignee's own completion, derived from their
  // own checklist items — the card's status only follows once everyone's
  // marked done (see task-completion.ts). The quick-toggle circle below
  // then means "is MY part done" for whoever's viewing, not "is the whole
  // task done".
  const isShared = task.taskMode === "group";
  const completedCount = completedAssigneeIdsOf(task).length;
  const iAmAssignee = task.assigneeIds.includes(viewingAsUserId);
  // งานกลุ่มที่ไม่มีเช็คลิสต์เลยไม่มี "ส่วนของฉัน" ให้ติ๊ก — ปุ่มวงกลมปิด/เปิดทั้งงานเหมือนงานเดี่ยว
  // ช่วยกันทำ — ไม่มีส่วนของใคร ปุ่มวงกลมปิดทั้งงานเหมือนงานเดี่ยว (ต้องติ๊กครบทุกข้อก่อน)
  const trackPerPerson = isShared && task.checklist.length > 0 && task.completionRule !== "shared";
  const myPartDone = trackPerPerson ? (task.completedAssigneeIds ?? []).includes(viewingAsUserId) : isDone;
  // Only the owner (CEO) can hand out any sticker — the picker itself is
  // gated to isOwner below, so anyone who reaches this list is already the
  // owner and sees every sticker, no per-sticker split anymore.
  const pickableStickers = stickers;

  const assignees = task.assigneeIds.map(getUser).filter(Boolean);
  // In the "เลยกำหนด" column, a group task only has SOME people still
  // late — call them out by name/department instead of making the viewer
  // guess which of several assignees is actually the problem.
  const pendingOverdueAssignees =
    showOriginalStatus && isShared
      ? task.assigneeIds
          .filter((id) => !completedAssigneeIdsOf(task).includes(id))
          .filter((id) => daysUntil(task.assigneeDueDates?.[id] ?? task.dueDate) < 0)
          .map(getUser)
          .filter(Boolean)
      : [];
  const suspicious = isSuspiciousRevision(task);

  const reactionTotals = reactionCounts(task);
  const [pendingSticker, setPendingSticker] = useState<Sticker | null>(null);

  function handleReact(sticker: Sticker) {
    if (!isOwner(viewingAsUserId)) return;
    setPendingSticker(sticker);
  }

  function confirmSticker(targetUserIds?: string[]) {
    if (!pendingSticker) return;
    // รายคน (เลือกได้หลายคน) = ติดให้ทีละคน · ไม่ระบุ = ทั้งกลุ่ม/งานเดี่ยว ติดครั้งเดียว
    if (targetUserIds && targetUserIds.length > 0) {
      for (const id of targetUserIds) addReaction(task.id, pendingSticker.id, viewingAsUserId, undefined, id);
    } else {
      addReaction(task.id, pendingSticker.id, viewingAsUserId);
    }
    showStickerToast(pendingSticker, task.title);
    setPendingSticker(null);
  }

  // A group task's checklist is scoped to the viewer's own items when
  // they're an assignee (their own progress is what matters to them);
  // anyone else (a non-assignee lead, the CEO) sees the aggregate across
  // everyone, same as before.
  // ข้อช่วยกันทำ (ไม่มีเจ้าของ) เป็นของทุกคน — นับรวมในส่วนของคนดูด้วย
  const visibleChecklist = isShared && iAmAssignee ? task.checklist.filter((c) => c.ownerId === viewingAsUserId || isSharedItem(c)) : task.checklist;
  const doneChecklist = visibleChecklist.filter((c) => c.done).length;

  // ทุกการ์ด (มี/ไม่มี checklist) อยู่แถวเดียวกับคอมเมนต์เหนือเส้นคั่น — ผู้ใช้ขอ 21/10/2569 "เอาแค่สีพอ อยู่แถวเดียวกับคอมเมนต์"
  const pillInFooterRow = !isDone;
  const hasStickers = Object.keys(reactionTotals).length > 0;
  const pillMeta = groupedByPriority ? statusMeta[task.status] : priorityMeta[task.priority];
  const pillKind = groupedByPriority ? tx.raw("k38") : tx.raw("k41");
  // ตัวหนังสือสีอย่างเดียว ไม่มีจุด ไม่มีพื้น (ผู้ใช้ 8/11/2569 "เอาจุดออกและให้เหลือแค่ตัวหนังสือ" — เดิม 21/10 เป็นจุดสีอย่างเดียว)
  const priorityPill = (
    <span
      title={`${pillKind}: ${tx.label(pillMeta.label)}`}
      className="shrink-0 whitespace-nowrap text-[10px] font-semibold leading-none"
      style={{ color: `color-mix(in srgb, ${pillMeta.accentColor} var(--pill-ink-mix, 62%), var(--mix-ink, black))` }}
    >
      {tx.label(pillMeta.label)}
    </span>
  );

  // งานเสร็จแล้วไม่มีแถวจุดสี แต่มีแถวป้ายสถานะอยู่แล้ว — สติกเกอร์ไปอยู่ข้างป้ายนั้น ไม่เปิดแถวใหม่
  const statusRowShown = isDone && !(reviewWaiting && unreadParts.length === 0);
  // แบบ ก (ผู้ใช้ 5/11/2569): ไม่มีพื้นหลัง ชิดขวา ไม่ดูเป็นป้ายเรียงติดกัน · ล็อกความสูงไม่ให้การ์ดยาวขึ้น (อีโมจิมีบรรทัดสูงกว่าตัวอักษร)
  // แสดง 3 แบบแรก ที่เหลือรวมเป็น +N ให้อยู่บรรทัดเดียวเสมอ การ์ดจะไม่ยาวขึ้นและข้อความในแถบแดงไม่โดนตัด (ผู้ใช้ 5/11/2569)
  const stickerEntries = Object.entries(reactionTotals).flatMap(([stickerId, count]) => {
    const sticker = stickers.find((s) => s.id === stickerId);
    return sticker ? [{ sticker, count }] : [];
  });
  const hiddenStickers = stickerEntries.slice(MAX_CARD_STICKERS);
  const stickerChips = stickerEntries.length > 0 ? (
    <span className="flex shrink-0 flex-nowrap items-center justify-end gap-1.5" data-testid="card-stickers">
      {stickerEntries.slice(0, MAX_CARD_STICKERS).map(({ sticker, count }) => (
        <span
          key={sticker.id}
          title={`${sticker.label} (${sticker.points > 0 ? `+${sticker.points}` : sticker.points})`}
          className="-my-0.5 flex h-3.5 items-center gap-0.5 text-[12px] leading-none"
        >
          <span className="leading-none">{sticker.emoji}</span>
          {count > 1 && <span className="text-[10px] font-semibold text-[var(--ink-soft)]">{count}</span>}
        </span>
      ))}
      {hiddenStickers.length > 0 && (
        <span
          title={hiddenStickers.map(({ sticker, count }) => `${sticker.emoji} ${sticker.label}${count > 1 ? ` ×${count}` : ""}`).join(" · ")}
          className="text-[10px] font-semibold leading-none text-[var(--ink-soft)]"
          data-testid="card-stickers-more"
        >
          +{hiddenStickers.length}
        </span>
      )}
    </span>
  ) : null;

  return (
    <>
    <div
      id={`task-card-${task.id}`}
      role={onOpen ? "button" : undefined}
      tabIndex={onOpen ? 0 : undefined}
      onClick={() => onOpen?.(task.id)}
      onKeyDown={(e: KeyboardEvent<HTMLDivElement>) => {
        if (e.key === "Enter") {
          e.preventDefault();
          onOpen?.(task.id);
        }
      }}
      className={cn(
        "group relative rounded-xl border p-3 sm:rounded-2xl sm:px-4 sm:py-3 shadow-[0_4px_14px_rgba(16,24,40,0.13),0_1px_3px_rgba(16,24,40,0.10)] transition-all duration-200",
        onOpen && "cursor-pointer hover:shadow-[0_12px_28px_-10px_rgba(16,24,40,0.22)] hover:-translate-y-0.5 hover:border-[color-mix(in_srgb,var(--brand-green)_35%,var(--line))]",
        // A done card should read as "settled" at a glance even sitting next
        // to open ones in a column that isn't grouped by status (priority,
        // assignee) — the checkbox + strikethrough alone turned out too
        // subtle to notice (see below), so the whole card recedes too.
        pendingForMe ? "border-[#f3a4a4] bg-[#fdecec]" : "border-[var(--line)] bg-white",
        // งานเสร็จที่ยังรอเราตรวจ ไม่จางลง — ต้องเห็นชัดว่ามีอะไรให้ทำ
        isDone && dimWhenDone && !pendingForMe && "opacity-70"
      )}
    >
      {pendingBand && (
        <div
          className="-mx-3 -mt-3 mb-2 flex items-center gap-1.5 rounded-t-xl bg-[#fde3e3] px-3 py-1 text-[11px] font-bold leading-4 text-[#b91c1c] sm:-mx-4 sm:-mt-3 sm:mb-2.5 sm:rounded-t-2xl sm:px-4"
          title={pendingHint}
        >
          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#dc2626]" aria-hidden />
          <span className="min-w-0 truncate">{pendingBand}</span>
          {/* งานเสร็จที่รอคนนี้ตรวจไม่มีแถวป้ายสถานะ — สติกเกอร์อยู่ขวาของแถบนี้แทน ไม่เปิดแถวใหม่ */}
          {isDone && !statusRowShown && hasStickers && <span className="ml-auto shrink-0 font-normal">{stickerChips}</span>}
        </div>
      )}
      {/* แถวบนเหลือเฉพาะป้ายสถานะของงานที่เสร็จแล้ว (เสร็จสิ้น / เสร็จ·รอตรวจสอบ) — ความสำคัญย้ายไปเป็นจุดสีหน้าชื่องาน
          คอมเมนต์ + แก้กำหนดส่งย้ายไปขวาล่างเหนือรูปคน ให้ชื่องานยาวเต็มการ์ด (ผู้ใช้ขอ 20/10/2569) */}
      {/* การ์ดที่ขึ้นแถบแดง "รอคุณตรวจ · กด ผ่าน / ไม่ผ่าน" แล้ว ไม่ต้องมีป้าย "เสร็จ | รอตรวจสอบ" ซ้ำ (ผู้ใช้ขอ 20/10/2569
          "ให้มีแค่รอตรวจสอบข้างบน ... ไม่รกในการ์ด") · คนอื่นที่ไม่ใช่คนตรวจไม่มีแถบแดง ป้ายนี้ยังอยู่ให้รู้ว่ารอตรวจ */}
      {/* แถบแดงขึ้นข้อความ "ยังไม่ได้อ่าน" ก่อน "รอคุณตรวจ" — มีของยังไม่อ่านด้วย ป้ายยังต้องอยู่ ไม่งั้นไม่รู้ว่ารอตรวจ */}
      {statusRowShown && (
      <div className="flex flex-wrap items-center gap-2 mb-1.5 sm:mb-2.5">
        {/* Dot + label badge, colored to match whichever attribute it's
            showing — priority's own accent (red/amber/green/gray) normally,
            or status's accent when the board is grouped by priority (see
            groupedByPriority above), so the column header is never just
            repeating the exact same value back at itself. Once a task is
            done, both stop mattering — swap in one status badge instead
            (never two stacked — a done-but-unreviewed card used to show
            "เสร็จแล้ว" + a separate "รอเช็ค" chip side by side, which just
            reread as "is this done or not?"): light green "รอตรวจสอบ" while
            it waits on sign-off (see rejectReview/markReviewed in
            task-store.ts — same review the "รอตรวจสอบ" board column tracks),
            switching to the darker "เสร็จสิ้น" only once someone's actually
            checked it. */}
        {isReviewedDone ? (
            <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2.5 py-0.5 rounded-full bg-[color-mix(in_srgb,var(--brand-green)_14%,var(--mix-paper,white))] text-[var(--brand-green-dark)]">
              <Check className="h-2.5 w-2.5" strokeWidth={3} />{tx.raw("k251")}</span>
          ) : (
            <Tooltip>
              <TooltipTrigger
                render={
                  // Two halves in one pill instead of a single "รอตรวจสอบ"
                  // label — "เสร็จ" (the part that's actually true already)
                  // and "รอตรวจสอบ" (what's still pending) read as one
                  // continuous progress pill rather than a flat status word.
                  // Both halves keep full-strength text (no opacity fade) —
                  // dimming "เสร็จ" used to read as "faded/broken" next to
                  // every other solid-colored badge on the board (priority
                  // dots, due-date chips); the light-vs-solid *background*
                  // pair already tells "done" from "still pending" without
                  // needing a see-through label too. Sized to content (not a
                  // forced 50/50 split) with nowrap on both halves — an even
                  // split at this card width squeezed "รอตรวจสอบ" onto two
                  // lines, which read as broken/blurry rather than a clean pill.
                  <span className="inline-flex items-stretch text-[10px] font-semibold rounded-full overflow-hidden ring-1 ring-inset ring-[color-mix(in_srgb,var(--chart-green)_30%,var(--mix-paper,white))] whitespace-nowrap">
                    <span className="flex items-center gap-1 px-2.5 py-1 bg-[color-mix(in_srgb,var(--chart-green)_10%,var(--mix-paper,white))] text-[var(--chart-green)]">
                      <Check className="h-2.5 w-2.5 shrink-0" strokeWidth={3} />{tx.raw("k252")}</span>
                    {/* Same greenPale as the "รอตรวจสอบ" column's own dot/bar
                        (chartColors.greenPale) — was the column's own full
                        chart-green before, which didn't match its column at
                        all. Text is a darkened mix of that same pale green
                        (not white) — white-on-pale-green fails contrast, the
                        darker text is what keeps it legible. */}
                    <span
                      className="flex items-center gap-1 px-2.5 py-1"
                      style={{ backgroundColor: chartColors.greenPale, color: `color-mix(in srgb, ${chartColors.greenPale} 45%, var(--mix-ink, black))` }}
                    >
                      <Clock className="h-2.5 w-2.5 shrink-0" />{tx.raw("k43")}</span>
                  </span>
                }
              />
              <TooltipContent>{tx.raw("k253")}</TooltipContent>
            </Tooltip>
          )}
        {hasStickers && <span className="ml-auto">{stickerChips}</span>}
      </div>
      )}

      {/* Priority dot + completion circle + title */}
      <div className="flex items-start gap-2">
        {onOpen && (
          <Tooltip>
            <TooltipTrigger
              render={
                <button
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (trackPerPerson) {
                      if (iAmAssignee) toggleAssigneeChecklist(task.id, viewingAsUserId);
                    } else if (isDone) {
                      moveTask(task.id, "todo");
                    } else if (!isTaskFullyDone(task.assigneeIds, task.checklist, task.completionRule, task.completedAssigneeIds)) {
                      toast.error(tx("k39", { p0: String(remainingChecklistCount(task.checklist)) }));
                    } else {
                      moveTask(task.id, "done");
                    }
                    // เพิ่งส่ง (ไม่ใช่เอาคืน) — บอกเมื่อเซิร์ฟเวอร์บันทึกแล้วเท่านั้น
                    const now = useTaskStore.getState().tasks.find((t) => t.id === task.id);
                    if (!myPartDone && now && (now.status === "done" || (now.completedAssigneeIds ?? []).includes(viewingAsUserId))) {
                      void submittedOnServer(task.id, viewingAsUserId).then((ok) => {
                        if (ok) toast.success(tx.raw("submitDone"), { id: `submit-${task.id}`, duration: 2500 });
                      });
                    }
                  }}
                  disabled={isShared && !iAmAssignee}
                  aria-label={myPartDone ? tx.raw("k254") : tx.raw("k255")}
                  className={cn(
                    "mt-0.5 h-4.5 w-4.5 rounded-full flex items-center justify-center shrink-0 transition-all",
                    // วงกลมหน้าตาเดิม แต่พื้นที่กดกว้างขึ้น (จอสัมผัส ~38px)
                    "relative after:absolute after:-inset-1 after:content-[''] pointer-coarse:after:-inset-2.5",
                    myPartDone
                      ? !isPendingReview && "bg-[var(--chart-green)] text-white"
                      : "text-[var(--line)] hover:text-[var(--chart-green)] hover:scale-110",
                    isShared && !iAmAssignee && "opacity-50 hover:scale-100 cursor-default"
                  )}
                  style={
                    myPartDone && isPendingReview
                      ? { backgroundColor: chartColors.greenPale, color: `color-mix(in srgb, ${chartColors.greenPale} 45%, var(--mix-ink, black))` }
                      : undefined
                  }
                >
                  {myPartDone ? <Check className="h-3 w-3" /> : <Circle className="h-4 w-4" />}
                </button>
              }
            />
            <TooltipContent>
              {isShared
                ? iAmAssignee
                  ? myPartDone
                    ? tx.raw("k256")
                    : tx("k257", { p0: String(completedCount), p1: String(task.assigneeIds.length) })
                  : tx("k258", { p0: String(completedCount), p1: String(task.assigneeIds.length) })
                : myPartDone
                  ? tx.raw("k254")
                  : tx.raw("k259")}
            </TooltipContent>
          </Tooltip>
        )}
        <div className="min-w-0 flex-1">
          <p className={cn("text-[14px] font-semibold leading-snug line-clamp-2 text-[var(--ink)]", isDone && "font-medium", isReviewedDone && "line-through")}>
            {task.title}
          </p>
          {isShared && (
            <p className="text-[11px] text-[var(--ink)] mt-0.5">
              {completedCount}/{task.assigneeIds.length}{tx.raw("k260")}<span className="text-[var(--ink-soft)]"> · {task.completionRule === "any" ? tx.raw("k261") : task.completionRule === "shared" ? tx.raw("k262") : tx.raw("k263")}</span>
            </p>
          )}
        </div>
      </div>

      {/* ความสำคัญ (หรือสถานะ ถ้าบอร์ดจัดกลุ่มตามความสำคัญ) = จุดสีซ้ายสุดของแถวคอมเมนต์เหนือเส้นคั่น (ด้านล่าง)
          แทนจุดหน้าชื่องาน (ผู้ใช้ขอ 21/10/2569) · งานเสร็จแล้วไม่มี (ป้ายเสร็จสิ้น/รอตรวจสอบด้านบนบอกแทน) */}

      {/* Checklist progress at a glance — the fraction alone (in the meta row
          below) is easy to skim past; a bar reads instantly even at a glance
          across a busy column. */}
      {visibleChecklist.length > 0 && (
        <div className="mt-1.5 flex items-center gap-2 sm:mt-2">
          {/* --primary is scoped via inline style, not a global theme edit —
              only this bar (only on a "รอตรวจสอบ" card) picks up greenPale,
              every other Progress bar in the app keeps the normal brand
              color. Overriding via a CSS custom property (rather than a
              className) is what lets it reach the indicator, which is nested
              inside the shared Progress component and only ever reads
              var(--primary). */}
          <Progress
            value={(doneChecklist / visibleChecklist.length) * 100}
            className="flex-1"
            style={isPendingReview ? ({ "--primary": chartColors.greenPale } as CSSProperties) : undefined}
          />
          <span className="text-[11px] font-medium tabular-nums text-[var(--ink)] shrink-0">
            {doneChecklist}/{visibleChecklist.length}
          </span>
        </div>
      )}

      {/* Checklist preview — Planner's "show on card" */}
      {task.showChecklistOnCard && visibleChecklist.length > 0 && (
        <div className="mt-2 space-y-0.5">
          {visibleChecklist.slice(0, 4).map((c) => (
            <div key={c.id} className="flex items-center gap-1.5">
              <span
                className={cn(
                  "h-3 w-3 rounded-sm border flex items-center justify-center shrink-0",
                  c.done ? "bg-[var(--chart-green)] border-[var(--chart-green)]" : "border-[var(--line)]"
                )}
              >
                {c.done && <Check className="h-2 w-2 text-white" />}
              </span>
              {/* Still-open items read at full ink strength — the same
                  var(--ink-soft) used to sit under the title's near-black text
                  and next to the solid-colored badges above, so it read as
                  faded rather than "just secondary detail". A finished item
                  still fades + strikes through — that one's meant to recede. */}
              <span className={cn("text-[10px] font-medium truncate", c.done ? "line-through text-[var(--ink-soft)] font-normal" : "text-[var(--ink)]")}>
                {c.text}
              </span>
            </div>
          ))}
          {visibleChecklist.length > 4 && (
            <p className="text-[10px] font-medium text-[var(--ink)] pl-4.5">+{visibleChecklist.length - 4}{tx.raw("k264")}</p>
          )}
        </div>
      )}

      {pendingOverdueAssignees.length > 0 && (
        <div className="mt-2 space-y-1">
          <p className="text-[10px] font-medium text-[var(--chart-red)]">{tx.raw("k265")}{pendingOverdueAssignees.length}):</p>
          {pendingOverdueAssignees.map((u) => (
            <div key={u!.id} className="flex items-center gap-1.5">
              <Avatar className="h-4 w-4 shrink-0">
                <AvatarImage src={u!.avatarUrl ?? undefined} alt={u!.name} />
                <AvatarFallback className="text-[7px] bg-red-50 text-[var(--chart-red)]">{u!.avatar}</AvatarFallback>
              </Avatar>
              <span className="text-[10px] truncate">{u!.name}</span>
              <span className="text-[9px] text-[var(--ink-soft)] truncate">{getDepartment(u!.departmentId)?.name}</span>
            </div>
          ))}
        </div>
      )}

      {/* ขวาล่างเหนือรูปคน: แก้กำหนดส่ง + คอมเมนต์ ตัวเล็กสีเทา · คอมเมนต์ใหม่ = ป้ายแดง "N ใหม่" (ผู้ใช้ขอ 20/10/2569) */}
      {/* ป้ายความสำคัญ (งานไม่มี checklist) ซ้ายสุดแถวนี้ ชิดเส้นคั่น — ผู้ใช้ขอ 21/10/2569 ให้ลงมาอยู่ตรงนี้ ไม่กินแถวแยก */}
      {(pillInFooterRow || (hasStickers && !isDone) || suspicious || task.comments.length > 0 || (pendingDue.length > 0 && !dueWaitingMe)) && (
        <div className="-mb-1 mt-1.5 flex items-center justify-end gap-2 sm:-mb-1.5">
          {pillInFooterRow && <div className="mr-auto flex">{priorityPill}</div>}
          {/* ไม่กินแถวเพิ่ม การ์ดจะได้ไม่ยาวขึ้น (ผู้ใช้ "ประหยัดพื้นที่") · การ์ดที่มีแถวป้ายสถานะ สติกเกอร์อยู่แถวนั้นแทน */}
          {!isDone && stickerChips}
          {suspicious && (
            <span
              className="flex items-center gap-0.5 text-[10px] font-medium text-[var(--chart-gray)]"
              title={tx("k266", { p0: String(task.revisions.length) })}
            >
              <SearchCheck className="h-2.5 w-2.5" />
              {task.revisions.length}
            </span>
          )}
          {/* คนที่ต้องอนุมัติเห็นแถบแดงด้านบนแล้ว ไม่ขึ้นซ้ำ */}
          {pendingDue.length > 0 && !dueWaitingMe && (
            <span
              className="flex h-4 items-center gap-1 rounded-full bg-(--danger) px-1.5 text-[10px] font-bold text-white"
              title={pendingDue.map((r) => tx("k267", { p0: String(getUser(r.requestedBy)?.name ?? tx.raw("k101")), p1: String(dueTo(r.newDate)), p2: String(r.reason) })).join("\n")}
            >
              <Clock className="h-2.5 w-2.5" /> {pendingDue.length > 1 ? tx("k268", { p0: String(pendingDue.length) }) : tx("k268", { p0: String(dueTo(pendingDue[0]!.newDate)) })}{tx.raw("k269")}</span>
          )}
          {task.comments.length > 0 && (
            <span
              className={cn(
                "flex items-center gap-0.5 text-[10px] font-medium text-[var(--chart-gray)]",
                unreadComments > 0 && "h-4 gap-1 rounded-full bg-(--danger) px-1.5 font-bold text-white"
              )}
              title={unreadComments > 0 ? tx("k270", { p0: String(unreadComments), p1: String(task.comments.length) }) : tx.raw("k271")}
            >
              <MessageSquare className="h-2.5 w-2.5" /> {unreadComments > 0 ? tx("k272", { p0: String(unreadComments) }) : task.comments.length}
            </span>
          )}
        </div>
      )}

      {/* Divider keeps the meta row visually separate from the body. Single
          row at every width: date/status/counts on the left (min-w-0 +
          flex-wrap, so on a narrow phone card the chips wrap onto a second
          line instead of shoving the avatars past the card's corner), sticker
          button + avatars pinned right (shrink-0). <640px used to stack these
          into two rows, an avatar-only row on every card ("การ์ดในมือถือ
          กินพื้นที่เยอะไป"). Mobile also gets tighter padding/gaps above. */}
      <div className="mt-2.5 pt-2 border-t border-[var(--line)]/60 flex flex-row items-center justify-between gap-2 sm:mt-2.5 sm:pt-2.5">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 text-[var(--ink)] min-w-0 max-sm:flex-1 sm:gap-2.5">
          {/* Only meaningful for a task still todo/in_progress — showOriginalStatus
              is also true for the derived "รอตรวจสอบ" column, where every task's
              real status is "done" and this tag would just mislabel it. Solid
              fill (not a pale tint) so it reads at a glance instead of blending
              into the meta row like the rest of the muted icon-row text. */}
          {showOriginalStatus && task.status !== "done" && (
            <span
              className={cn(
                "inline-flex items-center text-[10px] font-semibold px-1.5 py-0.5 rounded-md whitespace-nowrap text-white",
                task.status === "in_progress" ? "bg-[var(--chart-amber)]" : "bg-[var(--chart-gray)]"
              )}
            >
              {task.status === "in_progress" ? statusMeta.in_progress.label : statusMeta.todo.label}
            </span>
          )}
          <DueDateBadge task={task} compact />
          {task.project && !hideProjectChip && <ProjectChip projectId={task.project.projectId} sectionId={task.project.sectionId} />}
          {task.parentId ? <ParentTaskLink parentId={task.parentId} delegatedFrom={task.delegation?.fromUserId} /> : <SubtaskCountChip taskId={task.id} />}
          {task.recurrence && (
            <span
              className="inline-flex items-center gap-0.5 h-5 rounded-md px-1.5 text-[10px] font-semibold bg-violet-100 text-violet-700 whitespace-nowrap dark:bg-violet-950/60 dark:text-violet-300"
              title={tx("k273", { p0: String(describeRule(task.recurrence.rule, tx.en)) })}
            >
              <Repeat className="h-2.5 w-2.5" />
              {tx.label(freqLabel(task.recurrence.rule))}{tx.raw("k274")}{task.recurrence.occurrence}
              {(() => {
                const total = totalOccurrences(task.recurrence.rule);
                return total ? `/${total}` : "";
              })()}
            </span>
          )}
          {/* งานส่วนตัว (เปิดให้ตัวเอง) — เห็นเฉพาะเจ้าของ ไม่มีผลกับคะแนน (personal-task.ts) */}
          {isPersonalTask(task) && (
            <span
              className="inline-flex items-center gap-0.5 h-5 rounded-md px-1.5 text-[10px] font-semibold bg-[var(--accent)] text-[var(--brand-green-dark)] whitespace-nowrap"
              title={task.personalGroup ? tx("k275", { p0: String(ceo) }) : tx("k276", { p0: String(ceo) })}
            >
              <Lock className="h-2.5 w-2.5" />
              {task.personalGroup ? tx.raw("k277") : tx.raw("k278")}
            </span>
          )}
          {/* งานโปรเจกต์ที่เปิดให้ตัวเอง — ป้าย "ส่วนตัว" แบบเดียวกัน (ไม่มีผลกับคะแนน) */}
          <SoloProjectBadge task={task} />
          {isWatching && (
            <span
              className="flex items-center justify-center h-5 w-5 rounded-full bg-[var(--brand-green-dark)]/12 text-[var(--brand-green-dark)] shrink-0"
              title={tx.raw("k279")}
            >
              <Eye className="h-3 w-3" />
            </span>
          )}
          {onOpen && !isShared && <PenaltyChip task={task} variant="card" />}
          {/* ที่ยกเว้นแล้ว (คืนคะแนน) ไม่นับ — หมดแล้วป้ายแดงหายไป */}
          {onOpen && isShared && Object.values(task.penalties ?? {}).some((p) => !p.waived) && (
            <span className="flex items-center gap-0.5 h-5 rounded-md px-1.5 text-[10px] font-semibold bg-red-600 text-white" title={tx.raw("k280")}>
              −{Object.values(task.penalties ?? {}).reduce((sum, p) => sum + (p.waived ? 0 : Math.abs(p.points)), 0)}
            </span>
          )}
          {task.attachments.length > 0 && (
            <span
              className={cn(
                "relative flex items-center gap-0.5 text-xs font-medium",
                unreadAttachments > 0 && "font-semibold text-(--danger)"
              )}
              title={unreadAttachments > 0 ? tx("k281", { p0: String(unreadAttachments) }) : tx.raw("k282")}
            >
              <Paperclip className="h-3.5 w-3.5" /> {task.attachments.length}
              {unreadAttachments > 0 && (
                <span className="absolute -right-1 -top-1 h-1.5 w-1.5 rounded-full bg-(--danger)" />
              )}
            </span>
          )}
        </div>

        <div className="flex items-center justify-end gap-1.5 shrink-0">
          {onOpen && isOwner(viewingAsUserId) && (
            <Popover>
              <PopoverTrigger
                render={
                  <button
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => e.stopPropagation()}
                    className="h-6 w-6 rounded-full flex items-center justify-center text-[var(--ink-soft)] ring-1 ring-inset ring-[var(--line)] bg-white hover:bg-[var(--accent)] hover:text-[var(--brand-green-dark)] hover:ring-[var(--brand-green)] data-[popup-open]:bg-[var(--accent)] data-[popup-open]:text-[var(--brand-green-dark)] transition-colors"
                    title={tx.raw("k283")}
                    aria-label={tx.raw("k283")}
                  >
                    <SmilePlus className="h-3.5 w-3.5" />
                  </button>
                }
              />
              <PopoverContent
                align="end"
                className="w-auto p-1.5 flex gap-1"
                onClick={(e) => e.stopPropagation()}
                onPointerDown={(e) => e.stopPropagation()}
              >
                {pickableStickers.map((s) => (
                  <button
                    key={s.id}
                    onClick={() => handleReact(s)}
                    className="h-8 w-8 rounded-lg flex items-center justify-center text-base hover:bg-[var(--bg-soft)] transition-colors"
                    title={`${s.label} (${s.points > 0 ? `+${s.points}` : s.points})`}
                  >
                    {s.emoji}
                  </button>
                ))}
              </PopoverContent>
            </Popover>
          )}

          <div
            className="flex items-center -space-x-2"
            title={
              assignees.length > 1
                ? tx("k284", { p0: String(assignees.length), p1: String(assignees
                    .map((a) => {
                      const tags = [
                        task.mainAssigneeId === a!.id && tx.raw("k285"),
                        isShared && completedAssigneeIdsOf(task).includes(a!.id) && tx.raw("k72"),
                      ].filter(Boolean);
                      return tags.length > 0 ? `${a!.name} (${tags.join(", ")})` : a!.name;
                    })
                    .join(", ")) })
                : assignees[0]?.name
            }
          >
            {assignees.slice(0, 3).map((a) => {
              // For a shared task, anyone glancing at the board — including
              // someone who isn't an assignee, like the CEO — should be able
              // to tell who's done and who isn't without opening the card.
              const done = isShared && completedAssigneeIdsOf(task).includes(a!.id);
              return (
                <div key={a!.id} className="relative">
                  <Avatar className="h-6 w-6 ring-2 ring-white">
                    <AvatarImage src={a!.avatarUrl ?? undefined} alt={a!.name} />
                    <AvatarFallback className="text-[9px] bg-[var(--accent)] text-[var(--brand-green-dark)]">
                      {a!.avatar}
                    </AvatarFallback>
                  </Avatar>
                  {done && (
                    <span className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full bg-[var(--chart-green)] ring-2 ring-white flex items-center justify-center">
                      <Check className="h-2 w-2 text-white" strokeWidth={3} />
                    </span>
                  )}
                  {task.mainAssigneeId === a!.id && (
                    <Star className="absolute -top-1 -left-1 h-3 w-3 text-amber-500" fill="currentColor" />
                  )}
                </div>
              );
            })}
            {assignees.length > 3 && (
              <span className="h-6 w-6 rounded-full ring-2 ring-white bg-[var(--bg-soft)] text-[9px] text-[var(--ink-soft)] flex items-center justify-center">
                +{assignees.length - 3}
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
    <StickerConfirmDialog
      open={!!pendingSticker}
      onOpenChange={(open) => !open && setPendingSticker(null)}
      sticker={pendingSticker}
      recipientName={assignees[0]?.name ?? tx.raw("k101")}
      taskTitle={task.title}
      targets={task.taskMode === "group" && assignees.length > 1 ? assignees.flatMap((u) => (u ? [{ id: u.id, name: u.name }] : [])) : undefined}
      onConfirm={confirmSticker}
    />
    </>
  );
}

/** จำนวนแบบสติกเกอร์ที่แสดงบนการ์ด เกินนี้รวมเป็น +N */
const MAX_CARD_STICKERS = 3;

export const TaskCard = memo(function TaskCard({
  task,
  onOpen,
  showOriginalStatus,
  groupedByPriority,
  dimWhenDone,
  hideProjectChip,
}: {
  task: Task;
  onOpen: (id: string) => void;
  showOriginalStatus?: boolean;
  groupedByPriority?: boolean;
  dimWhenDone?: boolean;
  /** อยู่ในหน้าโปรเจกต์อยู่แล้ว — ไม่ต้องโชว์ป้ายชื่อโปรเจกต์ซ้ำ */
  hideProjectChip?: boolean;
}) {
  return (
    <TaskCardBody
      task={task}
      onOpen={onOpen}
      showOriginalStatus={showOriginalStatus}
      groupedByPriority={groupedByPriority}
      dimWhenDone={dimWhenDone}
      hideProjectChip={hideProjectChip}
    />
  );
});
