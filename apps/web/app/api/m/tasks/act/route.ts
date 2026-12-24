import { NextResponse, type NextRequest } from "next/server";
import { getSession, hasPermission, type OrgSession } from "@smartboss/auth";
import { logErrorRef } from "@/lib/error-ref";
import { PUT as putTasks } from "@/app/api/report-task/tasks/route";
import { readStore } from "@/modules/report_task/lib/db/org-store";
import { readTasks } from "@/modules/report_task/lib/db/task-repo";
import { isOthersPersonalTask } from "@/modules/report_task/lib/personal-task";
import { REPORT_TASK_PERMS } from "@/modules/report_task/permissions";
import { useTaskReviewSettingsStore } from "@/modules/report_task/store/task-review-settings-store";
import { useProjectStore } from "@/modules/report_task/store/project-store";
import { useTaskStore } from "@/modules/report_task/store/task-store";
import type { Project, Task } from "@/modules/report_task/types";
import { loadDirectory, runInStores, saveSideEffects } from "../../_lib/stores";
import { canTick, closeState, myPartState } from "../options";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Body = { taskId?: unknown; action?: unknown; itemId?: unknown; done?: unknown };
const fail = (error: string, status: number) => NextResponse.json({ error }, { status });

/**
 * เดินงานของฉันจาก Mini App: เริ่มทำ / ติ๊กเช็คลิสต์ / ส่วนของฉันเสร็จ / ปิดงาน
 * กติกาทั้งหมดคือ action ของ task-store (หน้าเว็บใช้ตัวเดียวกัน) · บันทึกผ่าน PUT /api/report-task/tasks
 * ส่ง "สถานะที่ต้องการ" (done) ไม่ใช่สลับ — กดซ้ำไม่ย้อนของที่เพิ่งติ๊ก
 */
export async function POST(request: Request) {
  const session = await getSession();
  if (!session?.orgId) return fail("ไม่ได้เข้าสู่ระบบ", 401);
  if (!hasPermission(session, REPORT_TASK_PERMS.taskView)) return fail("บัญชีนี้ยังไม่มีสิทธิ์ดูงาน", 403);
  const body = ((await request.json().catch(() => null)) ?? {}) as Body;
  const { taskId, action, itemId } = body;
  const done = body.done !== false;
  if (typeof taskId !== "string" || !["start", "tick", "part", "done"].includes(action as string)) return fail("คำสั่งไม่ถูกต้อง", 400);

  const { orgId, userId } = session;
  try {
    const dir = await loadDirectory(session as OrgSession);
    const boss = dir.users.some((u) => u.id === userId && u.isOwner === true);
    for (let attempt = 0; attempt < 4; attempt++) {
      const [{ tasks, version }, settings, projects] = await Promise.all([
        readTasks(orgId),
        readStore<object>(orgId, "task-review-settings"),
        readStore<Project[]>(orgId, "projects"),
      ]);
      // ชุดเดียวกับที่ GET /api/report-task/tasks ส่งให้หน้าเว็บของคนนี้
      const visible = tasks.filter((t) => boss || !isOthersPersonalTask(t, userId));
      const task = visible.find((t) => t.id === taskId);
      if (!task) return fail("ไม่พบงานนี้", 404);
      if (!task.assigneeIds.includes(userId)) return fail("งานนี้ไม่ได้มอบหมายให้คุณ", 403);
      if (task.status === "done") return fail("งานนี้ปิดไปแล้ว ถ้าต้องแก้ให้เปิดหน้างานบนเว็บ", 409);

      let run: (s: ReturnType<typeof useTaskStore.getState>) => void;
      if (action === "start") {
        if (task.status !== "todo") return answer(task);
        run = (s) => s.moveTask(taskId, "in_progress");
      } else if (action === "tick") {
        const item = task.checklist.find((c) => c.id === itemId);
        if (!item) return fail("ไม่พบรายการนี้", 404);
        if (!canTick(visible, task, item, userId)) return fail("รายการนี้คุณติ๊กไม่ได้", 403);
        if (item.done === done) return answer(task);
        run = (s) => s.toggleChecklistItem(taskId, item.id);
      } else if (action === "part") {
        const mine = myPartState(task, userId);
        if (mine === null) return fail("งานนี้ปิดส่วนของคุณด้วยการติ๊กเช็คลิสต์", 422);
        if (mine === done) return answer(task);
        run = (s) => s.toggleAssigneeChecklist(taskId, userId);
      } else {
        const close = closeState(task);
        if (!close) return fail("งานกลุ่มจะปิดเองเมื่อทุกส่วนครบ", 422);
        if (!close.ok) return fail(close.reason, 422);
        run = (s) => s.moveTask(taskId, "done");
      }

      const out = runInStores(
        dir,
        userId,
        [
          [useTaskStore, { tasks: visible, reopenRequest: null }],
          [useTaskReviewSettingsStore, { settings: { ...useTaskReviewSettingsStore.getState().settings, ...settings.data } }],
          // ชื่อโปรเจกต์ในข้อความแจ้งเตือนมาจากชุดนี้
          [useProjectStore, { projects: projects.data ?? [] }],
        ],
        () => {
          run(useTaskStore.getState());
          return useTaskStore.getState().tasks;
        },
      );
      // action ของ store ปฏิเสธเงียบได้ — ไม่เปลี่ยนตามที่กดต้องไม่ตอบว่าสำเร็จ
      const after = out.result.find((t) => t.id === taskId);
      const applied =
        !!after &&
        (action === "start"
          ? after.status === "in_progress"
          : action === "tick"
            ? after.checklist.find((c) => c.id === itemId)?.done === done
            : action === "part"
              ? !!after.completedAssigneeIds?.includes(userId) === done
              : after.status === "done");
      if (!applied) return fail("ทำรายการนี้จากที่นี่ไม่ได้ เปิดหน้างานบนเว็บ", 422);
      const saved = await putTasks(
        new Request("http://mini.local/api/report-task/tasks", {
          method: "PUT",
          body: JSON.stringify({ tasks: out.result, expectedVersion: version }),
        }) as NextRequest,
      );
      if (saved.status === 409) continue; // มีคนบันทึกแทรก — อ่านใหม่แล้วทำใหม่
      if (!saved.ok) return fail("บันทึกไม่สำเร็จ ลองใหม่อีกครั้ง", saved.status);
      await saveSideEffects(orgId, out.notifications, out.activity);
      return answer(after);
    }
    return fail("มีคนแก้งานพร้อมกัน ลองกดอีกครั้ง", 409);
  } catch (error) {
    return fail(`บันทึกไม่สำเร็จ (รหัส ${logErrorRef("m/tasks/act", error)})`, 500);
  }
}

const answer = (task: Task) => NextResponse.json({ ok: true, status: task.status });
