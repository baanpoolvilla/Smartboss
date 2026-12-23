/**
 * คิดแจ้งเตือนฝั่งเซิร์ฟเวอร์ (cron + route reminders/sweep)
 *
 * เซิร์ฟเวอร์ไม่มีรายชื่อพนักงานใน store (เป็นของฝั่งจอ) ⇒ เดิม "ยังไม่ได้ส่งรีพอต" ของรอบแบบทุกคน/แผนก/กลุ่ม
 * ไม่เคยถูกส่งเลย — ส่วนรีพอตจึงคิดแยก โดยป้อนรายชื่อจริง + วันลา/วันหยุด (คนที่ได้หยุดไม่ถูกเตือน)
 *
 * ส่วนงาน/ประชุม/สิ่งที่ต้องทำ คิดแบบเดิมทุกอย่าง (ไม่ป้อนรายชื่อ — ไม่งั้นหัวหน้าจะเริ่มได้เตือนงานของลูกน้อง)
 * ไม่ส่งสรุปให้หัวหน้า/เจ้าของ (ผู้ใช้ 29/10/2569: CEO และหัวหน้าได้แจ้งเตือนเฉพาะเรื่องของตัวเอง)
 */
import { withDirectory } from "@/modules/report_task/lib/directory";
import { computeReminders, type ReminderSweepResult } from "@/modules/report_task/lib/reminder-sweep";
import type { Department, User } from "@/modules/report_task/types";

type Input = Parameters<typeof computeReminders>[0];

export function computeServerReminders(
  input: Input,
  directory: { users: User[]; departments: Department[] } | null
): ReminderSweepResult {
  if (!directory) return computeReminders(input);
  const rest = computeReminders({ ...input, settings: { ...input.settings, report: { ...input.settings.report, enabled: false } } });
  const report = withDirectory({ ...directory, sessionOwnerId: null }, () =>
    computeReminders({
      ...input,
      tasks: [],
      meetings: [],
      todos: [],
      settings: { ...input.settings, report: { ...input.settings.report, notifyManagerSummary: false } },
    })
  );
  return {
    notifications: [...rest.notifications, ...report.notifications],
    newSentKeys: [...rest.newSentKeys, ...report.newSentKeys],
  };
}
