import { cardOfItem } from "@/modules/report_task/lib/delegation";
import { isSharedItem, isTaskFullyDone, remainingChecklistCount } from "@/modules/report_task/lib/task-completion";
import type { Task } from "@/modules/report_task/types";

export type SubmitCheck =
  /** เช็คลิสต์ของงานยังไม่ครบ — ติ๊กครบแล้วระบบส่งให้เอง */
  | { state: "checklist"; left: number }
  /** ส่วนของตัวเองรอข้อช่วยกันทำ/ข้อที่มอบต่อ — กดตอนนี้ไม่มีผล หรือกลายเป็นเอาติ๊กออก */
  | { state: "others"; left: number }
  /** ส่งได้ · ticks = จำนวนข้อของตัวเองที่การกดจะติ๊กให้ */
  | { state: "ready"; ticks: number };

/** กดส่งตอนนี้ได้ไหม ตามกติกาเดียวกับวงกลมบนการ์ด (tracksPerPerson = งานกลุ่มที่แต่ละคนมีส่วนของตัวเอง) */
export function submitCheck(task: Task, userId: string, allTasks: Task[], perPerson: boolean): SubmitCheck {
  if (!perPerson) {
    return isTaskFullyDone(task.assigneeIds, task.checklist, task.completionRule, task.completedAssigneeIds)
      ? { state: "ready", ticks: 0 }
      : { state: "checklist", left: remainingChecklistCount(task.checklist) };
  }
  const own = task.checklist.filter((c) => c.ownerId === userId);
  const mine = own.filter((c) => !cardOfItem(allTasks, task.id, c.id));
  const openShared = task.checklist.filter((c) => !c.done && isSharedItem(c)).length;
  // ไม่มีข้อของตัวเองเลยแต่ยังมีข้อช่วยกันทำค้าง / ติ๊กของตัวเองครบแล้ว / ข้อของตัวเองมอบต่อหมด
  const stuck = own.length === 0 ? openShared > 0 : mine.every((c) => c.done);
  if (stuck) return { state: "others", left: task.checklist.filter((c) => !c.done && (isSharedItem(c) || c.ownerId === userId)).length };
  return { state: "ready", ticks: mine.filter((c) => !c.done).length };
}
