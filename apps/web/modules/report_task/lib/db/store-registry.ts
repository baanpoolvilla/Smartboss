/**
 * Whitelist ของคีย์ที่เก็บฝั่งเซิร์ฟเวอร์ได้ — route `/api/report-task/store/[key]`
 * แตะเฉพาะคีย์ที่อยู่ในรายการนี้ กันไม่ให้ client ยิงคีย์มั่วเข้ามา
 *
 * ⚠ ค่าทางขวาเป็นชื่อไฟล์ของต้นทาง (เก็บเป็นไฟล์ JSON) ที่นี่ **ไม่ได้ใช้**
 * เพราะเก็บลง Postgres `report_task.stores` แยกตามบริษัทแทน — เก็บไว้ให้
 * ไฟล์ต่างจากต้นทางน้อยที่สุด เวลาดึงเวอร์ชันใหม่มาทับจะได้เทียบง่าย
 * (ดู docs/report_task_port.md)
 */
export const STORE_KEYS = {
  notifications: "stores/notifications.json",
  "activity-log": "stores/activity-log.json",
  departments: "stores/departments.json",
  employees: "stores/employees.json",
  // ── ของ Smartboss เพิ่มเอง ──
  // ข้อมูลเฉพาะโมดูลที่ผูกกับ core.users.id (แผนก/ตำแหน่ง/ตัวย่อ)
  // ตัวรายชื่อคนมาจาก core.users ไม่ได้เก็บที่นี่ — ดู lib/db/employee-directory.ts
  "employee-profiles": "stores/employee-profiles.json",
  holidays: "stores/holidays.json",
  leaves: "stores/leaves.json",
  // ไม่มีไฟล์ต้นทางคู่กัน (ของ Smartboss เพิ่มเอง) — OT ที่อนุมัติแล้วจาก
  // workforce ดู workforce-calendar.ts:listOvertimeEvents
  overtime: "stores/overtime.json",
  // ไม่มีไฟล์ต้นทางคู่กัน (ของ Smartboss เพิ่มเอง) — รายชื่อประเภทลาทั้งหมด
  // จาก workforce แม้ประเภทนั้นจะยังไม่มีใครลาในช่วงที่ปฏิทินกำลังโหลดอยู่เลย
  // ดู workforce-calendar.ts:listLeaveTypeCatalog
  "leave-type-catalog": "stores/leave-type-catalog.json",
  todos: "stores/todos.json",
  "leave-types": "stores/leave-types.json",
  "issue-reports": "stores/issue-reports.json",
  "issue-desk-config": "stores/issue-desk-config.json",
  meetings: "stores/meetings.json",
  "penalty-settings": "stores/penalty-settings.json",
  "report-penalty-settings": "stores/report-penalty-settings.json",
  "report-penalty-enabled-since": "stores/report-penalty-enabled-since.json",
  "report-penalty-grace-days": "stores/report-penalty-grace-days.json",
  // ของ Smartboss เพิ่มเอง — รอบรายสัปดาห์/รายเดือนส่งล่วงหน้าได้กี่วัน ({ weekly, monthly })
  "report-early-submit-days": "stores/report-early-submit-days.json",
  // "report-penalty-requests" ไม่อยู่ใน whitelist นี้โดยตั้งใจ — เก็บคำร้อง
  // ขอแก้ไขคะแนน (สถานะ pending/approved/rejected) ต้องเขียนผ่านโค้ดที่ตรวจ
  // สิทธิ์เองเท่านั้น (ดู lib/db/report-penalty-requests.ts) ถ้าอยู่ใน
  // whitelist นี้ พนักงานคนไหนก็ PUT ทับก้อนข้อมูลนี้ตรง ๆ ผ่าน
  // /api/report-task/store/report-penalty-requests ได้เลย (bypass การตรวจ
  // ทั้งหมด รวมถึงปลอมสถานะ "approved" เองได้) — readStore/writeStore ยังใช้
  // คีย์นี้ได้ปกติจากโค้ดฝั่งเซิร์ฟเวอร์ของเราเอง ไม่ต้องอยู่ในลิสต์นี้
  "people-groups": "stores/people-groups.json",
  "report-feed": "stores/report-feed.json",
  "routine-dayoff": "stores/routine-dayoff.json",
  "settings-access": "stores/settings-access.json",
  stickers: "stores/stickers.json",
  "project-topics": "stores/project-topics.json",
  // โปรเจกต์ + Timeline (ของ Smartboss เพิ่มเอง) — ตัวงานอยู่ในตาราง tasks (task.project) ที่นี่เก็บแค่ตัวโปรเจกต์/แม่แบบ
  projects: "stores/projects.json",
  // หัวข้อที่รวมโปรเจกต์ (ProjectGroup — ผู้ใช้ 30/11/2569) · โปรเจกต์ชี้มาด้วย project.groupId
  "project-groups": "stores/project-groups.json",
  "project-templates": "stores/project-templates.json",
  "report-tags": "stores/report-tags.json",
  "attachment-settings": "stores/attachment-settings.json",
  "reminder-settings": "stores/reminder-settings.json",
  "task-review-settings": "stores/task-review-settings.json",
  // Only the on/off switch lives here — the AI's own output ("ai-insight-
  // result"), history ("ai-insight-history"), and recommendation ledger
  // ("ai-insight-ledger") are all server-only and deliberately NOT in this
  // whitelist, so a client PUT here can never forge a result, fake a trend,
  // fake an "improved"/"resolved" outcome, or reset the usage counter.
  "ai-insight-settings": "stores/ai-insight-settings.json",
  // Plain string[] of dedup keys already fired (see lib/reminder-sweep.ts) —
  // server-only, no client store reads this directly.
  "reminder-sent-log": "stores/reminder-sent-log.json",
} as const;

export type StoreKey = keyof typeof STORE_KEYS;

export function fileForStoreKey(key: string): string | null {
  return Object.prototype.hasOwnProperty.call(STORE_KEYS, key)
    ? STORE_KEYS[key as StoreKey]
    : null;
}
