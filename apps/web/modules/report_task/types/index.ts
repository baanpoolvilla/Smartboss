// Core domain types for EasyBoss Workspace

export type TaskStatus = "todo" | "in_progress" | "done";

export type TaskPriority = "critical" | "high" | "medium" | "low";

export interface Department {
  id: string;
  name: string;
  color: string;
  headId: string;
}

/** Optional grouping tag for tasks — no permission implications, purely a
 * label. Not every org uses these; a task with no `projectTopicId` is fine.
 * Cross-department by nature (a project can have tasks assigned to people in
 * several departments — see Task.departmentIds), so `departmentId` here is
 * only "which department does this PROJECT belong to" for board-grouping
 * display purposes, set once at creation — it never feeds permissions/
 * visibility (those stay on each task's own `departmentIds`, derived from who
 * it's assigned to, untouched). Unset on a topic created before this field
 * existed; the department board falls back to inferring from existing tasks
 * for those (see kanban-board.tsx's topicDepartmentId). */
export interface ProjectTopic {
  id: string;
  name: string;
  departmentId?: string;
  color?: string;
}

export interface User {
  id: string;
  name: string;
  email: string;
  /** Fallback initials shown until avatarUrl loads (or when there isn't one) — never blank. */
  avatar: string;
  /** Real photo, synced live from core.users.avatarUrl — null/undefined falls back to `avatar`. */
  avatarUrl?: string | null;
  role: string;
  departmentId: string;
  /** Sees/edits everything company-wide — not scoped to one department like a department head. */
  isOwner?: boolean;
  /** Holds the real CEO role (core) — can't be picked as a sticker recipient on a report post. */
  isCeo?: boolean;
  /** คนงานรายวัน (role WORKER) — เห็นเฉพาะห้องรายงานที่ใส่ชื่อ/แผนกไว้ตรง ๆ */
  isWorker?: boolean;
  /** วันเริ่มงาน YYYY-MM-DD (HR หรือวันสร้างบัญชี) — ก่อนวันนี้ไม่นับว่าขาดส่งรายงาน */
  startedOn?: string;
}

/**
 * คำขอเลื่อนกำหนดส่ง — ผู้รับผิดชอบที่แก้กำหนดส่งเองไม่ได้ (ไม่ใช่ CEO/คนมอบหมาย/หัวหน้าแผนก)
 * ขอพร้อมเหตุผล แล้ว CEO อนุมัติ/ไม่อนุมัติ อนุมัติแล้วถึงจะเปลี่ยนวันจริง (ผ่าน reviseDueDate /
 * reviseAssigneeDueDate ตามปกติ ประวัติ/บันทึกกิจกรรมเหมือนแก้ตรง)
 */
export interface DueDateRequest {
  id: string;
  requestedBy: string;
  requestedAt: string;
  /** วันที่ขอ (YYYY-MM-DD) */
  newDate: string;
  /** กำหนดส่งตอนที่ขอ — ไว้แสดง "เดิม → ขอ" แม้วันจะถูกแก้ทางอื่นทีหลัง */
  previousDate: string;
  reason: string;
  status: "pending" | "approved" | "rejected" | "cancelled";
  decidedBy?: string;
  decidedAt?: string;
  /** เหตุผลของ CEO (ไม่บังคับ) */
  decisionNote?: string;
  /** งานกลุ่ม: ขอเลื่อนให้ใครบ้าง (ค่าเริ่มต้นตอนขอ = ทั้งกลุ่ม) · ไม่มี = เฉพาะคนขอ (คำขอรุ่นเก่า) */
  forUserIds?: string[];
  /** งานกลุ่ม: คนที่ถูกเลื่อนจริงตอนอนุมัติ (คนอนุมัติปรับจาก forUserIds ได้) */
  appliedTo?: string[];
}

export interface RevisionEntry {
  revisionNumber: number;
  previousDate: string;
  newDate: string;
  reason: string;
  revisedBy: string;
  revisedAt: string;
  /** มาจากการอนุมัติ "ขอเลื่อนกำหนดส่ง" — เวลาที่พนักงานกดขอ · การหักคะแนนตัดสินว่า "เลื่อนทันกำหนดไหม"
   * จากเวลานี้แทน revisedAt (ขอทัน = ทัน แม้หัวหน้าอนุมัติทีหลังวันเดิม — ไม่ใช่ความผิดคนขอ) */
  requestedAt?: string;
}

export interface Attachment {
  id: string;
  name: string;
  size: string;
  type: string;
  uploadedBy: string;
  uploadedAt: string;
  /** Uploaded image preview — only set for actual picked images; other file
   * types are metadata-only. Server path from /api/uploads. */
  url?: string;
  /** Legacy inline preview from before uploads went through /api/uploads —
   * kept so old data (seed/demo tasks) still renders; new attachments use
   * `url` instead. Prefer `url ?? dataUrl` when rendering. */
  dataUrl?: string;
  /** Real MIME type from the upload response (see task-attachment-upload.ts)
   * — undefined on attachments uploaded before this field existed. Lets a
   * click open the same in-app lightbox report-feed images use (image/pdf
   * preview, video playback, download card) instead of a new browser tab;
   * see report-attachment-kind.ts's mimeFromLegacyTaskLabel for the fallback
   * on older rows that only kept the Thai display label (`type`). */
  mime?: string;
  /** ไฟล์นี้เป็นของส่วนไหนในหน้างาน — "brief" = ไฟล์ที่ผู้สั่งงานแนบ (ตอนสั่งงานหรือเพิ่มทีหลัง),
   * "submission" = ไฟล์ที่ผู้รับผิดชอบส่งมา · ไม่มี (ไฟล์เก่า) = ดูจากคนอัปโหลด: เป็นผู้รับผิดชอบ = ส่งงาน นอกนั้น = ผู้สั่งงาน */
  role?: "brief" | "submission";
  /** สติกเกอร์ของบริษัท (components/sticker-panel.tsx) ที่ส่งเป็นความคิดเห็น — แสดงเป็นรูปลอยไม่มีกรอบ */
  sticker?: boolean;
}

export interface Comment {
  id: string;
  authorId: string;
  message: string;
  createdAt: string;
  attachments?: Attachment[];
  /** แก้ไขครั้งล่าสุดเมื่อไร (เจ้าของแก้เอง) — ไม่มี = ไม่เคยแก้ */
  editedAt?: string;
  /** ข้อความก่อนแก้แต่ละครั้ง (เก่าสุดก่อน, เก็บ 20 ครั้งล่าสุด) — ป้าย "แก้ไขแล้ว" เปิดดูได้ */
  edits?: { at: string; body: string | null }[];
}

export interface ChecklistItem {
  id: string;
  text: string;
  done: boolean;
  /** Who this item belongs to — an individual task's items all share the one
   * assignee; a group task splits its checklist into one section per person.
   * Drives `completedAssigneeIds` (see task-completion.ts): an assignee's
   * part is done once every item they own is checked. */
  ownerId?: string;
  /** ข้อ "ช่วยกันทำ" ในงานกลุ่ม (ไม่มี ownerId) — ใครในงานก็ติ๊กได้ ต้องเสร็จก่อนทุกคนถึงจะครบส่วนของตัวเอง
   * (ผู้ใช้ 10/11/2569 "เพิ่มเช็คลิสต์ เลือกได้ว่าช่วยกันทำ ใครคนใดคนหนึ่งปิดก็ได้") */
  shared?: boolean;
  /** การ์ดมอบต่อ: ข้อนี้มาจากข้อไหนของงานหลัก (lib/delegation.ts) */
  sourceItemId?: string;
  /** การ์ดมอบต่อ: ใครเป็นคนติ๊ก — งานหลักเอาไปแสดง */
  doneBy?: string;
}

export interface Sticker {
  id: string;
  emoji: string;
  label: string;
  points: number;
  builtin?: boolean;
}

export interface TaskReaction {
  id: string;
  stickerId: string;
  byUserId: string;
  note?: string;
  /** งานกลุ่ม: สติกเกอร์นี้ส่งให้คนนี้คนเดียว — ไม่มี = ทั้งกลุ่ม (รวมสติกเกอร์เก่าและงานเดี่ยว) ดู lib/sticker-target.ts */
  targetUserId?: string;
  createdAt: string;
}

/**
 * A discretionary missed-deadline dock. This is deliberately NOT a sticker:
 * stickers are casual reactions, while this is a lead's case-by-case judgement
 * on an overdue task, so it lives as its own status on the task.
 */
export interface TaskPenalty {
  points: number;
  byUserId: string;
  appliedAt: string;
  reason?: string;
  /**
   * ยกเว้นการหักครั้งนี้แล้ว (คืนคะแนน) — เจ้าของระบบกดยกเลิก หรือคำขอแก้คะแนนได้รับอนุมัติ
   * ไม่ลบ penalty ทิ้ง เพราะงานที่ยังค้างเลยกำหนด sweep จะหักใหม่ทันทีถ้าไม่มี penalty
   * คะแนนจริงคืนด้วย event "task_undo" (task-repo.ts / lib/score-requests.ts)
   */
  waived?: { byUserId: string; at: string; reason: string };
}

/** งานนี้เปิดมาจากไหน — กดกลับไปดูต้นทางได้จากหน้ารายละเอียดงาน (ผู้ใช้ 2/11/2569) */
export interface TaskSource {
  kind: "report_post" | "report_reply" | "chat";
  /** ข้อความที่แสดง จดไว้ตอนสร้างงาน — ห้อง/คนเปลี่ยนชื่อทีหลังก็ยังอ่านรู้เรื่อง */
  label: string;
  /** ลิงก์ภายในแอป ขึ้นต้นด้วย "/" */
  link: string;
}

export interface Task {
  id: string;
  /** มีค่า = การ์ดมอบต่อจากเช็คลิสต์ของงาน parentId (lib/delegation.ts) */
  delegation?: { fromUserId: string };
  /** Human-readable task number, e.g. "T-2569-0001" — assigned once, server-side
   * only, atomically at creation (see task-repo.ts's writeTasks/nextTaskCode).
   * Never set by the client; absent until the server round-trip that created
   * the task confirms it (see task-sync.tsx merging `codes` off the save
   * response). */
  code?: string;
  title: string;
  description: string;
  /** เปิดจากโพสต์/ความคิดเห็น/ข้อความแชท — งานที่สร้างจากบอร์ดไม่มีช่องนี้ */
  source?: TaskSource;
  status: TaskStatus;
  priority: TaskPriority;
  /** Set explicitly at creation, not re-derived from assigneeIds.length later
   * — a lead could in principle drop a group task down to one remaining
   * assignee without it silently becoming "individual". */
  taskMode: "individual" | "group";
  /** งานส่วนตัวแบบกลุ่ม (10/11/2569) — เห็นเฉพาะคนในงาน + คนสร้าง ไม่นับคะแนน · คนสร้างต้องอยู่ในงานด้วย (personal-task.ts) */
  personalGroup?: boolean;
  /** งานที่มอบให้ตัวเองแต่เป็นงานจริง ไม่ใช่ส่วนตัว (ผู้ใช้ 14/12/2569) — เห็นตามสิทธิ์ นับคะแนน ต้องตรวจเหมือนงานปกติ · ไม่มีธง = ส่วนตัวแบบเดิม */
  selfWork?: boolean;
  assigneeIds: string[];
  /** Which of `assigneeIds` is the lead on a group task — a label only, no
   * permission implications (edit rights still come from `assignedById`/
   * department head, see canEditRecord). Unused on an individual task. */
  mainAssigneeId?: string;
  assignedById: string;
  departmentIds: string[];
  startDate: string;
  dueDate: string;
  originalDueDate: string;
  /** "HH:mm" — optional. Every existing due-date consumer (overdue checks,
   * badges, penalty sweep) only ever cared about the calendar *day*, so this
   * doesn't touch any of that — it exists purely so a lead-time reminder can
   * be expressed in hours/minutes, not just whole days, which needs an
   * actual moment to count down to, not just a date. Unset = treated as
   * 23:59 (end of that day) wherever a due *moment* is needed. */
  dueTime?: string;
  /** Per-assignee due-date override for a group task — falls back to
   * `dueDate` for anyone not listed here. Unused on an individual task. */
  assigneeDueDates?: Record<string, string>;
  /** History of `assigneeDueDates` edits, keyed by assignee id — only the
   * first-ever date and the latest revision are kept (not every round in
   * between, unlike the whole-task `revisions` list), since this is a quick
   * per-person adjustment rather than a formal re-plan. */
  assigneeDueDateRevisions?: Record<
    string,
    {
      originalDate: string;
      latestDate: string;
      revisedBy: string;
      revisedAt: string;
      /** มาจากการอนุมัติคำขอเลื่อน — เวลาที่ขอ + กำหนดส่งตอนขอ (ดู RevisionEntry.requestedAt) */
      requestedAt?: string;
      requestPreviousDate?: string;
    }
  >;
  /** Set the moment status transitions to "done"; cleared if reopened. Lets the missed-deadline sweep judge a *finished* task by when it actually closed, not by "today" (which would eventually brand every old task late). */
  completedAt?: string;
  /** True once this task has gone overdue at least once — sticks even if later docked, resolved, or pushed out, so a flexible task's history isn't lost. */
  missedDeadlineOnce?: boolean;
  /** True once this task has been taken out of "เสร็จสิ้น" after being marked done — sticks forever, even once it's properly finished again, as a visible flag against a "mark done to dodge the deadline" pattern. */
  reopenedOnce?: boolean;
  /** Which of this task's assignees (a subset of assigneeIds) have marked
   * their own part done — only meaningful when assigneeIds.length > 1. The
   * task's own `status` only flips to "done" once every assignee is in
   * here; unmarking one flips it back to "in_progress". A single-assignee
   * task ignores this and moves status directly, same as before. */
  completedAssigneeIds?: string[];
  /** งานกลุ่มปิดเมื่อไหร่ — "all" (ค่าเดิม/ไม่ตั้ง) = ทุกคนทำส่วนของตัวเองครบ, "any" = คนใดคนหนึ่งครบก็ปิดงานได้
   * (คนที่เหลือไม่ถูกหักคะแนนเพราะงานปิดแล้ว) ใช้เฉพาะงานกลุ่มที่มีผู้รับผิดชอบตั้งแต่ 2 คน */
  completionRule?: "all" | "any" | "shared";
  /** Sign-off on a "เสร็จสิ้น" task — set once the assigner/dept head/CEO
   * clicks "ผ่าน" after checking the work. Purely informational (doesn't
   * gate status, scoring, or anything else) — a task sits "รอตรวจสอบ" until
   * reviewed. Cleared whenever the task leaves "เสร็จสิ้น" again (reopened),
   * since whatever was approved no longer reflects the current work. */
  reviewedBy?: string;
  reviewedAt?: string;
  attachments: Attachment[];
  comments: Comment[];
  revisions: RevisionEntry[];
  /** คำขอเลื่อนกำหนดส่ง (ดู DueDateRequest) — ไม่มี = ยังไม่เคยขอ */
  dueDateRequests?: DueDateRequest[];
  reactions: TaskReaction[];
  /** Plain, no-score-effect reactions — anyone can drop one, same idea as a
   * report post's emoji row (see ReportPost.reactions in report-feed-store.ts).
   * Separate from `reactions` above (TaskReaction[], scored stickers,
   * owner-only) on purpose: "อยากมีสติกเกอร์ธรรมดา...เอาไว้ชมให้กำลังใจ
   * เบื้องต้น" — casual encouragement shouldn't need owner gating or touch
   * core.performance_events at all. Keyed by emoji -> user ids who reacted. */
  emojiReactions?: Record<string, string[]>;
  /** Set automatically the moment a task goes overdue (see task-penalty-sweep.ts) — every task docks the same way, no manual/case-by-case path. Individual tasks only — a group task docks per assignee via `penalties` instead. */
  penalty?: TaskPenalty | null;
  /** Per-assignee dock map for a group task (userId -> their own penalty) —
   * each assignee is judged against their own effective due date and only
   * docked if they personally haven't finished. Individual tasks use the
   * singular `penalty` field instead, never this. */
  penalties?: Record<string, TaskPenalty>;
  checklist: ChecklistItem[];
  /** Planner's "show on card" — preview the checklist on the board card. */
  showChecklistOnCard: boolean;
  /** Optional grouping tag (see ProjectTopic) — most tasks have none. */
  projectTopicId?: string;
  /** Anyone who's manually ticked "ติดตามงานนี้" — separate from
   * assigneeIds/assignedById: someone can watch a task they're neither
   * doing nor gave out, e.g. a head keeping an eye on a project their team
   * is working ("มีให้ CEO เห็นและติ๊กว่าจะเอางานนี้มาอยู่ในติดตามด้วยได้
   * ไหม"). The toggle itself is department-head/CEO only (canManage — see
   * task-detail-sheet.tsx's canWatch, "ทาง 2 จะกดได้เฉพาะหัวหน้า ceo อย่าง
   * เดียวพอ"); this field's shape stays a plain user-id array regardless, in
   * case that gate ever loosens again. Filtered on together with
   * assignedById under the one "กำลังติดตาม" filter (see task-filter.ts) —
   * from that filter's point of view, being the assigner and being a manual
   * watcher both just mean "this task is on my radar." */
  watcherIds?: string[];
  /** งานทำซ้ำ — มีเฉพาะงานที่ติ๊ก "ทำซ้ำ" (ดู lib/task-recurrence.ts) ไม่มี = งานครั้งเดียวแบบเดิม */
  recurrence?: TaskRecurrence;
  /** อยู่ในโปรเจกต์ไหน ช่วงงานไหน และต้องรออะไร (ดู store/project-store.ts) — ไม่มี = งานทั่วไปบนบอร์ด */
  project?: TaskProjectLink;
  /** งานย่อยของงานไหน (id งานหลัก) — งานย่อยเป็นงานปกติทุกอย่าง (ขึ้นบอร์ดคนรับ แจ้งเตือน หักคะแนน)
   *  แค่แสดงซ้อนใต้งานหลัก · ลึกชั้นเดียว (งานย่อยไม่มีงานย่อยอีก) · ดู lib/subtasks.ts */
  parentId?: string;
  createdAt: string;
  updatedAt: string;
}

/** ตั้งค่าการทำซ้ำของงาน — ทุกรอบในชุดถือสำเนาไว้ รอบล่าสุดคือตัวที่ระบบใช้สร้างรอบถัดไป */
export interface TaskRecurrenceRule {
  freq: "daily" | "weekly" | "monthly" | "yearly";
  /** ทุก N วัน/สัปดาห์/เดือน/ปี */
  interval: number;
  /** daily: ไม่นับเสาร์-อาทิตย์ */
  skipWeekends?: boolean;
  /** weekly: 0 = อาทิตย์ … 6 = เสาร์ */
  weekdays?: number[];
  /** monthly: วันที่ X · วันสุดท้ายของเดือน · "วันจันทร์แรก" */
  monthlyMode?: "date" | "last" | "nth";
  /** monthly "date" / yearly — 1-31 (เดือนที่ไม่มีวันนั้นใช้วันสุดท้ายแทน) */
  monthDay?: number;
  /** monthly "nth": 1-4 หรือ -1 = สุดท้าย */
  nth?: number;
  nthWeekday?: number;
  /** yearly: 0 = ม.ค. … 11 = ธ.ค. */
  yearMonth?: number;
  /** งานขึ้นบอร์ดก่อนกำหนดส่งกี่วัน */
  leadDays: number;
  /** วันแรกที่เริ่มนับรอบ (YYYY-MM-DD) */
  anchor: string;
  /** วันแรกที่ตารางนี้สร้างได้คือรอบที่เท่าไหร่ — ไม่มี = 1 · "แก้การทำซ้ำ" กลางทางตั้งเป็นรอบถัดไป
   * และย้าย anchor ไปหลังรอบล่าสุด ⇒ ตารางใหม่ต่อจากรอบเดิมพอดี ไม่ข้าม/ไม่ซ้ำ */
  startOccurrence?: number;
  /** เลื่อนวันรายรอบ (กดแก้วันที่ของรอบที่ยังไม่ขึ้นบอร์ด) — key = เลขรอบ, value = YYYY-MM-DD */
  dateOverrides?: Record<string, string>;
  end: { mode: "never" } | { mode: "date"; until: string } | { mode: "count"; count: number };
}

/** สิ่งที่รอบใหม่ก๊อปมา — คอมเมนต์/สถานะ/คะแนนไม่ก๊อป แต่ละรอบเริ่มใหม่ */
export interface TaskRecurrenceTemplate {
  title: string;
  description: string;
  priority: TaskPriority;
  taskMode: "individual" | "group";
  personalGroup?: boolean;
  selfWork?: boolean;
  assigneeIds: string[];
  mainAssigneeId?: string;
  completionRule?: "all" | "any" | "shared";
  assignedById: string;
  departmentIds: string[];
  dueTime?: string;
  checklist: { text: string; ownerId: string; shared?: boolean }[];
  attachments: Attachment[];
  projectTopicId?: string;
  showChecklistOnCard: boolean;
}

export interface TaskRecurrence {
  /** ทุกรอบในชุดเดียวกันใช้ค่าเดียวกัน (= id ของรอบแรก) */
  seriesId: string;
  /** รอบที่เท่าไหร่ (เริ่ม 1) — นับตามตาราง ไม่ใช่ตามจำนวนงานที่สร้างจริง */
  occurrence: number;
  rule: TaskRecurrenceRule;
  template: TaskRecurrenceTemplate;
  /** หยุดทำซ้ำแล้ว — ไม่สร้างรอบใหม่อีก */
  stopped?: boolean;
}

/* ───────────── โปรเจกต์ + Timeline (แบบ Asana) ───────────── */

export interface TaskProjectLink {
  projectId: string;
  sectionId: string;
  /** ต้องรออะไรเสร็จก่อนถึงเริ่มได้ — id ของงาน หรือ Milestone ในโปรเจกต์เดียวกัน */
  dependsOn?: string[];
  /** วิธีรอของแต่ละงานใน dependsOn (ไม่มี = เริ่มหลังงานนั้นเสร็จ ไม่ต้องรอเพิ่ม) */
  depRules?: Record<string, ProjectDepRule>;
}

/** วิธีรองานก่อนหน้า — type "ss" = เริ่มพร้อมกันได้ (นับจากวันที่งานนั้นเริ่ม) · lag = รอเพิ่มอีกกี่วัน (วันปฏิทิน) */
export interface ProjectDepRule {
  type?: "ss";
  lag?: number;
}

/** สถานะโปรเจกต์ 6 แบบ เหมือน Asana: On track / At risk / Off track / On hold / Complete / Dropped */
export type ProjectStatus = "ok" | "risk" | "late" | "hold" | "done" | "dropped";

export interface ProjectSection {
  id: string;
  name: string;
}

/** Milestone เป็นของโปรเจกต์ ไม่ใช่งานบนบอร์ด — ไม่มีผู้รับผิดชอบ ไม่หักคะแนน */
export interface ProjectMilestone {
  id: string;
  name: string;
  /** YYYY-MM-DD */
  date: string;
  sectionId: string;
  dependsOn?: string[];
  depRules?: Record<string, ProjectDepRule>;
  doneAt?: string;
}

export interface ProjectStatusUpdate {
  id: string;
  status: ProjectStatus;
  text: string;
  by: string;
  at: string;
}

export interface ProjectMember {
  userId: string;
  /** เจ้าของ = คุมแผน ลากเลื่อนกำหนดส่งได้ · แก้ได้ = เพิ่ม/แก้งาน · ดูอย่างเดียว */
  role: "owner" | "editor" | "viewer";
}

export interface ProjectResource {
  id: string;
  title: string;
  url: string;
  by: string;
  at: string;
}

export interface Project {
  id: string;
  name: string;
  description: string;
  ownerId: string;
  members: ProjectMember[];
  /** YYYY-MM-DD */
  startDate: string;
  /** วันเสร็จเป้าหมาย YYYY-MM-DD */
  endDate: string;
  sections: ProjectSection[];
  milestones: ProjectMilestone[];
  updates: ProjectStatusUpdate[];
  /** เลื่อนงานแล้วชนงานที่รออยู่: ถามก่อน / เลื่อนตามทันที / เลื่อนตาม + รักษาระยะห่างเดิม */
  shiftMode: "ask" | "auto" | "keep";
  /** ห้องแชทของโปรเจกต์ (แท็บ "ข้อความ") — สร้างครั้งแรกที่มีคนกดเปิดคุย */
  chatChannelId?: string;
  /** ปิดโปรเจกต์ด้วยมือ (เสร็จแล้ว/ยกเลิก/พักไว้) — ไม่มี = คิดจากงาน + อัปเดตล่าสุด */
  closedStatus?: "done" | "dropped" | "hold";
  /** ลิงก์สำคัญที่ปักไว้หน้าภาพรวม (แบบ Asana "Key resources") */
  resources?: ProjectResource[];
  /** อยู่ในหัวข้อไหน (ProjectGroup.id) — ไม่มี = "ยังไม่ได้จัดเข้าหัวข้อ" (ผู้ใช้ 30/11/2569) */
  groupId?: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

/**
 * หัวข้อ — ตัวรวมโปรเจกต์หลายอันที่เป็นเรื่องเดียวกัน เช่น "Baanpoolvilla.com" › โปรเจกต์ "TOR Acceptance" › งาน
 * (ผู้ใช้ 30/11/2569) · เก็บใน store "project-groups" · คนละเรื่องกับ ProjectTopic (ป้ายจัดกลุ่มงานบนบอร์ด)
 * ลบหัวข้อ = โปรเจกต์ข้างในกลับไป "ยังไม่ได้จัดเข้าหัวข้อ" (ไม่ลบโปรเจกต์)
 */
export interface ProjectGroup {
  id: string;
  name: string;
  /** อีโมจิ 1 ตัวหน้าชื่อ — ไม่มี = 📁 */
  icon?: string;
  ownerId: string;
  /** ห้องรวมของหัวข้อในแชท — ห้องของแต่ละโปรเจกต์คือ project.chatChannelId เดิม */
  chatChannelId?: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectTemplateItem {
  key: string;
  sectionKey: string;
  name: string;
  /** ตำแหน่งที่ทำ (เลือกคนตอนสร้างโปรเจกต์) — Milestone ไม่มี */
  role: string;
  /** เริ่มวันที่เท่าไหร่ของโปรเจกต์ (0 = วันแรก) */
  off: number;
  /** กี่วัน (Milestone = 0) */
  dur: number;
  milestone: boolean;
  dependsOn: string[];
  /** วิธีรอของแต่ละ key ใน dependsOn — lag นับหน่วยเดียวกับ off (วันทำงาน ถ้าแม่แบบนับวันทำงาน) */
  depRules?: Record<string, ProjectDepRule>;
  description: string;
  checklist: string[];
}

export interface ProjectTemplate {
  id: string;
  name: string;
  description: string;
  /** นับเฉพาะวันทำงาน (ข้ามเสาร์–อาทิตย์ + วันหยุดบริษัท) */
  workdays: boolean;
  /** วางวันจากวันเริ่ม หรือนับถอยหลังจากวันเสร็จ */
  anchor: "start" | "end";
  sections: { key: string; name: string }[];
  items: ProjectTemplateItem[];
  usedCount: number;
  createdBy: string;
  updatedAt: string;
}

export type CalendarEventType = "task" | "leave" | "meeting" | "holiday" | "google" | "dayoff" | "todo" | "ot";

/** Leave-type id — configurable at runtime (see leave-type-store). */
export type LeaveType = string;

export interface CalendarEvent {
  id: string;
  title: string;
  type: CalendarEventType;
  start: string;
  end: string;
  allDay: boolean;
  userId?: string;
  /** First of `departmentIds`, kept for callers that only care about one. */
  departmentId?: string;
  /** All departments this event touches — for a meeting, derived from its attendees. */
  departmentIds?: string[];
  /** Meeting attendees (person picker) — leave/holiday/task events don't use this. */
  attendeeIds?: string[];
  /** Who created this meeting — only they can edit/delete it (leave uses `userId` for the same purpose). */
  createdById?: string;
  leaveType?: LeaveType;
  /** ชื่อประเภทวันหยุด/ลาจาก HR — มีทั้งใบลาและ Day-Off (ต่างจาก `leaveType` ที่ไม่มีใน Day-Off) */
  typeName?: string;
  /**
   * true = `title` เป็นชื่อที่คนพิมพ์เอง ห้ามเอาอะไรไปต่อหน้าอีก
   *
   * วันลาที่เจ้าตัวตั้งชื่อไว้เองว่า "Bee-Off" ถ้าปฏิทินยังเติมชื่อคนให้อัตโนมัติ
   * จะกลายเป็น "Bee - Bee-Off" · ส่วนใบที่ยังไม่ได้ตั้งชื่อ (title = ชื่อประเภท
   * เฉย ๆ) ยังต้องเติมให้เหมือนเดิม ไม่งั้นบอกไม่ได้ว่าเป็นวันลาของใคร
   */
  authoredTitle?: boolean;
  /**
   * วันลาประเภทที่ยังต้องส่งรายงานตามปกติ (leave_types.requires_reports เช่น
   * Work From Home) — report-feed-exemptions.ts ไม่ยกเว้นวันนี้ให้
   */
  requiresReports?: boolean;
  taskId?: string;
  location?: string;
  description?: string;
  /** Overrides the type color (e.g. task events tinted red when overdue). */
  colorHint?: string;
  /** True for events already in the past — rendered as a paler version of its own color. */
  muted?: boolean;
  /** True when the viewer is on this event (task assignee, meeting attendee/creator, leave owner) — filled dot vs hollow for someone else's. */
  mine?: boolean;
  /** True if the viewer can drag this to reschedule (creator or department head) — computed once here so the calendar doesn't even let the drag start otherwise. */
  editable?: boolean;
  /** Files attached at creation/edit time — meeting only for now. */
  attachments?: Attachment[];
  /** To-do only — checked off inline on the calendar chip. */
  done?: boolean;
  /** To-do only — HH:MM, shown next to the title where there's room for it. */
  time?: string;
  /** Minutes before `start` (meeting) to remind — set at creation, overrides
   *  the company-wide `MeetingReminderSettings.leadMinutes` for this one
   *  event, same "room override, company default" relationship as
   *  `ReportTopic.remindBeforeCutoffMinutes`. Unset = no per-item reminder.
   *  ประชุมที่สร้างหลัง 27/10/2569 มี remindDayBefore ด้วย: reminderMinutes 0 = ไม่เตือนก่อนเริ่ม */
  reminderMinutes?: number;
  /** เตือนล่วงหน้า 1 วัน (เพิ่มจาก reminderMinutes ไม่ใช่แทน) — ไม่มีค่า = ประชุมรุ่นเก่า ใช้กติกาเดิม */
  remindDayBefore?: boolean;
}

export interface TodoItem {
  id: string;
  userId: string;
  /** YYYY-MM-DD — the date it's bound to on the calendar. */
  date: string;
  title: string;
  done: boolean;
  createdAt: string;
  /** HH:MM — optional, for a "โทรลูกค้าบ่าย 3" kind of to-do. Doesn't turn
   *  this into a real timed calendar event (still allDay on the grid) —
   *  just shown as text next to the title. */
  time?: string;
  /** Short freeform note — optional, for when the title alone isn't enough. */
  note?: string;
  /** Minutes before `date`+`time` (midnight if no `time`) to remind — set at
   *  creation. Unset = no reminder; a to-do isn't swept by the company-wide
   *  task reminder settings the way an assigned `Task` is. */
  reminderMinutes?: number;
}

export interface ActivityItem {
  id: string;
  userId: string;
  action: string;
  target: string;
  /** Extra "how" context — e.g. "-3 คะแนน", "21 ก.ค. 2026 → 27 ก.ค. 2026", a reason string. */
  detail?: string;
  taskId?: string;
  /** งานส่วนตัว: เห็นบรรทัดนี้ได้เฉพาะคนเหล่านี้ (คนสร้าง + คนในงาน) กับ Boss — หัวหน้าแผนก/คนอื่นไม่เห็น (10/11/2569) */
  privateTo?: string[];
  createdAt: string;
}

export interface ScoreBreakdown {
  base: number;
  latePenalty: number;
  revisionPenalty: number;
  /** Sum of discretionary missed-deadline docks a lead applied (Task.penalty). */
  manualPenalty: number;
  stickerAdjustment: number;
  total: number;
}

export interface UserReport {
  userId: string;
  assignedTasks: number;
  completedTasks: number;
  lateTasks: number;
  completionRate: number;
  score: number;
  scoreBreakdown: ScoreBreakdown;
  avgCompletionTime: number;
  revisionCount: number;
}

export interface DepartmentReport {
  departmentId: string;
  assignedTasks: number;
  completedTasks: number;
  lateTasks: number;
  completionRate: number;
  score: number;
  scoreBreakdown: ScoreBreakdown;
  avgCompletionTime: number;
  revisionCount: number;
}
