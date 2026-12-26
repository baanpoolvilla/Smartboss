import { taskBucketOf } from "@/modules/report_task/lib/kpi-buckets";
import { isAwaitingReview, isPersonalTask } from "@/modules/report_task/lib/personal-task";
import type { Task } from "@/modules/report_task/types";

/** แถว "ไม่ระบุแผนก" */
export const NO_DEPARTMENT = "none";

export interface DepartmentRow {
  id: string;
  people: number;
  /** ยังไม่เสร็จ (รวมที่เลยกำหนด) */
  open: number;
  overdue: number;
  /** ส่งแล้วรอตรวจ (นับอยู่ใน done ด้วย — ตรงกับกราฟบนแดชบอร์ด) */
  review: number;
  done: number;
}

/**
 * สรุปรายแผนกจากงานชุดที่แดชบอร์ดคัดมาแล้ว (สิทธิ์ + ช่วงเวลา) · งานส่วนตัวไม่นับ (เหมือน KPI)
 * งานที่เกี่ยวหลายแผนกนับในทุกแผนกนั้น
 */
export function departmentOverview(departmentIds: string[], users: { departmentId: string }[], tasks: Task[]): DepartmentRow[] {
  const rows = new Map(departmentIds.map((id) => [id, { id, people: 0, open: 0, overdue: 0, review: 0, done: 0 }]));
  for (const user of users) {
    const row = rows.get(user.departmentId || NO_DEPARTMENT);
    if (row) row.people += 1;
  }
  for (const task of tasks) {
    if (isPersonalTask(task)) continue;
    const ids = task.departmentIds.length ? task.departmentIds : [NO_DEPARTMENT];
    for (const id of new Set(ids)) {
      const row = rows.get(id);
      if (!row) continue;
      if (task.status === "done") {
        row.done += 1;
        if (isAwaitingReview(task)) row.review += 1;
      } else {
        row.open += 1;
        if (taskBucketOf(task) === "overdue") row.overdue += 1;
      }
    }
  }
  return [...rows.values()];
}
