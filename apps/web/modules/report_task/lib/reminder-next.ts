/**
 * "อีกเมื่อไหร่บริษัทนี้ถึงจะมีอะไรให้เตือนใหม่" — ให้ cron ข้ามบริษัทที่ยังไม่ถึงเวลาได้ (TOR รองรับ 10,000 บริษัท)
 * กติกาการเตือนยังอยู่ที่ reminder-sweep.ts ที่เดียว ไฟล์นี้แค่รวม "จุดเวลา" ที่ผลของมันอาจเปลี่ยน
 * เผื่อเกินได้ (ตื่นมาแล้วไม่มีอะไรส่ง) แต่ห้ามขาด — เพิ่มจุดเตือนแบบใหม่ใน reminder-sweep.ts ต้องเพิ่มที่นี่ด้วย
 * (reminder-next.test.ts เทียบกับการตรวจทุกนาที)
 */
import { dueSlicesOf, taskDueRounds } from "@/modules/report_task/lib/reminder-sweep";
import { effectiveRoundsOf, roundFrequencyOf } from "@/modules/report_task/lib/submission-rounds";
import { DEFAULT_TASK_MORNING_TIME, type ReminderSettings } from "@/modules/report_task/store/reminder-settings-store";
import type { ReportTopic } from "@/modules/report_task/store/report-feed-store";
import type { CalendarEvent, Task, TodoItem } from "@/modules/report_task/types";

/** ตื่นอย่างช้าที่สุดทุกเท่านี้ แม้ไม่มีจุดเวลาและข้อมูลไม่เปลี่ยน (เก็บตกงานรอตรวจครบ 2 เดือน, วันหยุดพิเศษ) */
export const REMINDER_MAX_SLEEP_MS = 60 * 60_000;

export function nextReminderAt(input: {
  nowMs: number;
  tasks: Task[];
  meetings: CalendarEvent[];
  todos: TodoItem[];
  topics: ReportTopic[];
  settings: ReminderSettings;
}): number {
  const { nowMs, settings } = input;
  const midnight = new Date(nowMs);
  midnight.setHours(24, 0, 0, 0); // ขึ้นวันใหม่ = รีพอต "อีก N วัน" และรอบของวันใหม่
  let next = Math.min(nowMs + REMINDER_MAX_SLEEP_MS, midnight.getTime());
  const at = (ms: number) => {
    if (ms > nowMs && ms < next) next = ms; // NaN เทียบไม่ผ่านอยู่แล้ว
  };

  for (const whole of input.tasks) {
    if (whole.status === "done") continue;
    for (const { task } of dueSlicesOf(whole)) for (const r of taskDueRounds(task, settings.task)) at(r.fireAt);
  }
  for (const m of input.meetings) {
    const start = new Date(m.start).getTime();
    at(start);
    const leads = [...(settings.meeting.leadMinutes ?? []), 1440, ...(m.reminderMinutes != null ? [m.reminderMinutes] : [])];
    for (const lead of leads) at(start - lead * 60_000);
  }
  for (const td of input.todos) {
    if (td.done || td.reminderMinutes == null) continue;
    at(new Date(`${td.date}T${td.time || "00:00"}:00`).getTime() - td.reminderMinutes * 60_000);
  }
  const r = settings.report;
  for (const topic of input.topics) {
    const leads = [
      ...(r.leadMinutes ?? []),
      ...(r.weeklyLeadMinutes ?? []),
      ...(r.monthlyLeadMinutes ?? []),
      ...(topic.remindBeforeCutoffMinutes != null ? [topic.remindBeforeCutoffMinutes] : []),
    ];
    // รีพอตรายสัปดาห์/รายเดือนที่ส่งล่วงหน้าได้ เตือนตอนเช้าเวลาเดียวกับงาน
    if (r.notifyPending && effectiveRoundsOf(topic).some((round) => roundFrequencyOf(round) !== "daily")) {
      const morning = /^\d{2}:\d{2}$/.test(settings.task.morningTime ?? "") ? settings.task.morningTime! : DEFAULT_TASK_MORNING_TIME;
      const [mh, mm] = morning.split(":").map(Number) as [number, number];
      at(new Date(nowMs).setHours(mh, mm, 0, 0));
    }
    for (const round of effectiveRoundsOf(topic)) {
      const [h, m] = round.time.split(":").map(Number) as [number, number];
      const cutoff = new Date(nowMs);
      cutoff.setHours(h, m, 0, 0);
      for (const lead of leads) if (lead > 0 && lead < 1440) at(cutoff.getTime() - lead * 60_000);
    }
  }
  return next;
}
