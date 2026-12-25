import type { Task } from "@/modules/report_task/types";

/**
 * รอจนเซิร์ฟเวอร์เก็บการส่งงานของคนนี้แล้วจริง ๆ (ตัวบันทึกงานส่งเองหลังกด) — ได้ true แล้วค่อยบอก "ส่งงานแล้ว"
 * ถามแค่เลขรุ่น (ไม่กี่สิบไบต์) จนกว่าจะขยับ แล้วจึงอ่านงานมาตรวจ
 */
export async function submittedOnServer(taskId: string, userId: string, attempts = 30, waitMs = 700): Promise<boolean> {
  let seen: string | null = null;
  for (let i = 0; i < attempts; i++) {
    await new Promise((resolve) => setTimeout(resolve, waitMs));
    try {
      const version = (await fetch("/api/report-task/tasks/version", { cache: "no-store" })).headers.get("X-Data-Version");
      if (version !== null && version === seen) continue;
      const res = await fetch("/api/report-task/tasks", { cache: "no-store" });
      if (!res.ok) continue;
      seen = version;
      const task = ((await res.json()) as Task[]).find((t) => t.id === taskId);
      if (task && (task.status === "done" || (task.completedAssigneeIds ?? []).includes(userId))) return true;
    } catch {
      // เน็ตสะดุด — ตัวบันทึกงานเตือนและลองใหม่เอง
    }
  }
  return false;
}
