"use client";

import { Check, Send } from "lucide-react";

import { useTaskUiTx } from "@/lib/area-tx/task-ui";
import { Button } from "@/modules/report_task/components/ui/button";
import { cardOfItem } from "@/modules/report_task/lib/delegation";
import { isMyPartDone, pressDoneCircle, tracksPerPerson } from "@/modules/report_task/lib/done-circle";
import { isPersonalTask } from "@/modules/report_task/lib/personal-task";
import { isSharedItem, isTaskFullyDone, remainingChecklistCount } from "@/modules/report_task/lib/task-completion";
import { useTaskStore } from "@/modules/report_task/store/task-store";
import type { Task } from "@/modules/report_task/types";

/**
 * ปุ่ม "ส่งงาน" ของผู้รับผิดชอบในหน้ารายละเอียด (เดิมส่งได้จากวงกลมเล็กบนการ์ดเท่านั้น)
 * ส่งได้อย่างเดียว ไม่มีเอาคืน — ส่งแล้วเปลี่ยนเป็นข้อความบอกสถานะ
 */
export function SubmitWorkBar({
  task,
  userId,
  busy,
  attached,
}: {
  task: Task;
  userId: string;
  /** กำลังอัปโหลดไฟล์ — รอให้เสร็จก่อนค่อยส่ง */
  busy: boolean;
  /** วางใต้ไฟล์ที่เพิ่งส่งมา: บอกว่าแนบแล้วแต่ยังไม่ได้ส่ง */
  attached?: boolean;
}) {
  const tx = useTaskUiTx();
  const allTasks = useTaskStore((s) => s.tasks);
  if (!task.assigneeIds.includes(userId) || isPersonalTask(task)) return null;

  const myPartDone = isMyPartDone(task, userId);
  if (myPartDone || task.status === "done") {
    if (attached || task.reviewedBy) return null;
    return (
      <p data-testid="submit-state" className="m-0 flex items-center gap-2 rounded-lg bg-[var(--accent)] px-3 py-2.5 text-sm font-medium text-[var(--brand-green-dark)]">
        <Check className="h-4 w-4 shrink-0" />
        {task.status === "done" ? tx.raw("submitWaitReview") : tx.raw("submitMyPartDone")}
      </p>
    );
  }

  // เหตุที่ยังส่งไม่ได้ (กติกาเดียวกับวงกลม) — บอกไว้ข้างปุ่ม ไม่ต้องกดก่อนถึงรู้
  let waiting: string | null = null;
  if (tracksPerPerson(task)) {
    // ติ๊กข้อของตัวเองครบหมดแล้วแต่ส่วนยังไม่ครบ (รอข้อช่วยกันทำ/ข้อที่มอบต่อ) — กดซ้ำจะกลายเป็นเอาติ๊กออก จึงปิดปุ่ม
    const own = task.checklist.filter((c) => c.ownerId === userId);
    const mine = own.filter((c) => !cardOfItem(allTasks, task.id, c.id));
    const nothingLeftToTick = mine.length > 0 ? mine.every((c) => c.done) : own.length > 0;
    if (nothingLeftToTick) {
      const open = task.checklist.filter((c) => !c.done && (isSharedItem(c) || c.ownerId === userId));
      waiting = tx("submitWaitOthers", { n: String(open.length) });
    }
  } else if (!isTaskFullyDone(task.assigneeIds, task.checklist, task.completionRule, task.completedAssigneeIds)) {
    waiting = tx("submitNeedChecklist", { n: String(remainingChecklistCount(task.checklist)) });
  }

  return (
    <div data-testid={attached ? "submit-after-upload" : "submit-work"} className="space-y-1.5">
      {attached && <p className="m-0 text-xs font-medium text-[var(--ink)]">{tx.raw("submitAfterUpload")}</p>}
      <Button
        className="h-11 w-full bg-[var(--brand-navy,#1e3a6e)] text-base text-white hover:opacity-90"
        disabled={busy || waiting !== null}
        onClick={() =>
          pressDoneCircle(task, userId, {
            remaining: (n) => tx("k39", { p0: String(n) }),
            submitted: tx.raw("submitDone"),
          })
        }
      >
        <Send className="h-4 w-4" />
        {tracksPerPerson(task) ? tx.raw("submitMine") : tx.raw("submitWork")}
      </Button>
      {waiting && <p className="m-0 text-xs text-[var(--ink-soft)]">{waiting}</p>}
    </div>
  );
}
