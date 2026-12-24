/** ปุ่มที่ "ฉัน" กดกับงานนี้ได้จาก Mini App — เงื่อนไขเดียวกับหน้ารายละเอียดงาน (task-detail-sheet.tsx) ใช้ทั้งตอนแสดงและตอนตรวจ */
import { cardOfItem } from "@/modules/report_task/lib/delegation";
import { canToggleOwnChecklistItem } from "@/modules/report_task/lib/permissions";
import { isSharedItem, isTaskFullyDone, remainingChecklistCount } from "@/modules/report_task/lib/task-completion";
import type { ChecklistItem, Task } from "@/modules/report_task/types";

export function canTick(tasks: Task[], task: Task, item: ChecklistItem, userId: string): boolean {
  if (task.status === "done" || !task.assigneeIds.includes(userId)) return false;
  // ข้อของคนอื่น หัวหน้า/เจ้าของติ๊กแทนได้ที่หน้าเว็บ — จากที่นี่ติ๊กได้เฉพาะของตัวเองหรือข้อช่วยกันทำ
  if (item.ownerId && item.ownerId !== userId) return false;
  return !cardOfItem(tasks, task.id, item.id) && canToggleOwnChecklistItem(item, userId, task);
}

/** null = ไม่มีปุ่มนี้ · true/false = ส่วนของฉันเสร็จแล้วหรือยัง (งานกลุ่มที่ฉันไม่มีข้อให้ติ๊ก) */
export function myPartState(task: Task, userId: string): boolean | null {
  if (task.status === "done" || task.taskMode !== "group" || task.completionRule === "shared") return null;
  if (task.checklist.length === 0 || !task.assigneeIds.includes(userId)) return null;
  if (task.checklist.some(isSharedItem) || task.checklist.some((c) => c.ownerId === userId)) return null;
  return !!task.completedAssigneeIds?.includes(userId);
}

/** ปุ่ม "เสร็จแล้ว" (เทียบช่องสถานะ → เสร็จสิ้น) · null = ปิดจากช่องสถานะไม่ได้ (งานกลุ่มมีเช็คลิสต์) */
export function closeState(task: Task): { ok: true } | { ok: false; reason: string } | null {
  if (task.status === "done") return null;
  if (task.taskMode === "group" && task.checklist.length > 0) return null;
  return isTaskFullyDone(task.assigneeIds, task.checklist, task.completionRule, task.completedAssigneeIds)
    ? { ok: true }
    : { ok: false, reason: `ยังติ๊ก checklist ไม่ครบ ${remainingChecklistCount(task.checklist)} ข้อ — ทำให้ครบก่อนถึงจะปิดงานได้` };
}
