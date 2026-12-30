"use client";

import { useMemo, useRef, useState } from "react";
import { isPhotoFile } from "@/lib/upload-file-kind";
import { useReminderSettingsStore } from "@/modules/report_task/store/reminder-settings-store";
import { MeetingReminderPicker, defaultMeetingReminder } from "@/modules/report_task/components/calendar/meeting-reminder-picker";
import { meetingLink } from "@/modules/report_task/lib/meeting-link";
import { meetingWhen } from "@/modules/report_task/lib/meeting-when";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/modules/report_task/components/ui/dialog";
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
import { Button } from "@/modules/report_task/components/ui/button";
import { Input } from "@/modules/report_task/components/ui/input";
import { Checkbox } from "@/modules/report_task/components/ui/checkbox";
import { Label } from "@/modules/report_task/components/ui/label";
import { Textarea } from "@/modules/report_task/components/ui/textarea";
import { Switch } from "@/modules/report_task/components/ui/switch";
import { Avatar, AvatarFallback, AvatarImage } from "@/modules/report_task/components/ui/avatar";
import { Popover, PopoverContent, PopoverTrigger } from "@/modules/report_task/components/ui/popover";
import { DatePickerField } from "@/modules/report_task/components/shared/date-picker-field";
import { TimePickerField } from "@/modules/report_task/components/shared/time-picker-field";
import { AttendeePicker } from "@/modules/report_task/components/shared/attendee-picker";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/modules/report_task/components/ui/select";
import { departmentIdsOf, departments, getDepartment, getUser, users, canManage, assignableUsers } from "@/modules/report_task/lib/directory";
import { departmentsLabel } from "@/modules/report_task/lib/department-label";
import { taskPriorityOrder, priorityMeta } from "@/modules/report_task/lib/task-meta";
import { useLeaveTypeStore } from "@/modules/report_task/store/leave-type-store";
import { computeMonthlyLeaveStatus } from "@/modules/report_task/lib/leave-quota";
import { countryHolidayGrantResolver } from "@/modules/report_task/lib/holiday-grant";
import { useTaskStore } from "@/modules/report_task/store/task-store";
import { useMeetingStore } from "@/modules/report_task/store/meeting-store";
import { useLeaveStore } from "@/modules/report_task/store/leave-store";
import { useHolidayStore, THAI_SOURCE } from "@/modules/report_task/store/holiday-store";
import { useRoutineDayOffStore } from "@/modules/report_task/store/routine-dayoff-store";
import { expandRule, projectedRoutineQuotaTotal, quotaForDepartment, weekdayLabelTh, WEEKDAY_SHORT_TH } from "@/modules/report_task/lib/routine-dayoff";
import { useIdentityStore } from "@/modules/report_task/store/identity-store";
import { useNotificationStore } from "@/modules/report_task/store/notification-store";
import { useProjectTopicStore } from "@/modules/report_task/store/project-topic-store";
import type { Attachment, CalendarEvent, ChecklistItem, LeaveType, Task, TaskPriority, TaskProjectLink, TaskRecurrenceRule, TaskSource } from "@/modules/report_task/types";
import { describeRule, formatThaiDate, occurrenceDate, templateFromTask, validateRule } from "@/modules/report_task/lib/task-recurrence";
import { defaultRecurrenceRule, RecurrenceFields, RecurrencePreview } from "@/modules/report_task/components/kanban/recurrence-fields";
import { cn } from "@/modules/report_task/lib/utils";
import { CompletionRuleInfo, SharedItemInfo } from "./completion-rule-guide";
import { todayIso } from "@/modules/report_task/lib/now";
import { isSelfOnlyTask } from "@/modules/report_task/lib/personal-task";
import { SHARED_CHECKLIST_OWNER } from "@/modules/report_task/lib/task-completion";
import { useCeoTitle } from "@/lib/ceo-title-client";
import { formatFileSize, formatDate } from "@/modules/report_task/lib/format";
import { uploadTaskAttachment } from "@/modules/report_task/lib/task-attachment-upload";
import {
  Type,
  User,
  Building2,
  Flag,
  Clock,
  CalendarDays,
  AlignLeft,
  Users,
  Bell,
  MapPin,
  Video,
  ListChecks,
  Check,
  Plane,
  Tag,
  Repeat,
  AlarmClockOff,
  CalendarSearch,
  CalendarOff,
  Paperclip,
  Image as ImageIcon,
  FileText,
  X,
  Loader2,
  Star,
  ChevronDown,
  SlidersHorizontal,
  Lock,
} from "lucide-react";
import { toast } from "sonner";
import { filesFromDataTransfer, hasClipboardText } from "@/lib/annotate/annotate";
import { AttachMenu } from "@/modules/report_task/components/shared/attach-menu";
import { uuid } from "@/modules/report_task/lib/uuid";
import { PasteDropFiles } from "@/components/annotate/paste-drop-files";
import { useBoardTx } from "@/lib/area-tx/board";
import type { AreaTx } from "@/lib/area-tx/core";

type ItemType = "task" | "meeting" | "leave" | "dayoff";

function hhmm(iso: string) {
  return new Date(iso).toLocaleTimeString("th-TH", { hour: "2-digit", minute: "2-digit", hour12: false });
}

/**
 * Scheduling-assistant-style availability, one row per attendee — meeting
 * overlaps are checked against the exact picked time; leave/holiday/routine
 * days off block the whole day (none of those record partial-day hours as
 * structured data, only as free text in the title, so "touches this date"
 * is the best signal available).
 */
function attendeeAvailabilityFor(tx: AreaTx, params: {
  attendeeIds: string[];
  date: string;
  start: string;
  end: string;
  allDay: boolean;
  existingMeetings: CalendarEvent[];
  existingLeaves: CalendarEvent[];
  leaveTypes: { id: string; label: string }[];
  holidays: CalendarEvent[];
  routinePickedDates: Record<string, string[]>;
  routineRules: { id: string; userId: string; weekday: number; startDate: string; endDate?: string }[];
  routineRuleExceptions: Record<string, string>;
}): { userId: string; name: string; busy: boolean; reasons: string[] }[] {
  const {
    attendeeIds,
    date,
    start,
    end,
    allDay,
    existingMeetings,
    existingLeaves,
    leaveTypes,
    holidays,
    routinePickedDates,
    routineRules,
    routineRuleExceptions,
  } = params;
  if (attendeeIds.length === 0 || !date) return [];
  const newStart = new Date(allDay ? `${date}T00:00:00` : `${date}T${start}:00`);
  const newEnd = new Date(allDay ? `${date}T23:59:59` : `${date}T${end}:00`);
  const timeValid = newEnd > newStart;

  return attendeeIds.map((uid) => {
    const reasons: string[] = [];
    if (timeValid) {
      for (const m of existingMeetings) {
        if (!m.attendeeIds?.includes(uid)) continue;
        const mStart = new Date(m.start);
        const mEnd = new Date(m.end ?? m.start);
        if (mStart >= newEnd || mEnd <= newStart) continue;
        reasons.push(tx("k69", { p0: String(m.title), p1: String(m.allDay ? tx.raw("k68") : `${hhmm(m.start)}-${hhmm(m.end ?? m.start)}`) }));
      }
    }
    for (const l of existingLeaves) {
      if (l.userId !== uid) continue;
      if (date < l.start.slice(0, 10) || date >= (l.end ?? l.start).slice(0, 10)) continue;
      reasons.push(leaveTypes.find((t) => t.id === l.leaveType)?.label ?? l.leaveType ?? tx.raw("k70"));
    }
    const attendeeDeptId = getUser(uid)?.departmentId;
    for (const h of holidays) {
      if (date < h.start.slice(0, 10) || date >= h.end.slice(0, 10)) continue;
      if (h.departmentIds && h.departmentIds.length > 0 && !h.departmentIds.includes(attendeeDeptId ?? "")) continue;
      reasons.push(h.title);
    }
    const hasRoutineDayOff =
      (routinePickedDates[uid] ?? []).includes(date) ||
      routineRules.some((r) => r.userId === uid && expandRule(r, routineRuleExceptions, date.slice(0, 7)).includes(date));
    if (hasRoutineDayOff) reasons.push(tx.raw("k71"));

    return { userId: uid, name: getUser(uid)?.name ?? tx.raw("k72"), busy: reasons.length > 0, reasons };
  });
}

/**
 * Turn picked File objects into real, uploaded Attachment records (same
 * /api/report-task/uploads path as the task detail sheet's attach flow —
 * see task-attachment-upload.ts). A single bad file (unsupported type, over
 * the org's size limit) shouldn't block creating the task/meeting with
 * everything else that did upload, so failures are toasted individually and
 * just dropped from the result instead of rejecting the whole batch.
 */
async function buildAttachments(tx: AreaTx, files: File[], uploadedBy: string): Promise<Attachment[]> {
  const results: Attachment[] = [];
  for (const file of files) {
    try {
      results.push(await uploadTaskAttachment(file, uploadedBy));
    } catch (err) {
      toast.error(err instanceof Error ? tx.label(err.message) : tx("k73", { p0: String(file.name) }));
    }
  }
  return results;
}

const typeMeta: Record<ItemType, { label: string; icon: React.ElementType }> = {
  task: { label: "งาน", icon: ListChecks },
  meeting: { label: "ประชุม", icon: Users },
  leave: { label: "วันลา", icon: Plane },
  dayoff: { label: "วันหยุดประจำ", icon: CalendarOff },
};

// One field row with an Outlook-style leading icon.
function Row({ icon: Icon, children }: { icon: React.ElementType; children: React.ReactNode }) {
  return (
    <div className="flex gap-3">
      <Icon className="h-4.5 w-4.5 text-[var(--ink-soft)] mt-2 shrink-0" />
      <div className="flex-1 min-w-0">{children}</div>
    </div>
  );
}

export function NewTaskDialog({
  open,
  onOpenChange,
  defaultType = "task",
  allowedTypes: allowedTypesProp = ["task", "meeting"],
  defaultDate,
  defaultTitle,
  defaultDescription,
  defaultAssigneeIds,
  defaultFiles,
  source,
  project,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  defaultType?: ItemType;
  allowedTypes?: ItemType[];
  /** Pre-fill the date fields (YYYY-MM-DD), e.g. when opened from a calendar day. */
  defaultDate?: string;
  /** Pre-fill the title field — e.g. "เปิดเป็นงาน" from a report post seeds it with the post's title. */
  defaultTitle?: string;
  /** เติมรายละเอียด / ผู้รับผิดชอบ / ไฟล์แนบไว้ก่อน — "เปิดเป็นงาน" จากข้อความแชท (27/10/2569) */
  defaultDescription?: string;
  defaultAssigneeIds?: string[];
  defaultFiles?: File[];
  /** ต้นทางของงาน (โพสต์/ความคิดเห็น/แชท) — เก็บในงาน กดกลับไปดูได้จากหน้ารายละเอียดงาน */
  source?: TaskSource;
  /** เปิดจากหน้าโปรเจกต์ — ผูกงานกับโปรเจกต์ตั้งแต่สร้าง ให้แจ้งเตือนมอบหมายงานบอกชื่อโปรเจกต์ได้ (13/11/2569) · ไม่ส่ง = เหมือนเดิม */
  project?: TaskProjectLink;
  /** Fires with the new task's id right after a task (not meeting/leave) is created — lets a caller that opened this dialog for a specific purpose (e.g. linking a report post to the task it spawned) follow up without guessing the id. */
  onCreated?: (taskId: string, title?: string) => void;
}) {
  const tx = useBoardTx();
  const addTask = useTaskStore((s) => s.addTask);
  const addMeeting = useMeetingStore((s) => s.addMeeting);
  const existingMeetings = useMeetingStore((s) => s.meetings);
  const addLeave = useLeaveStore((s) => s.addLeave);
  const existingLeaves = useLeaveStore((s) => s.leaves);
  const holidays = useHolidayStore((s) => s.holidays);
  const routinePickedDates = useRoutineDayOffStore((s) => s.pickedDates);
  const routineRules = useRoutineDayOffStore((s) => s.rules);
  const routineRuleExceptions = useRoutineDayOffStore((s) => s.ruleExceptions);
  const addRoutinePickedDate = useRoutineDayOffStore((s) => s.addPickedDate);
  const addRoutineRule = useRoutineDayOffStore((s) => s.addRule);
  const routineCompanyQuota = useRoutineDayOffStore((s) => s.companyMonthlyQuota);
  const routineUseDeptOverrides = useRoutineDayOffStore((s) => s.useDepartmentOverrides);
  const routineDeptQuotas = useRoutineDayOffStore((s) => s.departmentQuotas);
  const notifyMany = useNotificationStore((s) => s.notifyMany);
  const viewingAsUserId = useIdentityStore((s) => s.viewingAsUserId);
  const ceo = useCeoTitle();
  const projectTopics = useProjectTopicStore((s) => s.topics);
  const addProjectTopic = useProjectTopicStore((s) => s.addTopic);
  const [selectedTopicId, setSelectedTopicId] = useState<string>("none");
  const [creatingTopic, setCreatingTopic] = useState(false);
  const [newTopicName, setNewTopicName] = useState("");
  const leaveTypes = useLeaveTypeStore((s) => s.types);
  // ยังไม่มีชื่อตัวเองในรายชื่อ (เพิ่งเปิดหน้า รายชื่อจริงยังโหลดไม่เสร็จ) — แสดงว่างไปก่อน ไม่ให้หน้าพัง
  const assignedByUser = getUser(viewingAsUserId) ?? { name: "", avatar: "", avatarUrl: null };
  // Scheduling a meeting pulls other people's calendars into it — a
  // department head/owner call, not something a regular employee can do.
  const allowedTypes = canManage(viewingAsUserId) ? allowedTypesProp : allowedTypesProp.filter((t) => t !== "meeting");
  // Who a task can be assigned to: anyone in the company, regardless of who's
  // creating it or which department they're in — cross-team hand-offs are a
  // normal part of how work moves here ("เอาให้ทุกคนแอดงานได้").

  // When opened from a calendar day, dates start on that day (remounted via key
  // in the parent, so the initializers below pick it up cleanly).
  const initialDate = defaultDate ?? todayIso();

  const [rawType, setItemType] = useState<ItemType>(defaultType);
  // Clamp to the currently-allowed types (e.g. leave only on the leave calendar).
  const itemType: ItemType = allowedTypes.includes(rawType) ? rawType : allowedTypes[0]!;

  // Shared
  const [title, setTitle] = useState(defaultTitle ?? "");
  const [description, setDescription] = useState(defaultDescription ?? "");
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);

  // Task fields — department auto-derives from the primary (first) assignee.
  // Starts empty rather than defaulting to someone (previously always
  // users[0], not even the person creating the task) — auto-assigning is
  // presumptuous, and picking a name is a deliberate call every time.
  const [assigneeIds, setAssigneeIds] = useState<string[]>(defaultAssigneeIds ?? []);
  const pickableAssignees = assignableUsers(assigneeIds);
  const [priority, setPriority] = useState<TaskPriority>("medium");
  const [startDate, setStartDate] = useState(initialDate);
  const [dueDate, setDueDate] = useState(initialDate);
  const [dueTime, setDueTime] = useState("");
  // งานทำซ้ำ — ปิดไว้ = งานครั้งเดียวแบบเดิมทุกอย่าง
  const [repeatOn, setRepeatOn] = useState(false);
  const [repeatRule, setRepeatRule] = useState<TaskRecurrenceRule | null>(null);
  const effectiveRule: TaskRecurrenceRule = { ...(repeatRule ?? defaultRecurrenceRule(startDate)), anchor: startDate };
  const derivedDepartmentIds = departmentIdsOf(assigneeIds);
  // ตัวเลือก "แผนก" เองในตัวเลือกขั้นสูง (ดูด้านล่าง) — คนละเรื่องกับ
  // derivedDepartmentIds ข้างบน: อันนั้นคือแผนกจริงของงาน (มาจากคนที่มอบหมาย
  // ให้ ใช้ตอนบันทึกจริง ไม่แตะ) ส่วนอันนี้แค่ "จะเลือกดู/สร้างหัวข้อโปรเจคของ
  // แผนกไหน" เผื่ออยากดูโปรเจคของแผนกอื่นก่อนจะรู้ว่าจะมอบหมายให้ใคร หรือยังไม่
  // ได้เลือกคนเลยก็เลือกแผนกดูโปรเจคได้ก่อน ("เลือกแผนก แล้วเลือกข้อมูลในแผนก
  // นั้น หรือจะสร้างโปรเจคใหม่ในแผนกนั้น") ไม่ตั้งค่า (null) = ใช้แผนกที่ derive
  // จากคนที่เลือกไว้ตามเดิม
  const [manualScopeDeptId, setManualScopeDeptId] = useState<string | null>(null);
  const effectiveScopeDeptIds = manualScopeDeptId ? [manualScopeDeptId] : derivedDepartmentIds;

  // "หัวข้อโปรเจค" ในตัวเลือกขั้นสูงด้านล่าง — เดิมเป็นลิสต์รวมทั้งบริษัทเสมอ
  // ("PV-5th", "Sales Report -A/R", "MM", "tttt" ปนกันหมดไม่ว่าใครเปิดฟอร์ม)
  // โปรเจคที่สร้างใหม่ตอนนี้แท็กแผนกของตัวเองไว้แล้ว (ดู confirmCreateProjectTopic
  // + ProjectTopic.departmentId's doc) จึงเช็คจากตรงนั้นก่อนได้เลย — ส่วนโปรเจค
  // เก่าที่สร้างไว้ก่อนมีฟิลด์นี้ (departmentId ว่าง) ยังต้องอนุมานจากงานที่มีอยู่
  // จริงเหมือนเดิม: มีงานที่ departmentIds ตรงกับแผนกที่เลือกไว้ (ไม่ว่าจะ derive
  // มาจากคนหรือเลือกแผนกเองก็ตาม) ก็ถือว่าหัวข้อนั้น "อยู่ในแผนกนี้" ("เลือกก่อนว่า
  // แผนกไหน แล้ว filter ว่าแผนกนั้นมีโปรเจคอะไร") ยังไม่เลือกทั้งคนและแผนกเลย
  // (effectiveScopeDeptIds ว่าง) ก็โชว์ทุกหัวข้อเหมือนเดิม
  const allTasksForTopicScope = useTaskStore((s) => s.tasks);
  const departmentTopicIds = useMemo(() => {
    if (effectiveScopeDeptIds.length === 0) return null;
    const ids = new Set<string>();
    for (const topic of projectTopics) {
      if (topic.departmentId && effectiveScopeDeptIds.includes(topic.departmentId)) ids.add(topic.id);
    }
    for (const t of allTasksForTopicScope) {
      if (!t.projectTopicId) continue;
      const topic = projectTopics.find((pt) => pt.id === t.projectTopicId);
      if (topic?.departmentId) continue; // มีค่าจริงอยู่แล้ว ไม่ต้องเดาซ้ำจากงาน
      if (t.departmentIds.some((d) => effectiveScopeDeptIds.includes(d))) ids.add(t.projectTopicId);
    }
    return ids;
    // effectiveScopeDeptIds is a fresh array every render — depend on its real
    // sources (assigneeIds, manualScopeDeptId) instead, same as before.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [assigneeIds, manualScopeDeptId, allTasksForTopicScope, projectTopics]);
  // เผื่อคนเลือกหัวข้อไว้ก่อนแล้วค่อยเปลี่ยนผู้รับผิดชอบ/แผนกทีหลัง — ตัวที่
  // เลือกไว้แล้วยังต้องโผล่ในลิสต์เสมอ ต่อให้ไม่ตรงแผนกใหม่แล้วก็ตาม ไม่งั้นค่าที่
  // เลือกไว้จะหายไปจากตัวเลือกแบบไม่มีปี่มีขลุ่ย
  const visibleProjectTopics = departmentTopicIds
    ? projectTopics.filter((t) => departmentTopicIds.has(t.id) || t.id === selectedTopicId)
    : projectTopics;
  const scopeDeptNamesJoined = effectiveScopeDeptIds
    .map((id) => getDepartment(id)?.name)
    .filter((name): name is string => !!name)
    .join("/");
  const departmentNamesForTopicHint = tx.raw("k74") + scopeDeptNamesJoined;

  // งานเดี่ยว/งานกลุ่ม — explicit, chosen at creation (not re-derived from
  // assigneeIds.length later). Individual locks the assignee picker to one
  // person; group allows multi-select.
  const [taskMode, setTaskMode] = useState<"individual" | "group">((defaultAssigneeIds?.length ?? 0) > 1 ? "group" : "individual");
  // ติ๊ก "งานส่วนตัว" = ผู้รับผิดชอบคือตัวเองคนเดียว ซ่อนช่องเลือกคน (personal-task.ts)
  // เลือกตัวเองคนเดียวจากช่องเลือกคนเองก็เป็นงานส่วนตัวเหมือนกัน — ขึ้นข้อความบอกใต้ช่องนั้น
  const [personalMode, setPersonalMode] = useState(false);
  // งานกลุ่ม: ปิดงานเมื่อครบทุกคน (ค่าเดิม) หรือคนใดคนหนึ่งเสร็จก็พอ
  const [completionRule, setCompletionRule] = useState<"all" | "any" | "shared">("all");
  // ช่วยกันทำ ย้ายมาอยู่ในเช็คลิสต์ (ผู้ใช้ 10/11/2569) — เลือกได้ทีละข้อว่าเป็นของใคร หรือ "ช่วยกันทำ" (ใครในงานติ๊กก็ได้)
  // ทุกข้อเป็นช่วยกันทำ = บันทึกเป็นกติกา "ช่วยกันทำ" แบบเดิมทุกอย่าง · ปน = ข้อช่วยกันทำต้องเสร็จก่อนทุกคนถึงครบ
  const groupMany = taskMode === "group" && assigneeIds.length > 1;
  // เจ้าของแต่ละข้อ = คนที่เลือกอยู่ตอนนี้เสมอ — เดิมใช้คนที่เลือกไว้ตอนพิมพ์ข้อนั้นตลอด (เลือก A แล้วเอาออก/สลับเป็นกลุ่ม
  // รายการยังขึ้น A ทั้งที่ไม่ได้อยู่ในงาน และส่งไปเป็นเจ้าของจริงด้วย) · งานเดี่ยว = ทุกข้อเป็นของคนเดียว · คนที่ถูกเอาออก = คนแรก
  const ownerOf = (ownerId: string) =>
    ownerId === SHARED_CHECKLIST_OWNER && groupMany
      ? SHARED_CHECKLIST_OWNER
      : taskMode === "individual" || !assigneeIds.includes(ownerId)
        ? (assigneeIds[0] ?? "")
        : ownerId;
  const ownerLabel = (ownerId: string) => (ownerId === SHARED_CHECKLIST_OWNER ? tx.raw("k75") : getUser(ownerId)?.name);
  // ตัวเลือกขั้นสูง (เช็คลิสต์ · เดี่ยว/กลุ่ม · หัวข้อโปรเจค · ไฟล์แนบ) — เริ่มพับไว้ทุกครั้ง ไม่จำโหมดล่าสุด
  const [showAdvanced, setShowAdvanced] = useState(false);
  // ติ๊ก "มีเช็คลิสต์" ถึงจะเห็นช่องเพิ่มรายการ — ไม่ติ๊ก = ไม่มีเช็คลิสต์ ไม่กินที่
  const [useChecklist, setUseChecklist] = useState(false);
  // Point person on a group task — display-only label, optional even then.
  const [mainAssigneeId, setMainAssigneeId] = useState<string>("");
  // Staged files/images — uploaded for real (see buildAttachments) only once
  // the task is actually created, same as meetFiles below.
  const [taskFiles, setTaskFiles] = useState<File[]>(defaultFiles ?? []);
  // Every task needs at least one checklist item — an assignee's part is
  // done once every item they own is checked (see task-completion.ts).
  const [checklistItems, setChecklistItems] = useState<{ id: string; text: string; ownerId: string }[]>([]);
  const [newChecklistText, setNewChecklistText] = useState("");
  const [newChecklistOwnerId, setNewChecklistOwnerId] = useState("");
  // Group-only, opt-in per-assignee due date override — sparse by design,
  // only people who diverge from the shared due date get an entry.
  const [useAssigneeDueDates, setUseAssigneeDueDates] = useState(false);
  const [assigneeDueDateOverrides, setAssigneeDueDateOverrides] = useState<Record<string, string>>({});

  // Meeting fields
  const [meetAttendeeIds, setMeetAttendeeIds] = useState<string[]>([]);
  // Department is derived from attendees — pick people, the department(s) follow.
  const meetDeptIds = departmentIdsOf(meetAttendeeIds);
  const [meetDate, setMeetDate] = useState(initialDate);
  const [meetStart, setMeetStart] = useState("10:00");
  const [meetEnd, setMeetEnd] = useState("11:00");
  const [meetLocation, setMeetLocation] = useState("");
  const [meetOnline, setMeetOnline] = useState(false);
  const meetingLeads = useReminderSettingsStore((s) => s.settings.meeting.leadMinutes);
  const [meetReminder, setMeetReminder] = useState(() => defaultMeetingReminder(meetingLeads));
  const [meetAllDay, setMeetAllDay] = useState(false);
  // Staged files/images — uploaded for real (see buildAttachments) only once
  // the meeting is actually created, so a cancelled dialog never uploads
  // anything.
  const [meetFiles, setMeetFiles] = useState<File[]>([]);

  // Scheduling-assistant-style availability, one row per attendee — replaces
  // the old "double-booking only" conflict check with the fuller picture
  // (meetings + leave + holiday + routine days off), same idea as Outlook's
  // Scheduling Assistant. Informational only — some overlaps are legitimate
  // (a quick sync during a standing block), so it warns rather than blocks.
  const attendeeAvailability = useMemo(
    () =>
      attendeeAvailabilityFor(tx, {
        attendeeIds: meetAttendeeIds,
        date: meetDate,
        start: meetStart,
        end: meetEnd,
        allDay: meetAllDay,
        existingMeetings,
        existingLeaves,
        leaveTypes,
        holidays,
        routinePickedDates,
        routineRules,
        routineRuleExceptions,
      }),
    [
      meetAttendeeIds,
      meetDate,
      meetStart,
      meetEnd,
      meetAllDay,
      existingMeetings,
      existingLeaves,
      leaveTypes,
      holidays,
      routinePickedDates,
      routineRules,
      routineRuleExceptions,
    ]
  );

  // Leave fields
  const [leaveUserId, setLeaveUserId] = useState(viewingAsUserId);
  const [leaveType, setLeaveType] = useState<LeaveType>(leaveTypes[0]?.id ?? "vacation");
  const [leaveStart, setLeaveStart] = useState(initialDate);
  const [leaveEnd, setLeaveEnd] = useState(initialDate);
  // A specific time range only makes sense for a single-day leave (e.g. a
  // half-day) — a multi-day request stays all-day regardless of this toggle.
  const [leaveAllDay, setLeaveAllDay] = useState(true);
  const [leaveStartTime, setLeaveStartTime] = useState("09:00");
  const [leaveEndTime, setLeaveEndTime] = useState("13:00");

  // Routine day-off fields — a second entry point into the same feature as
  // the calendar sidebar's "วันหยุดประจำของฉัน" card (same store actions,
  // same quota rules), for whoever doesn't have that sidebar open or just
  // expects every schedule item to be creatable from one dialog.
  const [dayoffDate, setDayoffDate] = useState(initialDate);
  const [dayoffRecurring, setDayoffRecurring] = useState(false);
  const [dayoffWeekdays, setDayoffWeekdays] = useState<Set<number>>(new Set());
  const [dayoffUntil, setDayoffUntil] = useState("");

  const myRoutinePicked = routinePickedDates[viewingAsUserId] ?? [];
  const myRoutineQuota = quotaForDepartment(
    getUser(viewingAsUserId)?.departmentId,
    routineCompanyQuota,
    routineDeptQuotas,
    routineUseDeptOverrides
  );
  const dayoffTargetMonth = dayoffDate.slice(0, 7);
  // Deduped by date (a rule's occurrence can land on the same date as a
  // manual pick, or two rules can overlap) — feeds both the displayed "used
  // this month" count and the recurring-rule quota preview below, so neither
  // one double-counts a day that's already accounted for.
  const myEffectiveDatesThisMonth = Array.from(
    new Set([
      ...myRoutinePicked.filter((d) => d.slice(0, 7) === dayoffTargetMonth),
      ...routineRules
        .filter((r) => r.userId === viewingAsUserId)
        .flatMap((r) => expandRule(r, routineRuleExceptions, dayoffTargetMonth)),
    ])
  );
  const myRoutineUsedThisMonth = myEffectiveDatesThisMonth.length;

  // Annual quota check — days already taken this year (of this type, by this
  // person) plus what this request would add, against the type's configured
  // quota (undefined quota = unlimited, nothing to check). Doesn't account
  // for existing half-day leaves precisely (they're stored as a normal 1-day
  // span with the hours only noted in the title) — close enough for a warning,
  // not exact accounting.
  const requestedLeaveDays = useMemo(() => {
    if (leaveStart === leaveEnd && !leaveAllDay) return 0.5;
    const days = Math.round((new Date(`${leaveEnd}T00:00:00Z`).getTime() - new Date(`${leaveStart}T00:00:00Z`).getTime()) / 86400000) + 1;
    return Math.max(days, 0);
  }, [leaveStart, leaveEnd, leaveAllDay]);
  const usedLeaveDays = useMemo(() => {
    const year = new Date(`${leaveStart}T00:00:00`).getFullYear();
    return existingLeaves
      .filter((l) => l.userId === leaveUserId && l.leaveType === leaveType && new Date(l.start).getFullYear() === year)
      .reduce((sum, l) => sum + Math.round((new Date(l.end).getTime() - new Date(l.start).getTime()) / 86400000), 0);
  }, [existingLeaves, leaveUserId, leaveType, leaveStart]);
  const activeLeaveType = leaveTypes.find((t) => t.id === leaveType);
  const leaveQuota = activeLeaveType?.quotaMode === "annual" ? activeLeaveType.annualQuota : undefined;
  const leaveExceedsQuota = leaveQuota !== undefined && usedLeaveDays + requestedLeaveDays > leaveQuota;

  // Monthly accrual status — as of the leave's start month, including this
  // request's days as if already taken, so the banner reflects what balance
  // would remain after submitting.
  const monthlyStatus = useMemo(() => {
    if (activeLeaveType?.quotaMode !== "monthly") return null;
    const usage = existingLeaves
      .filter((l) => l.userId === leaveUserId && l.leaveType === leaveType)
      .map((l) => ({
        date: l.start,
        days: Math.round((new Date(l.end).getTime() - new Date(l.start).getTime()) / 86400000),
      }));
    usage.push({ date: leaveStart, days: requestedLeaveDays });
    const grant =
      activeLeaveType.monthlySource === "country"
        ? countryHolidayGrantResolver(holidays, activeLeaveType.holidayCountryCode ?? THAI_SOURCE, activeLeaveType.monthlyGrantOverrides)
        : activeLeaveType.monthlyGrant ?? 0;
    return computeMonthlyLeaveStatus(grant, activeLeaveType.expiryMonths, usage, new Date(`${leaveStart}T00:00:00`));
  }, [activeLeaveType, existingLeaves, leaveUserId, leaveType, leaveStart, requestedLeaveDays, holidays]);
  const monthlyExceeds = monthlyStatus !== null && monthlyStatus.availableNow < 0;

  // Mirrors handleSubmit's toast-and-return checks below, minus the toasts —
  // used to visibly disable the submit button instead of only rejecting the
  // click after the fact (report composer already does this; this dialog
  // didn't, which read as inconsistent between the two forms).
  const canSubmit = useMemo(() => {
    if (itemType !== "leave" && itemType !== "dayoff" && !title.trim()) return false;
    if (itemType === "task" && assigneeIds.length === 0) return false;
    if (itemType === "task" && dueDate < startDate) return false;
    if (itemType === "meeting" && !meetAllDay && meetEnd <= meetStart) return false;
    if (itemType === "leave") {
      if (leaveEnd < leaveStart) return false;
      if (leaveStart === leaveEnd && !leaveAllDay && leaveEndTime <= leaveStartTime) return false;
      const newEndExclusive = new Date(`${leaveEnd}T00:00:00Z`);
      newEndExclusive.setUTCDate(newEndExclusive.getUTCDate() + 1);
      const overlap = existingLeaves.some(
        (l) => l.userId === leaveUserId && leaveStart < l.end.slice(0, 10) && l.start < newEndExclusive.toISOString().slice(0, 10)
      );
      if (overlap || leaveExceedsQuota || monthlyExceeds) return false;
    }
    return true;
  }, [
    itemType,
    title,
    assigneeIds,
    checklistItems,
    dueDate,
    startDate,
    meetAllDay,
    meetEnd,
    meetStart,
    leaveEnd,
    leaveStart,
    leaveAllDay,
    leaveEndTime,
    leaveStartTime,
    existingLeaves,
    leaveUserId,
    leaveExceedsQuota,
    monthlyExceeds,
  ]);

  function reset() {
    setTitle("");
    setMeetReminder(defaultMeetingReminder(meetingLeads));
    setDescription("");
    setAssigneeIds([]);
    setPersonalMode(false);
    setPriority("medium");
    setStartDate(initialDate);
    setDueDate(initialDate);
    setTaskMode("individual");
    setShowAdvanced(false);
    setMainAssigneeId("");
    setTaskFiles([]);
    setChecklistItems([]);
    setUseChecklist(false);
    setNewChecklistText("");
    setNewChecklistOwnerId("");
    setUseAssigneeDueDates(false);
    setAssigneeDueDateOverrides({});
    setMeetAttendeeIds([]);
    setMeetDate(initialDate);
    setMeetStart("10:00");
    setMeetEnd("11:00");
    setMeetLocation("");
    setMeetOnline(false);
    setMeetAllDay(false);
    setMeetFiles([]);
    setLeaveUserId(viewingAsUserId);
    setLeaveType(leaveTypes[0]?.id ?? "vacation");
    setLeaveStart(initialDate);
    setLeaveEnd(initialDate);
    setLeaveAllDay(true);
    setLeaveStartTime("09:00");
    setLeaveEndTime("13:00");
    setDayoffDate(initialDate);
    setDayoffRecurring(false);
    setDayoffWeekdays(new Set());
    setDayoffUntil("");
    setRepeatOn(false);
    setRepeatRule(null);
  }

  async function createTask() {
    // ไฟล์ที่แนบตอนสั่งงานเป็นของผู้สั่งงานเสมอ (แม้สั่งงานให้ตัวเอง) — ไม่ให้ไปนับเป็น "ไฟล์ส่งงาน"
    const attachments = (await buildAttachments(tx, taskFiles, viewingAsUserId)).map((a) => ({ ...a, role: "brief" as const }));
    const now = new Date().toISOString();
    const allShared = groupMany && checklistItems.length > 0 && checklistItems.every((c) => ownerOf(c.ownerId) === SHARED_CHECKLIST_OWNER);
    const closeRule = allShared ? "shared" : completionRule;
    const checklist: ChecklistItem[] = checklistItems.map((c) => {
      const owner = ownerOf(c.ownerId);
      return {
        id: `task-chk-${uuid()}`,
        text: c.text,
        done: false,
        // ทุกข้อช่วยกันทำ = กติกา "ช่วยกันทำ" เดิม (ข้อไม่มีเจ้าของ) · ปนกัน = ข้อนั้นติด shared
        ...(allShared ? {} : owner === SHARED_CHECKLIST_OWNER ? { shared: true } : { ownerId: owner || assigneeIds[0] }),
      };
    });
    // Only keep overrides for assignees still picked and whose date actually
    // diverges from the shared due date — keeps the field sparse.
    const assigneeDueDates =
      taskMode === "group"
        ? Object.fromEntries(
            Object.entries(assigneeDueDateOverrides).filter(
              ([uid, d]) => assigneeIds.includes(uid) && d && d !== dueDate
            )
          )
        : {};
    // ทำซ้ำ: กำหนดส่งรอบแรกมาจากตาราง ไม่ใช่ช่อง "กำหนดส่ง"
    const firstDue = repeatOn ? (occurrenceDate(effectiveRule, 1) ?? dueDate) : dueDate;
    const task: Task = {
      // Two people creating a task in the same millisecond would otherwise
      // collide, and with the file-backed store's whole-collection
      // write-through, a colliding id means one task silently overwrites
      // the other.
      id: `task-${uuid()}`,
      title: title.trim(),
      description: description.trim(),
      ...(source ? { source } : {}),
      status: "todo",
      priority,
      taskMode,
      assigneeIds,
      // งานส่วนตัวแบบกลุ่ม — เห็นเฉพาะคนในงาน ไม่นับคะแนน (personal-task.ts)
      ...(personalMode && taskMode === "group" && assigneeIds.length > 1 ? { personalGroup: true } : {}),
      // ส่วนตัว = ติ๊กช่อง "ส่วนตัว" เท่านั้น — มอบให้ตัวเองโดยไม่ติ๊กเป็นงานปกติ (ผู้ใช้ 14/12/2569)
      ...(!personalMode && isSelfOnlyTask({ assignedById: viewingAsUserId, assigneeIds }) ? { selfWork: true } : {}),
      ...(taskMode === "group" && mainAssigneeId && assigneeIds.includes(mainAssigneeId) ? { mainAssigneeId } : {}),
      ...(groupMany && closeRule !== "all" ? { completionRule: closeRule } : {}),
      assignedById: viewingAsUserId,
      departmentIds: derivedDepartmentIds,
      startDate: new Date(startDate).toISOString(),
      dueDate: new Date(firstDue).toISOString(),
      originalDueDate: new Date(firstDue).toISOString(),
      ...(dueTime ? { dueTime } : {}),
      ...(Object.keys(assigneeDueDates).length > 0 ? { assigneeDueDates } : {}),
      attachments,
      comments: [],
      revisions: [],
      reactions: [],
      checklist,
      completedAssigneeIds: [],
      showChecklistOnCard: false,
      ...(selectedTopicId !== "none" ? { projectTopicId: selectedTopicId } : {}),
      ...(project ? { project } : {}),
      createdAt: now,
      updatedAt: now,
    };
    if (repeatOn) {
      task.recurrence = { seriesId: task.id, occurrence: 1, rule: effectiveRule, template: templateFromTask(task) };
    }
    addTask(task);
    toast.success(repeatOn ? tx("k76", { p0: String(describeRule(effectiveRule, tx.en)) }) : tx.raw("k77"));
    onCreated?.(task.id, task.title);
  }

  async function createMeeting() {
    const attachments = await buildAttachments(tx, meetFiles, viewingAsUserId);
    const meeting: CalendarEvent = {
      id: `meet-${uuid()}`,
      title: title.trim(),
      type: "meeting",
      start: meetAllDay ? meetDate : `${meetDate}T${meetStart}:00`,
      end: meetAllDay ? meetDate : `${meetDate}T${meetEnd}:00`,
      allDay: meetAllDay,
      departmentId: meetDeptIds[0],
      departmentIds: meetDeptIds,
      attendeeIds: meetAttendeeIds,
      createdById: viewingAsUserId,
      location: meetOnline ? "ออนไลน์ (Teams/Zoom)" : meetLocation.trim() || "ไม่ระบุสถานที่",
      description: description.trim(),
      attachments,
      reminderMinutes: meetReminder.minutes,
      remindDayBefore: meetReminder.dayBefore,
    };
    addMeeting(meeting);
    if (meetAttendeeIds.length > 0) {
      notifyMany(meetAttendeeIds, viewingAsUserId, `${assignedByUser.name} แท็กคุณในประชุม "${title.trim()}" · ${meetingWhen(meeting.start)}`, meeting.id, meetingLink(meeting.id));
    }
    toast.success(tx.raw("k78"));
  }

  function createLeave() {
    const user = getUser(leaveUserId);
    // FullCalendar's all-day end is exclusive, so add a day to the end date.
    // UTC throughout — mixing local setDate() with a UTC read back (toISOString) rolls the date a day off.
    const endExclusive = new Date(`${leaveEnd}T00:00:00Z`);
    endExclusive.setUTCDate(endExclusive.getUTCDate() + 1);
    // A half-day (specific time range) only applies to a single-day leave —
    // stays `allDay: true`/date-only in storage either way (every date-range
    // check elsewhere — inRange, isPastEvent, the leave sidebar — assumes
    // that shape), the chosen hours just ride along in the title so it's
    // still informative without adding a second time representation to sort out.
    const isHalfDay = !leaveAllDay && leaveStart === leaveEnd;
    const leaveLabel = leaveTypes.find((t) => t.id === leaveType)?.label ?? "ลา";
    const leave: CalendarEvent = {
      id: `leave-${uuid()}`,
      title: `${user?.name.split(" ")[0]} - ${leaveLabel}${isHalfDay ? ` (${leaveStartTime}-${leaveEndTime})` : ""}`,
      type: "leave",
      start: leaveStart,
      end: endExclusive.toISOString().slice(0, 10),
      allDay: true,
      userId: leaveUserId,
      leaveType,
      description: description.trim(),
    };
    addLeave(leave);
    toast.success(tx.raw("k79"));
  }

  // Same two flows as the calendar sidebar's "วันหยุดประจำของฉัน" card — a
  // one-off pick, or a weekly recurring rule — reusing the exact same store
  // actions and quota logic so behavior can't drift between the two entry
  // points.
  function createDayoffOnce() {
    if (myRoutineUsedThisMonth >= myRoutineQuota) {
      toast.error(tx("k80", { p0: String(myRoutineQuota) }));
      return;
    }
    if (myRoutinePicked.includes(dayoffDate)) {
      toast.error(tx.raw("k81"));
      return;
    }
    addRoutinePickedDate(viewingAsUserId, dayoffDate);
    toast.success(tx.raw("k82"));
  }

  function createDayoffRecurring() {
    if (dayoffWeekdays.size === 0) {
      toast.error(tx.raw("k83"));
      return;
    }
    if (dayoffUntil && dayoffUntil < dayoffDate) {
      toast.error(tx.raw("k84"));
      return;
    }
    const myExistingRules = routineRules.filter((r) => r.userId === viewingAsUserId);
    const alreadyCovered = Array.from(dayoffWeekdays).filter((weekday) => myExistingRules.some((r) => r.weekday === weekday));
    if (alreadyCovered.length > 0) {
      toast.error(tx("k85", { p0: String(alreadyCovered.map((w) => tx.label(weekdayLabelTh(w))).join(", ")) }));
      return;
    }
    const projectedTotal = projectedRoutineQuotaTotal(
      Array.from(dayoffWeekdays),
      dayoffDate,
      dayoffUntil || undefined,
      dayoffTargetMonth,
      myEffectiveDatesThisMonth
    );
    if (projectedTotal > myRoutineQuota) {
      toast.error(tx("k86", { p0: String(myRoutineQuota), p1: String(projectedTotal) }));
      return;
    }
    dayoffWeekdays.forEach((weekday) => addRoutineRule(viewingAsUserId, weekday, "กำหนดเอง", dayoffDate, undefined, dayoffUntil || undefined));
    toast.success(tx("k87", { p0: String(Array.from(dayoffWeekdays).map((w) => tx.label(weekdayLabelTh(w))).join(", ")) }));
  }

  function toggleAssignee(userId: string) {
    // งานส่วนตัวแบบกลุ่ม: คนสร้างต้องอยู่ในงานด้วยเสมอ (ผู้ใช้ 10/11/2569 "คนสร้างต้องทำด้วย")
    if (personalMode && userId === viewingAsUserId) return;
    if (taskMode === "individual") {
      setAssigneeIds((prev) => (prev[0] === userId ? [] : [userId]));
      return;
    }
    setAssigneeIds((prev) =>
      prev.includes(userId) ? prev.filter((id) => id !== userId) : [...prev, userId]
    );
  }

  function changeTaskMode(mode: "individual" | "group") {
    setTaskMode(mode);
    if (personalMode) {
      // งานส่วนตัว: เดี่ยว = ตัวเองคนเดียว · กลุ่ม = ตัวเอง + คนที่เลือกเพิ่ม (เริ่มจากตัวเอง)
      setAssigneeIds((prev) => (mode === "individual" ? [viewingAsUserId] : [viewingAsUserId, ...prev.filter((id) => id !== viewingAsUserId)]));
    } else if (mode === "individual" && assigneeIds.length > 1) {
      setAssigneeIds((prev) => prev.slice(0, 1));
    }
    setUseAssigneeDueDates(false);
    setAssigneeDueDateOverrides({});
    setCompletionRule("all");
  }

  function addChecklistDraft() {
    const text = newChecklistText.trim();
    if (!text) return;
    const ownerId = ownerOf(newChecklistOwnerId);
    setChecklistItems((prev) => [...prev, { id: `draft-${uuid()}`, text, ownerId }]);
    setNewChecklistText("");
  }

  function removeChecklistDraft(id: string) {
    setChecklistItems((prev) => prev.filter((c) => c.id !== id));
  }

  function setChecklistDraftOwner(id: string, ownerId: string) {
    setChecklistItems((prev) => prev.map((c) => (c.id === id ? { ...c, ownerId } : c)));
  }



  // Any of these being filled in means closing the dialog would throw away
  // real work, so a plain click on "ยกเลิก"/overlay/Esc must be confirmed.
  const isDirty =
    title.trim() !== "" ||
    description.trim() !== "" ||
    assigneeIds.length > 0 ||
    checklistItems.length > 0 ||
    (itemType === "meeting" && meetLocation.trim() !== "");

  const [confirmDiscardOpen, setConfirmDiscardOpen] = useState(false);

  function requestClose(nextOpen: boolean) {
    if (!nextOpen && isDirty) {
      setConfirmDiscardOpen(true);
      return;
    }
    onOpenChange(nextOpen);
  }

  function discardAndClose() {
    setConfirmDiscardOpen(false);
    // หน้าต่างไม่ถูก unmount ตอนปิด — เดิมไม่ล้าง ⇒ กด "ทิ้งข้อมูล" แล้วเปิดใหม่ ของที่กรอกไว้ยังอยู่ครบ
    reset();
    onOpenChange(false);
  }

  function confirmCreateProjectTopic() {
    const name = newTopicName.trim();
    if (!name) return;
    // แท็กแผนกให้โปรเจคใหม่นี้ (ถ้ารู้แน่ชัด) — เลือกแผนกเองไว้ (manualScopeDeptId)
    // ใช้ตัวนั้นตรงๆ, ไม่งั้นถ้าผู้รับผิดชอบที่เลือกอยู่แผนกเดียวกันหมดก็ใช้แผนก
    // นั้น แต่ถ้าคาบเกี่ยวหลายแผนก (งานนี้ไม่ใช่ตัวแทนที่ชัดว่าโปรเจคเป็นของ
    // แผนกไหน) ปล่อยว่างไว้ดีกว่าเดา — ดู ProjectTopic.departmentId's doc
    const topicDepartmentId = manualScopeDeptId ?? (derivedDepartmentIds.length === 1 ? derivedDepartmentIds[0] : undefined);
    const id = addProjectTopic(name, undefined, topicDepartmentId);
    setSelectedTopicId(id);
    setNewTopicName("");
    setCreatingTopic(false);
    toast.success(tx("k88", { p0: String(name) }));
  }

  async function handleSubmit() {
    // A ref (not just the `submitting` state used for the button's disabled
    // look) so two clicks dispatched before React re-renders still can't
    // both get past this point — state only becomes visible on the next
    // render, a ref is visible to the very next synchronous call.
    if (submittingRef.current) return;
    if (itemType !== "leave" && itemType !== "dayoff" && !title.trim()) {
      toast.error(itemType === "task" ? tx.raw("k89") : tx.raw("k90"));
      return;
    }
    if (itemType === "task" && assigneeIds.length === 0) {
      toast.error(tx.raw("k91"));
      return;
    }
    if (itemType === "task" && !repeatOn && dueDate < startDate) {
      toast.error(tx.raw("k92"));
      return;
    }
    if (itemType === "task" && repeatOn) {
      const err = tx.label(validateRule(effectiveRule));
      if (err) {
        toast.error(tx("k93", { p0: String(err) }));
        return;
      }
    }
    if (itemType === "meeting" && !meetAllDay && meetEnd <= meetStart) {
      toast.error(tx.raw("k94"));
      return;
    }
    if (itemType === "leave" && leaveEnd < leaveStart) {
      toast.error(tx.raw("k95"));
      return;
    }
    if (itemType === "leave" && leaveStart === leaveEnd && !leaveAllDay && leaveEndTime <= leaveStartTime) {
      toast.error(tx.raw("k94"));
      return;
    }
    if (itemType === "leave") {
      // Same-person date-range overlap — computed the same exclusive-end way
      // createLeave() stores it (see endExclusive there), so a leave that
      // butts right up against an existing one (ends the day it starts) isn't
      // flagged as an overlap.
      const newEndExclusive = new Date(`${leaveEnd}T00:00:00Z`);
      newEndExclusive.setUTCDate(newEndExclusive.getUTCDate() + 1);
      const overlap = existingLeaves.some(
        (l) => l.userId === leaveUserId && leaveStart < l.end.slice(0, 10) && l.start < newEndExclusive.toISOString().slice(0, 10)
      );
      if (overlap) {
        toast.error(tx.raw("k96"));
        return;
      }
      if (leaveExceedsQuota) {
        toast.error(tx("k97", { p0: String(Math.max(leaveQuota! - usedLeaveDays, 0)) }));
        return;
      }
      if (monthlyExceeds) {
        toast.error(tx("k98", { p0: String(Math.abs(monthlyStatus!.availableNow)) }));
        return;
      }
    }
    submittingRef.current = true;
    setSubmitting(true);
    try {
      if (itemType === "meeting") await createMeeting();
      else if (itemType === "task") await createTask();
      else if (itemType === "leave") createLeave();
      else if (dayoffRecurring) createDayoffRecurring();
      else createDayoffOnce();
      reset();
      onOpenChange(false);
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  // เช็คลิสต์ (ไม่บังคับ)
  const checklistOn = useChecklist || checklistItems.length > 0;
  const renderChecklistRow = () => (
      <Row icon={ListChecks}>
        <div className="space-y-1.5">
          <label className="flex w-fit cursor-pointer items-center gap-2 py-1.5 text-sm">
            <Checkbox
              checked={checklistOn}
              onCheckedChange={(v) => {
                setUseChecklist(!!v);
                // เอาติ๊กออก = ไม่มีเช็คลิสต์ — ล้างรายการที่พิมพ์ค้างไว้ด้วย ไม่ให้ส่งไปโดยที่มองไม่เห็น
                if (!v) {
                  setChecklistItems([]);
                  setNewChecklistText("");
                }
              }}
              aria-label={tx.raw("k99")}
            />
            <span className="font-medium">{tx.raw("k99")}</span>
            {checklistOn ? (
              <span className="text-xs text-[var(--ink-soft)]">({checklistItems.length}{groupMany ? tx.raw("k100") : ""})</span>
            ) : (
              <span className="text-xs text-[var(--ink-soft)]">{tx.raw("k101")}</span>
            )}
          </label>
          {checklistOn && (
          <div className="flex items-center gap-1.5">
            <Input
              value={newChecklistText}
              onChange={(e) => setNewChecklistText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  addChecklistDraft();
                }
              }}
              placeholder={tx.raw("k102")}
              className="flex-1"
            />
            {groupMany && (
              <Select value={ownerOf(newChecklistOwnerId)} onValueChange={(v) => v && setNewChecklistOwnerId(v)}>
                <SelectTrigger className="w-32 shrink-0" data-testid="new-checklist-owner">
                  <SelectValue>{ownerLabel(ownerOf(newChecklistOwnerId)) ?? tx.raw("k9")}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {assigneeIds.map((uid) => (
                    <SelectItem key={uid} value={uid}>{getUser(uid)?.name}</SelectItem>
                  ))}
                  <SelectItem value={SHARED_CHECKLIST_OWNER}>{tx.raw("k103")}</SelectItem>
                </SelectContent>
              </Select>
            )}
            <Button type="button" size="sm" variant="outline" onClick={addChecklistDraft} className="shrink-0">{tx.raw("k104")}</Button>
          </div>
          )}
          {checklistOn && groupMany && checklistItems.some((c) => ownerOf(c.ownerId) === SHARED_CHECKLIST_OWNER) && (
            <p className="text-[10px] leading-snug text-[var(--ink-soft)]" data-testid="shared-items-hint">
              {checklistItems.every((c) => ownerOf(c.ownerId) === SHARED_CHECKLIST_OWNER)
                ? tx.raw("k105")
                : tx.raw("k106")}
            </p>
          )}
          {checklistOn && checklistItems.length > 0 && (
            <div className="space-y-1 pt-1">
              {checklistItems.map((c) => (
                <div key={c.id} className="flex items-center gap-2 rounded-lg border border-[var(--line)] bg-white px-2.5 py-1.5 text-xs">
                  <span className="flex-1 truncate">{c.text}</span>
                  {groupMany ? (
                    // เปลี่ยนคนของข้อนี้ได้ตรงนี้เลย — ตัวเล็กพอให้รู้ ไม่ต้องลบแล้วพิมพ์ใหม่ · หรือ "ช่วยกันทำ"
                    <Select value={ownerOf(c.ownerId)} onValueChange={(v) => v && setChecklistDraftOwner(c.id, v)}>
                      <SelectTrigger className="h-6 w-auto shrink-0 gap-1 border-none bg-transparent px-1.5 text-[10px] text-[var(--ink-soft)] shadow-none hover:bg-[var(--bg-soft)]" data-testid="draft-checklist-owner">
                        <SelectValue>{ownerLabel(ownerOf(c.ownerId)) ?? tx.raw("k107")}</SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        {assigneeIds.map((uid) => (
                          <SelectItem key={uid} value={uid}>{getUser(uid)?.name}</SelectItem>
                        ))}
                        <SelectItem value={SHARED_CHECKLIST_OWNER}>{tx.raw("k103")}</SelectItem>
                      </SelectContent>
                    </Select>
                  ) : taskMode === "group" && ownerOf(c.ownerId) ? (
                    <span className="text-[10px] text-[var(--ink-soft)] shrink-0">{getUser(ownerOf(c.ownerId))?.name}</span>
                  ) : null}
                  {groupMany && ownerOf(c.ownerId) === SHARED_CHECKLIST_OWNER ? <SharedItemInfo /> : null}
                  <button
                    type="button"
                    onClick={() => removeChecklistDraft(c.id)}
                    className="text-[var(--ink-soft)] hover:text-[var(--chart-red)] shrink-0"
                    aria-label={tx("k108", { p0: String(c.text) })}
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </Row>
  );

  // งานกลุ่ม: หัวหน้าหลัก + วันครบกำหนดแยกรายคน (ไม่บังคับ) — อยู่ในตัวเลือกขั้นสูง
  const renderGroupExtras = () => {
    const validMainAssigneeId = mainAssigneeId && assigneeIds.includes(mainAssigneeId) ? mainAssigneeId : "";
    return (
      <Row icon={Star}>
        <div className="space-y-1">
          <Label className="text-xs text-[var(--ink-soft)]">{tx.raw("k109")}</Label>
          <div className="space-y-2 rounded-lg border border-[var(--line)] bg-[var(--bg-soft)] p-2.5">
            {assigneeIds.length > 1 && (
              <div className="flex items-center gap-2">
                <span className="w-20 shrink-0 text-xs text-[var(--ink-soft)]">{tx.raw("k110")}</span>
                <Select value={validMainAssigneeId || "none"} onValueChange={(v) => setMainAssigneeId(v === "none" ? "" : v ?? "")}>
                  <SelectTrigger className="h-8 w-full text-xs">
                    <SelectValue placeholder={tx.raw("k111")}>
                      {validMainAssigneeId ? getUser(validMainAssigneeId)?.name : tx.raw("k111")}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">{tx.raw("k111")}</SelectItem>
                    {assigneeIds.map((uid) => (
                      <SelectItem key={uid} value={uid}>{getUser(uid)?.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            {assigneeIds.length > 0 && (
              <>
                <div className="flex items-center justify-between gap-3">
                  <span className="text-xs">{tx.raw("k112")}</span>
                  <Switch checked={useAssigneeDueDates} onCheckedChange={setUseAssigneeDueDates} />
                </div>
                {useAssigneeDueDates && (
                  <div className="space-y-1.5">
                    {assigneeIds.map((uid) => {
                      const u = getUser(uid);
                      return (
                        <div key={uid} className="flex items-center gap-2">
                          <Avatar className="h-5 w-5 shrink-0">
                            <AvatarImage src={u?.avatarUrl ?? undefined} alt={u?.name} />
                            <AvatarFallback className="text-[8px] bg-white">{u?.avatar}</AvatarFallback>
                          </Avatar>
                          <span className="min-w-0 flex-1 truncate text-xs">{u?.name}</span>
                          <DatePickerField
                            value={assigneeDueDateOverrides[uid] ?? dueDate}
                            minDate={startDate || todayIso()}
                            onChange={(v) => setAssigneeDueDateOverrides((prev) => ({ ...prev, [uid]: v }))}
                            className="h-8 w-36 text-xs"
                          />
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            )}
            {assigneeIds.length === 0 && (
              <p className="text-[10px] text-[var(--ink-soft)]">{tx.raw("k113")}</p>
            )}
          </div>
        </div>
      </Row>
    );
  };

  return (
    <Dialog open={open} onOpenChange={requestClose}>
      <DialogContent
        className="sm:max-w-lg md:max-w-2xl max-h-[92vh] overflow-y-auto overflow-x-hidden p-0 gap-0"
        // แคปหน้าจอแล้ว Ctrl+V วางเป็นไฟล์แนบได้เลย ไม่ต้องบันทึกไฟล์แล้วกดแนบ (ผู้ใช้ขอ 26/10/2569)
        // มีข้อความในคลิปบอร์ด (พิมพ์ชื่องาน/รายละเอียด, ตารางจาก Excel) = วางเป็นข้อความตามปกติ
        onPaste={(e) => {
          if (itemType !== "task" || hasClipboardText(e.clipboardData)) return;
          const files = filesFromDataTransfer(e.clipboardData);
          if (files.length === 0) return;
          e.preventDefault();
          setTaskFiles((prev) => [...prev, ...files]);
          setShowAdvanced(true);
          toast.success(tx("k114", { p0: String(files.length) }), { id: "attach-ok" });
        }}
      >
        {/* min-w-0: เป็นลูกของ grid ใน DialogContent — ไม่ใส่ เช็คลิสต์ข้อความยาวดันทั้งกรอบกว้างเกินจอ (ปุ่มปิด/สร้างงานหลุดขอบ) */}
        <PasteDropFiles label={tx.raw("k115")} className="min-w-0">
        <DialogHeader className="px-5 pt-5 pb-3 space-y-3">
          {/* ติ๊ก "ส่วนตัว" ข้างหัวกล่อง — ไม่กินที่แถวชื่องาน ทั้งคอมและมือถือ (pr-10 เว้นที่ปุ่มปิด) */}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pr-10">
            <DialogTitle>
              {allowedTypes.length === 1
                ? (itemType === "leave" ? tx.raw("k116") : tx("k117", { p0: String(tx.label(typeMeta[itemType].label)) }))
                : tx.raw("k118")}
            </DialogTitle>
            {itemType === "task" && (
              <label
                className={cn(
                  "flex shrink-0 cursor-pointer items-center gap-1.5 text-xs font-medium",
                  personalMode ? "text-[var(--brand-green-dark)]" : "text-[var(--ink-soft)]"
                )}
                title={tx("k119", { p0: String(ceo) })}
              >
                <Checkbox
                  checked={personalMode}
                  onCheckedChange={(v) => {
                    setPersonalMode(!!v);
                    if (v) {
                      changeTaskMode("individual");
                      setAssigneeIds([viewingAsUserId]);
                      // คำอธิบายใน title ไม่ขึ้นบนจอสัมผัส — บอกครั้งเดียวตอนติ๊ก
                      toast(tx("k120", { p0: String(ceo) }), { description: tx.raw("k121") });
                    } else {
                      setAssigneeIds([]);
                    }
                  }}
                  aria-label={tx.raw("k122")}
                />
                <Lock className="h-3 w-3" />{tx.raw("k123")}</label>
            )}
            {/* งานส่วนตัวทำเป็นกลุ่มได้ (10/11/2569) — คนสร้างอยู่ในงานด้วยเสมอ คนในงานเห็น/แจ้งเตือนกันเอง */}
            {itemType === "task" && personalMode && (
              <div className="inline-flex h-7 items-center gap-0.5 rounded-lg border border-[var(--line)] bg-[var(--bg-soft)] p-0.5" role="radiogroup" aria-label={tx.raw("k124")}>
                {(["individual", "group"] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    role="radio"
                    aria-checked={taskMode === m}
                    onClick={() => changeTaskMode(m)}
                    className={cn(
                      "h-full rounded-md px-2 text-[11.5px] font-medium transition-colors",
                      taskMode === m ? "bg-white shadow-sm text-[var(--ink)]" : "text-[var(--ink-soft)] hover:text-[var(--ink)]"
                    )}
                  >
                    {m === "individual" ? tx.raw("k125") : tx.raw("k126")}
                  </button>
                ))}
              </div>
            )}
          </div>
          {/* Outlook-style type toggle (only the allowed types) */}
          {allowedTypes.length > 1 && (
            <div className="inline-flex items-center gap-1 rounded-lg border border-[var(--line)] bg-[var(--bg-soft)] p-1 w-fit">
              {allowedTypes.map((t) => {
                const Icon = typeMeta[t].icon;
                return (
                  <button
                    key={t}
                    onClick={() => setItemType(t)}
                    className={cn(
                      "flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-sm font-medium transition-colors",
                      itemType === t ? "bg-white shadow-sm text-[var(--ink)]" : "text-[var(--ink-soft)] hover:text-[var(--ink)]"
                    )}
                  >
                    <Icon className="h-4 w-4" /> {tx.label(typeMeta[t].label)}
                  </button>
                );
              })}
            </div>
          )}
        </DialogHeader>

        <div className="px-5 py-4 space-y-3 border-t border-[var(--line)] min-w-0">
          {/* Title (task/meeting) */}
          {itemType !== "leave" && itemType !== "dayoff" && (
            <Row icon={Type}>
              <div className="flex items-center gap-1.5 border-b border-[var(--line)] focus-within:border-[var(--brand-green)]">
                <Input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={itemType === "task" ? tx.raw("k127") : tx.raw("k128")}
                  className="min-w-0 flex-1 text-base font-medium border-0 rounded-none px-0 shadow-none focus-visible:ring-0"
                />
                {/* ความสำคัญ — ป้ายเล็กท้ายชื่องาน มีให้เห็นแต่ไม่เด่น (mockup หน้าสร้างงาน 18/10/2569) */}
                {itemType === "task" && (
                  <Select value={priority} onValueChange={(v) => v && setPriority(v as TaskPriority)}>
                    <SelectTrigger
                      size="sm"
                      title={tx.raw("k129")}
                      aria-label={tx.raw("k129")}
                      className="h-7 w-auto shrink-0 gap-1 rounded-full border-transparent bg-transparent px-2 text-xs text-[var(--ink-soft)] shadow-none hover:border-[var(--line)] hover:bg-[var(--bg-soft)]"
                    >
                      <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: priorityMeta[priority]?.accentColor }} />
                      <Flag className="h-3 w-3" />
                      <SelectValue>{tx.label(priorityMeta[priority]?.label) ?? ""}</SelectValue>
                    </SelectTrigger>
                    <SelectContent align="end" alignItemWithTrigger={false}>
                      {taskPriorityOrder.map((p) => (
                        <SelectItem key={p} value={p}>
                          <span className="flex items-center gap-2">
                            <span className="h-2 w-2 rounded-full" style={{ backgroundColor: priorityMeta[p].accentColor }} />
                            {tx.label(priorityMeta[p].label)}
                          </span>
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              </div>
            </Row>
          )}

          {/* Description (shared) — right under the title, before the rest of the fields */}
          {itemType !== "dayoff" && (
            <Row icon={AlignLeft}>
              <div className="space-y-1">
                <Label className="text-xs text-[var(--ink-soft)]">
                  {itemType === "leave" ? tx.raw("k130") : tx.raw("k131")}
                </Label>
                <Textarea
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  rows={2}
                  placeholder={itemType === "task" ? tx.raw("k132") : itemType === "meeting" ? tx.raw("k133") : tx.raw("k134")}
                />
              </div>
            </Row>
          )}

          {itemType === "task" && (
            <>
              {(!personalMode || taskMode === "group") && (
              <Row icon={User}>
                <div className="flex items-start gap-2">
                <div className="shrink-0 space-y-1">
                  <Label className="text-xs text-[var(--ink-soft)]">{tx.raw("k135")}</Label>
                  <div className="inline-flex h-9 w-fit items-center gap-0.5 rounded-lg border border-[var(--line)] bg-[var(--bg-soft)] p-0.5">
                    {(["individual", "group"] as const).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => changeTaskMode(m)}
                        className={cn(
                          "h-full rounded-md px-2.5 text-xs font-medium transition-colors",
                          taskMode === m ? "bg-white shadow-sm text-[var(--ink)]" : "text-[var(--ink-soft)] hover:text-[var(--ink)]"
                        )}
                      >
                        {m === "individual" ? tx.raw("k136") : tx.raw("k137")}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="min-w-0 flex-1 space-y-1">
                  <Label className="truncate text-xs text-[var(--ink-soft)]">{tx.raw("k138")}{taskMode === "group" ? tx.raw("k139") : tx.raw("k140")}{assigneeIds.length > 0 ? tx("k141", { p0: String(assigneeIds.length) }) : ""}
                  </Label>
                  <Popover>
                    <PopoverTrigger
                      render={
                        <button className="w-full flex items-center gap-1.5 flex-wrap border border-[var(--line)] rounded-lg px-2 py-1.5 min-h-9 text-left hover:border-[var(--brand-green)] transition-colors">
                          {assigneeIds.length === 0 ? (
                            <span className="text-sm text-[var(--ink-soft)]">{tx.raw("k142")}</span>
                          ) : (
                            <>
                              {/* Capped, not the full list — this is a closed trigger
                                  (opening it shows everyone); a co-assign of the whole
                                  company shouldn't blow the button up to match. */}
                              {assigneeIds.slice(0, 6).map((id) => {
                                const u = getUser(id);
                                return (
                                  <span key={id} className="flex items-center gap-1 bg-[var(--bg-soft)] rounded-full pl-0.5 pr-2 py-0.5 text-xs">
                                    <Avatar className="h-4 w-4">
                                      <AvatarImage src={u?.avatarUrl ?? undefined} alt={u?.name} />
                                      <AvatarFallback className="text-[8px] bg-[var(--accent)] text-[var(--brand-green-dark)]">{u?.avatar}</AvatarFallback>
                                    </Avatar>
                                    {u?.name}
                                  </span>
                                );
                              })}
                              {assigneeIds.length > 6 && (
                                <span className="text-xs font-medium text-[var(--ink-soft)] px-1">
                                  +{assigneeIds.length - 6}{tx.raw("k143")}</span>
                              )}
                            </>
                          )}
                        </button>
                      }
                    />
                    <PopoverContent align="start" className="w-64 p-1 max-h-64 overflow-y-auto">
                      {pickableAssignees.map((u) => {
                        const selected = assigneeIds.includes(u.id);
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
                  <p className="text-[11px] text-[var(--ink-soft)] flex items-center gap-1 pt-0.5 flex-wrap">
                    <Building2 className="h-3 w-3" />{tx.raw("k144")}{" "}
                    <span className="font-medium text-[var(--ink)]">
                      {derivedDepartmentIds.map((id) => getDepartment(id)?.name).join(", ") || "—"}
                    </span>{" "}{tx.raw("k145")}</p>
                  {personalMode && taskMode === "group" && (
                    <p className="text-[11px] text-[var(--brand-green-dark)] flex items-center gap-1" data-testid="personal-group-hint">
                      <Lock className="h-3 w-3" />{tx.raw("k146")}{ceo}{tx.raw("k147")}</p>
                  )}
                </div>
                </div>
              </Row>
              )}

              {/* งานกลุ่ม: บรรทัดเดียว (ปิดงานเมื่อ ...) — หัวหน้าหลัก/วันครบกำหนดรายคนอยู่ในตัวเลือกขั้นสูง */}
              {taskMode === "group" && (() => {
                return (
                  <div className="ml-[30px] -mt-1 space-y-2">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                      <span className="shrink-0 text-xs text-[var(--ink-soft)]">{tx.raw("k148")}</span>
                      <div
                        className="inline-flex gap-0.5 rounded-md border border-[var(--line)] bg-[var(--bg-soft)] p-0.5"
                        title={tx.raw("k149")}
                      >
                        {([
                          { v: "all", label: tx.raw("k150") },
                          { v: "any", label: tx.raw("k151") },
                        ] as const).map((o) => (
                          <button
                            key={o.v}
                            type="button"
                            onClick={() => setCompletionRule(o.v)}
                            className={cn(
                              "rounded px-2 py-0.5 text-[11px] font-medium transition-colors",
                              completionRule === o.v ? "bg-white text-[var(--ink)] shadow-sm" : "text-[var(--ink-soft)] hover:text-[var(--ink)]"
                            )}
                          >
                            {tx.label(o.label)}
                          </button>
                        ))}
                      </div>
                      {/* (i) → ป๊อปอัปอธิบายความต่าง (ผู้ใช้ 10/11/2569) */}
                      <CompletionRuleInfo selected={completionRule === "any" ? "any" : "all"} />
                    </div>
                    {completionRule === "any" && (
                      <p className="text-[10px] leading-snug text-[var(--ink-soft)]">{tx.raw("k152")}</p>
                    )}
                    <p className="text-[10px] leading-snug text-[var(--ink-soft)]">{tx.raw("k153")}</p>

                  </div>
                );
              })()}

              {/* วันเริ่มต้น – กำหนดส่ง แถวเดียวกันทุกขนาดจอ · "กำหนดส่งไว +N วัน" กับ "+ ใส่เวลา" เอาออกแล้ว (ผู้ใช้ขอ 18/10/2569)
                  ความสำคัญย้ายไปเป็นป้ายเล็กท้ายชื่องาน */}
              <Row icon={CalendarDays}>
                <div className="grid grid-cols-2 gap-2 sm:gap-3">
                  <div className="min-w-0 space-y-1">
                    <Label className="text-xs text-[var(--ink-soft)]">{tx.raw("k154")}</Label>
                    <DatePickerField
                      value={startDate}
                      minDate={todayIso()}
                      onChange={(v) => {
                        setStartDate(v);
                        // Due date can't trail behind a start date that just moved past it.
                        if (dueDate < v) setDueDate(v);
                      }}
                    />
                  </div>
                  <div className="min-w-0 space-y-1">
                    <Label className="text-xs text-[var(--ink-soft)]">{tx.raw("k155")}{repeatOn ? tx.raw("k156") : ""}</Label>
                    <DatePickerField value={dueDate} minDate={startDate || todayIso()} onChange={setDueDate} />
                  </div>
                </div>
              </Row>

              {/* แบบธรรมดา = ชื่อ · รายละเอียด · ผู้รับผิดชอบ · วันที่ · กดปุ่มนี้ถึงจะเห็นช่องขั้นสูง (เช็คลิสต์ · เดี่ยว/กลุ่ม · หัวข้อโปรเจค · ไฟล์แนบ) — ไม่กดก็สร้างแบบเรียบง่ายด้วยค่าเริ่มต้นได้เลย */}
              {(() => {
                // พับไว้แต่มีอะไรเปิดใช้อยู่ = บอกบนปุ่ม จะได้ไม่ลืมว่าตั้งไว้
                const usedSummary = [
                  ...(repeatOn ? [tx.raw("k157")] : []),
                  ...(checklistOn ? [tx("k158", { p0: String(checklistItems.length) })] : []),
                  ...(taskMode === "group" && (mainAssigneeId || useAssigneeDueDates) ? [tx.raw("k159")] : []),
                  ...(taskFiles.length > 0 ? [tx("k160", { p0: String(taskFiles.length) })] : []),
                ].join(" · ");
                return (
                  <div className="ml-[30px] flex flex-wrap items-center gap-x-3 gap-y-1.5">
                    <button
                      type="button"
                      onClick={() => setShowAdvanced((v) => !v)}
                      aria-expanded={showAdvanced}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--line)] bg-white px-3 py-1.5 text-[13px] font-semibold text-[var(--ink)] transition-colors hover:border-[var(--brand-green)] hover:text-[var(--brand-green-dark)]"
                    >
                      <SlidersHorizontal className="h-3.5 w-3.5" />
                      {showAdvanced ? tx.raw("k161") : tx.raw("k162")}
                      <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", showAdvanced && "rotate-180")} />
                    </button>
                    {!showAdvanced && usedSummary && (
                      <span className="text-[11px] font-medium leading-snug text-[var(--brand-green-dark)]">{tx.raw("k163")}{usedSummary}</span>
                    )}
                  </div>
                );
              })()}

              {showAdvanced && (
                <div className="space-y-3 border-t border-dashed border-[var(--line)] pt-3">
                  <p className="ml-[30px] text-[11px] font-semibold tracking-wide text-[var(--ink-soft)]">{tx.raw("k162")}</p>
                  {/* "แผนก" กับ "หัวข้อโปรเจค" เอาออกไปก่อน — จะทำโปรเจคเป็นอีกแบบแยกจากงาน ("ตอนสร้างก็ไม่ต้องมีให้เลือก
                      เดี๋ยวงง") งานใหม่จึงไม่มีหัวข้อโปรเจค งานเดิมที่มีอยู่แล้วยังเก็บไว้เหมือนเดิม */}
                  {/* ทำซ้ำ + เช็คลิสต์ ย้ายมาอยู่ในตัวเลือกขั้นสูง (ผู้ใช้ขอ 18/10/2569) */}
              <Row icon={Repeat}>
                <div className="space-y-2">
                  <label
                    className={cn(
                      "flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-2 transition-colors",
                      repeatOn ? "border-[var(--brand-green)] bg-[var(--accent)]" : "border-[var(--line)] bg-[var(--bg-soft)]"
                    )}
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold">{tx.raw("k157")}</p>
                      <p className="text-[11px] text-[var(--ink-soft)]">
                        {repeatOn
                          ? tx("k164", { p0: String(formatThaiDate(occurrenceDate(effectiveRule, 1) ?? startDate, undefined, tx.en)) })
                          : tx.raw("k165")}
                      </p>
                    </div>
                    <Switch checked={repeatOn} onCheckedChange={(v) => setRepeatOn(!!v)} aria-label={tx.raw("k157")} />
                  </label>
                  {repeatOn && (
                    <div className="grid gap-3 sm:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
                      <RecurrenceFields rule={effectiveRule} onChange={setRepeatRule} />
                      <RecurrencePreview rule={effectiveRule} dueTime={dueTime || undefined} />
                    </div>
                  )}
                </div>
              </Row>
                  {renderChecklistRow()}
                  {taskMode === "group" && renderGroupExtras()}
                  <Row icon={Paperclip}>
                    <div className="space-y-2">
                      <Label className="text-xs text-[var(--ink-soft)]">{tx.raw("k166")}{taskFiles.length > 0 ? ` (${taskFiles.length})` : ""}
                      </Label>
                      <AttachMenu
                        onFiles={(picked) => setTaskFiles((prev) => [...prev, ...picked])}
                        label={tx.raw("k167")}
                        className="rounded-lg border border-dashed border-[var(--line)] px-3 py-1.5 hover:border-[var(--brand-green)] hover:text-[var(--brand-green-dark)] transition-colors"
                      />
                      <p className="text-[11px] text-[var(--ink-soft)]">{tx.raw("k168")}</p>

                      {taskFiles.length > 0 && (
                        <div className="space-y-1.5">
                          {taskFiles.map((f, i) => {
                            const isImage = isPhotoFile(f.type);
                            return (
                              <div key={`${f.name}-${i}`} className="flex items-center gap-2 rounded-lg border border-[var(--line)] bg-white px-2.5 py-1.5 text-xs">
                                {isImage ? (
                                  <ImageIcon className="h-3.5 w-3.5 text-[var(--ink-soft)] shrink-0" />
                                ) : (
                                  <FileText className="h-3.5 w-3.5 text-[var(--ink-soft)] shrink-0" />
                                )}
                                <span className="flex-1 truncate">{f.name}</span>
                                <span className="text-[var(--ink-soft)] shrink-0">{formatFileSize(f.size)}</span>
                                <button
                                  type="button"
                                  onClick={() => setTaskFiles((prev) => prev.filter((_, idx) => idx !== i))}
                                  className="text-[var(--ink-soft)] hover:text-[var(--chart-red)] shrink-0"
                                  aria-label={tx("k169", { p0: String(f.name) })}
                                >
                                  <X className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </Row>
                </div>
              )}
            </>
          )}

          {itemType === "meeting" && (
            <>
              <Row icon={Users}>
                <div className="space-y-1">
                  <Label className="text-xs text-[var(--ink-soft)]">{tx.raw("k170")}{meetAttendeeIds.length}{tx.raw("k171")}</Label>
                  <AttendeePicker value={meetAttendeeIds} onChange={setMeetAttendeeIds} />
                  <p className="text-[11px] text-[var(--ink-soft)] flex items-center gap-1 pt-0.5 flex-wrap">
                    <Building2 className="h-3 w-3" />{tx.raw("k144")}{" "}
                    <span className="font-medium text-[var(--ink)]">{departmentsLabel(meetDeptIds, tx.en)}</span>{" "}{tx.raw("k172")}</p>
                </div>
              </Row>

              {/* All-day toggle (Outlook-style) */}
              <Row icon={Clock}>
                <div className="flex items-center justify-between rounded-lg bg-[var(--bg-soft)] px-3 py-2.5">
                  <span className="text-sm">{tx.raw("k173")}</span>
                  <Switch checked={meetAllDay} onCheckedChange={setMeetAllDay} />
                </div>
              </Row>

              <Row icon={CalendarDays}>
                {meetAllDay ? (
                  <div className="space-y-1">
                    <Label className="text-xs text-[var(--ink-soft)]">{tx.raw("k174")}</Label>
                    <DatePickerField value={meetDate} minDate={todayIso()} onChange={setMeetDate} />
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="space-y-1 col-span-1">
                      <Label className="text-xs text-[var(--ink-soft)]">{tx.raw("k174")}</Label>
                      <DatePickerField value={meetDate} minDate={todayIso()} onChange={setMeetDate} />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs text-[var(--ink-soft)]">{tx.raw("k175")}</Label>
                      <TimePickerField value={meetStart} onChange={setMeetStart} className="w-full" />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs text-[var(--ink-soft)]">{tx.raw("k176")}</Label>
                      <TimePickerField value={meetEnd} onChange={setMeetEnd} className="w-full" />
                    </div>
                  </div>
                )}
              </Row>

              {/* Scheduling assistant (Outlook-style) — per-attendee free/busy
                  for the picked date, not just a plain meeting-clash warning. */}
              {attendeeAvailability.length > 0 && (
                <Row icon={CalendarSearch}>
                  <div className="rounded-lg border border-[var(--line)] p-2.5 space-y-1.5">
                    <p className="text-xs font-medium text-[var(--ink-soft)]">{tx.raw("k177")}{formatDate(meetDate)})</p>
                    {attendeeAvailability.map((a) => (
                      <div key={a.userId} className="flex items-start gap-2 text-xs">
                        <span
                          className={cn("h-2 w-2 rounded-full shrink-0 mt-0.5", a.busy ? "bg-[var(--chart-red)]" : "bg-[var(--brand-green)]")}
                        />
                        <span className="min-w-0 flex-1 truncate font-medium">{a.name}</span>
                        <span className={cn("shrink-0 text-right max-w-[60%]", a.busy ? "text-[var(--chart-red)]" : "text-[var(--brand-green-dark)]")}>
                          {a.busy ? a.reasons.join(", ") : tx.raw("k178")}
                        </span>
                      </div>
                    ))}
                  </div>
                </Row>
              )}

              <Row icon={MapPin}>
                <div className="space-y-1">
                  <Label className="text-xs text-[var(--ink-soft)]">{tx.raw("k179")}</Label>
                  <Input
                    value={meetLocation}
                    onChange={(e) => setMeetLocation(e.target.value)}
                    placeholder={tx.raw("k180")}
                    disabled={meetOnline}
                  />
                </div>
              </Row>

              <Row icon={Video}>
                <div className="flex items-center justify-between rounded-lg bg-[var(--bg-soft)] px-3 py-2.5">
                  <span className="text-sm">{tx.raw("k181")}</span>
                  <Switch checked={meetOnline} onCheckedChange={setMeetOnline} />
                </div>
              </Row>

              <Row icon={Bell}>
                <MeetingReminderPicker minutes={meetReminder.minutes} dayBefore={meetReminder.dayBefore} onChange={setMeetReminder} />
              </Row>

              <Row icon={Paperclip}>
                <div className="space-y-2">
                  <Label className="text-xs text-[var(--ink-soft)]">{tx.raw("k166")}{meetFiles.length > 0 ? ` (${meetFiles.length})` : ""}
                  </Label>
                  <AttachMenu
                    onFiles={(picked) => setMeetFiles((prev) => [...prev, ...picked])}
                    label={tx.raw("k182")}
                    className="rounded-lg border border-dashed border-[var(--line)] px-3 py-1.5 hover:border-[var(--brand-green)] hover:text-[var(--brand-green-dark)] transition-colors"
                  />

                  {meetFiles.length > 0 && (
                    <div className="space-y-1.5">
                      {meetFiles.map((f, i) => {
                        const isImage = isPhotoFile(f.type);
                        return (
                          <div key={`${f.name}-${i}`} className="flex items-center gap-2 rounded-lg border border-[var(--line)] bg-white px-2.5 py-1.5 text-xs">
                            {isImage ? (
                              <ImageIcon className="h-3.5 w-3.5 text-[var(--ink-soft)] shrink-0" />
                            ) : (
                              <FileText className="h-3.5 w-3.5 text-[var(--ink-soft)] shrink-0" />
                            )}
                            <span className="flex-1 truncate">{f.name}</span>
                            <span className="text-[var(--ink-soft)] shrink-0">{formatFileSize(f.size)}</span>
                            <button
                              type="button"
                              onClick={() => setMeetFiles((prev) => prev.filter((_, idx) => idx !== i))}
                              className="text-[var(--ink-soft)] hover:text-[var(--chart-red)] shrink-0"
                              aria-label={tx("k169", { p0: String(f.name) })}
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </Row>
            </>
          )}

          {itemType === "leave" && (
            <>
              <Row icon={User}>
                <div className="space-y-1">
                  <Label className="text-xs text-[var(--ink-soft)]">{tx.raw("k183")}</Label>
                  {canManage(viewingAsUserId) ? (
                    <Select value={leaveUserId} onValueChange={(v) => v && setLeaveUserId(v)}>
                      <SelectTrigger className="w-full">
                        <SelectValue>{getUser(leaveUserId)?.name ?? ""}</SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        {assignableUsers([leaveUserId]).map((u) => <SelectItem key={u.id} value={u.id}>{u.name}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  ) : (
                    // Only a manager can file a leave on someone else's behalf —
                    // everyone else can only ever file their own.
                    <div className="w-full flex items-center h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--bg-soft)] text-sm text-[var(--ink-soft)]">
                      {getUser(viewingAsUserId)?.name}
                    </div>
                  )}
                </div>
              </Row>

              <Row icon={Plane}>
                <div className="space-y-1">
                  <Label className="text-xs text-[var(--ink-soft)]">{tx.raw("k184")}</Label>
                  <Select value={leaveType} onValueChange={(v) => v && setLeaveType(v)}>
                    <SelectTrigger className="w-full">
                      <SelectValue>{leaveTypes.find((t) => t.id === leaveType)?.label ?? tx.raw("k185")}</SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {leaveTypes.map((lt) => <SelectItem key={lt.id} value={lt.id}>{lt.label}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
              </Row>

              <Row icon={CalendarDays}>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <Label className="text-xs text-[var(--ink-soft)]">{tx.raw("k186")}</Label>
                    <DatePickerField value={leaveStart} onChange={(v) => { setLeaveStart(v); if (leaveEnd < v) setLeaveEnd(v); }} />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs text-[var(--ink-soft)]">{tx.raw("k187")}</Label>
                    <DatePickerField value={leaveEnd} onChange={setLeaveEnd} />
                  </div>
                </div>
              </Row>

              {/* A time range only makes sense for a single-day leave (e.g. ลาครึ่งวัน). */}
              {leaveStart === leaveEnd && (
                <Row icon={Clock}>
                  <div className="flex items-center justify-between rounded-lg bg-[var(--bg-soft)] px-3 py-2.5">
                    <span className="text-sm">{tx.raw("k173")}</span>
                    <Switch checked={leaveAllDay} onCheckedChange={setLeaveAllDay} />
                  </div>
                  {!leaveAllDay && (
                    <div className="grid grid-cols-2 gap-3 mt-2">
                      <div className="space-y-1">
                        <Label className="text-xs text-[var(--ink-soft)]">{tx.raw("k175")}</Label>
                        <TimePickerField value={leaveStartTime} onChange={setLeaveStartTime} className="w-full" />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs text-[var(--ink-soft)]">{tx.raw("k176")}</Label>
                        <TimePickerField value={leaveEndTime} onChange={setLeaveEndTime} className="w-full" />
                      </div>
                    </div>
                  )}
                </Row>
              )}

              {leaveQuota !== undefined && (
                <Row icon={AlarmClockOff}>
                  <div
                    className={cn(
                      "rounded-lg border px-3 py-2 text-xs",
                      leaveExceedsQuota ? "border-amber-200 bg-amber-50 text-amber-800" : "border-[var(--line)] bg-[var(--bg-soft)] text-[var(--ink-soft)]"
                    )}
                  >
                    {leaveExceedsQuota
                      ? tx("k188", { p0: String(usedLeaveDays), p1: String(leaveQuota), p2: String(requestedLeaveDays), p3: String(usedLeaveDays + requestedLeaveDays - leaveQuota) })
                      : tx("k189", { p0: String(usedLeaveDays), p1: String(leaveQuota), p2: String(leaveQuota - usedLeaveDays - requestedLeaveDays) })}
                  </div>
                </Row>
              )}

              {monthlyStatus !== null && (
                <Row icon={AlarmClockOff}>
                  <div
                    className={cn(
                      "rounded-lg border px-3 py-2.5 text-xs space-y-2",
                      monthlyExceeds ? "border-amber-200 bg-amber-50" : "border-[var(--line)] bg-[var(--bg-soft)]"
                    )}
                  >
                    <div className="flex items-baseline gap-1.5">
                      <span className={cn("text-base font-semibold", monthlyExceeds ? "text-amber-800" : "text-[var(--ink)]")}>
                        {monthlyStatus.availableNow}{tx.raw("k190")}</span>
                      <span className="text-[var(--ink-soft)]">{tx.raw("k191")}</span>
                    </div>
                    {monthlyExceeds && (
                      <div className="text-amber-800">{tx.raw("k192")}{requestedLeaveDays}{tx.raw("k193")}{Math.abs(monthlyStatus.availableNow)}{tx.raw("k194")}</div>
                    )}

                    {/* This month's own grant + its own expiry date, stated
                        directly — no relative "in N months" math for the
                        reader to work out themselves. */}
                    <div className="pt-2 border-t border-[var(--line)] text-[var(--ink-soft)]">{tx.raw("k195")}{monthlyStatus.grantedThisMonth}{tx.raw("k190")}{monthlyStatus.thisMonthLastUsableKey && (
                        <>{tx.raw("k196")}{" "}
                          {new Date(`${monthlyStatus.thisMonthLastUsableKey}-01T00:00:00`).toLocaleDateString(tx.en ? "en-GB" : "th-TH-u-ca-gregory", {
                            month: "long",
                            year: "numeric",
                          })}
                        </>
                      )}
                      {" "}{tx.raw("k197")}{monthlyStatus.usedThisMonth}{tx.raw("k190")}</div>

                    {monthlyStatus.nextExpiry &&
                      monthlyStatus.nextExpiry.amount > 0 &&
                      monthlyStatus.nextExpiry.lastUsableMonthKey !== monthlyStatus.thisMonthLastUsableKey && (
                        <div className="text-amber-700 flex items-start gap-1">
                          <span className="shrink-0">⏳</span>
                          <span>{tx.raw("k198")}{monthlyStatus.nextExpiry.amount}{tx.raw("k199")}{" "}
                            {new Date(`${monthlyStatus.nextExpiry.lastUsableMonthKey}-01T00:00:00`).toLocaleDateString(tx.en ? "en-GB" : "th-TH-u-ca-gregory", {
                              month: "long",
                              year: "numeric",
                            })}
                          </span>
                        </div>
                      )}
                  </div>
                </Row>
              )}
            </>
          )}

          {itemType === "dayoff" && (
            <>
              <Row icon={CalendarOff}>
                <div className="space-y-1">
                  <Label className="text-xs text-[var(--ink-soft)]">{dayoffRecurring ? tx.raw("k200") : tx.raw("k174")}</Label>
                  <DatePickerField value={dayoffDate} onChange={setDayoffDate} minDate={todayIso()} />
                  <p className="text-[11px] text-[var(--ink-soft)]">{tx.raw("k201")}{myRoutineUsedThisMonth}/{myRoutineQuota}{tx.raw("k202")}{new Date(`${dayoffDate}T00:00:00`).toLocaleDateString(tx.en ? "en-GB" : "th-TH-u-ca-gregory", { month: "long", year: "numeric" })}
                  </p>
                </div>
              </Row>

              <Row icon={Repeat}>
                <div className="flex items-center justify-between rounded-lg bg-[var(--bg-soft)] px-3 py-2.5">
                  <span className="text-sm">{tx.raw("k203")}</span>
                  <Switch checked={dayoffRecurring} onCheckedChange={setDayoffRecurring} />
                </div>
                {dayoffRecurring && (
                  <div className="mt-2 space-y-2">
                    <div className="flex items-center gap-1">
                      {WEEKDAY_SHORT_TH.map((label, day) => (
                        <button
                          key={day}
                          type="button"
                          onClick={() =>
                            setDayoffWeekdays((prev) => {
                              const next = new Set(prev);
                              if (next.has(day)) next.delete(day);
                              else next.add(day);
                              return next;
                            })
                          }
                          className={cn(
                            "h-7 w-7 rounded-full text-[11px] font-medium transition-colors shrink-0",
                            dayoffWeekdays.has(day)
                              ? "bg-[var(--brand-green)] text-[var(--ink)]"
                              : "bg-white border border-[var(--line)] text-[var(--ink-soft)] hover:text-[var(--ink)]"
                          )}
                        >
                          {tx.label(label)}
                        </button>
                      ))}
                    </div>
                    <div className="flex items-center gap-1.5 text-xs text-[var(--ink-soft)]">
                      <span className="shrink-0">{tx.raw("k204")}</span>
                      <DatePickerField value={dayoffUntil} onChange={setDayoffUntil} minDate={dayoffDate} className="h-8 text-xs" />
                      {dayoffUntil && (
                        <button type="button" onClick={() => setDayoffUntil("")} title={tx.raw("k205")} aria-label={tx.raw("k206")}>
                          <X className="h-3.5 w-3.5 hover:text-[var(--ink)]" />
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </Row>
            </>
          )}

        </div>

        {/* ปุ่มติดล่างเสมอ — เปิดทำซ้ำ/เช็คลิสต์/ไฟล์แนบแล้วฟอร์มยาว (โดยเฉพาะมือถือ) ปุ่มสร้างงานไม่หลุดลงไปใต้จอ */}
        <DialogFooter className="sticky bottom-0 z-10 mx-0 mb-0 flex-row items-center justify-end gap-2 border-t border-[var(--line)] bg-white px-5 py-3 sm:py-4">
          {itemType === "task" && (
            <span className="mr-auto flex min-w-0 items-center gap-1.5 text-[11.5px] text-[var(--ink-soft)]" title={tx("k207", { p0: String(assignedByUser.name) })}>
              <Avatar className="h-5 w-5 shrink-0">
                <AvatarImage src={assignedByUser.avatarUrl ?? undefined} alt={assignedByUser.name} />
                <AvatarFallback className="text-[8px] bg-[var(--bg-soft)]">{assignedByUser.avatar}</AvatarFallback>
              </Avatar>
              <span className="truncate">
                <span className="hidden sm:inline">{tx.raw("k208")}</span>
                <span className="font-medium text-[var(--ink)]">{assignedByUser.name}</span>
              </span>
            </span>
          )}
          <Button variant="outline" onClick={() => requestClose(false)} disabled={submitting}>{tx.raw("k209")}</Button>
          <Button
            className="bg-[var(--brand-green)] hover:bg-[var(--brand-green-dark)] text-[var(--ink)] hover:text-white"
            onClick={handleSubmit}
            disabled={submitting || !canSubmit}
          >
            {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {itemType === "task"
              ? tx.raw("k210")
              : itemType === "meeting"
                ? tx.raw("k211")
                : itemType === "dayoff"
                  ? tx.raw("k212")
                  : tx.raw("k116")}
          </Button>
        </DialogFooter>
        </PasteDropFiles>
      </DialogContent>

      <AlertDialog open={confirmDiscardOpen} onOpenChange={setConfirmDiscardOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{tx.raw("k213")}</AlertDialogTitle>
            <AlertDialogDescription>{tx.raw("k214")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tx.raw("k215")}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-[var(--chart-red)] hover:bg-red-700 text-white"
              onClick={discardAndClose}
            >{tx.raw("k216")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Dialog>
  );
}
