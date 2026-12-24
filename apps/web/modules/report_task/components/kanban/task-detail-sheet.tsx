"use client";

import { EditedBadge } from "@/components/edited-badge";
import { CommentEditBox } from "@/components/comment-edit-box";
import { markTaskSheetOpen } from "@/modules/report_task/components/shared/task-sync";
import { useDismissKeyboardOnDrag } from "@/lib/dismiss-keyboard-on-drag";
import { ReactionPicker } from "@/components/emoji-picker";
import { Fragment, type ReactNode, type SyntheticEvent, type UIEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { NewDivider } from "@/components/new-divider";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/modules/report_task/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogAction,
  AlertDialogCancel,
} from "@/modules/report_task/components/ui/alert-dialog";
import { Badge } from "@/modules/report_task/components/ui/badge";
import { Avatar, AvatarFallback, AvatarImage } from "@/modules/report_task/components/ui/avatar";
import { Separator } from "@/modules/report_task/components/ui/separator";
import { Button } from "@/modules/report_task/components/ui/button";
import { Textarea } from "@/modules/report_task/components/ui/textarea";
import { Input } from "@/modules/report_task/components/ui/input";
import { Label } from "@/modules/report_task/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/modules/report_task/components/ui/select";
import { Popover, PopoverContent, PopoverTrigger } from "@/modules/report_task/components/ui/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/modules/report_task/components/ui/tooltip";
import { DatePickerField } from "@/modules/report_task/components/shared/date-picker-field";
import { TimePickerField } from "@/modules/report_task/components/shared/time-picker-field";
import { MemberPenaltyWaiveButton, PenaltyChip } from "@/modules/report_task/components/shared/penalty-chip";
import { TaskRecurrenceSection } from "@/modules/report_task/components/kanban/task-recurrence-section";
import { TaskProjectInfo } from "@/modules/report_task/components/projects/task-project-info";
import { SoloProjectBadge, SOLO_PROJECT_HINT } from "@/modules/report_task/components/shared/solo-project-badge";
import { isSoloProjectTask } from "@/modules/report_task/lib/personal-task";
import { SubtasksSection } from "@/modules/report_task/components/kanban/subtasks-section";
import { DelegatedLine, DelegateHint, OwnerDelegate } from "@/modules/report_task/components/kanban/delegate-control";
import { canDelegateItem, cardOfItem, delegatedCardsOf, exceedsParentDue, isDelegatedCard, ownsForDelegation } from "@/modules/report_task/lib/delegation";
import { canManageSeries } from "@/modules/report_task/lib/task-recurrence";
import { canDecideTaskDueRequest } from "@/modules/report_task/lib/pending-due-request";
import { useProjectStore } from "@/modules/report_task/store/project-store";
import { canEditRecord, canRemoveReaction, canReviewTaskRecord, canSeePenaltyStatus, canSeeTask, canToggleOwnChecklistItem } from "@/modules/report_task/lib/permissions";
import { useTaskReviewSettingsStore } from "@/modules/report_task/store/task-review-settings-store";
import { todayIso } from "@/modules/report_task/lib/now";
import { useTaskStore } from "@/modules/report_task/store/task-store";
import { useStickerStore } from "@/modules/report_task/store/sticker-store";
import { useStickerUsageStore, sortByUsage } from "@/modules/report_task/store/sticker-usage-store";
import { StickerManagerPanel } from "@/modules/report_task/components/shared/sticker-manager-dialog";
import { useIdentityStore } from "@/modules/report_task/store/identity-store";
import { useNotificationStore } from "@/modules/report_task/store/notification-store";
import { useProjectTopicStore } from "@/modules/report_task/store/project-topic-store";
import { isPersonalTask } from "@/modules/report_task/lib/personal-task";
import { useEmployeeStore } from "@/modules/report_task/store/employee-store";
import { getUser, displayName, getDepartment, users, isOwner, canManage, departmentIdsOf } from "@/modules/report_task/lib/directory";
import { statusMeta, priorityMeta, taskStatusOrder, taskPriorityOrder } from "@/modules/report_task/lib/task-meta";
import { SharedItemInfo } from "./completion-rule-guide";
import { completedAssigneeIdsOf, isSharedItem, isTaskFullyDone, remainingChecklistCount, SHARED_CHECKLIST_OWNER } from "@/modules/report_task/lib/task-completion";
import { formatDate, formatDateTime } from "@/modules/report_task/lib/format";
import { AssigneeHistory } from "./assignee-history";
import { cn } from "@/modules/report_task/lib/utils";
import {
  Calendar,
  Paperclip,
  Smile,
  History,
  Send,
  FileText,
  Building2,
  X,
  Check,
  UserPlus,
  Plus,
  Trash2,
  ListTodo,
  Loader2,
  Info,
  Star,
  Clock,
  Upload,
  ChevronDown,
  Eye,
  ImagePlus,
  SendHorizontal,
  CornerUpLeft,
} from "lucide-react";
import type { Attachment, DueDateRequest, RevisionEntry, Sticker, Task, TaskPriority, TaskStatus } from "@/modules/report_task/types";
import { showStickerToast } from "@/modules/report_task/lib/sticker-toast";
import { StickerConfirmDialog, StickerUndoDialog, type StickerUndo } from "@/modules/report_task/components/shared/sticker-confirm-dialog";
import { reactionTargetLabel } from "@/modules/report_task/lib/sticker-target";
import { ReportImageLightbox } from "@/modules/report_task/components/report-feed/report-image-lightbox";
import { DocAttachmentCard, DocThumbMini } from "@/modules/report_task/components/report-feed/doc-attachment-card";
import { docThumbSrc } from "@/lib/doc-thumb";
import type { ReportPostImage } from "@/modules/report_task/store/report-feed-store";
import { mimeFromLegacyTaskLabel } from "@/modules/report_task/lib/report-attachment-kind";
import { uploadTaskAttachment } from "@/modules/report_task/lib/task-attachment-upload";
import { filesFromDataTransfer, hasClipboardText } from "@/lib/annotate/annotate";
import { FileDropZone } from "@/components/annotate/file-drop-zone";
import { useAttachmentSettingsStore } from "@/modules/report_task/store/attachment-settings-store";
import { toast } from "sonner";
import { TimeAgo } from "@/modules/report_task/components/shared/time-ago";
import { AttachMenu } from "@/modules/report_task/components/shared/attach-menu";
import { uuid } from "@/modules/report_task/lib/uuid";
import { EmojiStickerPicker, StickerImage } from "@/components/sticker-panel";
import type { Sticker as CompanySticker } from "@/lib/stickers-client";

import { useCeoTitle } from "@/lib/ceo-title-client";
const toDateInput = (iso: string) => iso.slice(0, 10);
/** "YYYY-MM-DD" ของวันถัดไป (คิดแบบ UTC ให้ตรงกับ toDateInput) */
const dayAfterInput = (ymd: string) => {
  const d = new Date(`${ymd}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};

// "อยากมีสติกเกอร์ธรรมดา...เอาไว้ชมให้กำลังใจเบื้องต้น" — ปฏิกิริยาธรรมดา
// ไม่มีผลคะแนน ใครก็กดได้ (ไม่ต้อง owner เหมือนแถวสติกเกอร์มีคะแนนด้านล่าง)
// ชุดเดียวกับหน้ารายงาน (report-card.tsx's reactionEmojis) เพื่อให้คุ้นตา
// เดียวกันทั้งสองที่ในระบบ
const plainTaskEmojis = [
  "👍", "👎", "❤️", "🧡", "💛", "💚", "💙", "💜",
  "🎉", "🥳", "😂", "🤣", "😮", "😢", "😭", "🙏",
  "🙌", "💯", "👀", "🤔", "✅", "❌", "💡", "😍",
  "🥰", "😎", "😅", "😴", "🤯", "👌", "💪", "🤝",
  "🫡", "😱", "🤗", "😆", "🙄", "😏",
];
const PLAIN_EMOJI_COLLAPSED_COUNT = 10;

/** เปิดไฟล์แนบของงาน/คอมเมนต์ในตัวดูไฟล์เดียวกับที่ห้องรายงานใช้ (รูป/วิดีโอ/pdf
 * ดูในหน้าเดิม มีปุ่มย้อนกลับ+ดาวน์โหลด) แทนที่จะเด้งไปแท็บใหม่เฉยๆ — ต้องแปลง
 * เป็น ReportPostImage ก่อนเพราะ ReportImageLightbox อ่านชนิดไฟล์จาก `mime`
 * ไม่ใช่ป้ายไทยแบบที่ Attachment เก็บ (ของเก่าก่อนมี field mime เดาจากป้ายแทน
 * ดู report-attachment-kind.ts's mimeFromLegacyTaskLabel) */
/** มีการหักคะแนนเลยกำหนด และทุกการหักถูกคืนแล้ว (งานเดี่ยว: penalty · งานกลุ่ม: penalties รายคน) */
function allDocksWaived(task: Task): boolean {
  const docks = [...(task.penalty ? [task.penalty] : []), ...Object.values(task.penalties ?? {})];
  return docks.length > 0 && docks.every((p) => !!p.waived);
}

/**
 * งานกลุ่ม: กำหนดส่งจริงของแต่ละคน (assigneeDueDates ทับ dueDate ของทั้งงาน) — เดิมหัวข้อโชว์ dueDate ของทั้งงานเสมอ
 * เลื่อนรายคนครบทุกคนแล้วยังขึ้นวันเดิม (ผู้ใช้ 30/10/2569 T-2569-0149) · null = ใช้ dueDate ตามเดิม
 */
function groupDueLabel(task: Task): string | null {
  if (task.taskMode !== "group" || !task.assigneeDueDates || task.assigneeIds.length === 0) return null;
  const days = [...new Set(task.assigneeIds.map((uid) => toDateInput(task.assigneeDueDates?.[uid] ?? task.dueDate)))].sort();
  if (days.length === 1) return formatDate(days[0]!);
  return `${formatDate(days[0]!)} – ${formatDate(days[days.length - 1]!)} (ต่างกันรายคน)`;
}

function toLightboxImage(a: Attachment): ReportPostImage {
  return { id: a.id, url: a.url, dataUrl: a.dataUrl, name: a.name, mime: a.mime ?? mimeFromLegacyTaskLabel(a.type) };
}

/**
 * คอมเมนต์: ลิงก์กดได้ + ไฮไลต์ @ชื่อคน
 * แยกลิงก์ออกก่อน แล้วค่อยหา @ชื่อในส่วนที่เหลือ — ลิงก์ที่มี @ ข้างใน (youtube.com/@ช่อง) จะไม่ถูกตัดเป็นสองท่อน
 */
function renderMentions(text: string): ReactNode[] {
  return splitLinks(text).map((part, i) =>
    typeof part === "string" ? <Fragment key={i}>{highlightMentions(part)}</Fragment> : <Fragment key={i}>{part}</Fragment>
  );
}

/** Highlight @mentions inside a comment so tagged people stand out. */
function highlightMentions(text: string) {
  // ชื่อพนักงานจริง (ยาวก่อน) ให้ชื่อที่มีเว้นวรรคเป็นสีทั้งชื่อ ไม่ใช่แค่คำแรก
  const names = users
    .map((u) => u.name)
    .filter((n) => n && text.includes(`@${n}`))
    .sort((a, b) => b.length - a.length)
    .map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const re = new RegExp(`(@(?:${[...names, "\\S+"].join("|")}))`, "g");
  return text.split(re).map((part, i) =>
    part.startsWith("@") ? (
      // @ชื่อคน สีน้ำเงินแบบ Discord ชุดเดียวกับหน้ารายงาน (เดิมเขียว — 20/10/2569)
      <span key={i} className="rounded bg-[#5865f2]/15 px-1 font-medium text-[#4752c4] transition-colors hover:bg-[#5865f2] hover:text-white">{part}</span>
    ) : (
      part
    )
  );
}

/**
 * ลิงก์ในคอมเมนต์กดได้ (ผู้ใช้ 19/11/2569 "ทำไมส่งเป็นลิงก์แล้วไม่เป็นลิงก์") — เปิดแท็บใหม่
 * คืนข้อความธรรมดาเป็น string ส่วนลิงก์เป็น <a> · ตัดวรรคตอนท้ายลิงก์ออก ("ดูที่ https://x.com/a." จุดท้ายไม่ใช่ลิงก์)
 */
function splitLinks(text: string): (string | ReactNode)[] {
  const out: (string | ReactNode)[] = [];
  const urlRe = /https?:\/\/[^\s<>"']+/g;
  let last = 0;
  for (const m of text.matchAll(urlRe)) {
    let url = m[0];
    const trail = /[.,;:!?)\]}]+$/.exec(url)?.[0] ?? "";
    if (trail) url = url.slice(0, -trail.length);
    const start = m.index ?? 0;
    if (start > last) out.push(text.slice(last, start));
    out.push(
      <a
        key={`${start}-${url}`}
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        className="break-all text-[var(--brand-navy,#1e3a6e)] underline underline-offset-2 hover:opacity-80"
      >
        {url}
      </a>
    );
    last = start + url.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

/** ข้อความของรายการเช็คลิสต์ — ปกติแสดงบรรทัดเดียว (ตัดด้วย …) ถ้ายาวเกินจริงถึงมีลูกศรเล็ก ๆ ท้ายบรรทัด
 * กดเพื่อกางอ่านเต็ม ๆ กดอีกครั้งย่อกลับ — ลูกศรอยู่บรรทัดเดียวกัน ไม่เพิ่มบรรทัด/ไม่กินที่ วัดจากขนาดจริงของกล่อง
 * ไม่ใช่นับตัวอักษร (ข้อความที่พอดีบรรทัดจึงไม่มีลูกศรหลอก) */
function ChecklistItemText({ text, done, alignRight = false }: { text: string; done: boolean; alignRight?: boolean }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [clamped, setClamped] = useState(false);
  const multiLine = text.includes(String.fromCharCode(10));

  // ResizeObserver เรียกครั้งแรกทันทีที่เริ่มสังเกต และเรียกอีกเมื่อขนาดเปลี่ยน (ย่อ-ขยายหน้าจอ, กดย่อ)
  // ตอนกางอยู่ไม่วัด (กล่องไม่ถูกตัดแล้ว ผลจะเป็น "ไม่ยาว" ทำให้ลูกศรย่อหาย)
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      if (el.dataset.expanded === "true") return;
      setClamped(el.scrollWidth > el.clientWidth + 1);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [text]);

  const canToggle = clamped || multiLine || expanded;
  return (
    <span className="flex min-w-0 flex-1 items-start justify-end gap-1">
      <span
        ref={ref}
        data-expanded={expanded ? "true" : "false"}
        className={cn(
          "min-w-0 flex-1 text-sm",
          expanded ? "whitespace-pre-wrap break-words" : "truncate",
          alignRight && "text-right",
          done && "line-through text-[var(--ink-soft)]"
        )}
      >
        {text}
      </span>
      {canToggle && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          aria-label={expanded ? "ย่อ" : "ดูเพิ่มเติม"}
          title={expanded ? "ย่อ" : "ดูเพิ่มเติม"}
          className="mt-0.5 shrink-0 rounded p-0.5 text-[var(--ink-soft)] transition-colors hover:bg-[var(--bg-soft)] hover:text-[var(--brand-green-dark)]"
        >
          <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", expanded && "rotate-180")} />
        </button>
      )}
    </span>
  );
}

/** แถว "ป้าย : ค่า" ของคำขอเลื่อนกำหนดส่ง — ทุกวันที่ต้องบอกว่าเป็นวันอะไร */
function DueRows({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-xs">
      {rows.map(([label, value]) => (
        <Fragment key={label}>
          <dt className="text-[var(--ink-soft)]">{label}</dt>
          <dd className="m-0 text-[var(--ink)]">{value}</dd>
        </Fragment>
      ))}
    </dl>
  );
}

/** ประวัติเลื่อนกำหนดส่ง 1 ครั้ง = 1 บรรทัด (ครั้งที่ · วันเดิม → วันที่ขอ · ผล) กดเพื่อดูว่าใครส่ง/ตัดสินเมื่อไร */
function DueHistoryRow({ round, from, to, status, children }: { round: number; from: string; to: string; status: "อนุมัติแล้ว" | "ไม่อนุมัติ" | "แก้ไข"; children: ReactNode }) {
  return (
    <details className="group rounded-lg border border-[var(--line)] text-sm">
      <summary className="flex cursor-pointer select-none list-none items-center gap-2 px-3 py-2 [&::-webkit-details-marker]:hidden">
        <ChevronDown className="h-3.5 w-3.5 shrink-0 -rotate-90 text-[var(--ink-soft)] transition-transform group-open:rotate-0" />
        <span className="shrink-0 text-xs text-[var(--ink-soft)]">ครั้งที่ {round}</span>
        <span className="min-w-0 flex-1 text-xs">
          <span className="whitespace-nowrap">{formatDate(from)} →</span>{" "}
          <span className={cn("whitespace-nowrap font-semibold", status === "ไม่อนุมัติ" && "line-through")}>{formatDate(to)}</span>
        </span>
        <span
          className={cn(
            "shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold",
            status === "อนุมัติแล้ว" && "bg-green-100 text-green-800",
            status === "ไม่อนุมัติ" && "bg-red-100 text-red-800",
            status === "แก้ไข" && "bg-[var(--bg-soft)] text-[var(--ink-soft)]"
          )}
        >
          {status}
        </span>
      </summary>
      <div className="space-y-1 border-t border-[var(--line)] px-3 py-2">{children}</div>
    </details>
  );
}

/** รอบแก้ไขนี้มาจากการอนุมัติคำขอใบไหนใบหนึ่งหรือไม่ (ดู decideDueDateRequest) */
function isFromRequest(rev: RevisionEntry, requests: DueDateRequest[]) {
  return requests.some(
    (q) =>
      q.status === "approved" &&
      rev.newDate.slice(0, 10) === q.newDate.slice(0, 10) &&
      rev.previousDate.slice(0, 10) === q.previousDate.slice(0, 10) &&
      // แถวเก่าไม่มี requestedAt — ดูจากข้อความเหตุผลที่ระบบเขียนตอนอนุมัติ
      (rev.requestedAt
        ? rev.requestedAt === q.requestedAt
        : rev.reason.startsWith("อนุมัติคำขอของ ") && rev.reason.endsWith(`: ${q.reason}`))
  );
}

export function TaskDetailSheet({
  taskId,
  onOpenChange,
}: {
  taskId: string | null;
  onOpenChange: (open: boolean) => void;
}) {
  const ceo = useCeoTitle();
  const task = useTaskStore((s) => s.tasks.find((t) => t.id === taskId));
  // เปิดหน้านี้อยู่ = กำลังคุยในความคิดเห็น — บอก TaskSync ให้เช็กของใหม่ถี่ขึ้น (8/11/2569 "คุยกลับไปมาไม่ต่อเนื่อง")
  useEffect(() => {
    if (!taskId) return;
    markTaskSheetOpen(1);
    return () => markTaskSheetOpen(-1);
  }, [taskId]);
  const moveTask = useTaskStore((s) => s.moveTask);
  const markReviewed = useTaskStore((s) => s.markReviewed);
  const rejectReview = useTaskStore((s) => s.rejectReview);
  const updateTask = useTaskStore((s) => s.updateTask);
  const saveTaskDetails = useTaskStore((s) => s.saveTaskDetails);
  const setPriority = useTaskStore((s) => s.setPriority);
  const setStartDate = useTaskStore((s) => s.setStartDate);
  const setDueTime = useTaskStore((s) => s.setDueTime);
  const removeTask = useTaskStore((s) => s.removeTask);
  const stopRecurrence = useTaskStore((s) => s.stopRecurrence);
  const setAssignees = useTaskStore((s) => s.setAssignees);
  const setMainAssignee = useTaskStore((s) => s.setMainAssignee);
  const reviseDueDate = useTaskStore((s) => s.reviseDueDate);
  const requestDueDateChange = useTaskStore((s) => s.requestDueDateChange);
  const cancelDueDateRequest = useTaskStore((s) => s.cancelDueDateRequest);
  const decideDueDateRequest = useTaskStore((s) => s.decideDueDateRequest);
  const reviseAssigneeDueDate = useTaskStore((s) => s.reviseAssigneeDueDate);
  const reviseAllAssigneeDueDates = useTaskStore((s) => s.reviseAllAssigneeDueDates);
  const addComment = useTaskStore((s) => s.addComment);
  const removeComment = useTaskStore((s) => s.removeComment);
  const editComment = useTaskStore((s) => s.editComment);
  const [editingCommentId, setEditingCommentId] = useState<string | null>(null);
  const addAttachments = useTaskStore((s) => s.addAttachments);
  const removeAttachment = useTaskStore((s) => s.removeAttachment);
  const addChecklistItem = useTaskStore((s) => s.addChecklistItem);
  const toggleChecklistItem = useTaskStore((s) => s.toggleChecklistItem);
  const toggleAssigneeChecklist = useTaskStore((s) => s.toggleAssigneeChecklist);
  const removeChecklistItem = useTaskStore((s) => s.removeChecklistItem);
  const addReaction = useTaskStore((s) => s.addReaction);
  const removeReaction = useTaskStore((s) => s.removeReaction);
  const [stickerUndo, setStickerUndo] = useState<StickerUndo | null>(null);
  const toggleEmojiReaction = useTaskStore((s) => s.toggleEmojiReaction);
  const toggleWatcher = useTaskStore((s) => s.toggleWatcher);
  const stickers = useStickerStore((s) => s.stickers);
  // "อยากมีสติกเกอร์ธรรมดา...เอาไว้ชมให้กำลังใจเบื้องต้น" — เรียงตามความถี่
  // ใช้งานเหมือนในหน้ารายงาน (ดู sticker-usage-store.ts) ใช้ชุดคีย์เดียวกัน
  // (ขึ้นต้น "emoji:"/"sticker:") เลยนับความถี่ร่วมกันข้ามทั้งสองที่ได้เลย
  const stickerUsageCounts = useStickerUsageStore((s) => s.counts);
  const bumpStickerUsage = useStickerUsageStore((s) => s.bump);
  const viewingAsUserId = useIdentityStore((s) => s.viewingAsUserId);
  const attachmentSettings = useAttachmentSettingsStore((s) => s.settings);
  const taskReviewSettings = useTaskReviewSettingsStore((s) => s.settings);
  const projectTopics = useProjectTopicStore((s) => s.topics);
  const markTaskActivityRead = useNotificationStore((s) => s.markTaskActivityRead);

  // เปิดดูรายละเอียดงานแล้ว = ถือว่าอ่านคอมเมนต์/ไฟล์แนบใหม่ของงานนี้หมดแล้ว
  // ไม่ต้องรอให้ไปคลิกที่แจ้งเตือนแยกอีกที (ดู notification-store.ts's markTaskActivityRead)
  // notifLoaded: เปิดงานก่อนแจ้งเตือนโหลดเสร็จ — ล้างอีกรอบตอนโหลดมาแล้ว ไม่งั้นค้างเป็นยังไม่อ่าน
  const notifLoaded = useNotificationStore((s) => !!s.loaded);
  useEffect(() => {
    if (taskId) markTaskActivityRead(viewingAsUserId, taskId);
  }, [taskId, viewingAsUserId, markTaskActivityRead, notifLoaded]);

  // เส้น "New" แบบ LINE — จำจำนวนคอมเมนต์ที่ยังไม่อ่านไว้ตอนเปิดงาน (ก่อน effect ด้านบนล้างเป็นอ่านแล้ว)
  // วางเส้นไว้ก่อนคอมเมนต์ของคนอื่นที่ยังไม่อ่านอันแรก แล้วเลื่อนไปตรงนั้น ("เข้าไปดูต้องเลื่อนลงไปดูล่าสุดเอง")
  const unreadCommentCount = useNotificationStore((s) => {
    if (!taskId) return 0;
    let n = 0;
    for (const x of s.notifications) {
      if (x.userId === viewingAsUserId && !x.read && x.kind === "task_comment" && x.taskId === taskId) n++;
    }
    return n;
  });
  const [unreadMark, setUnreadMark] = useState<{ taskId: string | null; id: string | null }>({ taskId: null, id: null });
  if (task && notifLoaded && unreadMark.taskId !== task.id) {
    let left = unreadCommentCount;
    let id: string | null = null;
    for (let i = task.comments.length - 1; i >= 0 && left > 0; i--) {
      const c = task.comments[i]!;
      // เจอคอมเมนต์ของเราเอง = อ่านถึงตรงนั้นแล้ว — เดิมข้ามไปนับต่อ ⇒ แจ้งเตือนเก่าที่ค้างไม่ได้อ่าน
      // ดันเส้น NEW ขึ้นไปอยู่เหนือคอมเมนต์ที่เราตอบไปแล้ว
      if (c.authorId === viewingAsUserId) break;
      id = c.id;
      left--;
    }
    setUnreadMark({ taskId: task.id, id });
  }
  // ตอบหลังเส้นแล้ว (เปิดงานค้างไว้แล้วพิมพ์ตอบ) — เส้นหาย เหมือนแชท (message-list.tsx)
  const unreadMarkerId = (() => {
    const id = unreadMark.taskId === taskId ? unreadMark.id : null;
    if (!id || !task) return id;
    const idx = task.comments.findIndex((c) => c.id === id);
    return idx >= 0 && task.comments.slice(idx + 1).some((c) => c.authorId === viewingAsUserId) ? null : id;
  })();

  const [comment, setComment] = useState("");
  const allTasks = useTaskStore((s) => s.tasks);
  /** @แท็ก: ตำแหน่ง @ ที่กำลังพิมพ์ + คำค้น */
  const [mentionQuery, setMentionQuery] = useState<{ start: number; query: string } | null>(null);
  const [mentionIndex, setMentionIndex] = useState(0);
  const commentRef = useRef<HTMLTextAreaElement>(null);
  const commentImageInputRef = useRef<HTMLInputElement>(null);
  const [commentEmojiOpen, setCommentEmojiOpen] = useState(false);
  // รูปจากปุ่มดินสอ (หน้าดูรูป) เพิ่งเข้ามาในคอมเมนต์ — กางแผง (มือถือ) เลื่อนไปให้เห็น + กะพริบ
  const [commentAttachFlash, setCommentAttachFlash] = useState(false);
  function revealCommentAttachment() {
    setMobileCommentsOpen(true);
    setCommentAttachFlash(true);
    setTimeout(() => setCommentAttachFlash(false), 1900);
    requestAnimationFrame(() => {
      commentRef.current?.scrollIntoView({ block: "center", behavior: "smooth" });
      commentRef.current?.focus({ preventScroll: true });
    });
  }
  const mentionPicked = useRef(new Map<string, string>());
  // คนที่เกี่ยวกับงานนี้ = คนในโปรเจคเดียวกัน (ผู้รับผิดชอบ/ผู้มอบหมาย/ผู้ติดตามของทุกงานในโปรเจค)
  // + คนในงานนี้ (รวมคนที่เคยคอมเมนต์) — งานที่ไม่อยู่ในโปรเจคใช้แค่คนในงานนี้ · ขึ้นก่อนในเมนู @
  // รายชื่อพนักงานโหลดทีหลังได้ (เปิดงานจากลิงก์แจ้งเตือนตอนหน้าเพิ่งโหลด) — ผูกกับ store ให้คำนวณใหม่เมื่อมาถึง
  const employees = useEmployeeStore((s) => s.employees);
  const relatedPeople = useMemo(() => {
    if (!task) return [];
    const ids = new Set<string>([task.assignedById, ...task.assigneeIds, ...(task.watcherIds ?? []), ...task.comments.map((c) => c.authorId)]);
    if (task.projectTopicId) {
      for (const t of allTasks) {
        if (t.projectTopicId !== task.projectTopicId) continue;
        ids.add(t.assignedById);
        t.assigneeIds.forEach((id) => ids.add(id));
        (t.watcherIds ?? []).forEach((id) => ids.add(id));
      }
    }
    ids.delete(viewingAsUserId);
    return [...ids]
      .map((id) => getUser(id))
      .filter((u): u is NonNullable<typeof u> => Boolean(u))
      .sort((a, b) => a.name.localeCompare(b.name, "th"));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- employees: getUser อ่านจาก store นี้
  }, [task, allTasks, viewingAsUserId, employees]);
  // + คนที่มียศ CEO (ชื่อจริง) แท็กได้ทุกงาน แม้ไม่ได้อยู่ในงาน — "จะเห็นคนที่มียศ ceo แค่นั้น ไม่ต้อง @ceo เดี๋ยวงง" 23/10/2569
  // งานส่วนตัวแท็กได้แค่คนในงาน (ชื่องานห้ามหลุด — personal-task.ts)
  const mentionPeople = useMemo(() => {
    if (!task || isPersonalTask(task)) return relatedPeople;
    const related = new Set(relatedPeople.map((u) => u.id));
    const ceos = employees.filter((u) => u.isCeo && u.id !== viewingAsUserId && !related.has(u.id)).sort((a, b) => (a.name ?? "").localeCompare(b.name ?? "", "th"));
    return [...relatedPeople, ...ceos];
  }, [task, relatedPeople, viewingAsUserId, employees]);
  const mentionCandidates = useMemo(() => {
    if (!mentionQuery) return [];
    const q = mentionQuery.query.toLowerCase();
    // ไม่ตัดที่ 8 คนแล้ว — รายชื่อเลื่อนได้เอง เดิมคนที่ 9 ขึ้นไปเลื่อนหาไม่เจอ ต้องพิมพ์ชื่อเท่านั้น (20/10/2569)
    return mentionPeople.filter((u) => !q || (u.name ?? "").toLowerCase().includes(q));
  }, [mentionQuery, mentionPeople]);

  function detectMention(value: string, caret: number) {
    const m = /(^|\s)@([^\s@]{0,30})$/.exec(value.slice(0, caret));
    if (m) {
      setMentionQuery({ start: caret - m[2]!.length - 1, query: m[2]! });
      setMentionIndex(0);
    } else {
      setMentionQuery(null);
    }
  }

  function pickMention(u: { id: string; name: string }) {
    const el = commentRef.current;
    if (!el || !mentionQuery) return;
    const caret = el.selectionStart ?? comment.length;
    const insert = `@${u.name} `;
    setComment(comment.slice(0, mentionQuery.start) + insert + comment.slice(caret));
    mentionPicked.current.set(u.name, u.id);
    const pos = mentionQuery.start + insert.length;
    setMentionQuery(null);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(pos, pos);
    });
  }
  const [commentAttachments, setCommentAttachments] = useState<Attachment[]>([]);
  const [attachmentViewer, setAttachmentViewer] = useState<{ images: ReportPostImage[]; index: number } | null>(null);
  // <md only — the comment rail is a permanent side column on desktop
  // ("always visible, not buried" per its own comment below), but on mobile
  // it stacks full-width below everything else and pushed the whole sheet
  // into a long scroll even for a single comment. Collapsed by default there;
  // the count next to "ความคิดเห็น" is still shown un-collapsed so there's a
  // visible cue a conversation exists without forcing it open.
  const [mobileCommentsOpen, setMobileCommentsOpen] = useState(false);
  const dismissKeyboard = useDismissKeyboardOnDrag();
  // คอม: ขยายความคิดเห็นเต็มหน้าต่าง (ซ่อนรายละเอียดงานชั่วคราว) — แผงข้างกว้าง ~380px อ่านแชทยาว ๆ ไม่สะดวก
  // ("space ในการดูแชทมันน้อย ให้แสดงเต็มจอ") · เปิดงานอื่น = กลับเป็นแบบปกติ
  const [chatExpanded, setChatExpanded] = useState(false);
  const [chatExpandedFor, setChatExpandedFor] = useState(taskId);
  if (chatExpandedFor !== taskId) {
    setChatExpandedFor(taskId);
    setChatExpanded(false);
  }
  // iPhone ไม่ย่อหน้าเว็บตามคีย์บอร์ด (interactive-widget ใช้ได้แค่ Android) — หน้าความคิดเห็นเต็มจอ
  // เลยสูงเท่าเดิม คีย์บอร์ดบังช่องพิมพ์ เลื่อนขึ้นไปหาข้อความ ช่องพิมพ์ก็เลื่อนหายตาม ("เลื่อนแล้วต้องเลื่อน
  // ลงมาพิมพ์อีก") ⇒ ระหว่างคีย์บอร์ดเปิด ให้กรอบพอดีพื้นที่ที่เห็นจริง (visualViewport): รายการเลื่อนในกรอบ
  // ช่องพิมพ์ติดอยู่เหนือคีย์บอร์ดตลอด
  // กรอบนี้อยู่ใน DialogContent ที่จัดกึ่งกลางด้วย transform ⇒ fixed อ้างกับกรอบหน้าต่าง ไม่ใช่จอ —
  // วัดความสูงจากขอบบนของหน้าต่างถึงขอบบนของคีย์บอร์ด (ขอบล่างของส่วนที่มองเห็น)
  const [keyboardFit, setKeyboardFit] = useState<{ height: number } | null>(null);
  useEffect(() => {
    const vv = typeof window !== "undefined" ? window.visualViewport : null;
    if (!mobileCommentsOpen || !vv) return;
    const update = () => {
      const dialog = commentRef.current?.closest<HTMLElement>("[role=dialog]");
      if (!dialog || vv.height >= window.innerHeight - 80) return setKeyboardFit(null);
      const height = Math.round(vv.offsetTop + vv.height - dialog.getBoundingClientRect().top);
      setKeyboardFit(height > 120 ? { height } : null);
    };
    const raf = requestAnimationFrame(update);
    vv.addEventListener("resize", update);
    vv.addEventListener("scroll", update);
    return () => {
      cancelAnimationFrame(raf);
      vv.removeEventListener("resize", update);
      vv.removeEventListener("scroll", update);
      setKeyboardFit(null);
    };
  }, [mobileCommentsOpen]);
  // เปิดจากแจ้งเตือนคอมเมนต์ (?task=…&comment=<id>) — กางแผงคอมเมนต์ (มือถือพับไว้) เลื่อนไปหา แล้วกะพริบ
  // อ่านจาก URL ตรง ๆ (ไม่ใช้ useSearchParams — หน้าต่างนี้ถูกใช้หลายหน้า บางหน้าไม่มี Suspense ครอบ)
  const [flashCommentId, setFlashCommentId] = useState<string | null>(null);
  const taskLoaded = !!task;
  // คอมเมนต์ใหม่อาจยัง sync มาไม่ถึงตอนกดแจ้งเตือนครั้งแรก (โชว์ชุดที่จำไว้ก่อน) — รอจนมันมาแล้วค่อยเลื่อน ทำครั้งเดียวต่อลิงก์
  const commentTarget = typeof window === "undefined" || !taskId ? null : new URLSearchParams(window.location.search).get("comment");
  const commentTargetReady = !!commentTarget && !!task?.comments?.some((c) => c.id === commentTarget);
  // คอมเมนต์ที่ชี้ถูกลบไปแล้ว (ไม่มีวันมา) — ยังกางแผงความคิดเห็นให้
  useEffect(() => {
    if (!taskId || !taskLoaded || !commentTarget || commentTargetReady) return;
    const t = setTimeout(() => setMobileCommentsOpen(true), 8000);
    return () => clearTimeout(t);
  }, [taskId, taskLoaded, commentTarget, commentTargetReady]);
  useEffect(() => {
    if (!taskId || !taskLoaded || !commentTargetReady) return;
    const target = commentTarget;
    if (!target) return;
    const timers: ReturnType<typeof setTimeout>[] = [];
    timers.push(
      setTimeout(() => {
        setMobileCommentsOpen(true);
        setFlashCommentId(target);
        timers.push(
          setTimeout(() => document.getElementById(`task-comment-${target}`)?.scrollIntoView({ block: "center", behavior: "smooth" }), 60)
        );
        timers.push(setTimeout(() => setFlashCommentId((cur) => (cur === target ? null : cur)), 2400));
      }, 0)
    );
    return () => timers.forEach(clearTimeout);
  }, [taskId, taskLoaded, commentTarget, commentTargetReady]);
  // เปิดงาน/กางแผงความคิดเห็น — ไปข้อความล่าสุด (ล่างสุด) ทันทีแบบแชท ไม่ต้องเลื่อนเอง (ผู้ใช้ 3/11/2569
  // "กดการ์ดแล้วแชทแสดงล่าสุดเลย") · เส้น "New" ยังอยู่ เลื่อนขึ้นไปดูได้ · เดิมหยุดที่เส้น New ซึ่งอาจอยู่กลาง ๆ
  // เปิดจากแจ้งเตือนที่ชี้คอมเมนต์ (?comment=) ใช้ effect ด้านบนแทน
  // "ติดล่าง" (stickToBottom) = ผู้ใช้อยู่ล่างสุด ⇒ รูปโหลดเสร็จ/ข้อความใหม่เข้ามา เลื่อนตามลงไปเอง
  // ถ้าเลื่อนขึ้นไปอ่านของเก่า ไม่ดึงลงกลางคัน — ขึ้นปุ่ม "ข้อความใหม่ ↓" แทน
  const commentListRef = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);
  const [newBelow, setNewBelow] = useState(false);
  const scrollCommentsToBottom = useCallback((smooth = false) => {
    const el = commentListRef.current;
    if (!el || el.clientHeight === 0) return;
    el.scrollTo({ top: el.scrollHeight, behavior: smooth ? "smooth" : "auto" });
    stickToBottom.current = true;
    setNewBelow(false);
  }, []);
  useEffect(() => {
    if (!taskId || !taskLoaded) return;
    if (new URLSearchParams(window.location.search).get("comment")) return;
    stickToBottom.current = true;
    const raf = requestAnimationFrame(() => scrollCommentsToBottom());
    const t = setTimeout(() => scrollCommentsToBottom(), 400);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(t);
    };
  }, [taskId, taskLoaded, mobileCommentsOpen, scrollCommentsToBottom]);
  // ผูกเป็น prop บนกล่องรายการ (ไม่ใช่ addEventListener ใน effect — ตอน effect รัน กล่องอาจยังไม่ขึ้น ⇒ ไม่ได้ผูก)
  const onCommentListScroll = useCallback((e: UIEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    stickToBottom.current = atBottom;
    if (atBottom) setNewBelow(false);
  }, []);
  // รูปในความคิดเห็นโหลดเสร็จทีหลัง ความสูงเพิ่ม — ยังติดล่างอยู่ก็ตามลงไป
  const onCommentListLoad = useCallback((e: SyntheticEvent<HTMLDivElement>) => {
    if (stickToBottom.current) e.currentTarget.scrollTop = e.currentTarget.scrollHeight;
  }, []);
  // ข้อความใหม่เข้ามา (ของเราเอง หรือของคนอื่นแบบเรียลไทม์) — ติดล่างอยู่ = เลื่อนลงให้เห็นเลย · ของเราเองเลื่อนเสมอ
  const lastComment = task?.comments[task.comments.length - 1];
  const lastCommentId = lastComment?.id;
  const lastCommentMine = lastComment?.authorId === viewingAsUserId;
  const seenLastComment = useRef<string | undefined>(undefined);
  useEffect(() => {
    const prev = seenLastComment.current;
    seenLastComment.current = lastCommentId;
    if (!prev || !lastCommentId || prev === lastCommentId) return;
    if (lastCommentMine || stickToBottom.current) requestAnimationFrame(() => scrollCommentsToBottom(true));
    else setNewBelow(true);
  }, [lastCommentId, lastCommentMine, scrollCommentsToBottom]);
  const [commentUploading, setCommentUploading] = useState(false);
  const [taskAttachUploading, setTaskAttachUploading] = useState(false);
  const [newChecklistItem, setNewChecklistItem] = useState("");
  const [newChecklistOwnerId, setNewChecklistOwnerId] = useState("");
  // Per-assignee due-date edit — one person at a time via a "แก้ไขกำหนดส่ง"
  // button + person picker, not a live date field sitting open on every row
  // (that duplicated the same date the assignee list up top already shows,
  // and got noisy fast on a task with several people). Picking a date only
  // stages it locally; nothing commits until confirmed.
  const [perPersonRevising, setPerPersonRevising] = useState(false);
  const [perPersonTargetId, setPerPersonTargetId] = useState("");
  const [perPersonDate, setPerPersonDate] = useState("");
  const [revising, setRevising] = useState(false);
  // คำขอเลื่อนกำหนดส่ง (ผู้รับผิดชอบที่แก้เองไม่ได้) + เหตุผลของ CEO ต่อคำขอ (ไม่บังคับ)
  const [requesting, setRequesting] = useState(false);
  const [requestDate, setRequestDate] = useState("");
  const [requestReason, setRequestReason] = useState("");
  const [decisionNotes, setDecisionNotes] = useState<Record<string, string>>({});
  // งานกลุ่ม: ขอเลื่อนให้ใคร — null = ทั้งกลุ่ม (ค่าเริ่มต้น) · รายชื่อ = เฉพาะคนที่ติ๊ก
  const [requestFor, setRequestFor] = useState<string[] | null>(null);
  // คนอนุมัติปรับ "อนุมัติให้ใคร" ต่อคำขอ — ไม่มีคีย์ = ตามที่ขอ · null = ทั้งกลุ่ม
  const [approveFor, setApproveFor] = useState<Record<string, string[] | null>>({});
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  // Once set, a group task's "หัวหน้าหลัก" (lead) is meant to stick —
  // changing it reassigns accountability, not just a label — so re-picking
  // it is CEO-only (not the wider canEditMain circle that covers the
  // creator/dept head everywhere else on this sheet) and needs an explicit
  // confirm instead of a bare click.
  const [mainAssigneeTarget, setMainAssigneeTarget] = useState<{ id: string; name: string } | null>(null);
  const [newDate, setNewDate] = useState("");
  const [reason, setReason] = useState("");
  // "ไม่ผ่าน" — the review's rejection form (see rejectReview): a new due
  // date (same DatePickerField as "แก้ไขกำหนดส่ง") plus a required reason.
  // Separate state from the plain revise-due-date form above (newDate/reason)
  // since this one only appears inline on the sign-off row, not the
  // revision-history section, and starts blank rather than pre-filled.
  const [rejecting, setRejecting] = useState(false);
  const [rejectDate, setRejectDate] = useState("");
  const [rejectReason, setRejectReason] = useState("");
  // งานกลุ่ม: ใครผ่านแล้วไม่ต้องส่งกลับ (ติ๊กออก) + กำหนดส่งแยกรายคน — ดู rejectGroupReview
  const [rejectPassed, setRejectPassed] = useState<string[]>([]);
  const [rejectSplit, setRejectSplit] = useState(false);
  const [rejectPersonDates, setRejectPersonDates] = useState<Record<string, string>>({});
  // "แก้ไขทั้งหมด" — set every assignee's due date to the same new value in
  // one action, distinct from the per-row pickers below (see
  // reviseAllAssigneeDueDates).
  const [bulkRevising, setBulkRevising] = useState(false);
  const [bulkDate, setBulkDate] = useState("");
  // Collapsed by default — a task can end up with a large co-assignee list,
  // and rendering every chip would blow up the sheet's height. Reset during
  // render (not an effect) when the task being viewed changes — the standard
  // "adjusting state on prop change" pattern.
  const [assigneesExpanded, setAssigneesExpanded] = useState(false);
  // Title/description are staged locally and only reach the store when
  // "บันทึก" is clicked — same reset-on-task-switch pattern as
  // assigneesExpanded above, so switching tasks can't leak one task's
  // unsaved draft into another's fields.
  const [draftTitle, setDraftTitle] = useState(task?.title ?? "");
  const [draftDescription, setDraftDescription] = useState(task?.description ?? "");
  const [lastTaskId, setLastTaskId] = useState(task?.id);
  const [pendingSticker, setPendingSticker] = useState<Sticker | null>(null);
  // เหมือนหน้ารายงาน: อีโมจิธรรมดาพับเก็บก่อน กด "···" ถึงกางเพิ่ม, ปุ่ม "+"
  // ท้ายแถวมีผลต่อคะแนนเปิดตัวแก้ไขสติกเกอร์แบบเต็มฝังในหน้านี้เลย
  const [stickerEditorOpen, setStickerEditorOpen] = useState(false);
  if (task?.id !== lastTaskId) {
    setLastTaskId(task?.id);
    setAssigneesExpanded(false);
    setDraftTitle(task?.title ?? "");
    setDraftDescription(task?.description ?? "");
    setNewChecklistOwnerId(task?.assigneeIds[0] ?? "");
    setPerPersonRevising(false);
    setPerPersonTargetId("");
    setPerPersonDate("");
    setBulkRevising(false);
    setBulkDate("");
    setRejecting(false);
    setRejectPassed([]);
    setRejectSplit(false);
    setRejectPersonDates({});
  }

  if (!task) return null;

  // คนรับมอบต่อเปิดงานหลักของคนมอบไม่ได้ (ซ่อนระดับหน้าจอ) · คนที่เกี่ยวกับงานอยู่แล้วเห็นตามปกติ
  if (!canSeeTask(task, viewingAsUserId) && delegatedCardsOf(allTasks, task.id).some((c) => c.assigneeIds.includes(viewingAsUserId))) {
    return (
      <Dialog open={!!taskId} onOpenChange={onOpenChange}>
        <DialogContent>
          <DialogTitle>เปิดงานนี้ไม่ได้</DialogTitle>
          <p className="text-sm text-[var(--ink-soft)]">คุณได้รับมอบบางข้อของงานนี้ ดูและติ๊กได้ในการ์ดของคุณบนบอร์ดงาน</p>
        </DialogContent>
      </Dialog>
    );
  }

  // การ์ดมอบต่อ: เลื่อนกำหนดเกินงานหลักไม่ได้
  const parentTask = isDelegatedCard(task) ? allTasks.find((t) => t.id === task.parentId) : undefined;
  const maxDue = parentTask ? (parentTask.assigneeDueDates?.[task.delegation!.fromUserId] ?? parentTask.dueDate).slice(0, 10) : undefined;

  const maxRejectDate = maxDue && (maxDue > todayIso().slice(0, 10) ? maxDue : todayIso().slice(0, 10));

  const mainFieldsDirty = draftTitle !== task.title || draftDescription !== task.description;
  function saveMainFields() {
    if (!task) return;
    saveTaskDetails(task.id, draftTitle.trim() || task.title, draftDescription, viewingAsUserId);
    toast.success("บันทึกการแก้ไขแล้ว");
  }
  const assignees = task.assigneeIds.map(getUser).filter(Boolean);
  // A group task tracks each assignee's own completion separately, derived
  // from their own checklist items (see task-completion.ts) — show it
  // explicitly here so anyone opening the task, including someone who isn't
  // an assignee (a lead or the CEO), can see exactly who's done and who
  // isn't without having to ask.
  const isShared = task.taskMode === "group";
  const iAmAssignee = task.assigneeIds.includes(viewingAsUserId);
  // ดูอย่างเดียว: คนที่ไม่เกี่ยวกับงานนี้ (ไม่ใช่ผู้รับ/ผู้มอบ/หัวหน้าแผนก/Boss) แต่เปิดได้เพราะอยู่ในโปรเจกต์เดียวกัน
  // — ผู้ใช้ 19/11/2569: เห็นรายละเอียดเพื่อส่งต่องานกันได้ แต่กดอะไรไม่ได้ (เดิมเปลี่ยนสถานะ/คอมเมนต์ได้)
  const viewOnly = !canSeeTask(task, viewingAsUserId);
  // "ติดตามงานนี้" — จำกัดไว้แค่หัวหน้าแผนก/CEO (canManage) เท่านั้น
  // ("ทาง 2 จะกดได้เฉพาะหัวหน้า ceo อย่างเดียวพอ" — เดิมเปิดให้ทุกคนกดได้
  // ["ทำให้มันยืดหยุ่นก็ได้"] แต่ภายหลังขอให้จำกัดสิทธิ์กลับ)
  const canWatch = canManage(viewingAsUserId);
  const isWatching = (task.watcherIds ?? []).includes(viewingAsUserId);
  const completedCount = completedAssigneeIdsOf(task).length;
  const assignedBy = getUser(task.assignedById);
  // "T-2569-0001 · เดี่ยว/กลุ่ม · <หัวข้อโปรเจค ถ้ามี>" instead of the raw uuid id —
  // code briefly missing right after creation (before task-sync.tsx's merge
  // lands) falls back to a dash rather than the id, which meant nothing to
  // anyone reading it over the phone anyway.
  const taskTopicName = task.projectTopicId ? projectTopics.find((t) => t.id === task.projectTopicId)?.name : undefined;
  const taskLabel = [task.code ?? "—", task.taskMode === "group" ? "กลุ่ม" : "เดี่ยว", taskTopicName]
    .filter(Boolean)
    .join(" · ");
  const departmentNames = task.departmentIds.map((id) => getDepartment(id)?.name).filter(Boolean);
  // Only the person who assigned/created the task, or a department head over
  // it, can edit its core definition (title, description, priority,
  // assignees, dates). Everyone else can still execute it: status,
  // checklist, comments, attachments, reactions.
  const canEditMain = canEditRecord(task.assignedById, task.departmentIds, viewingAsUserId);
  // Narrower than canEditMain — ผ่าน/ไม่ผ่าน is a sign-off, not editing, so
  // it's limited to CEO + หัวหน้าแผนก (configurable in ตั้งค่า > งาน >
  // การตรวจงาน) only — an assigner who isn't also a head can still edit the
  // task, just can't review their own assignment.
  // ปุ่ม ผ่าน/ไม่ผ่าน: CEO ยังกดได้ทุกงานเหมือนเดิม — ที่จำกัดเฉพาะงานที่ตัวเองมอบหมายคือแถบแดง "รอคุณตรวจ" + เลขแดงที่เมนู
  // (ผู้ใช้ 20/10/2569: "ceo ยังเห็นและยังตรวจได้ แต่จะไม่ขึ้นเตือนให้ตรวจ")
  const canReview = canReviewTaskRecord(task, viewingAsUserId, taskReviewSettings) || isOwner(viewingAsUserId);
  const lockedTitle = "แก้ไขได้เฉพาะผู้สร้างงาน";
  // canEditMain (and canSeeTask) fall back to the viewer's own
  // department-head match once they're no longer an assignee — a non-owner
  // removing the last teammate from their own department can silently vote
  // themselves out of a task with no way back short of the owner or a
  // remaining assignee handing it back. Only checked for non-owners; the
  // owner can always edit/see it.
  const owner = isOwner(viewingAsUserId);
  // เลื่อนกำหนดส่ง: CEO แก้เองได้คนเดียว · ผู้รับผิดชอบคนอื่นกด "ขอเลื่อน" ·
  // CEO/คนมอบหมาย/หัวหน้าแผนก (canEditMain) อนุมัติได้ — ยกเว้นคำขอของตัวเอง
  // (ตรวจงานไม่ผ่านยังใส่วันใหม่ได้ตามเดิมที่ปุ่ม "ไม่ผ่าน")
  const dueRequests = task.dueDateRequests ?? [];
  const pendingDueRequests = dueRequests.filter((r) => r.status === "pending");
  const decidedDueRequests = dueRequests.filter((r) => r.status === "approved" || r.status === "rejected");
  // ประวัติเลื่อนกำหนดส่งเรียงตามเวลาที่เกิด (แก้ตรง + คำขอ ปนกันได้) เลข "ครั้งที่" นับจากเก่าสุด แสดงใหม่สุดก่อน
  const dueHistory = [
    ...(isShared ? [] : task.revisions.filter((r) => !isFromRequest(r, decidedDueRequests)).map((rev) => ({ at: rev.revisedAt, rev, req: undefined }))),
    ...[...decidedDueRequests, ...pendingDueRequests].map((req) => ({ at: req.requestedAt, rev: undefined, req })),
  ]
    .sort((a, b) => a.at.localeCompare(b.at))
    .map((e, i) => ({ ...e, round: i + 1 }));
  const roundOf = (id: string) => dueHistory.find((e) => e.req?.id === id)?.round;
  const myPendingDueRequest = pendingDueRequests.find((r) => r.requestedBy === viewingAsUserId);
  // งานส่วนตัว (เปิดให้ตัวเอง) เลื่อนกำหนดส่งเองได้เลย ไม่ต้องขอใคร — ไม่มีผลกับคะแนนอยู่แล้ว (ผู้ใช้ 5/11/2569)
  // คนสร้าง/มอบหมายงานให้คนอื่นแก้กำหนดส่งเองได้เหมือน CEO (ผู้ใช้ 13/11/2569 "คนที่มอบหมายให้คนอื่นต้องแก้ได้")
  // — ถ้าตัวเองเป็นผู้รับผิดชอบในงานนั้นด้วย (ไม่ใช่งานส่วนตัว) ยังต้องขอเลื่อน ไม่งั้นเลื่อนกำหนดตัวเองหนีหักคะแนนได้
  // Boss ที่ถูกคนอื่นมอบหมายงานให้ (เป็นผู้รับผิดชอบ) ต้องกด "ขอเลื่อน" ไปหาคนมอบหมายเหมือนคนอื่น (ผู้ใช้ 2/12/2569
  // "อันนี้เขาโดนมอบหมายงานนะ และเค้าจะขอคนมอบหมายงานเพื่อเลื่อนกำหนด") — งานที่ Boss เปิดเอง/ไม่ได้รับผิดชอบ แก้เองได้เหมือนเดิม
  const assignedToMeByOther =
    task.assigneeIds.includes(viewingAsUserId) && !!task.assignedById && task.assignedById !== viewingAsUserId && !isPersonalTask(task);
  const canReviseDueDirect =
    (owner && !assignedToMeByOther) ||
    (!!task.assignedById &&
      task.assignedById === viewingAsUserId &&
      (isPersonalTask(task) || !task.assigneeIds.includes(viewingAsUserId)));
  const canRequestDueDate = !canReviseDueDirect && task.assigneeIds.includes(viewingAsUserId) && task.status !== "done";
  // ขอเลื่อนได้แค่ "ไปข้างหน้า" — เดิมเลือกวันก่อนกำหนดปัจจุบันได้ (เจอจริง: ขอ 30/09 → 04/09
  // ตั้งใจพิมพ์ 04/10) อนุมัติแล้วกำหนดส่งย้อนไปอยู่ในอดีต ⇒ โดนหักคะแนนทันที
  const minRequestDate = dayAfterInput(
    toDateInput(task.taskMode === "group" ? (task.assigneeDueDates?.[viewingAsUserId] ?? task.dueDate) : task.dueDate)
  );
  // ฝั่งหัวหน้าก็แก้กำหนดส่งย้อนไปก่อนวันเดิมไม่ได้ (เลือกวันเดิมได้ — ใช้ตอน "ส่งกลับให้แก้ไข")
  const minReviseDate = toDateInput(task.dueDate);
  const minBulkDate = task.assigneeIds
    .map((uid) => toDateInput(task.assigneeDueDates?.[uid] ?? task.dueDate))
    .reduce((a, b) => (b > a ? b : a), minReviseDate);
  const minPerPersonDate = perPersonTargetId ? toDateInput(task.assigneeDueDates?.[perPersonTargetId] ?? task.dueDate) : minReviseDate;
  // งานกลุ่ม: ขั้นต่ำรายคน = วันนี้ หรือกำหนดเดิมของคนนั้นถ้าช้ากว่า (วันรายคนอาจก่อน dueDate ของทั้งงาน)
  const rejectAnyRule = task.completionRule === "any" || task.completionRule === "shared";
  const rejectPersonMin = (uid: string) => {
    const eff = toDateInput(task.assigneeDueDates?.[uid] ?? task.dueDate);
    return todayIso() > eff ? todayIso() : eff;
  };
  const rejectTargets = isShared ? task.assigneeIds.filter((uid) => rejectAnyRule || !rejectPassed.includes(uid)) : [];
  const minRejectDate = isShared
    ? rejectTargets.map(rejectPersonMin).reduce((a, b) => (b > a ? b : a), todayIso())
    : todayIso() > minReviseDate ? todayIso() : minReviseDate;
  const rejectValid =
    !!rejectReason.trim() &&
    (isShared
      ? rejectTargets.length > 0 &&
        (rejectSplit
          ? rejectTargets.every((uid) => !!rejectPersonDates[uid] && rejectPersonDates[uid]! >= rejectPersonMin(uid))
          : !!rejectDate && rejectDate >= minRejectDate)
      : !!rejectDate && rejectDate >= minRejectDate);
  const removingAssigneeWouldLockMeOut = (nextAssigneeIds: string[]) =>
    !owner && !canEditRecord(task.assignedById, departmentIdsOf(nextAssigneeIds), viewingAsUserId);
  // Only the owner (CEO) can hand out any sticker — the whole picker block
  // is gated to `owner` below, so anyone who reaches this list already is.
  const pickableStickers = stickers;
  const sortedPickableStickers = sortByUsage(pickableStickers, (s) => `sticker:${s.id}`, stickerUsageCounts);
  const sortedPlainEmojis = sortByUsage(plainTaskEmojis, (e) => `emoji:${e}`, stickerUsageCounts);
  const activeEmojiReactions = Object.entries(task.emojiReactions ?? {}).filter(([, ids]) => ids.length > 0);

  function confirmDelete() {
    if (!task) return;
    onOpenChange(false);
    // งานทำซ้ำ: ลบเฉย ๆ แล้ว sweep จะสร้างรอบนี้กลับมาใหม่ — ลบพร้อมหยุดทั้งชุด
    if (task.recurrence) stopRecurrence(task.id, true, viewingAsUserId);
    else removeTask(task.id);
    toast.success(`ลบงาน "${task.title}" แล้ว`);
  }

  function toggleAssignee(userId: string) {
    if (!task) return;
    const next = task.assigneeIds.includes(userId)
      ? task.assigneeIds.filter((id) => id !== userId)
      : [...task.assigneeIds, userId];
    if (next.length === 0) return; // keep at least one
    if (removingAssigneeWouldLockMeOut(next)) return;
    setAssignees(task.id, next);
  }

  // Planner behaviour: Enter adds the item and keeps the field ready for the next.
  // งานกลุ่มเลือกเจ้าของข้อ (ยังไม่เลือก = คนแรก เหมือนที่ช่องเลือกแสดง) · ช่วยกันทำ ไม่มีช่องเลือก — store ไม่ใส่เจ้าของให้เอง
  // เดิมส่ง newChecklistOwnerId ตรง ๆ ซึ่งว่างจนกว่าจะกดเลือก ⇒ กดเพิ่มแล้วไม่มีอะไรเกิดขึ้น
  const checklistAddOwner = task && isShared && task.completionRule !== "shared" ? newChecklistOwnerId || task.assigneeIds[0]! : task?.assigneeIds[0] ?? "";
  function commitChecklistItem(ownerId: string) {
    if (!task || !newChecklistItem.trim() || !ownerId) return;
    addChecklistItem(task.id, newChecklistItem.trim(), ownerId);
    setNewChecklistItem("");
  }

  /** Real upload (mirrors the comment-attachment flow below) — replaced the
   * old mock that just faked a "1.2 MB PDF" without ever touching the server. */
  async function handleTaskFilesSelected(files: File[], role: "brief" | "submission") {
    if (!task || files.length === 0) return;
    const remaining = attachmentSettings.maxFilesPerTask - task.attachments.length;
    if (remaining <= 0) {
      toast.error(`แนบไฟล์ได้สูงสุด ${attachmentSettings.maxFilesPerTask} ไฟล์ต่องาน`);
      return;
    }
    const picked = files.slice(0, remaining);
    if (picked.length < files.length) {
      toast.error(`แนบได้อีกแค่ ${remaining} ไฟล์ (จำกัด ${attachmentSettings.maxFilesPerTask} ไฟล์ต่องาน)`);
    }
    setTaskAttachUploading(true);
    // อัปโหลดให้ครบทั้งชุดก่อน แล้วเพิ่มเข้างานทีเดียว ⇒ แจ้งเตือนครั้งเดียวต่อชุด
    const uploaded = [];
    for (const file of picked) {
      try {
        const att = await uploadTaskAttachment(file, viewingAsUserId);
        uploaded.push({ ...att, role });
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "อัปโหลดไฟล์ไม่สำเร็จ");
      }
    }
    addAttachments(task.id, uploaded);
    setTaskAttachUploading(false);
  }

  function submitRevision(sendBack: boolean) {
    // Re-checked here, not just at the button that opens this form — the
    // form can outlive the permission that opened it (e.g. the viewer
    // switches identity mid-edit without closing the sheet), and a hidden
    // button alone doesn't stop a submit that's already on screen.
    // เหตุผลไม่บังคับ — คนแก้ตรงคือ CEO/คนมอบหมาย/หัวหน้าแผนก (ต้องใส่เหตุผลเหมือนคนมาขอดูแปลก)
    if (!newDate || !task || !canReviseDueDirect) return;
    reviseDueDate(task.id, new Date(newDate).toISOString(), reason.trim(), viewingAsUserId, sendBack);
    setRevising(false);
    setNewDate("");
    setReason("");
  }

  function submitReject() {
    // Same re-check-at-submit reasoning as submitRevision above.
    if (!task || !canEditMain || !rejectValid) return;
    if (isShared) {
      const dates = Object.fromEntries(rejectTargets.map((uid) => [uid, rejectSplit ? rejectPersonDates[uid]! : rejectDate]));
      const latest = Object.values(dates).reduce((a, b) => (b > a ? b : a));
      rejectReview(task.id, new Date(latest).toISOString(), rejectReason.trim(), viewingAsUserId, dates);
    } else {
      rejectReview(task.id, new Date(rejectDate).toISOString(), rejectReason.trim(), viewingAsUserId);
    }
    closeReject();
  }

  function closeReject() {
    setRejecting(false);
    setRejectDate("");
    setRejectReason("");
    setRejectPassed([]);
    setRejectSplit(false);
    setRejectPersonDates({});
  }

  function toggleRejectSplit(on: boolean) {
    if (!task) return;
    setRejectSplit(on);
    if (on) {
      // เริ่มจากวันที่เลือกไว้ด้านบน (ถ้าเลือกแล้ว) ไม่งั้นวันขั้นต่ำของแต่ละคน
      setRejectPersonDates(
        Object.fromEntries(
          task.assigneeIds.map((uid) => [uid, rejectDate && rejectDate >= rejectPersonMin(uid) ? rejectDate : rejectPersonMin(uid)])
        )
      );
    }
  }

  function submitComment() {
    if ((!comment.trim() && commentAttachments.length === 0) || !task) return;
    const text = comment.trim();
    // คนที่ถูกแท็ก: เลือกจากรายชื่อ หรือพิมพ์ @ชื่อ ตรงกับคนในโปรเจคเอง
    const mentionIds = new Set<string>();
    for (const [name, id] of mentionPicked.current) if (text.includes(`@${name}`)) mentionIds.add(id);
    for (const u of mentionPeople) if (text.includes(`@${u.name}`)) mentionIds.add(u.id);
    addComment(task.id, text, viewingAsUserId, commentAttachments, [...mentionIds]);
    setComment("");
    setCommentAttachments([]);
    mentionPicked.current.clear();
    setMentionQuery(null);
  }

  /** อิโมจิลงตรงเคอร์เซอร์ในช่องความคิดเห็น */
  function insertCommentEmoji(emoji: string) {
    const el = commentRef.current;
    const start = el?.selectionStart ?? comment.length;
    const end = el?.selectionEnd ?? start;
    setComment(comment.slice(0, start) + emoji + comment.slice(end));
    setCommentEmojiOpen(false);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(start + emoji.length, start + emoji.length);
    });
  }

  /** สติกเกอร์บริษัทส่งเป็นความคิดเห็นทันที (แบบ LINE) — ข้อความที่พิมพ์ค้างไว้ยังอยู่ในช่อง */
  function sendCommentSticker(s: CompanySticker) {
    if (!task) return;
    setCommentEmojiOpen(false);
    addComment(task.id, "", viewingAsUserId, [
      {
        id: `stk-${uuid()}`,
        name: s.name,
        size: "",
        type: "สติกเกอร์",
        uploadedBy: viewingAsUserId,
        uploadedAt: new Date().toISOString(),
        url: s.url,
        sticker: true,
      },
    ]);
  }

  async function handleCommentFilesSelected(files: File[]) {
    if (files.length === 0) return;
    const remaining = attachmentSettings.maxFilesPerComment - commentAttachments.length;
    if (remaining <= 0) {
      toast.error(`แนบไฟล์ได้สูงสุด ${attachmentSettings.maxFilesPerComment} ไฟล์ต่อความคิดเห็น`);
      return;
    }
    const picked = files.slice(0, remaining);
    if (picked.length < files.length) {
      toast.error(`แนบได้อีกแค่ ${remaining} ไฟล์ (จำกัด ${attachmentSettings.maxFilesPerComment} ไฟล์ต่อความคิดเห็น)`);
    }
    setCommentUploading(true);
    for (const file of picked) {
      try {
        const att = await uploadTaskAttachment(file, viewingAsUserId);
        setCommentAttachments((prev) => [...prev, att]);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "อัปโหลดไฟล์ไม่สำเร็จ");
      }
    }
    setCommentUploading(false);
  }

  function removeCommentAttachment(id: string) {
    setCommentAttachments((prev) => prev.filter((a) => a.id !== id));
  }

  function handleReact(sticker: Sticker) {
    if (!task || !owner) return;
    setPendingSticker(sticker);
  }

  function confirmSticker(targetUserIds?: string[]) {
    if (!task || !pendingSticker) return;
    // รายคน (เลือกได้หลายคน) = ติดให้ทีละคน · ไม่ระบุ = ทั้งกลุ่ม/งานเดี่ยว ติดครั้งเดียว
    if (targetUserIds && targetUserIds.length > 0) {
      for (const id of targetUserIds) addReaction(task.id, pendingSticker.id, viewingAsUserId, undefined, id);
    } else {
      addReaction(task.id, pendingSticker.id, viewingAsUserId);
    }
    showStickerToast(pendingSticker, task.title);
    setPendingSticker(null);
  }

  return (
    <>
    <Dialog open={!!taskId} onOpenChange={onOpenChange}>
      <DialogContent
        className={cn(
          "w-full sm:max-w-6xl h-[88vh] max-h-[88vh] md:h-[92vh] md:max-h-[92vh] p-0 gap-0 flex flex-col overflow-hidden",
          // มือถือ: เปิดความคิดเห็นแล้วทั้งหน้าต่างเต็มจอ (เดิมแชทอยู่ในกล่อง 88vh เว้นขอบบนล่าง) — แผงแชทข้างใน fixed inset-0 จะเต็มจอจริง
          mobileCommentsOpen && "max-md:h-dvh max-md:max-h-dvh max-md:max-w-none max-md:rounded-none"
        )}
      >
        <DialogHeader className="border-b border-[var(--line)] px-6 py-4 space-y-2 shrink-0">
          {/* pr-10 keeps this row clear of the dialog's own absolute close (X)
              button, which otherwise overlaps the delete button here. */}
          <div className="flex items-center gap-2 pr-10">
            {/* บอกว่าเป็นอะไร มาจากไหน — แบบเดียวกับหน้าใบงานซ่อม/PR-PO ที่เปิดจากบอร์ดเดียวกัน (ผู้ใช้ 13/12/2569) */}
            <span data-testid="detail-kind" className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--brand-navy,#1e3a6e)] px-2 py-0.5 text-[10px] font-semibold text-white">
              {task.project ? "📁 งานในโปรเจกต์" : isPersonalTask(task) ? "🔒 งานส่วนตัว" : "📋 งาน"}
            </span>
            <Badge variant="outline" className={cn("text-[10px]", priorityMeta[task.priority].badgeClass)}>
              {priorityMeta[task.priority].label}
            </Badge>
            <span className="text-xs text-[var(--ink-soft)]">{taskLabel}</span>
            <Badge variant="secondary" className="text-[10px] ml-auto">
              {canEditMain ? "แก้ไขได้" : `สร้างโดย ${assignedBy?.name ?? "—"}`}
            </Badge>
            {canWatch && (
              // เดิมใส่ fill="currentColor" ตอน active ให้ไอคอนดูเด่นขึ้น แต่
              // ที่ขนาดเล็ก (16px) เส้น stroke กับพื้น fill สีเดียวกันมันกลืน
              // กันจนเห็นเป็นจุดกลมทึบ ไม่เหลือรูปตาให้จำได้เลย ("กดติดตามแล้ว
              // ทำไมเป็นแบบนี้") เปลี่ยนมาใช้ไอคอน outline เดิมเสมอ ให้พื้น
              // หลังวงกลมสีอ่อน ๆ (เหมือนปุ่ม toggle ที่ active ที่อื่นในแอป
              // ใช้กันอยู่แล้ว) เป็นตัวบอกสถานะแทน อ่านง่ายกว่าและไม่แตกที่
              // ขนาดเล็ก
              <Button
                variant="ghost"
                size="icon-sm"
                className={cn(
                  "shrink-0 rounded-full transition-colors",
                  isWatching
                    ? "bg-[var(--brand-green-dark)]/12 text-[var(--brand-green-dark)] hover:bg-[var(--brand-green-dark)]/20"
                    : "text-[var(--ink-soft)] hover:bg-[var(--bg-soft)] hover:text-[var(--ink)]"
                )}
                title={isWatching ? "เลิกติดตามงานนี้" : "ติดตามงานนี้"}
                aria-label={isWatching ? "เลิกติดตามงานนี้" : "ติดตามงานนี้"}
                onClick={() => toggleWatcher(task.id, viewingAsUserId)}
              >
                <Eye className="h-4 w-4" strokeWidth={isWatching ? 2.5 : 2} />
              </Button>
            )}
            {canEditMain && (
              <Button
                variant="ghost"
                size="icon-sm"
                className="text-[var(--ink-soft)] hover:bg-red-50 hover:text-[var(--chart-red)]"
                title="ลบงาน"
                aria-label="ลบงาน"
                onClick={() => setConfirmDeleteOpen(true)}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            )}
          </div>
          <DialogTitle className="sr-only">{task.title}</DialogTitle>
          {/* Editable title (creator only) — staged in draftTitle, see saveMainFields */}
          <Input
            value={draftTitle}
            onChange={(e) => setDraftTitle(e.target.value)}
            disabled={!canEditMain}
            title={!canEditMain ? lockedTitle : undefined}
            className="text-lg font-semibold border-0 border-b border-transparent hover:border-[var(--line)] focus-visible:border-[var(--brand-green)] rounded-none px-0 shadow-none focus-visible:ring-0 disabled:opacity-100 disabled:cursor-default"
          />
        </DialogHeader>
        {viewOnly && (
          <p className="m-0 shrink-0 border-b border-[var(--line)] bg-[#eaeef5] px-6 py-2 text-xs text-[var(--brand-navy)]">
            ดูอย่างเดียว — คุณไม่ได้อยู่ในงานนี้ จึงเปลี่ยนสถานะ ติ๊ก หรือคอมเมนต์ไม่ได้
          </p>
        )}

        {/* Two-pane body, MS-Planner-style: task details on the left, a
            persistent comments/chat rail on the right — stacked on small
            screens since there's no room for two columns there. */}
        <div className="flex-1 flex flex-col md:flex-row overflow-hidden min-h-0">
        <div className={cn("flex-1 overflow-y-auto px-6 py-5 space-y-5 min-w-0 min-h-0", chatExpanded && "md:hidden")}>
          {/* เปิดจากโพสต์/ความคิดเห็น/แชท — กดกลับไปดูต้นทาง */}
          {task.source && (
            <Link
              href={task.source.link}
              onClick={() => onOpenChange(false)}
              className="flex items-center gap-2 rounded-lg border border-[#d5dbe6] bg-[#eaeef5] px-3 py-2 text-xs text-[var(--brand-navy)] hover:bg-[#dfe5ef]"
            >
              <CornerUpLeft className="h-3.5 w-3.5 shrink-0" />
              <span className="min-w-0 flex-1 truncate">สร้างจาก {task.source.label}</span>
              <span className="shrink-0 font-semibold">ไปดูต้นทาง</span>
            </Link>
          )}
          {/* ดูอย่างเดียว: ปิดปุ่ม/ช่องกรอกตั้งแต่รายละเอียดถึงเช็คลิสต์ (ไฟล์แนบด้านล่างยังกดเปิดดูได้) */}
          <fieldset disabled={viewOnly} className="m-0 min-w-0 space-y-5 border-0 p-0">
          {/* Editable description (creator only) — staged in draftDescription */}
          <div className="space-y-1">
            <Label className="text-xs text-[var(--ink-soft)]">รายละเอียด</Label>
            <Textarea
              value={draftDescription}
              onChange={(e) => setDraftDescription(e.target.value)}
              rows={3}
              placeholder="เพิ่มรายละเอียดงาน..."
              className="resize-none disabled:opacity-100 disabled:cursor-default"
              disabled={!canEditMain}
              title={!canEditMain ? lockedTitle : undefined}
            />
            {canEditMain && mainFieldsDirty && (
              <div className="flex items-center justify-end gap-2 pt-0.5">
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setDraftTitle(task.title);
                    setDraftDescription(task.description);
                  }}
                >
                  ยกเลิก
                </Button>
                <Button size="sm" className="bg-[var(--brand-green)] hover:bg-[var(--brand-green-dark)] text-[var(--ink)] hover:text-white" onClick={saveMainFields}>
                  บันทึกชื่อ/รายละเอียด
                </Button>
              </div>
            )}
          </div>

          {/* A group task's completion is derived from each person's own
              checklist section below — no separate manual toggle here
              anymore, the checklist itself is the completion surface. */}
          {isShared && iAmAssignee && task.status !== "done" && (() => {
            // ข้อความตามกติกาปิดงาน — "คนใดคนหนึ่ง" ไม่ต้องรอคนอื่น ใครครบก่อนงานปิดเลย
            const hasOwnItems = task.checklist.some((c) => c.ownerId === viewingAsUserId);
            const hasSharedItems = task.checklist.some(isSharedItem);
            const how = hasSharedItems
              ? hasOwnItems
                ? "ติ๊กเช็คลิสต์ของคุณ และข้อช่วยกันทำ (ใครติ๊กก็ได้) ให้ครบ"
                : "ช่วยกันติ๊กข้อช่วยกันทำ (ใครติ๊กก็ได้) ให้ครบ"
              : hasOwnItems
                ? "ติ๊กเช็คลิสต์ของคุณด้านล่างให้ครบ"
                : "ติ๊กช่องที่ชื่อคุณในเช็คลิสต์ด้านล่าง";
            return (
              <div className="rounded-lg border border-[var(--line)] bg-[var(--bg-soft)] p-3">
                <p className="text-xs font-medium text-[var(--ink-soft)]">
                  {task.completionRule === "shared"
                    ? `ช่วยกันทำ — ใครในงานติ๊กข้อไหนก็ได้ ครบทุกข้อแล้วงานปิด (${task.checklist.filter((c) => c.done).length}/${task.checklist.length} ข้อ)`
                    : task.completionRule === "any"
                    ? `ปิดงานเมื่อคนใดคนหนึ่งเสร็จ — ${how} งานปิดทันที ไม่ต้องรอคนอื่น`
                    : `${completedCount}/${task.assigneeIds.length} คนเสร็จแล้ว — ${how} เพื่อปิดส่วนของคุณ (งานปิดเมื่อครบทุกคน)`}
                </p>
              </div>
            );
          })()}

          {/* Status + priority */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label className="text-xs text-[var(--ink-soft)]">สถานะ</Label>
              {/* A shared task's "เสร็จสิ้น" is only ever reached automatically
                  once every assignee marks their own part done (see the
                  ผู้รับผิดชอบ list above) — letting this dropdown set/unset
                  "done" directly on a shared task bypassed that and could
                  leave completedAssigneeIds and status disagreeing (e.g.
                  everyone marked done but the status got forced back to
                  "กำลังทำ" here without any assignee's completion actually
                  changing). So for a shared task: "done" isn't a selectable
                  option here, and once it IS done, the dropdown locks —
                  revising the due date (see "แก้ไขกำหนดส่ง" further down) is the
                  only sanctioned way back to "กำลังทำ". */}
              <Select
                value={task.status}
                onValueChange={(v) => {
                  if (!v) return;
                  if (v === "done" && !isTaskFullyDone(task.assigneeIds, task.checklist, task.completionRule, task.completedAssigneeIds)) {
                    toast.error(`ยังติ๊ก checklist ไม่ครบ ${remainingChecklistCount(task.checklist)} ข้อ — ทำให้ครบก่อนถึงจะปิดงานได้`);
                    return;
                  }
                  moveTask(task.id, v as TaskStatus);
                }}
                disabled={isShared && task.status === "done" && task.checklist.length > 0}
              >
                <SelectTrigger className="w-full" title={isShared && task.status === "done" ? "งานนี้มีผู้รับผิดชอบหลายคน — กด \"แก้ไขกำหนดส่ง\" ด้านล่างเพื่อแก้ไขแทน" : undefined}>
                  <SelectValue>
                    <span className="flex items-center gap-2">
                      <span className={cn("h-2 w-2 rounded-full", statusMeta[task.status]?.dot)} />
                      {statusMeta[task.status]?.label}
                    </span>
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {taskStatusOrder
                    .filter((s) => !isShared || s !== "done" || task.checklist.length === 0)
                    .map((s) => (
                      <SelectItem key={s} value={s}>
                        <span className="flex items-center gap-2">
                          <span className={cn("h-2 w-2 rounded-full", statusMeta[s].dot)} />
                          {statusMeta[s].label}
                        </span>
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>

            </div>
            <div className="space-y-1.5">
              <Label className="text-xs text-[var(--ink-soft)]">ความสำคัญ</Label>
              <Select
                value={task.priority}
                onValueChange={(v) => v && setPriority(task.id, v as TaskPriority, viewingAsUserId)}
                disabled={!canEditMain}
              >
                <SelectTrigger className="w-full" title={!canEditMain ? lockedTitle : undefined}>
                  <SelectValue>{priorityMeta[task.priority]?.label}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {taskPriorityOrder.map((p) => (
                    <SelectItem key={p} value={p}>{priorityMeta[p].label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {/* Sign-off — separate from "สถานะ" itself: a done task still needs
              someone (CEO or a head of a department the task touches — see
              canReviewTask, deliberately narrower than canEditMain so a plain
              assigner can't review their own assignment) to glance at it and
              confirm it's actually finished, not just trust whoever ticked
              the last checklist box. Purely informational, doesn't affect
              status/scoring — resets whenever the task leaves "เสร็จสิ้น"
              (see the field's own doc). */}
          {/* งานส่วนตัวไม่มีใครต้องตรวจ — เสร็จ = เสร็จสิ้น (isAwaitingReview) */}
          {task.status === "done" && !isPersonalTask(task) && (
            <div className="space-y-2">
              <div
                className={cn(
                  "flex items-center justify-between gap-2 rounded-lg px-3 py-2",
                  // Light green while waiting on sign-off, darker green once
                  // reviewed — same "รอตรวจสอบ → เสร็จสิ้น" two-tone as the
                  // board's own "รอตรวจสอบ" column and the card's badge
                  // (task-card.tsx), so this reads as the same state everywhere
                  // instead of inventing its own color language on this sheet.
                  task.reviewedBy ? "bg-[var(--accent)]" : "bg-[color-mix(in_srgb,var(--chart-green)_10%,var(--mix-paper,white))]"
                )}
              >
                <span
                  className="flex items-center gap-1.5 text-xs font-medium"
                  style={{ color: task.reviewedBy ? "var(--brand-green-dark)" : "var(--chart-green)" }}
                >
                  {task.reviewedBy ? <Check className="h-3.5 w-3.5" /> : <Clock className="h-3.5 w-3.5" />}
                  {task.reviewedBy ? `ตรวจแล้วโดย ${getUser(task.reviewedBy)?.name ?? "—"}` : "รอตรวจสอบ"}
                </span>
                {!task.reviewedBy && canReview && !rejecting && (
                  <div className="flex items-center gap-1.5">
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-7 text-xs border-[var(--chart-red)] text-[var(--chart-red-dark)] hover:bg-red-50 pointer-coarse:h-11 pointer-coarse:px-4"
                      onClick={() => setRejecting(true)}
                    >
                      <X className="h-3.5 w-3.5" /> ไม่ผ่าน
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-7 text-xs border-[var(--brand-green)] text-[var(--brand-green-dark)] hover:bg-[var(--accent)] pointer-coarse:h-11 pointer-coarse:px-4"
                      onClick={() => markReviewed(task.id, viewingAsUserId)}
                    >
                      <Check className="h-3.5 w-3.5" /> ผ่าน
                    </Button>
                  </div>
                )}
              </div>

              {!task.reviewedBy && canReview && rejecting && (
                <div className="rounded-lg border border-[var(--line)] p-2.5 space-y-2">
                  {isShared && (
                    <div className="space-y-1">
                      <Label className="text-xs">
                        {rejectAnyRule ? "ส่งกลับทุกคน (งานนี้ปิดเมื่อคนใดคนหนึ่งเสร็จ)" : "ส่งกลับให้แก้ไข — ติ๊กออกคนที่ผ่านแล้ว"}
                      </Label>
                      <div className="space-y-1">
                        {task.assigneeIds.map((uid) => {
                          const picked = rejectAnyRule || !rejectPassed.includes(uid);
                          return (
                            <div key={uid} className="flex min-h-8 items-center gap-2">
                              {!rejectAnyRule && (
                                <input
                                  type="checkbox"
                                  checked={picked}
                                  onChange={(e) =>
                                    setRejectPassed((cur) => (e.target.checked ? cur.filter((id) => id !== uid) : [...cur, uid]))
                                  }
                                  aria-label={`ส่งงานของ ${displayName(uid)} กลับให้แก้ไข`}
                                  className="accent-[var(--chart-red)]"
                                />
                              )}
                              <span className={cn("flex-1 truncate text-xs", !picked && "text-[var(--ink-soft)]")}>{displayName(uid)}</span>
                              {!picked ? (
                                <span className="text-[11px] text-[var(--ink-soft)]">ผ่านแล้ว — ไม่ต้องแก้</span>
                              ) : rejectSplit ? (
                                <DatePickerField
                                  className="w-[150px]"
                                  value={rejectPersonDates[uid] ?? ""}
                                  minDate={rejectPersonMin(uid)}
                                  maxDate={maxRejectDate}
                                  onChange={(v) => setRejectPersonDates((cur) => ({ ...cur, [uid]: v }))}
                                />
                              ) : null}
                            </div>
                          );
                        })}
                      </div>
                      <label className="flex w-fit cursor-pointer select-none items-center gap-1.5 text-xs text-[var(--ink-soft)]">
                        <input
                          type="checkbox"
                          checked={rejectSplit}
                          onChange={(e) => toggleRejectSplit(e.target.checked)}
                          className="accent-[var(--brand-green)]"
                        />
                        กำหนดส่งแยกรายคน
                      </label>
                    </div>
                  )}
                  {(!isShared || !rejectSplit) && (
                    <div className="space-y-1">
                      <Label className="text-xs">{isShared ? "กำหนดส่งใหม่ (ใช้กับทุกคนที่ส่งกลับ)" : "กำหนดส่งใหม่"}</Label>
                      <DatePickerField value={rejectDate} minDate={minRejectDate} maxDate={maxRejectDate} onChange={setRejectDate} />
                    </div>
                  )}
                  <div className="space-y-1">
                    <Label htmlFor="reject-reason" className="text-xs">เหตุผลที่ไม่ผ่าน</Label>
                    <Textarea
                      id="reject-reason"
                      rows={2}
                      value={rejectReason}
                      onChange={(e) => setRejectReason(e.target.value)}
                      placeholder="เช่น ข้อมูลยังไม่ครบ ต้องแก้ตรงไหนก่อนส่งใหม่?"
                    />
                  </div>
                  <div className="flex gap-2 justify-end">
                    <Button size="sm" variant="ghost" onClick={closeReject}>ยกเลิก</Button>
                    <Button
                      size="sm"
                      className="bg-[var(--chart-red)] hover:bg-[var(--chart-red-dark)] text-white"
                      onClick={submitReject}
                      disabled={!rejectValid}
                    >
                      ยืนยันไม่ผ่าน
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Assignees (add / remove — creator only) */}
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <Label className="text-xs text-[var(--ink-soft)]">ผู้รับผิดชอบ ({assignees.length})</Label>
              {isShared && assignees.length > 1 && (
                <>
                  <span
                    className="rounded-full border border-[var(--line)] bg-[var(--bg-soft)] px-2 py-0.5 text-[10px] font-medium text-[var(--ink-soft)]"
                    title={
                      task.completionRule === "shared"
                        ? "ใครในงานติ๊กข้อไหนก็ได้ ติ๊กครบทุกข้อแล้วงานปิด"
                        : task.completionRule === "any"
                        ? "ใครทำส่วนของตัวเองครบก่อน งานปิดทันที"
                        : "ทุกคนต้องทำส่วนของตัวเองครบ งานถึงจะปิด"
                    }
                  >
                    ปิดงานเมื่อ: {task.completionRule === "shared" ? "ช่วยกันทำ (ครบทุกข้อ)" : task.completionRule === "any" ? "คนใดคนหนึ่งเสร็จ" : "ครบทุกคน"}
                  </span>
                  <span className="text-[10px] text-[var(--ink-soft)]">
                    เสร็จแล้ว {completedCount}/{assignees.length} คน
                  </span>
                </>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5 items-center">
              {(() => {
                const ASSIGNEES_COLLAPSED_COUNT = 10;
                const visible = assigneesExpanded ? assignees : assignees.slice(0, ASSIGNEES_COLLAPSED_COUNT);
                const hiddenCount = assignees.length - visible.length;
                return (
                  <>
                    {visible.map((a) => {
                      const done = isShared && completedAssigneeIdsOf(task).includes(a!.id);
                      const isMe = a!.id === viewingAsUserId;
                      return (
                        <span
                          key={a!.id}
                          className={cn(
                            "flex items-center gap-1.5 rounded-full pl-0.5 pr-1 py-0.5 group",
                            isShared ? (done ? "bg-green-50" : "bg-[var(--bg-soft)]") : "bg-[var(--bg-soft)]"
                          )}
                        >
                          <div className="relative shrink-0">
                            <Avatar className="h-5 w-5">
                              <AvatarImage src={a!.avatarUrl ?? undefined} alt={a!.name} />
                              <AvatarFallback className="text-[9px] bg-[var(--accent)] text-[var(--brand-green-dark)]">{a!.avatar}</AvatarFallback>
                            </Avatar>
                            {done && (
                              <span className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full bg-[var(--chart-green)] ring-2 ring-white flex items-center justify-center">
                                <Check className="h-1.5 w-1.5 text-white" strokeWidth={4} />
                              </span>
                            )}
                          </div>
                          <span className="text-xs truncate max-w-[100px]">{a!.name}</span>
                          {/* Head is a label only — no effect on edit/see rights, just marks
                              who's the point person on a group task. Only meaningful once
                              there's more than one assignee to pick among. Re-picking it
                              carries real weight (accountability/scoring follow the lead),
                              so — unlike every other field on this sheet, gated by the wider
                              canEditMain (creator/dept head/owner) — this one is CEO-only and
                              always confirmed, never a bare click. */}
                          {isShared && (
                            owner ? (
                              <button
                                onClick={() => {
                                  if (task.mainAssigneeId === a!.id) return;
                                  setMainAssigneeTarget({ id: a!.id, name: a!.name });
                                }}
                                className={cn(
                                  "shrink-0",
                                  task.mainAssigneeId === a!.id ? "text-amber-500" : "text-[var(--ink-soft)] opacity-0 group-hover:opacity-100 hover:text-amber-500"
                                )}
                                aria-label={task.mainAssigneeId === a!.id ? `${a!.name} เป็นหัวหน้าหลักอยู่แล้ว` : `ตั้ง ${a!.name} เป็นหัวหน้าหลัก`}
                                title={task.mainAssigneeId === a!.id ? "หัวหน้าหลัก" : `ตั้งเป็นหัวหน้าหลัก (เฉพาะ ${ceo})`}
                              >
                                <Star className="h-3 w-3" fill={task.mainAssigneeId === a!.id ? "currentColor" : "none"} />
                              </button>
                            ) : task.mainAssigneeId === a!.id ? (
                              <Star className="h-3 w-3 text-amber-500 shrink-0" fill="currentColor" aria-label="หัวหน้าหลัก" />
                            ) : null
                          )}
                          {/* Read-only here — marking YOUR OWN part done lives in the
                              dedicated "ส่วนของฉัน" field above, not here, so there's
                              one obvious place to do it instead of two. */}
                          {isShared && (
                            <span className={cn("text-[10px] shrink-0", done ? "text-[var(--brand-green-dark)] font-medium" : "text-[var(--ink-soft)]")}>
                              {isMe && done ? "ฉันเสร็จแล้ว" : isMe ? "ฉันยังไม่เสร็จ" : done ? "เสร็จแล้ว" : "ยังไม่เสร็จ"}
                            </span>
                          )}
                          {canEditMain && (() => {
                            const isLastAssignee = assignees.length === 1;
                            const locked = !isLastAssignee && removingAssigneeWouldLockMeOut(assignees.filter((x) => x!.id !== a!.id).map((x) => x!.id));
                            const blocked = isLastAssignee || locked;
                            return (
                              <button
                                onClick={() => !blocked && toggleAssignee(a!.id)}
                                disabled={blocked}
                                className={cn("px-0.5", blocked ? "text-[var(--ink-soft)] opacity-40 cursor-not-allowed" : "text-[var(--ink-soft)] hover:text-[var(--chart-red)]")}
                                aria-label={`นำ ${a!.name} ออกจากผู้รับผิดชอบ`}
                                title={
                                  isLastAssignee
                                    ? "นำออกไม่ได้ — งานต้องมีผู้รับผิดชอบอย่างน้อย 1 คน"
                                    : locked
                                      ? "นำออกไม่ได้ — จะทำให้คุณแก้/เห็นงานนี้เองไม่ได้อีก"
                                      : undefined
                                }
                              >
                                <X className="h-3 w-3" />
                              </button>
                            );
                          })()}
                        </span>
                      );
                    })}
                    {(hiddenCount > 0 || assigneesExpanded) && assignees.length > ASSIGNEES_COLLAPSED_COUNT && (
                      <button
                        onClick={() => setAssigneesExpanded((v) => !v)}
                        className="text-xs font-medium text-[var(--brand-green-dark)] hover:underline px-1"
                      >
                        {assigneesExpanded ? "ย่อกลับ" : `+${hiddenCount} คน`}
                      </button>
                    )}
                  </>
                );
              })()}
              {canEditMain && (
              <Popover>
                <PopoverTrigger
                  render={
                    <button className="flex items-center gap-1 rounded-full border border-dashed border-[var(--line)] px-2 py-1 text-xs text-[var(--ink-soft)] hover:border-[var(--brand-green)] hover:text-[var(--brand-green-dark)]">
                      <UserPlus className="h-3.5 w-3.5" /> เพิ่มคน
                    </button>
                  }
                />
                <PopoverContent align="start" className="w-64 p-1 max-h-64 overflow-y-auto">
                  {users.map((u) => {
                    const selected = task.assigneeIds.includes(u.id);
                    return (
                      <button
                        key={u.id}
                        onClick={() => toggleAssignee(u.id)}
                        className="w-full flex items-center gap-2 px-2 py-1.5 rounded-md hover:bg-[var(--bg-soft)] text-left"
                      >
                        <span className={cn("h-4 w-4 rounded border flex items-center justify-center shrink-0", selected ? "bg-[var(--brand-green)] border-[var(--brand-green)]" : "border-[var(--line)]")}>
                          {selected && <Check className="h-3 w-3 text-white" />}
                        </span>
                        <Avatar className="h-6 w-6">
                          <AvatarImage src={u.avatarUrl ?? undefined} alt={u.name} />
                          <AvatarFallback className="text-[9px] bg-[var(--bg-soft)]">{u.avatar}</AvatarFallback>
                        </Avatar>
                        <span className="flex-1 text-sm truncate">{u.name}</span>
                        <span className="text-[10px] text-[var(--ink-soft)] shrink-0">{getDepartment(u.departmentId)?.name}</span>
                      </button>
                    );
                  })}
                </PopoverContent>
              </Popover>
              )}
            </div>
          </div>

          {/* Assigned by (read-only) + departments (auto) */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-[var(--ink-soft)] bg-[var(--bg-soft)] rounded-lg px-3 py-2">
            <span className="flex items-center gap-1.5">
              มอบหมายโดย
              {/* Who assigned this task is a fixed historical fact, not an
                  editable field — changing it after the fact would rewrite
                  who's actually responsible/who has edit rights over the
                  task (see canEditRecord), so nobody gets a picker here.
                  Deliberately plain text, not a bordered pill — a pill here
                  reads as a button and invites clicking something that does
                  nothing. */}
              <span className="flex items-center gap-1.5">
                <Avatar className="h-5 w-5">
                  <AvatarImage src={assignedBy?.avatarUrl ?? undefined} alt={assignedBy?.name} />
                  <AvatarFallback className="text-[8px] bg-[var(--accent)] text-[var(--brand-green-dark)]">{assignedBy?.avatar}</AvatarFallback>
                </Avatar>
                <span className="font-medium text-[var(--ink)]">{assignedBy?.name}</span>
              </span>
            </span>
            <span className="flex items-center gap-1.5">
              <Building2 className="h-3.5 w-3.5" />
              <span className="font-medium text-[var(--ink)]">{departmentNames.join(", ")}</span>
            </span>
          </div>

          {/* ใครเอาใครออก/เพิ่มใครเข้า — ไม่มีประวัติก็ไม่แสดง */}
          <AssigneeHistory taskId={task.id} />

          {/* Dates (start date: creator only) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label className="text-xs text-[var(--ink-soft)] flex items-center gap-1"><Calendar className="h-3 w-3" /> วันเริ่มต้น</Label>
              {canEditMain ? (
                <DatePickerField
                  value={toDateInput(task.startDate)}
                  onChange={(v) => setStartDate(task.id, new Date(v).toISOString(), viewingAsUserId)}
                />
              ) : (
                <div className="flex items-center h-9 px-1 text-sm">{formatDate(task.startDate)}</div>
              )}
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs text-[var(--ink-soft)] flex items-center gap-1"><Calendar className="h-3 w-3" /> กำหนดส่ง</Label>
              {/* R8 — the deadline date itself only moves through the
                  reason-required "revise" flow below (a real audit trail
                  for something everyone downstream relies on). The time is
                  just reminder-sweep timing (see reminder-sweep.ts) with no
                  such stakes, so it's editable inline instead. */}
              <div className="flex items-center gap-1.5 h-9 px-1 text-sm">
                {groupDueLabel(task) ?? formatDate(task.dueDate)}
                {/* ช่อง "เวลา" เอาออกแล้ว (ผู้ใช้ขอ 18/10/2569 — ตอนสร้างงานก็ไม่มีแล้ว) · งานเก่าที่เคยตั้งเวลาไว้
                    ยังโชว์ให้ลบออกได้ ไม่งั้นเวลาค้างอยู่แบบมองไม่เห็น (มีผลกับการนับส่งทันเวลา) */}
                {canEditMain && !!task.dueTime && (
                  <TimePickerField
                    value={task.dueTime ?? ""}
                    onChange={(v) => setDueTime(task.id, v, viewingAsUserId)}
                    className="w-[110px] h-7 shrink-0 ml-auto"
                    aria-label="เวลากำหนดส่ง (ไม่บังคับ)"
                    title="เวลากำหนดส่ง (ไม่บังคับ) — ใช้ตั้งแจ้งเตือนล่วงหน้าเป็นชั่วโมง/นาทีได้"
                  />
                )}
              </div>
            </div>
          </div>

          {/* Group task: per-assignee due dates now live in "ประวัติการแก้ไข
              กำหนดส่ง" below instead of here — editing and the log of what
              changed used to sit in two different places on the sheet, which
              made the log easy to miss right after making an edit. */}

          {/* เจ้าของระบบคืนคะแนนทุกการหักของงานนี้แล้ว (= ตัดสินว่าเป็นความผิดพลาด ไม่ใช่คนส่งช้า) ⇒ ไม่ขึ้นป้าย
              ข้อมูล missedDeadlineOnce ยังเก็บไว้เหมือนเดิม (ตัวหักคะแนนใช้) — ซ่อนแค่ป้าย (ผู้ใช้ 30/10/2569) */}
          {task.missedDeadlineOnce && !allDocksWaived(task) && (
            <Badge variant="secondary" className="w-fit text-[10px] font-normal bg-red-50 text-[var(--chart-red)] gap-1">
              <History className="h-3 w-3" /> เลยกำหนด
            </Badge>
          )}

          <Separator />

          {task.project && (
            <>
              <TaskProjectInfo task={task} />
              {isSoloProjectTask(task) && (
                <p className="m-0 flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--ink-soft)]" data-testid="solo-project-hint">
                  <SoloProjectBadge task={task} />
                  {SOLO_PROJECT_HINT.replace(/^งานส่วนตัวในโปรเจกต์ /, "")}
                </p>
              )}
              <Separator />
            </>
          )}

          <SubtasksSection task={task} />

          {task.recurrence && (
            <>
              <div className="space-y-2">
                <h4 className="text-sm font-semibold">ทำซ้ำ</h4>
                <TaskRecurrenceSection
                  task={task}
                  canManage={canManageSeries(task, viewingAsUserId, owner, canEditMain)}
                  actorId={viewingAsUserId}
                  onLeave={() => onOpenChange(false)}
                />
              </div>
              <Separator />
            </>
          )}

          {/* Missed-deadline dock — a status, not a sticker. Every task is
              docked automatically the instant it goes overdue, nothing for
              a lead to click. An existing penalty always shows (see
              canSeePenaltyStatus); an offer to (re)dock one only shows to a
              viewer who could actually act on it. */}
          {!isShared && canSeePenaltyStatus(task, viewingAsUserId) && (
            <>
              <div className="space-y-2">
                <h4 className="text-sm font-semibold">สถานะการหักคะแนน</h4>
                <p className="text-[11px] text-[var(--ink-soft)]">งานนี้กำหนดส่งตรงเวลา — เลยกำหนดจะหักคะแนนอัตโนมัติ</p>
                <PenaltyChip task={task} className="h-7 text-xs px-2.5" />
              </div>
              <Separator />
            </>
          )}

          {/* Group task: each assignee is judged (and docked) against their
              own effective due date — see task-penalty-sweep.ts — so the
              dock shows per person instead of one chip for the whole task. */}
          {isShared && Object.keys(task.penalties ?? {}).length > 0 && (
            <>
              <div className="space-y-2">
                <h4 className="text-sm font-semibold">สถานะการหักคะแนน (รายคน)</h4>
                <div className="space-y-1">
                  {Object.entries(task.penalties ?? {}).map(([uid, p]) => (
                    <div key={uid} className="flex items-center justify-between text-xs rounded-lg bg-[var(--bg-soft)] px-3 py-1.5">
                      <span className="font-medium">{displayName(uid)}</span>
                      {p.waived ? (
                        <span className="font-semibold text-emerald-700" title={`เหตุผล: ${p.waived.reason}`}>
                          คืนคะแนนแล้ว +{Math.abs(p.points)}
                        </span>
                      ) : (
                        <span className="flex items-center gap-1">
                          <span className="text-[var(--chart-red)] font-semibold">−{Math.abs(p.points)} คะแนน</span>
                          <MemberPenaltyWaiveButton task={task} userId={uid} name={displayName(uid)} />
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              </div>
              <Separator />
            </>
          )}

          {/* Reactions / sticker scoring — อีโมจิธรรมดาด้านบนใครก็กดได้ ไม่มี
              ผลคะแนน ใช้ชมให้กำลังใจเบื้องต้น ("อยากมีสติกเกอร์ธรรมดา...เอา
              ไว้ชมให้กำลังใจเบื้องต้น") ส่วนสติกเกอร์มีผลต่อคะแนนด้านล่าง
              ยังคงจำกัดเฉพาะ owner (CEO) เหมือนเดิม — คนอื่นเห็นแต่กดไม่ได้ */}
          <div className="space-y-3">
            <h4 className="text-sm font-semibold">ให้สติกเกอร์งานนี้</h4>

            {/* แถวเดียวกับรีแอคชันในหน้ารายงาน/แชท (ReactionPicker): ใช้ล่าสุด 3 ตัวขึ้นหน้าแถวเสมอ ตามด้วยใช้บ่อย
                "…" กางอีโมจิชุดเต็ม — เดิมแถวนี้เรียงแค่ใช้บ่อยจาก 38 ตัวของหน้านี้ ตัวที่เพิ่งใช้ไม่ขึ้นหน้า */}
            <ReactionPicker
              quick={sortedPlainEmojis.slice(0, PLAIN_EMOJI_COLLAPSED_COUNT)}
              exclude={stickers.map((st) => st.emoji)}
              isActive={(emoji) => (task.emojiReactions?.[emoji] ?? []).includes(viewingAsUserId)}
              onPick={(emoji) => {
                toggleEmojiReaction(task.id, emoji, viewingAsUserId);
                bumpStickerUsage(`emoji:${emoji}`);
              }}
              buttonClassName="h-8 w-8 text-base"
              activeClassName="bg-[var(--accent)]"
            />
            {activeEmojiReactions.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {activeEmojiReactions.map(([emoji, ids]) => (
                  <span key={emoji} className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-soft)] px-2 py-0.5 text-xs">
                    <span>{emoji}</span>
                    <span className="text-[var(--ink-soft)] tabular-nums">{ids.length}</span>
                  </span>
                ))}
              </div>
            )}

            {owner && (
              stickerEditorOpen ? (
                <div className="rounded-md bg-[var(--bg-soft)] p-2 flex flex-col gap-2 max-h-[420px] overflow-y-auto">
                  <div className="flex items-center justify-between px-1">
                    <p className="text-xs font-semibold">แก้ไขสติกเกอร์คะแนน</p>
                    <button
                      type="button"
                      onClick={() => setStickerEditorOpen(false)}
                      className="h-6 w-6 flex items-center justify-center rounded hover:bg-white text-[var(--ink-soft)]"
                      aria-label="ปิด"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <StickerManagerPanel viewingAsUserId={viewingAsUserId} compact onSaved={() => setStickerEditorOpen(false)} />
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-1.5">
                  {sortedPickableStickers.map((s) => (
                    <Tooltip key={s.id}>
                      <TooltipTrigger
                        render={
                          <button
                            onClick={() => {
                              handleReact(s);
                              bumpStickerUsage(`sticker:${s.id}`);
                            }}
                            className="flex items-center gap-1 rounded-full border border-[var(--line)] bg-white pl-2 pr-2.5 py-1 text-sm hover:border-[var(--brand-green)] hover:bg-[var(--accent)] transition-colors"
                          >
                            <span>{s.emoji}</span>
                            <span className="text-xs text-[var(--ink-soft)]">{s.label}</span>
                          </button>
                        }
                      />
                      <TooltipContent>{s.points > 0 ? `+${s.points}` : s.points} คะแนน</TooltipContent>
                    </Tooltip>
                  ))}
                  {/* กดแล้วเปิดตัวแก้ไขสติกเกอร์คะแนนแบบเต็มฝังในหน้านี้เลย —
                      "กดแก้คะแนนได้แบบของสติกเกอด้วยนะ" เหมือนที่ทำในหน้ารายงาน */}
                  <button
                    type="button"
                    onClick={() => setStickerEditorOpen(true)}
                    className="h-8 w-8 flex items-center justify-center rounded-full border border-dashed border-[var(--line)] text-[var(--ink-soft)] hover:bg-[var(--bg-soft)]"
                    aria-label="เพิ่ม/แก้ไขสติกเกอร์ที่มีผลต่อคะแนน"
                    title="เพิ่ม/แก้ไขสติกเกอร์"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </div>
              )
            )}

            {task.reactions.length > 0 && (
              <div className="space-y-1.5">
                {task.reactions.map((r) => {
                  const sticker = stickers.find((s) => s.id === r.stickerId);
                  const by = getUser(r.byUserId);
                  const canRemove = canRemoveReaction(r.byUserId, task.departmentIds, viewingAsUserId);
                  return (
                    <div key={r.id} className="flex items-center gap-2.5 text-sm rounded-lg bg-[var(--bg-soft)] px-3 py-2">
                      <span className="text-base">{sticker?.emoji ?? "🏷️"}</span>
                      <div className="min-w-0 flex-1">
                        {task.taskMode === "group" ? (
                          <>
                            {/* งานกลุ่ม: อิโมจิ + ชื่อคนที่ได้รับ (รายคน) หรือ "ทั้งกลุ่ม" */}
                            <p className="truncate">
                              <span className="font-medium">{reactionTargetLabel(r, (id) => getUser(id)?.name)}</span>{" "}
                              <span className="text-[var(--ink-soft)]">· {sticker?.label ?? "สติกเกอร์"}</span>
                            </p>
                            <p className="truncate text-[10px] text-[var(--ink-soft)]">
                              ติดโดย {by?.name} · <TimeAgo date={r.createdAt} />
                            </p>
                          </>
                        ) : (
                          <>
                            <p className="truncate">
                              <span className="font-medium">{by?.name}</span>{" "}
                              <span className="text-[var(--ink-soft)]">ติด{sticker?.label ?? "สติกเกอร์"}</span>
                            </p>
                            <TimeAgo date={r.createdAt} className="text-[10px] text-[var(--ink-soft)] block" />
                          </>
                        )}
                      </div>
                      {sticker && sticker.points !== 0 && (
                        <span className={cn("text-xs font-semibold tabular-nums", sticker.points < 0 ? "text-[var(--chart-red)]" : "text-[var(--brand-green-dark)]")}>
                          {sticker.points > 0 ? `+${sticker.points}` : sticker.points}
                        </span>
                      )}
                      {canRemove && (
                        <button
                          onClick={() =>
                            setStickerUndo({
                              sticker,
                              name: task.taskMode === "group" ? reactionTargetLabel(r, (id) => getUser(id)?.name) : "ผู้รับผิดชอบ",
                              run: () => removeReaction(task.id, r.id),
                            })
                          }
                          className="text-[var(--ink-soft)] hover:text-[var(--chart-red)]" aria-label="ลบสติกเกอร์">
                          <X className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <Separator />

          {/* Revision tracking — the whole-task "แก้ไขกำหนดส่ง" button/form
              only applies to a single shared due date, which doesn't make
              sense once a group task has per-assignee due dates — editing
              those happens right below instead, either one person at a time
              or all at once, in the same place as their own history so
              there's no separate section to go hunting for. */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-semibold flex items-center gap-1.5">
                <History className="h-4 w-4" /> ประวัติการแก้ไขกำหนดส่ง
              </h4>
              {!isShared && !revising && canReviseDueDirect && (
                <Button size="sm" variant="outline" onClick={() => setRevising(true)}>แก้ไขกำหนดส่ง</Button>
              )}
              {canRequestDueDate && !myPendingDueRequest && !requesting && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setRequesting(true);
                    setRequestDate("");
                    setRequestReason("");
                    // ค่าเริ่มต้นตามแบบงานกลุ่ม (เปลี่ยนได้เสมอ — ผู้ใช้ 29/10/2569): ช่วยกันทำ (ใครเสร็จก็ปิด) = ทั้งกลุ่ม ·
                    // แยกกันทำ (ทุกคนต้องเสร็จส่วนตัวเอง — ค่าเดิม "all") = เฉพาะฉัน
                    setRequestFor(task.completionRule === "any" || task.completionRule === "shared" ? null : [viewingAsUserId]);
                  }}
                >
                  ขอเลื่อนกำหนดส่ง
                </Button>
              )}
              {isShared && canReviseDueDirect && (
                <div className="flex items-center gap-1.5">
                  {!perPersonRevising && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setPerPersonRevising(true);
                        const firstId = task.assigneeIds[0] ?? "";
                        setPerPersonTargetId(firstId);
                        setPerPersonDate(toDateInput(task.assigneeDueDates?.[firstId] ?? task.dueDate));
                      }}
                    >
                      แก้ไขกำหนดส่ง
                    </Button>
                  )}
                  {!bulkRevising && (
                    <Button size="sm" variant="outline" onClick={() => { setBulkRevising(true); setBulkDate(toDateInput(task.dueDate)); }}>
                      แก้ไขทั้งหมด
                    </Button>
                  )}
                </div>
              )}
            </div>

            {requesting && canRequestDueDate && (
              <div className="rounded-lg border border-[var(--line)] p-3 space-y-2.5">
                <p className="text-xs text-[var(--ink-soft)]">ส่งคำขอให้ผู้มอบหมายงาน / {ceo} อนุมัติ — กำหนดส่งจะเปลี่ยนเมื่ออนุมัติแล้ว</p>
                {task.taskMode === "group" && (
                  <div className="space-y-1.5">
                    <Label className="text-xs">เลื่อนให้ใคร</Label>
                    <DueTargetPicker
                      assigneeIds={task.assigneeIds}
                      value={requestFor}
                      onChange={setRequestFor}
                      nameOf={(id) => (id === viewingAsUserId ? "ฉัน" : displayName(id))}
                    />
                    <p className="text-[11px] text-[var(--ink-soft)]">
                      {task.completionRule === "any" || task.completionRule === "shared"
                        ? "งานนี้ช่วยกันทำ — เลือกทั้งกลุ่มไว้ให้ เปลี่ยนได้"
                        : "งานนี้แยกกันทำส่วนของตัวเอง — เลือกเฉพาะคุณไว้ให้ เปลี่ยนได้"}
                    </p>
                  </div>
                )}
                <div className="space-y-1.5">
                  <Label className="text-xs">ขอเลื่อนเป็นวันที่</Label>
                  <DatePickerField value={requestDate} minDate={minRequestDate} onChange={setRequestDate} />
                  <p className="text-[11px] text-[var(--ink-soft)]">เลือกได้ตั้งแต่ {formatDate(minRequestDate)} — ขอเลื่อนได้เฉพาะไปหลังกำหนดเดิม</p>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="due-request-reason" className="text-xs">เหตุผล</Label>
                  <Textarea
                    id="due-request-reason"
                    rows={2}
                    value={requestReason}
                    onChange={(e) => setRequestReason(e.target.value)}
                    placeholder="ทำไมต้องเลื่อน? เช่น รออะไหล่ ลูกค้าเลื่อนนัด"
                  />
                </div>
                <div className="flex justify-end gap-2">
                  <Button size="sm" variant="outline" onClick={() => setRequesting(false)}>ยกเลิก</Button>
                  <Button
                    size="sm"
                    disabled={!requestDate || requestDate < minRequestDate || !requestReason.trim() || (task.taskMode === "group" && requestFor?.length === 0)}
                    onClick={() => {
                      if (!requestDate || requestDate < minRequestDate || !requestReason.trim() || !canRequestDueDate) return;
                      requestDueDateChange(task.id, viewingAsUserId, requestDate, requestReason.trim(), task.taskMode === "group" ? (requestFor ?? task.assigneeIds) : undefined);
                      setRequesting(false);
                      toast.success("ส่งคำขอเลื่อนกำหนดส่งแล้ว รออนุมัติ");
                    }}
                  >
                    ส่งคำขอ
                  </Button>
                </div>
              </div>
            )}

            {pendingDueRequests.map((r) => (
              <div key={r.id} className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm"><span className="font-medium">{r.requestedBy === viewingAsUserId ? "คุณ" : displayName(r.requestedBy)}</span> ขอเลื่อนกำหนดส่ง <span className="text-[var(--ink-soft)]">(ครั้งที่ {roundOf(r.id)})</span></span>
                  <span className="shrink-0 rounded-full bg-amber-600 px-2 py-0.5 text-[11px] font-semibold text-white">รออนุมัติ</span>
                </div>
                <DueRows
                  rows={[
                    ["กำหนดส่งตอนที่ขอ", formatDate(r.previousDate)],
                    ["ขอเลื่อนเป็น", <b key="new">{formatDate(r.newDate)}</b>],
                    ["กดส่งคำขอเมื่อ", formatDate(r.requestedAt)],
                  ]}
                />
                {task.taskMode === "group" && (
                  <p className="text-xs">
                    เลื่อนให้:{" "}
                    <span className="font-medium">
                      {(() => {
                        const ids = r.forUserIds?.length ? r.forUserIds : [r.requestedBy];
                        return ids.length === task.assigneeIds.length && ids.length > 1 ? `ทั้งกลุ่ม (${ids.length} คน)` : ids.map((id) => displayName(id)).join(", ");
                      })()}
                    </span>
                  </p>
                )}
                <p className="text-xs text-[var(--ink-soft)] italic">เหตุผล: &quot;{r.reason}&quot;</p>
                {canDecideTaskDueRequest(task, viewingAsUserId, task.project ? useProjectStore.getState().projects.find((p) => p.id === task.project!.projectId)?.ownerId : undefined) && r.requestedBy !== viewingAsUserId && (
                  <div className="space-y-2 pt-1">
                    {exceedsParentDue(allTasks, task, r.newDate) && (
                      <p className="m-0 text-xs font-medium text-amber-700 dark:text-amber-300" data-testid="over-parent-due">
                        เกินกำหนดส่งงานหลัก ({formatDate(maxDue!)}) — เลื่อนงานหลักให้ผ่านก่อนจึงอนุมัติได้
                      </p>
                    )}
                    {task.taskMode === "group" && !isDelegatedCard(task) && (
                      <div className="space-y-1 rounded-md bg-white p-2">
                        <p className="text-[11px] text-[var(--ink-soft)]">อนุมัติให้ใคร (ปรับได้ก่อนกด)</p>
                        <DueTargetPicker
                          assigneeIds={task.assigneeIds}
                          value={approveFor[r.id] !== undefined ? approveFor[r.id]! : r.forUserIds?.length ? (r.forUserIds.length === task.assigneeIds.length ? null : r.forUserIds) : [r.requestedBy]}
                          onChange={(v) => setApproveFor((m) => ({ ...m, [r.id]: v }))}
                          nameOf={displayName}
                        />
                      </div>
                    )}
                    <Textarea
                      rows={2}
                      value={decisionNotes[r.id] ?? ""}
                      onChange={(e) => setDecisionNotes((m) => ({ ...m, [r.id]: e.target.value }))}
                      placeholder="เหตุผล (ไม่บังคับ)"
                      className="bg-white"
                    />
                    <div className="flex justify-end gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        className="pointer-coarse:h-11 pointer-coarse:px-4"
                        onClick={() => {
                          decideDueDateRequest(task.id, r.id, viewingAsUserId, false, decisionNotes[r.id]);
                          toast.success("ไม่อนุมัติแล้ว แจ้งผู้ขอให้แล้ว");
                        }}
                      >
                        ไม่อนุมัติ
                      </Button>
                      <Button
                        size="sm"
                        className="pointer-coarse:h-11 pointer-coarse:px-4"
                        disabled={r.newDate.slice(0, 10) <= r.previousDate.slice(0, 10) || approveFor[r.id]?.length === 0 || exceedsParentDue(allTasks, task, r.newDate)}
                        title={r.newDate.slice(0, 10) <= r.previousDate.slice(0, 10) ? "วันที่ขอไม่ได้อยู่หลังกำหนดเดิม — อนุมัติไม่ได้" : undefined}
                        onClick={() => {
                          const chosen = approveFor[r.id];
                          decideDueDateRequest(task.id, r.id, viewingAsUserId, true, decisionNotes[r.id], chosen === undefined ? undefined : chosen ?? task.assigneeIds);
                          toast.success(`อนุมัติแล้ว กำหนดส่งใหม่ ${formatDate(r.newDate)}`);
                        }}
                      >
                        อนุมัติ
                      </Button>
                    </div>
                  </div>
                )}
                {r.requestedBy === viewingAsUserId && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs text-[var(--ink-soft)]">รออนุมัติ</span>
                    <Button size="sm" variant="outline" onClick={() => cancelDueDateRequest(task.id, r.id, viewingAsUserId)}>
                      ยกเลิกคำขอ
                    </Button>
                  </div>
                )}
              </div>
            ))}

            {isShared && bulkRevising && canReviseDueDirect && (
              <div className="rounded-lg border border-[var(--line)] p-3 space-y-2.5">
                <div className="space-y-1.5">
                  <Label className="text-xs">กำหนดส่งใหม่ (ใช้กับทุกคน)</Label>
                  <DatePickerField value={bulkDate} minDate={minBulkDate} maxDate={maxDue} onChange={setBulkDate} />
                </div>
                <DueDateSaveButtons
                  submitted={task.status === "done"}
                  disabled={!bulkDate || bulkDate < minBulkDate}
                  label={`ใช้กับทุกคน (${task.assigneeIds.length} คน)`}
                  onCancel={() => setBulkRevising(false)}
                  onSave={(sendBack) => {
                    reviseAllAssigneeDueDates(task.id, bulkDate, viewingAsUserId, sendBack);
                    setBulkRevising(false);
                  }}
                />
              </div>
            )}

            {/* Pick who, then pick their date — one field at a time instead
                of a live date picker sitting open on every row, which just
                repeated the same date the read-only list below already
                shows and got noisy on a task with several people. */}
            {isShared && perPersonRevising && canReviseDueDirect && (
              <div className="rounded-lg border border-[var(--line)] p-3 space-y-2.5">
                <div className="space-y-1.5">
                  <Label className="text-xs">คน</Label>
                  <Select value={perPersonTargetId} onValueChange={(v) => {
                    if (!v) return;
                    setPerPersonTargetId(v);
                    setPerPersonDate(toDateInput(task.assigneeDueDates?.[v] ?? task.dueDate));
                  }}>
                    <SelectTrigger className="w-full">
                      <SelectValue>{getUser(perPersonTargetId)?.name ?? "เลือกคน"}</SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {task.assigneeIds.map((uid) => (
                        <SelectItem key={uid} value={uid}>{displayName(uid)}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">กำหนดส่งใหม่</Label>
                  <DatePickerField value={perPersonDate} minDate={minPerPersonDate} maxDate={maxDue} onChange={setPerPersonDate} />
                </div>
                <DueDateSaveButtons
                  submitted={task.status === "done" || (task.completedAssigneeIds ?? []).includes(perPersonTargetId)}
                  disabled={!perPersonTargetId || !perPersonDate || perPersonDate < minPerPersonDate}
                  label="ยืนยัน"
                  onCancel={() => setPerPersonRevising(false)}
                  onSave={(sendBack) => {
                    reviseAssigneeDueDate(task.id, perPersonTargetId, perPersonDate, viewingAsUserId, sendBack);
                    setPerPersonRevising(false);
                  }}
                />
              </div>
            )}

            {/* Read-only per-person list — everyone's current effective due
                date at a glance, no live editor sitting open on each row
                (that's what the "แก้ไขกำหนดส่ง" flow above is for now). */}
            {isShared && (
              <div className="space-y-1">
                {task.assigneeIds.map((uid) => {
                  const u = getUser(uid);
                  const effective = task.assigneeDueDates?.[uid] ?? toDateInput(task.dueDate);
                  return (
                    <div key={uid} className="flex items-center gap-2">
                      <Avatar className="h-5 w-5 shrink-0">
                        <AvatarImage src={u?.avatarUrl ?? undefined} alt={u?.name} />
                        <AvatarFallback className="text-[9px] bg-[var(--bg-soft)]">{u?.avatar}</AvatarFallback>
                      </Avatar>
                      <span className="text-xs flex-1 truncate">{u?.name}</span>
                      <span className="text-xs text-[var(--ink-soft)]">{formatDate(effective)}</span>
                    </div>
                  );
                })}
              </div>
            )}

            {!isShared && (
              <div className="text-sm flex items-center justify-between rounded-lg bg-[var(--bg-soft)] px-3 py-2">
                <span className="text-[var(--ink-soft)]">กำหนดส่งครั้งแรก</span>
                <span className="font-medium">{formatDate(task.revisions[0]?.previousDate ?? task.originalDueDate)}</span>
              </div>
            )}

            {/* ครั้งละ 1 บรรทัด กดดูรายละเอียด · เกิน 3 ครั้งเลื่อนดูในกรอบ (คำขอที่รออยู่เปิดเต็มด้านบน) */}
            {(() => {
              const rows = [...dueHistory]
                .reverse()
                .filter((e) => e.req?.status !== "pending")
                .map((e) => {
                  if (e.rev) {
                    const r = e.rev;
                    return (
                      <DueHistoryRow key={`rev-${r.revisionNumber}`} round={e.round} from={r.previousDate} to={r.newDate} status="แก้ไข">
                        <DueRows
                          rows={[
                            ["แก้เมื่อ", `${formatDate(r.revisedAt)} โดย ${displayName(r.revisedBy)}`],
                          ]}
                        />
                        {r.reason ? <p className="text-xs text-[var(--ink-soft)] italic">เหตุผล: &quot;{r.reason}&quot;</p> : null}
                      </DueHistoryRow>
                    );
                  }
                  const r = e.req!;
                  return (
                    <DueHistoryRow key={r.id} round={e.round} from={r.previousDate} to={r.newDate} status={r.status === "approved" ? "อนุมัติแล้ว" : "ไม่อนุมัติ"}>
                      <DueRows
                        rows={[
                          ["คนขอ", displayName(r.requestedBy)],
                          ["กดส่งคำขอเมื่อ", formatDate(r.requestedAt)],
                          [
                            r.status === "approved" ? "อนุมัติเมื่อ" : "ไม่อนุมัติเมื่อ",
                            `${r.decidedAt ? formatDate(r.decidedAt) : "-"} โดย ${r.decidedBy ? displayName(r.decidedBy) : "-"}`,
                          ],
                          [
                            "ผลกำหนดส่ง",
                            <b key="result">{r.status === "approved" ? `เลื่อนเป็น ${formatDate(r.newDate)}` : `คงเดิม ${formatDate(r.previousDate)}`}</b>,
                          ],
                        ]}
                      />
                      {task.taskMode === "group" && r.status === "approved" && r.appliedTo?.length ? (
                        <p className="text-xs text-[var(--ink)]">
                          เลื่อนให้:{" "}
                          {r.appliedTo.length === task.assigneeIds.length && r.appliedTo.length > 1
                            ? `ทั้งกลุ่ม (${r.appliedTo.length} คน)`
                            : r.appliedTo.map((id) => displayName(id)).join(", ")}
                        </p>
                      ) : null}
                      <p className="text-xs text-[var(--ink-soft)] italic">เหตุผลที่ขอ: &quot;{r.reason}&quot;</p>
                      {r.decisionNote ? (
                        <p className="text-xs text-[var(--ink-soft)] italic">หมายเหตุผู้อนุมัติ: &quot;{r.decisionNote}&quot;</p>
                      ) : null}
                    </DueHistoryRow>
                  );
                });
              if (!rows.length) return null;
              // สูงคงที่พอให้เห็น 3 ครั้ง (+ ขอบครั้งที่ 4 ให้รู้ว่าเลื่อนได้) · เปิดรายละเอียดแถวไหน กรอบสูงขึ้นให้อ่านได้
              return (
                <div className="space-y-1">
                  <div data-testid="due-history" className="max-h-[9.5rem] space-y-2 overflow-y-auto has-[details[open]]:max-h-80">
                    {rows}
                  </div>
                  {rows.length > 3 && (
                    <p className="m-0 text-center text-[11px] text-[var(--ink-soft)]">เลื่อนในกรอบเพื่อดูครั้งก่อนหน้าอีก {rows.length - 3} ครั้ง</p>
                  )}
                </div>
              );
            })()}

            {/* Per-assignee due-date edit log — only the first-ever date and
                the latest revision, not every round in between, since this
                is a quick per-person nudge rather than a formal re-plan like
                the whole-task revisions above. */}
            {Object.entries(task.assigneeDueDateRevisions ?? {}).map(([uid, r]) => (
              <div key={uid} className="text-sm rounded-lg border border-[var(--line)] px-3 py-2 space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-medium">กำหนดส่งของ {displayName(uid)}</span>
                  <span className="text-xs text-[var(--ink-soft)]">{formatDate(r.revisedAt)}</span>
                </div>
                <p className="text-xs text-[var(--ink-soft)]">
                  เดิม {formatDate(r.originalDate)} → ล่าสุด <span className="font-medium text-[var(--ink)]">{formatDate(r.latestDate)}</span>
                </p>
                <p className="text-xs text-[var(--ink-soft)] italic">แก้โดย {getUser(r.revisedBy)?.name}</p>
              </div>
            ))}

            {(isShared || task.revisions.length === 0) && Object.keys(task.assigneeDueDateRevisions ?? {}).length === 0 && dueRequests.length === 0 && !revising && !bulkRevising && !requesting && (
              <p className="text-xs text-[var(--ink-soft)]">ยังไม่มีการแก้ไขกำหนดส่ง</p>
            )}

            {!isShared && revising && canReviseDueDirect && (
              <div className="rounded-lg border border-[var(--line)] p-3 space-y-2.5">
                <div className="space-y-1.5">
                  <Label className="text-xs">กำหนดส่งใหม่</Label>
                  <DatePickerField value={newDate} minDate={minReviseDate} maxDate={maxDue} onChange={setNewDate} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="rev-reason" className="text-xs">เหตุผล <span className="font-normal text-[var(--ink-soft)]">(ไม่บังคับ)</span></Label>
                  <Textarea id="rev-reason" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="ทำไมกำหนดส่งถึงเปลี่ยน?" />
                </div>
                <DueDateSaveButtons
                  submitted={task.status === "done"}
                  disabled={!newDate || newDate < minReviseDate}
                  label="บันทึกการแก้ไข"
                  onCancel={() => setRevising(false)}
                  onSave={submitRevision}
                />
              </div>
            )}
          </div>

          <Separator />

          {/* Checklist (Planner-style) */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-semibold flex items-center gap-1.5">
                <ListTodo className="h-4 w-4" /> เช็คลิสต์
                {task.checklist.length > 0 && (
                  <span className="text-xs font-normal text-[var(--ink-soft)]">
                    {task.checklist.filter((c) => c.done).length}/{task.checklist.length}
                  </span>
                )}
              </h4>
              {task.checklist.length > 0 && (
                <label className="flex items-center gap-1.5 text-xs text-[var(--ink-soft)] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={task.showChecklistOnCard}
                    onChange={(e) => updateTask(task.id, { showChecklistOnCard: e.target.checked })}
                    className="accent-[var(--brand-green)]"
                  />
                  แสดงบนการ์ด
                </label>
              )}
            </div>

            {!viewOnly && task.checklist.some((c) => canDelegateItem(task, c, viewingAsUserId, isPersonalTask(task))) && <DelegateHint />}

            {(() => {
              const checklistOwnerIds = isShared ? task.assigneeIds : [task.assigneeIds[0]!];
              const renderItem = (c: (typeof task.checklist)[number], showOwner = false) => {
                // ข้อที่มอบต่อแล้ว: การ์ดของคนรับเป็นตัวจริง — ติ๊กเองไม่ได้จนกว่าจะดึงกลับ
                const holder = cardOfItem(allTasks, task.id, c.id);
                const given = !!holder;
                const canToggle = !given && canToggleOwnChecklistItem(c, viewingAsUserId, task);
                const personal = isPersonalTask(task);
                const canGive = !viewOnly && (given ? ownsForDelegation(task, c, viewingAsUserId, personal) && !c.done && !holder!.checklist.some((x) => x.sourceItemId === c.id && x.done) : canDelegateItem(task, c, viewingAsUserId, personal));
                // รายการเก่าที่ไม่มีเจ้าของ = ของผู้รับผิดชอบคนแรก (งานเดี่ยวมีคนเดียวอยู่แล้ว)
                const ownerName = c.ownerId ? (getUser(c.ownerId)?.name ?? c.ownerId) : (getUser(task.assigneeIds[0] ?? "")?.name ?? "");
                return (
                  <div key={c.id}>
                  <div className="flex items-start gap-2 group rounded-md px-1 py-0.5 hover:bg-[var(--bg-soft)]">
                    <button
                      onClick={() => canToggle && toggleChecklistItem(task.id, c.id)}
                      disabled={!canToggle}
                      className={cn(
                        "mt-0.5 h-4 w-4 rounded border flex items-center justify-center shrink-0 transition-colors",
                        c.done ? "bg-[var(--chart-green)] border-[var(--chart-green)]" : "border-[var(--line)]",
                        canToggle ? "hover:border-[var(--brand-green)]" : "opacity-50 cursor-not-allowed"
                      )}
                      title={!canToggle ? (given ? "มอบต่อแล้ว — คนรับเป็นคนติ๊ก" : task.completionRule === "shared" ? "ติ๊กได้เฉพาะคนในงานนี้" : "ติ๊กได้เฉพาะเจ้าของรายการนี้") : undefined}
                      aria-label={c.done ? `ทำเครื่องหมาย "${c.text}" ว่ายังไม่เสร็จ` : `ทำเครื่องหมาย "${c.text}" ว่าเสร็จแล้ว`}
                    >
                      {c.done && <Check className="h-3 w-3 text-white" />}
                    </button>
                    {canGive ? (
                      <OwnerDelegate task={task} item={c} me={viewingAsUserId} ownerName={ownerName} />
                    ) : showOwner && ownerName && (
                      <span
                        className="mt-0.5 max-w-[8rem] shrink-0 truncate rounded-full bg-[var(--bg-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--ink-soft)]"
                        title={ownerName}
                      >
                        {ownerName}
                      </span>
                    )}
                    <ChecklistItemText text={c.text} done={c.done} alignRight={showOwner && !!ownerName} />
                    {canEditMain && (
                      <button
                        onClick={() => removeChecklistItem(task.id, c.id)}
                        className="mt-0.5 text-[var(--ink-soft)] hover:text-[var(--chart-red)] opacity-0 group-hover:opacity-100"
                        aria-label={`ลบรายการ "${c.text}"`}
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                  <DelegatedLine task={task} item={c} me={viewingAsUserId} />
                  </div>
                );
              };

              // ช่วยกันทำ — รายการเดียวรวม ไม่แยกคน ไม่มีชื่อเจ้าของ
              if (task.completionRule === "shared") return task.checklist.map((c) => renderItem(c, false));
              if (!isShared) {
                // งานเดี่ยวหน้าตาเดียวกับงานกลุ่ม (ชื่อเจ้าของนำหน้า ข้อความชิดขวา) จะได้ไม่สับสน
              return task.checklist.map((c) => renderItem(c, true));
              }
              // งานกลุ่ม: แถวละรายการ [ติ๊ก] [ชื่อเจ้าของ] ข้อความงาน — จัดเป็นกลุ่มทีละคน มีเส้นบาง ๆ คั่นระหว่างคน
              // (ไม่มีหัวข้อแยก) คนที่ยังไม่มีรายการขึ้นบรรทัด "ยังไม่มีรายการ" ให้รู้ว่าเป็นของใคร
              // ข้อ "ช่วยกันทำ" (10/11/2569) — ของทุกคน ใครในงานติ๊กก็ได้ · อยู่บนสุดก่อนรายคน
              const sharedItems = task.checklist.filter(isSharedItem);
              return (
                <div className="divide-y divide-[var(--line)]">
                  {sharedItems.length > 0 && (
                    <div className="space-y-0.5 py-1.5 first:pt-0 last:pb-0" data-testid="shared-checklist-items">
                      {sharedItems.map((c) => (
                        <div key={c.id} className="flex items-start gap-2">
                          <div className="min-w-0 flex-1">{renderItem({ ...c }, false)}</div>
                          <span className="mt-1 shrink-0 rounded-full bg-[var(--bg-soft)] px-2 py-0.5 text-[10px] font-medium text-[var(--ink-soft)]" title="ใครในงานติ๊กก็ได้">
                            ช่วยกันทำ
                          </span>
                          <span className="mt-0.5">
                            <SharedItemInfo />
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                  {checklistOwnerIds.map((ownerId) => {
                    const items = task.checklist.filter((c) => c.ownerId === ownerId);
                    const ownerName = getUser(ownerId)?.name ?? ownerId;
                    return (
                      <div key={ownerId} className="space-y-0.5 py-1.5 first:pt-0 last:pb-0">
                        {items.length === 0 && sharedItems.length > 0 ? (
                          // ไม่มีข้อของตัวเอง แต่มีข้อช่วยกันทำ — ส่วนของคนนี้ครบเมื่อข้อช่วยกันทำครบ (ติ๊กเองไม่ได้)
                          <div className="flex items-center gap-2 rounded-md px-1 py-0.5">
                            <span className="max-w-[8rem] shrink-0 truncate rounded-full bg-[var(--bg-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--ink-soft)]" title={ownerName}>
                              {ownerName}
                            </span>
                            <span className="text-xs text-[var(--ink-soft)]">
                              {completedAssigneeIdsOf(task).includes(ownerId) ? "ส่วนนี้เสร็จแล้ว" : "ไม่มีรายการของตัวเอง — ครบเมื่อข้อช่วยกันทำเสร็จ"}
                            </span>
                          </div>
                        ) : items.length === 0 ? (() => {
                          // No items of their own — they mark their part done
                          // by hand instead, otherwise a group task where only
                          // some people got items could never close.
                          const manualDone = completedAssigneeIdsOf(task).includes(ownerId);
                          const canToggleMine = ownerId === viewingAsUserId;
                          return (
                            <div className="flex items-center gap-2 rounded-md px-1 py-0.5">
                              <button
                                onClick={() => canToggleMine && toggleAssigneeChecklist(task.id, ownerId)}
                                disabled={!canToggleMine}
                                className={cn(
                                  "h-4 w-4 rounded border flex items-center justify-center shrink-0 transition-colors",
                                  manualDone ? "bg-[var(--chart-green)] border-[var(--chart-green)]" : "border-[var(--line)]",
                                  canToggleMine ? "hover:border-[var(--brand-green)]" : "opacity-50 cursor-not-allowed"
                                )}
                                title={!canToggleMine ? "ติ๊กได้เฉพาะเจ้าของส่วนนี้" : undefined}
                                aria-label={manualDone ? "ทำเครื่องหมายว่าส่วนของฉันยังไม่เสร็จ" : "ทำเครื่องหมายว่าส่วนของฉันเสร็จแล้ว"}
                              >
                                {manualDone && <Check className="h-3 w-3 text-white" />}
                              </button>
                              <span className="max-w-[8rem] shrink-0 truncate rounded-full bg-[var(--bg-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--ink-soft)]" title={ownerName}>
                                {ownerName}
                              </span>
                              <span className={cn("text-xs", manualDone ? "text-[var(--brand-green-dark)] font-medium" : "text-[var(--ink-soft)]")}>
                                {manualDone ? "ส่วนนี้เสร็จแล้ว" : canToggleMine ? "ไม่มีรายการ — ติ๊กเมื่อทำส่วนของคุณเสร็จ" : "ไม่มีรายการ · ยังไม่เสร็จ"}
                              </span>
                            </div>
                          );
                        })() : (
                          items.map((c) => renderItem(c, true))
                        )}
                      </div>
                    );
                  })}
                </div>
              );
            })()}

            {canEditMain && (
              <div className="flex items-center gap-2 px-1 pt-1">
                {/* Adding only ever happens on an explicit press — Enter or
                    the button — never on blur, which used to add whatever was
                    half-typed the instant focus left the field. */}
                <Input
                  value={newChecklistItem}
                  onChange={(e) => setNewChecklistItem(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && commitChecklistItem(checklistAddOwner)}
                  placeholder="เพิ่มรายการ..."
                  className="h-8 text-sm border-0 border-b border-[var(--line)] rounded-none px-0 shadow-none focus-visible:ring-0 focus-visible:border-[var(--brand-green)] flex-1"
                />
                <Button
                  size="sm"
                  variant="outline"
                  className="h-8 shrink-0"
                  disabled={!newChecklistItem.trim()}
                  onClick={() => commitChecklistItem(checklistAddOwner)}
                >
                  <Plus className="h-3.5 w-3.5" /> เพิ่ม
                </Button>
                {isShared && task.completionRule !== "shared" && (
                  <Select value={newChecklistOwnerId || task.assigneeIds[0]!} onValueChange={(v) => v && setNewChecklistOwnerId(v)}>
                    <SelectTrigger className="w-32 h-8 text-xs shrink-0" data-testid="checklist-owner-picker">
                      <SelectValue>
                        {newChecklistOwnerId === SHARED_CHECKLIST_OWNER
                          ? "ช่วยกันทำ"
                          : (getUser(newChecklistOwnerId || task.assigneeIds[0]!)?.name ?? "ผู้รับผิดชอบ")}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {task.assigneeIds.map((uid) => (
                        <SelectItem key={uid} value={uid}>{getUser(uid)?.name}</SelectItem>
                      ))}
                      <SelectItem value={SHARED_CHECKLIST_OWNER}>ช่วยกันทำ (ใครก็ติ๊กได้)</SelectItem>
                    </SelectContent>
                  </Select>
                )}
              </div>
            )}
          </div>
          </fieldset>

          <Separator />

          {/* ไฟล์แนบ — แยก 2 ส่วน: ที่ผู้สั่งงานแนบไว้ (ตอนสั่งงานหรือเพิ่มทีหลัง) กับที่ผู้รับผิดชอบส่งมา
              แต่ละส่วนเรียงตามเวลา (เก่า → ใหม่) บอกว่าใครแนบ — ส่วนส่งงานรวมทุกคนไว้ด้วยกัน ไม่แยกรายคน */}
          {(() => {
            const isSubmission = (a: Attachment) => (a.role ? a.role === "submission" : task.assigneeIds.includes(a.uploadedBy));
            const byTime = (x: Attachment, y: Attachment) => new Date(x.uploadedAt).getTime() - new Date(y.uploadedAt).getTime();
            // การ์ดมอบต่อ: เห็นไฟล์ที่แนบตอนสั่งงานของงานหลักแบบดูอย่างเดียว (อ่านสด ไฟล์ที่เพิ่มทีหลังก็เห็น)
            const inherited = parentTask
              ? parentTask.attachments.filter((a) => (a.role ? a.role !== "submission" : !parentTask.assigneeIds.includes(a.uploadedBy)))
              : [];
            const inheritedIds = new Set(inherited.map((a) => a.id));
            const briefFiles = [...inherited, ...task.attachments.filter((a) => !isSubmission(a))].sort(byTime);
            const submittedFiles = task.attachments.filter(isSubmission).sort(byTime);
            // ตัวดูไฟล์เลื่อนต่อเนื่องตามลำดับที่เห็นในหน้า (ส่วนบนก่อน แล้วส่วนส่งงาน)
            const viewerList = [...briefFiles, ...submittedFiles];
            // ผู้สั่งงาน/หัวหน้า (หรือคนที่ไม่ใช่ผู้รับผิดชอบ) แนบไฟล์ส่วนบนได้ · ผู้รับผิดชอบส่งไฟล์งานในส่วนล่าง
            const canAddBrief = !viewOnly && (canEditMain || !iAmAssignee);
            const canSubmit = iAmAssignee;

            const limitsTip = (
              <Tooltip>
                <TooltipTrigger
                  render={
                    <button type="button" className="text-[var(--ink-soft)] hover:text-[var(--ink)]" aria-label="เงื่อนไขการแนบไฟล์">
                      <Info className="h-3.5 w-3.5" />
                    </button>
                  }
                />
                <TooltipContent>
                  รูปภาพสูงสุด {attachmentSettings.maxImageMB}MB · เอกสารสูงสุด {attachmentSettings.maxFileMB}MB ·
                  วิดีโอสูงสุด {attachmentSettings.maxVideoMB}MB · แนบได้สูงสุด {attachmentSettings.maxFilesPerTask} ไฟล์ต่องาน
                </TooltipContent>
              </Tooltip>
            );

            const addButton = (role: "brief" | "submission", label: string) => (
              <AttachMenu
                onFiles={(files) => void handleTaskFilesSelected(files, role)}
                disabled={taskAttachUploading}
                pasteItem
                trigger={
                  <>
                    {taskAttachUploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />} {label}
                  </>
                }
                className="inline-flex items-center gap-1.5 h-8 shrink-0 rounded-md border border-input px-3 text-sm shadow-xs disabled:pointer-events-none disabled:opacity-50 hover:bg-accent hover:text-accent-foreground"
              />
            );

            // ยังไม่มีไฟล์ + แนบได้ → กล่องเส้นประบอกว่าลากมาวาง/Ctrl+V ได้ (27/10/2569 "ทำให้คนใช้งานรู้หน่อย")
            const emptyBox = (text: string, can: boolean) =>
              can ? (
                <div className="rounded-lg border border-dashed border-[var(--line)] px-3 py-3 text-center text-xs text-[var(--ink-soft)]">
                  {text}
                  <span className="hidden sm:block">ลากไฟล์มาวางตรงนี้ หรือคลิกในกรอบนี้แล้วกด Ctrl+V วางรูปที่แคปไว้ได้เลย</span>
                </div>
              ) : (
                <p className="text-xs text-[var(--ink-soft)]">{text}</p>
              );
            const pasteTip = <span className="hidden sm:inline"> · ลากไฟล์มาวาง หรือกด Ctrl+V ได้</span>;

            const renderFile = (a: Attachment) => {
              const attIndex = viewerList.indexOf(a);
              // Whoever uploaded it (or whoever can edit the task's core
              // fields) can remove it — same self-scoping as comments below,
              // rather than anyone who can open the task deleting anyone
              // else's file.
              const canRemove = !inheritedIds.has(a.id) && (a.uploadedBy === viewingAsUserId || canEditMain);
              const src = a.url ?? a.dataUrl;
              // เปิดในตัวดูไฟล์ในหน้าเดิม (มีปุ่มย้อนกลับ+ดาวน์โหลดในตัว)
              // แทนที่จะเด้งแท็บใหม่ — ทุกไฟล์แนบของงานนี้เข้าเป็นชุดเดียวกัน
              // เลื่อนซ้าย-ขวาดูไฟล์อื่นต่อได้โดยไม่ต้องปิดแล้วเปิดใหม่
              const openViewer = () => setAttachmentViewer({ images: viewerList.map(toLightboxImage), index: attIndex });
              return (
                <div key={a.id} className="flex items-center gap-2.5 text-sm rounded-lg border border-[var(--line)] px-3 py-2">
                  {a.type === "รูปภาพ" && src ? (
                    <button type="button" onClick={openViewer} className="shrink-0 cursor-pointer">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={src} alt={a.name} className="h-8 w-8 rounded object-cover" />
                    </button>
                  ) : src ? (
                    <button type="button" onClick={openViewer} className="shrink-0 cursor-pointer" aria-label={`เปิดไฟล์ ${a.name}`}>
                      <DocThumbMini
                        media={{ url: a.url, name: a.name }}
                        className="h-14 w-11"
                        fallback={<FileText className="h-4 w-4 text-[var(--ink-soft)]" />}
                      />
                    </button>
                  ) : (
                    <FileText className="h-4 w-4 text-[var(--ink-soft)] shrink-0" />
                  )}
                  <div className="min-w-0 flex-1">
                    {src ? (
                      <button type="button" onClick={openViewer} className="truncate font-medium block text-left hover:underline cursor-pointer">
                        {a.name}
                      </button>
                    ) : (
                      <p className="truncate font-medium">{a.name}</p>
                    )}
                    <p className="truncate text-xs text-[var(--ink-soft)]">
                      {a.type} · {a.size} · โดย {getUser(a.uploadedBy)?.name ?? "ไม่ทราบชื่อ"} · <TimeAgo date={a.uploadedAt} />
                    </p>
                  </div>
                  {canRemove && (
                    <button
                      onClick={() => removeAttachment(task.id, a.id)}
                      className="text-[var(--ink-soft)] hover:text-[var(--chart-red)]"
                      aria-label={`ลบไฟล์แนบ ${a.name}`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              );
            };

            return (
              <div className="space-y-4">
                <FileDropZone
                  enabled={canAddBrief && !taskAttachUploading}
                  onFiles={(files) => void handleTaskFilesSelected(files, "brief")}
                  label="ปล่อยเพื่อแนบเป็นไฟล์ตอนสั่งงาน"
                  paste
                  className="space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="text-sm font-semibold flex items-center gap-1.5">
                      <Paperclip className="h-4 w-4" /> ไฟล์แนบตอนสั่งงาน ({briefFiles.length}) {limitsTip}
                    </h4>
                    {canAddBrief && addButton("brief", "แนบไฟล์")}
                  </div>
                  <p className="text-[11px] text-[var(--ink-soft)]">ไฟล์ที่ผู้สั่งงานแนบมาให้ — ตอนเปิดงานหรือเพิ่มทีหลัง{canAddBrief && briefFiles.length > 0 && pasteTip}</p>
                  {briefFiles.length === 0 && emptyBox("ไม่มีไฟล์แนบ", canAddBrief)}
                  {briefFiles.map(renderFile)}
                </FileDropZone>

                <FileDropZone
                  enabled={canSubmit && !taskAttachUploading}
                  onFiles={(files) => void handleTaskFilesSelected(files, "submission")}
                  label="ปล่อยเพื่อส่งเป็นไฟล์งาน"
                  paste
                  className="space-y-2 border-t border-[var(--line)] pt-4"
                >
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="text-sm font-semibold flex items-center gap-1.5">
                      <Upload className="h-4 w-4" /> ไฟล์ส่งงาน ({submittedFiles.length})
                    </h4>
                    {canSubmit && addButton("submission", "ส่งไฟล์งาน")}
                  </div>
                  <p className="text-[11px] text-[var(--ink-soft)]">
                    ไฟล์ที่ผู้รับผิดชอบส่งมาให้ตรวจ{task.taskMode === "group" ? " (รวมทุกคน — ดูชื่อคนส่งที่แต่ละไฟล์)" : ""}
                    {canSubmit && submittedFiles.length > 0 && pasteTip}
                  </p>
                  {submittedFiles.length === 0 && emptyBox("ยังไม่มีใครส่งไฟล์งาน", canSubmit)}
                  {submittedFiles.map(renderFile)}
                </FileDropZone>
              </div>
            );
          })()}

          <p className="text-[10px] text-[var(--ink-soft)] pt-1">
            สร้างเมื่อ {formatDateTime(task.createdAt)} · อัปเดต <TimeAgo date={task.updatedAt} />
          </p>
        </div>

        {/* Chat rail — comments, always visible on desktop (side column, not
            buried at the bottom of a long scroll). Mobile stacks it below
            everything else instead, where "always visible" meant every
            sheet opened into a long scroll even for a single comment —
            collapsed by default there, toggled by the header itself. */}
        {/* max-h on mobile: without a cap this shrink-0 column grew to its
            full content height once opened — it squeezed the task details
            above to a sliver and, never overflowing its own box, left the
            comment list below unscrollable (both halves stuck). Capped, the
            list scrolls inside it and the details keep the rest. */}
        <FileDropZone
          enabled={!viewOnly}
          onFiles={(files) => void handleCommentFilesSelected(files)}
          label="ปล่อยเพื่อแนบในความคิดเห็น"
          className={cn(
            "w-full md:w-[380px] shrink-0 max-h-[55vh] md:max-h-none border-t md:border-t-0 md:border-l border-[var(--line)] flex flex-col overflow-hidden min-h-0 bg-[var(--bg-soft)]/30",
            chatExpanded && "md:w-full md:border-l-0",
            // มือถือ: เปิดความคิดเห็นแล้วเต็มจอทับรายละเอียดงาน แบบหน้าแชท — เดิมเป็นแผงล่างสูงไม่เกิน 55%
            // แถมช่องพิมพ์กินอีก 3 บรรทัด เหลือที่อ่านแชทนิดเดียว ("space ในการดูแชทน้อย ให้แสดงเต็มจอ")
            mobileCommentsOpen && "max-md:fixed max-md:inset-0 max-md:z-40 max-md:max-h-none max-md:border-t-0 max-md:bg-white"
          )}
          style={mobileCommentsOpen && keyboardFit ? { height: keyboardFit.height, bottom: "auto" } : undefined}
        >
          <div className="flex shrink-0 items-center border-b border-[var(--line)]">
          <button
            type="button"
            onClick={() => setMobileCommentsOpen((v) => !v)}
            className="flex min-w-0 flex-1 items-center justify-between gap-2 px-4 py-3 text-left md:pointer-events-none md:cursor-default"
          >
            <span className="flex items-center gap-1.5">
              <h4 className="text-sm font-semibold">ความคิดเห็น ({task.comments.length})</h4>
              {/* Cue that a conversation exists while collapsed — the count
                  alone reads as static text, easy to skim past. */}
              {task.comments.length > 0 && !mobileCommentsOpen && (
                <span className="h-1.5 w-1.5 rounded-full bg-[var(--brand-green)] md:hidden" />
              )}
            </span>
            {mobileCommentsOpen ? (
              <span className="flex items-center gap-1 text-xs text-[var(--ink-soft)] md:hidden">
                กลับไปที่งาน <X className="h-4 w-4" />
              </span>
            ) : (
              <ChevronDown className="h-4 w-4 text-[var(--ink-soft)] shrink-0 md:hidden" />
            )}
          </button>
          {/* ปุ่ม "ขยาย" ความคิดเห็นเต็มหน้าต่างเอาออกแล้ว (ผู้ใช้ขอ 18/10/2569) */}
          </div>
          <div
            ref={commentListRef}
            onScroll={onCommentListScroll}
            onLoadCapture={onCommentListLoad}
            className={cn(
              "flex-1 overflow-y-auto px-4 py-3 space-y-3 min-h-0",
              mobileCommentsOpen ? "block" : "hidden md:block",
              chatExpanded && "md:px-[max(1rem,calc((100%-760px)/2))]"
            )}
            // เลื่อนอ่านความคิดเห็นแล้วคีย์บอร์ดหุบลง (แบบ Discord) — ได้ที่อ่านเต็มจอ จะพิมพ์ค่อยแตะช่องพิมพ์
            {...dismissKeyboard}
          >
            {task.comments.map((c) => {
              const author = getUser(c.authorId);
              const mine = c.authorId === viewingAsUserId;
              return (
                <Fragment key={c.id}>
                {c.id === unreadMarkerId && (
                  <div data-unread-marker>
                    <NewDivider />
                  </div>
                )}
                <div
                  id={`task-comment-${c.id}`}
                  className={cn(
                    "flex gap-2.5 group rounded-xl transition-colors duration-700",
                    mine && "flex-row-reverse",
                    // กดมาจากแจ้งเตือนความคิดเห็น — แดงอ่อน (เดิมเหลือง) ชุดเดียวกับหน้ารายงาน (20/10/2569)
                    flashCommentId === c.id && "bg-red-50 ring-2 ring-[#dc2626]/40"
                  )}
                >
                  <Avatar className="h-7 w-7 shrink-0">
                    <AvatarImage src={author?.avatarUrl ?? undefined} alt={author?.name} />
                    <AvatarFallback className={cn("text-[10px]", mine ? "bg-[var(--brand-navy)] text-white" : "bg-[var(--bg-soft)]")}>
                      {author?.avatar}
                    </AvatarFallback>
                  </Avatar>
                  {/* ของตัวเอง = กรมท่าอ่อน · คนอื่น = ขาวขอบเทา (เดิมเขียวอ่อน/ขาว — เลิกใช้เขียวกับข้อความ 20/10/2569) */}
                  <div className={cn("min-w-0 max-w-[78%] rounded-lg border px-3 py-2", mine ? "border-[#d5dbe6] bg-[#eaeef5]" : "border-[var(--line)] bg-white")}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium">{mine ? "คุณ" : author?.name}</span>
                      <TimeAgo date={c.createdAt} className="text-[10px] text-[var(--ink-soft)]" />
                    </div>
                    {editingCommentId === c.id ? (
                      <CommentEditBox
                        initial={c.message}
                        hasFiles={(c.attachments?.length ?? 0) > 0}
                        onCancel={() => setEditingCommentId(null)}
                        onSave={(text) => {
                          if (editComment(task.id, c.id, viewingAsUserId, text)) toast.success("แก้ไขความเห็นแล้ว");
                          setEditingCommentId(null);
                        }}
                      />
                    ) : (
                      c.message && <p className="text-sm mt-0.5 whitespace-pre-wrap break-words">{renderMentions(c.message)}</p>
                    )}
                    {c.attachments && c.attachments.length > 0 && (
                      <div className="mt-1.5 space-y-1">
                        {c.attachments.map((a, attIndex) => {
                          const src = a.url ?? a.dataUrl;
                          const openViewer = () =>
                            setAttachmentViewer({ images: c.attachments!.map(toLightboxImage), index: attIndex });
                          if (a.sticker && src) return <StickerImage key={a.id} url={src} name={a.name} className="h-28 w-28" />;
                          return a.type === "รูปภาพ" && src ? (
                            <button key={a.id} type="button" onClick={openViewer} className="block cursor-pointer">
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img src={src} alt={a.name} className="max-h-32 rounded-lg border border-[var(--line)]" />
                            </button>
                          ) : docThumbSrc({ url: a.url }) ? (
                            <button key={a.id} type="button" onClick={openViewer} className="block cursor-pointer" aria-label={`เปิดไฟล์ ${a.name}`}>
                              <DocAttachmentCard media={{ url: a.url, name: a.name, mime: a.mime ?? mimeFromLegacyTaskLabel(a.type) }} />
                            </button>
                          ) : (
                            <button
                              key={a.id}
                              type="button"
                              onClick={openViewer}
                              className="flex w-full items-center gap-1.5 text-xs bg-white/60 rounded-md px-2 py-1 text-left hover:underline cursor-pointer"
                            >
                              <FileText className="h-3.5 w-3.5 shrink-0" />
                              <span className="truncate">{a.name}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                    {(mine || c.editedAt) && editingCommentId !== c.id && (
                      // แถวล่างแถวเดียว: ป้าย "แก้ไขแล้ว" (ทุกคนเห็น) + ปุ่มแก้/ลบของตัวเอง (คอม: โผล่ตอนชี้ · จอสัมผัส: โชว์ไว้เลย)
                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[10px] text-[var(--ink-soft)]">
                        {c.editedAt && <EditedBadge editedAt={c.editedAt} />}
                        {mine && (
                      <span className="flex items-center gap-3 opacity-0 group-hover:opacity-100 focus-within:opacity-100 [@media(pointer:coarse)]:opacity-100">
                        {c.message !== undefined && !c.attachments?.some((a) => a.sticker) && (
                          <button type="button" onClick={() => setEditingCommentId(c.id)} className="text-[10px] text-[var(--ink-soft)] hover:text-[var(--ink)]">
                            แก้ไข
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => removeComment(task.id, c.id)}
                          className="text-[10px] text-[var(--ink-soft)] hover:text-[var(--chart-red)]"
                        >
                          ลบ
                        </button>
                      </span>
                        )}
                      </div>
                    )}
                  </div>
                </div>
                </Fragment>
              );
            })}
            {task.comments.length === 0 && (
              <p className="text-xs text-[var(--ink-soft)] text-center py-6">เริ่มการสนทนาเกี่ยวกับงานนี้</p>
            )}
            {/* เลื่อนขึ้นไปอ่านของเก่าอยู่ แล้วมีข้อความใหม่ — ปุ่มลอยพาลงไปล่าสุด (ไม่ดึงลงกลางคันขณะอ่าน) */}
            {newBelow && (
              <div className="sticky bottom-1 flex justify-center">
                <button
                  type="button"
                  onClick={() => scrollCommentsToBottom(true)}
                  className="rounded-full bg-[var(--brand-navy)] px-3 py-1 text-xs font-semibold text-white shadow-md"
                >
                  ข้อความใหม่ ↓
                </button>
              </div>
            )}
          </div>

          <div
            className={cn("border-t border-[var(--line)] p-2 md:p-3 flex-col gap-2 shrink-0 bg-white", mobileCommentsOpen ? "flex" : "hidden md:flex")}
            // วางรูปที่แคป (Ctrl+V) / ลากไฟล์มาวาง ได้ทั้งกล่องคอมเมนต์
            onPaste={(e) => {
              if (hasClipboardText(e.clipboardData)) return; // ตารางจาก Excel ฯลฯ = วางเป็นข้อความ
              const files = filesFromDataTransfer(e.clipboardData);
              if (files.length === 0) return;
              e.preventDefault();
              void handleCommentFilesSelected(files);
            }}
          >
            {(commentAttachments.length > 0 || commentUploading) && (
              <div className={cn("flex flex-wrap items-center gap-1.5", commentAttachFlash && "attach-flash")}>
                {commentUploading && <span className="text-xs text-[var(--ink-soft)]">กำลังแนบไฟล์…</span>}
                {commentAttachments.map((a) => (
                  <span key={a.id} className="flex items-center gap-1.5 text-xs bg-[var(--bg-soft)] rounded-md pl-1 pr-1 py-1">
                    {a.url && a.mime?.startsWith("image/") ? (
                      <span className="relative shrink-0">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={a.url} alt="" className="h-10 w-10 rounded object-cover" />
                      </span>
                    ) : (
                      <FileText className="ml-1 h-3.5 w-3.5 shrink-0 text-[var(--ink-soft)]" />
                    )}
                    <span className="truncate max-w-[140px]">{a.name}</span>
                    <button
                      onClick={() => removeCommentAttachment(a.id)}
                      className="text-[var(--ink-soft)] hover:text-[var(--chart-red)]"
                      aria-label={`เอา ${a.name} ออก`}
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </span>
                ))}
              </div>
            )}
            {/*
              กล่องพิมพ์แบบแอปแชท/บอร์ดงานทั่วไป (Slack, Linear, GitHub): ช่องพิมพ์เต็มความกว้างอยู่บน
              แถบเครื่องมือ (แนบไฟล์ · อิโมจิ · ส่ง) อยู่ล่างในกรอบเดียวกัน — เดิมปุ่มสามตัวเรียงหน้าช่องพิมพ์ในแถวเดียว
              ช่องเหลือกว้างนิดเดียว ข้อความตกบรรทัดทุกสองสามคำ ("ไม่สวย ให้พื้นที่พิมพ์แชทเยอะกว่านี้")
            */}
            {/* กลับมาใช้แบบนี้ (ผู้ใช้เลือกจาก mock up 18/10/2569 "แก้เป็นแบบนี้ดีกว่า") — ช่องพิมพ์บน แถบ 📎 😊 ... ➤ ล่าง */}
            {/* ดูอย่างเดียว: อ่านคอมเมนต์ได้ แต่พิมพ์/ส่งไม่ได้ */}
            <fieldset disabled={viewOnly} className="m-0 min-w-0 border-0 p-0">
            <div className={cn("flex flex-col rounded-xl border border-input bg-white transition-colors focus-within:border-[var(--brand-green)] focus-within:ring-2 focus-within:ring-[var(--brand-green)]/20", chatExpanded && "md:mx-auto md:w-full md:max-w-[760px]")}>
              <div className="relative min-w-0 flex-1">
                {mentionQuery && mentionCandidates.length > 0 && (
                  <div
                    data-keep-keyboard
                    onMouseDown={(e) => e.preventDefault()}
                    className="absolute bottom-full left-0 right-0 z-30 mb-1 max-h-56 overflow-y-auto overscroll-contain rounded-lg border border-[var(--line)] bg-white p-1 shadow-lg"
                  >
                    {mentionCandidates.map((u, i) => (
                      <button
                        key={u.id}
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          pickMention(u);
                        }}
                        className={cn(
                          "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm",
                          i === mentionIndex ? "bg-[var(--accent)]" : "hover:bg-[var(--bg-soft)]"
                        )}
                      >
                        <Avatar className="h-6 w-6 shrink-0">
                          <AvatarImage src={u.avatarUrl ?? undefined} alt={u.name} />
                          <AvatarFallback className="text-[9px]">{u.avatar}</AvatarFallback>
                        </Avatar>
                        <span className="truncate">{u.name}</span>
                      </button>
                    ))}
                  </div>
                )}
                <Textarea
                  ref={commentRef}
                  placeholder="เขียนความคิดเห็น… พิมพ์ @ เพื่อแท็กคน"
                  rows={1}
                  value={comment}
                  onChange={(e) => {
                    setComment(e.target.value);
                    detectMention(e.target.value, e.target.selectionStart ?? e.target.value.length);
                  }}
                  onKeyDown={(e) => {
                    // Ctrl+E (Mac: ⌘E) = เปิดอิโมจิ/สติกเกอร์ — ดูตำแหน่งปุ่ม (e.code) แป้นไทยก็ใช้ได้
                    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.code === "KeyE") {
                      e.preventDefault();
                      setCommentEmojiOpen(true);
                      return;
                    }
                    if (mentionQuery && mentionCandidates.length > 0) {
                      if (e.key === "ArrowDown") {
                        e.preventDefault();
                        setMentionIndex((i) => (i + 1) % mentionCandidates.length);
                        return;
                      }
                      if (e.key === "ArrowUp") {
                        e.preventDefault();
                        setMentionIndex((i) => (i - 1 + mentionCandidates.length) % mentionCandidates.length);
                        return;
                      }
                      if (e.key === "Enter" || e.key === "Tab") {
                        e.preventDefault();
                        pickMention(mentionCandidates[mentionIndex]!);
                        return;
                      }
                      if (e.key === "Escape") {
                        setMentionQuery(null);
                        return;
                      }
                    }
                    // Enter = ส่ง · Shift+Enter = ขึ้นบรรทัดใหม่ (ไม่ส่งระหว่างกำลังเลือกคำในแป้นพิมพ์ไทย/IME)
                    // มือถือ: Enter ขึ้นบรรทัด แล้วกดปุ่มส่งเอง เหมือนแอปแชททั่วไป
                    if (
                      e.key === "Enter" &&
                      !e.shiftKey &&
                      !e.nativeEvent.isComposing &&
                      !window.matchMedia("(pointer: coarse)").matches
                    ) {
                      e.preventDefault();
                      submitComment();
                    }
                  }}
                  // ช่องพิมพ์เต็มความกว้าง ขยายตามข้อความได้ถึงราว 8 บรรทัด — ไม่มีกรอบของตัวเอง ใช้กรอบของกล่องรวม
                  // คอมเริ่ม 3 บรรทัด · มือถือเริ่มบรรทัดเดียว ("พื้นที่พิมพ์ไม่กินเยอะเกินไป") และ 16px กัน iPhone ซูมหน้า
                  className="max-h-48 min-h-[2.5rem] md:min-h-[4.5rem] w-full resize-none border-0 bg-transparent px-3 pt-2.5 pb-1 text-base md:text-sm shadow-none [field-sizing:content] focus-visible:ring-0"
                />
              </div>
              {/* ขนาดเดียวกับช่องพิมพ์แชท (composer.tsx): ไอคอน 20px ในปุ่มกว้าง 32px ห่างกัน 2px — ชิดแบบ LINE
                  ("ทำไมห่างกันจัง ... อยากให้ชิดแบบไลน์ คล้าย ๆ แชทของเรา") */}
              <div className="flex items-center gap-0.5 px-1 pb-1">
              <AttachMenu
                onFiles={(files) => void handleCommentFilesSelected(files)}
                disabled={commentUploading}
                trigger={commentUploading ? <Loader2 className="h-5 w-5 animate-spin" /> : <Paperclip className="h-5 w-5" />}
                aria-label="แนบไฟล์/รูปภาพ"
                className="shrink-0 inline-flex h-9 w-8 items-center justify-center rounded-full text-[var(--ink-soft)] disabled:pointer-events-none disabled:opacity-50 hover:bg-accent hover:text-accent-foreground"
              />
              <Popover open={commentEmojiOpen} onOpenChange={setCommentEmojiOpen}>
                <PopoverTrigger
                  render={
                    <button
                      type="button"
                      aria-label="อิโมจิและสติกเกอร์ (Ctrl+E)"
                      title="อิโมจิและสติกเกอร์ (Ctrl+E)"
                      className="shrink-0 inline-flex h-9 w-8 items-center justify-center rounded-full text-[var(--ink-soft)] hover:bg-accent hover:text-accent-foreground"
                    >
                      <Smile className="h-5 w-5" />
                    </button>
                  }
                />
                <PopoverContent side="top" align="start" className="w-auto max-w-[calc(100vw-1.5rem)] p-2" finalFocus={commentRef}>
                  <EmojiStickerPicker onPickEmoji={insertCommentEmoji} onPickSticker={sendCommentSticker} />
                </PopoverContent>
              </Popover>
              <Button
                size="icon"
                className="ml-auto size-9 shrink-0 rounded-full bg-[var(--brand-green)] text-[var(--ink)] hover:bg-[var(--brand-green-dark)] hover:text-white"
                onClick={submitComment}
                aria-label="ส่งความคิดเห็น"
              >
                <Send className="h-4 w-4" />
              </Button>
              </div>
            </div>
            </fieldset>
          </div>
        </FileDropZone>
        </div>
      </DialogContent>

      <AlertDialog open={confirmDeleteOpen} onOpenChange={setConfirmDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>ลบงานนี้?</AlertDialogTitle>
            <AlertDialogDescription>
              ลบงาน &quot;{task.title}&quot; ออกจากระบบ — ย้อนกลับไม่ได้
              {task.recurrence && " · เป็นงานทำซ้ำ: จะหยุดทำซ้ำทั้งชุดด้วย (ถ้าแค่อยากข้ามรอบนี้ ใช้ปุ่ม \"ข้ามรอบนี้\")"}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>ยกเลิก</AlertDialogCancel>
            <AlertDialogAction
              className="bg-[var(--chart-red)] hover:bg-red-700 text-white"
              onClick={confirmDelete}
            >
              ลบ
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!mainAssigneeTarget} onOpenChange={(v) => !v && setMainAssigneeTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>เปลี่ยนหัวหน้าหลักเป็น &quot;{mainAssigneeTarget?.name}&quot;?</AlertDialogTitle>
            <AlertDialogDescription>
              {task.mainAssigneeId
                ? "หัวหน้าคนเดิมจะพ้นสถานะหัวหน้าหลักทันที — ความรับผิดชอบของงานนี้จะย้ายไปที่คนใหม่"
                : "ตั้งเป็นจุดรับผิดชอบหลักของงานนี้"}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>ยกเลิก</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (mainAssigneeTarget) setMainAssignee(task.id, mainAssigneeTarget.id);
                setMainAssigneeTarget(null);
              }}
            >
              ยืนยัน
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Dialog>
    <StickerUndoDialog target={stickerUndo} onClose={() => setStickerUndo(null)} />
    <StickerConfirmDialog
      open={!!pendingSticker}
      onOpenChange={(open) => !open && setPendingSticker(null)}
      sticker={pendingSticker}
      recipientName={assignees[0]?.name ?? "ผู้รับผิดชอบ"}
      taskTitle={task?.title ?? ""}
      targets={task && task.taskMode === "group" && assignees.length > 1 ? assignees.flatMap((u) => (u ? [{ id: u.id, name: u.name }] : [])) : undefined}
      onConfirm={confirmSticker}
    />
    {attachmentViewer && (
      <ReportImageLightbox
        images={attachmentViewer.images}
        index={attachmentViewer.index}
        onIndexChange={(i) => setAttachmentViewer((v) => (v ? { ...v, index: i } : v))}
        onClose={() => setAttachmentViewer(null)}
        onEditImage={(file) => {
          revealCommentAttachment();
          void handleCommentFilesSelected([file]);
        }}
      />
    )}
    </>
  );
}

/**
 * ปุ่มบันทึกของฟอร์มแก้กำหนดส่ง — งานที่ยังไม่ส่งมีปุ่มเดียวเหมือนเดิม งานที่ส่งแล้ว
 * (รอตรวจ/เสร็จสิ้น) ให้หัวหน้าเลือกว่าแก้วันเพราะอะไร: ส่งกลับให้แก้ไข = กลับไป "กำลังทำ"
 * เหมือนตรวจไม่ผ่าน · แค่เปลี่ยนวัน = คงสถานะไว้ ลูกน้องไม่ต้องทำอะไรเพิ่ม
 * ทั้งสองทาง: ส่งครั้งแรกทันกำหนด ไม่นับว่าช้า (ดู reviseDueDate ใน task-store.ts)
 */
/**
 * งานกลุ่ม: เลือกว่าเลื่อนกำหนดส่งให้ใคร — "ทั้งกลุ่ม" (กดทีเดียวเลื่อนทุกคน) หรือ "เลือกคน" (ติ๊กทีละคน)
 * ผู้ใช้ 29/10/2569: งานทำด้วยกันอยากกดทีเดียว แต่บางกรณีอยากเลื่อนแยกคน · value null = ทั้งกลุ่ม
 */
function DueTargetPicker({
  assigneeIds,
  value,
  onChange,
  nameOf,
}: {
  assigneeIds: string[];
  value: string[] | null;
  onChange: (v: string[] | null) => void;
  nameOf: (id: string) => string;
}) {
  const chip = (active: boolean) =>
    cn(
      "rounded-full border px-3 py-1 text-xs font-medium transition-colors",
      active ? "border-[var(--brand-navy)] bg-[var(--brand-navy)] text-white" : "border-[var(--line)] bg-white text-[var(--ink)] hover:bg-[var(--bg-soft)]"
    );
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1.5">
        <button type="button" className={chip(value === null)} onClick={() => onChange(null)}>
          ทั้งกลุ่ม ({assigneeIds.length} คน)
        </button>
        <button type="button" className={chip(value !== null)} onClick={() => onChange(value ?? [...assigneeIds])}>
          เลือกคน
        </button>
      </div>
      {value !== null && (
        <div className="flex flex-wrap gap-x-4 gap-y-1.5">
          {assigneeIds.map((id) => (
            <label key={id} className="flex items-center gap-1.5 text-sm">
              <input
                type="checkbox"
                className="h-4 w-4"
                checked={value.includes(id)}
                onChange={(e) => onChange(e.target.checked ? [...value, id] : value.filter((x) => x !== id))}
              />
              {nameOf(id)}
            </label>
          ))}
        </div>
      )}
      {value !== null && value.length === 0 && <p className="text-[11px] text-red-600">เลือกอย่างน้อย 1 คน</p>}
    </div>
  );
}

function DueDateSaveButtons({
  submitted,
  disabled,
  label,
  onCancel,
  onSave,
}: {
  submitted: boolean;
  disabled: boolean;
  label: string;
  onCancel: () => void;
  onSave: (sendBack: boolean) => void;
}) {
  const primary = "bg-[var(--brand-green)] hover:bg-[var(--brand-green-dark)] text-[var(--ink)] hover:text-white";
  if (!submitted) {
    return (
      <div className="flex gap-2 justify-end">
        <Button size="sm" variant="ghost" onClick={onCancel}>ยกเลิก</Button>
        <Button size="sm" className={primary} disabled={disabled} onClick={() => onSave(false)}>
          {label}
        </Button>
      </div>
    );
  }
  return (
    <div className="space-y-2">
      <p className="rounded-md bg-[var(--bg-soft)] px-2.5 py-2 text-xs text-[var(--ink-soft)]">
        งานนี้ส่งแล้ว — แก้วันเพราะให้กลับไปแก้งาน หรือแค่ปรับวันให้ถูก?
      </p>
      <div className="flex flex-wrap gap-2 justify-end">
        <Button size="sm" variant="ghost" onClick={onCancel}>ยกเลิก</Button>
        <Button size="sm" variant="outline" disabled={disabled} onClick={() => onSave(false)}>
          แค่เปลี่ยนวัน
        </Button>
        <Button size="sm" className={primary} disabled={disabled} onClick={() => onSave(true)}>
          ส่งกลับให้แก้ไข
        </Button>
      </div>
    </div>
  );
}
