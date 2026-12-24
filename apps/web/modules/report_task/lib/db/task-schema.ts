import { z } from "zod";

// Mirrors src/types/index.ts — keep in sync when the Task shape changes.
// Validates the whole-collection PUT payload so a malformed client can't
// poison the shared file for every other client on next load.

const revisionEntrySchema = z.object({
  revisionNumber: z.number(),
  previousDate: z.string(),
  newDate: z.string(),
  reason: z.string(),
  revisedBy: z.string(),
  revisedAt: z.string(),
  requestedAt: z.string().optional(),
});

// ต้องมีในนี้ ไม่งั้น zod ตัด field ที่ไม่รู้จักทิ้งตอนบันทึก — คำขอหายหลังรีเฟรช (แบบที่ reviewedBy เคยโดน)
const dueDateRequestSchema = z.object({
  id: z.string(),
  requestedBy: z.string(),
  requestedAt: z.string(),
  newDate: z.string(),
  previousDate: z.string(),
  reason: z.string(),
  status: z.enum(["pending", "approved", "rejected", "cancelled"]),
  decidedBy: z.string().optional(),
  decidedAt: z.string().optional(),
  decisionNote: z.string().optional(),
  // งานกลุ่ม: ขอเลื่อนให้ใคร / อนุมัติให้ใครจริง (types/index.ts DueDateRequest)
  forUserIds: z.array(z.string()).optional(),
  appliedTo: z.array(z.string()).optional(),
});

const attachmentSchema = z.object({
  id: z.string(),
  name: z.string(),
  size: z.string(),
  type: z.string(),
  uploadedBy: z.string(),
  uploadedAt: z.string(),
  dataUrl: z.string().optional(),
  url: z.string().optional(),
  role: z.enum(["brief", "submission"]).optional(),
  // ไม่ใส่ = zod ตัดทิ้งตอนบันทึก สติกเกอร์ในความคิดเห็นจะกลายเป็นรูปธรรมดาหลังโหลดใหม่
  sticker: z.boolean().optional(),
});

const commentSchema = z.object({
  id: z.string(),
  authorId: z.string(),
  message: z.string(),
  createdAt: z.string(),
  attachments: z.array(attachmentSchema).optional(),
  // ไม่ใส่ = zod ตัดทิ้งตอนบันทึก ป้าย "แก้ไขแล้ว" จะหายหลังโหลดใหม่ (ดูหมายเหตุ sticker ข้างบน)
  editedAt: z.string().optional(),
  edits: z.array(z.object({ at: z.string(), body: z.string().nullable() })).optional(),
});

const checklistItemSchema = z.object({
  id: z.string(),
  text: z.string(),
  done: z.boolean(),
  ownerId: z.string().optional(),
  shared: z.boolean().optional(),
  sourceItemId: z.string().optional(),
  doneBy: z.string().optional(),
});

const taskReactionSchema = z.object({
  id: z.string(),
  stickerId: z.string(),
  byUserId: z.string(),
  note: z.string().optional(),
  // ไม่ใส่ตรงนี้ zod จะตัดฟิลด์ทิ้งเงียบ ๆ ตอนบันทึก (ดูคอมเมนต์ reviewedBy ด้านล่าง)
  targetUserId: z.string().optional(),
  createdAt: z.string(),
});

const taskPenaltySchema = z.object({
  points: z.number(),
  byUserId: z.string(),
  appliedAt: z.string(),
  reason: z.string().optional(),
  // ยกเว้นการหักแล้ว (types/index.ts TaskPenalty.waived) — ต้องอยู่ในสคีมา ไม่งั้น z.object ตัดทิ้งทุกครั้งที่ client บันทึก
  // การ์ดกลับมาขึ้น −3 ทั้งที่คืนคะแนนไปแล้ว · ใครใส่ได้ตรวจซ้ำใน task-repo.ts (เจ้าของระบบเท่านั้น)
  waived: z.object({ byUserId: z.string(), at: z.string(), reason: z.string() }).optional(),
});

export const taskSchema = z.object({
  id: z.string().min(1),
  // Server-assigned only (see task-repo.ts) — accepted here just so a
  // round-tripped client echo doesn't get flagged; never read off the client
  // to decide what actually gets persisted.
  code: z.string().optional(),
  title: z.string(),
  description: z.string(),
  status: z.enum(["todo", "in_progress", "done"]),
  priority: z.enum(["critical", "high", "medium", "low"]),
  taskMode: z.enum(["individual", "group"]),
  // งานส่วนตัวแบบกลุ่ม — ไม่ใส่ตรงนี้ zod ตัดทิ้งตอนบันทึก งานจะกลายเป็นงานปกติที่ทุกคนเห็น
  personalGroup: z.boolean().optional(),
  selfWork: z.boolean().optional(),
  assigneeIds: z.array(z.string()),
  mainAssigneeId: z.string().optional(),
  assignedById: z.string(),
  departmentIds: z.array(z.string()),
  startDate: z.string(),
  dueDate: z.string(),
  originalDueDate: z.string(),
  assigneeDueDates: z.record(z.string(), z.string()).optional(),
  assigneeDueDateRevisions: z
    .record(
      z.string(),
      z.object({ originalDate: z.string(), latestDate: z.string(), revisedBy: z.string(), revisedAt: z.string(), requestedAt: z.string().optional(), requestPreviousDate: z.string().optional() })
    )
    .optional(),
  completedAt: z.string().optional(),
  missedDeadlineOnce: z.boolean().optional(),
  reopenedOnce: z.boolean().optional(),
  completedAssigneeIds: z.array(z.string()).optional(),
  completionRule: z.enum(["all", "any", "shared"]).optional(),
  // Missing here meant zod's default "strip unknown keys" behavior silently
  // dropped the "ผ่าน" sign-off on every save — the client showed it
  // immediately (optimistic store update) but a refresh re-fetched the
  // server copy, which never had it. Not a DB issue: `data` is a JSON blob,
  // this schema is the only thing standing between the client payload and it.
  reviewedBy: z.string().optional(),
  reviewedAt: z.string().optional(),
  attachments: z.array(attachmentSchema),
  comments: z.array(commentSchema),
  revisions: z.array(revisionEntrySchema),
  dueDateRequests: z.array(dueDateRequestSchema).optional(),
  reactions: z.array(taskReactionSchema),
  penalty: taskPenaltySchema.nullable().optional(),
  penalties: z.record(z.string(), taskPenaltySchema).optional(),
  checklist: z.array(checklistItemSchema),
  showChecklistOnCard: z.boolean(),
  projectTopicId: z.string().optional(),
  source: z.object({ kind: z.enum(["report_post", "report_reply", "chat"]), label: z.string(), link: z.string().regex(/^\/(?!\/)/) }).optional(),
  // ฟิลด์ที่หน้าจอใช้อยู่แต่เคยไม่มีในนี้ → zod ตัดทิ้งทุกครั้งที่บันทึก (เหมือน reviewedBy ด้านบน)
  // เห็นบนจอได้จนรีเฟรช แล้วหาย: เวลาส่ง · อีโมจิ · คนติดตาม · งานทำซ้ำ · โปรเจกต์
  dueTime: z.string().optional(),
  parentId: z.string().optional(),
  delegation: z.object({ fromUserId: z.string() }).optional(),
  emojiReactions: z.record(z.string(), z.array(z.string())).optional(),
  watcherIds: z.array(z.string()).optional(),
  // ก้อนซ้อน (กติกาทำซ้ำ/แม่แบบรอบ, วิธีรอ) ใช้ looseObject — มีฟิลด์ย่อยเพิ่มทีหลังจะได้ไม่ถูกตัดซ้ำรอยเดิม
  recurrence: z
    .looseObject({
      seriesId: z.string(),
      occurrence: z.number(),
      rule: z.looseObject({}),
      template: z.looseObject({}),
      stopped: z.boolean().optional(),
    })
    .optional(),
  project: z
    .looseObject({
      projectId: z.string(),
      sectionId: z.string(),
      dependsOn: z.array(z.string()).optional(),
      depRules: z.record(z.string(), z.looseObject({ type: z.literal("ss").optional(), lag: z.number().optional() })).optional(),
    })
    .optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const taskListSchema = z.array(taskSchema);
