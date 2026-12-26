import { toast } from "sonner";

import { submittedOnServer } from "@/modules/report_task/lib/confirm-submitted";
import { isTaskFullyDone, remainingChecklistCount } from "@/modules/report_task/lib/task-completion";
import { useTaskStore } from "@/modules/report_task/store/task-store";
import type { Task } from "@/modules/report_task/types";

/** งานกลุ่มที่แต่ละคนมีส่วนของตัวเอง (ช่วยกันทำ / ไม่มีเช็คลิสต์ = ปิดทั้งงาน) */
export function tracksPerPerson(task: Task): boolean {
  return task.taskMode === "group" && task.checklist.length > 0 && task.completionRule !== "shared";
}

export function isMyPartDone(task: Task, userId: string): boolean {
  return tracksPerPerson(task) ? (task.completedAssigneeIds ?? []).includes(userId) : task.status === "done";
}

/**
 * การกดวงกลมหน้าการ์ด — ปุ่ม "ส่งงาน" ในหน้ารายละเอียดเรียกตัวเดียวกันนี้ กติกาจึงตรงกันเสมอ
 * (เช็คลิสต์ต้องครบ · งานกลุ่มส่งเฉพาะส่วนของตัวเอง · ส่งแล้วรอตรวจ)
 */
export function pressDoneCircle(
  task: Task,
  userId: string,
  text: { remaining: (count: number) => string; submitted: string },
): void {
  const { toggleAssigneeChecklist, moveTask } = useTaskStore.getState();
  const myPartDone = isMyPartDone(task, userId);
  if (tracksPerPerson(task)) {
    if (task.assigneeIds.includes(userId)) toggleAssigneeChecklist(task.id, userId);
  } else if (task.status === "done") {
    moveTask(task.id, "todo");
  } else if (!isTaskFullyDone(task.assigneeIds, task.checklist, task.completionRule, task.completedAssigneeIds)) {
    toast.error(text.remaining(remainingChecklistCount(task.checklist)));
  } else {
    moveTask(task.id, "done");
  }
  // เพิ่งส่ง (ไม่ใช่เอาคืน) — บอกเมื่อเซิร์ฟเวอร์บันทึกแล้วเท่านั้น
  const now = useTaskStore.getState().tasks.find((t) => t.id === task.id);
  if (!myPartDone && now && (now.status === "done" || (now.completedAssigneeIds ?? []).includes(userId))) {
    void submittedOnServer(task.id, userId).then((ok) => {
      if (ok) toast.success(text.submitted, { id: `submit-${task.id}`, duration: 2500 });
    });
  }
}
