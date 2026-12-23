import { afterEach, describe, expect, it, vi } from "vitest";

import { computeServerReminders } from "@/modules/report_task/lib/reminder-server";
import { computeReminders } from "@/modules/report_task/lib/reminder-sweep";
import { buildDateExemptions } from "@/modules/report_task/lib/report-feed-exemptions";
import { defaultReminderSettings } from "@/modules/report_task/store/reminder-settings-store";

const now = new Date("2026-12-23T09:15:00"); // 15 นาทีก่อนปิดรอบ
const person = (id: string, extra: Record<string, unknown> = {}) => ({ id, name: id, role: "r", departmentId: "d", ...extra });
const directory = {
  users: [person("u1"), person("u2"), person("off"), person("boss", { isOwner: true })] as never[],
  departments: [{ id: "d", name: "d", color: "", headId: "u2" }],
};
const room = (submitters: unknown) =>
  [{ id: "r", name: "ห้อง", createdAt: "2026-11-01T00:00:00", visibility: { departmentIds: ["d"] }, submissionRounds: [{ id: "am", label: "am", time: "09:30", submitters }] }] as never[];
const task = { id: "t", title: "งาน", status: "todo", dueDate: "2026-12-23", createdAt: "2026-11-01T00:00:00", assigneeIds: ["u1"], assignedById: "boss", taskMode: "single" } as never;

const input = (topics: never[], extra: Record<string, unknown> = {}) => ({
  tasks: [task],
  meetings: [],
  todos: [],
  topics,
  posts: [],
  settings: defaultReminderSettings,
  alreadySent: new Set<string>(),
  ...extra,
});
const reportTo = (r: { notifications: { message: string; recipients: string[] }[] }) =>
  r.notifications.filter((n) => n.message.includes("รีพอต")).flatMap((n) => n.recipients).sort();

afterEach(() => vi.useRealTimers());

describe("computeServerReminders", () => {
  it("เตือนคนที่ยังไม่ส่ง เว้นคนหยุดและเจ้าของ ไม่ส่งสรุปให้หัวหน้า", () => {
    vi.useFakeTimers();
    vi.setSystemTime(now);
    const outing = [{ id: "o", title: "o", start: "2026-12-23", end: "2026-12-24", allDay: true, attendeeIds: ["off"] }] as never[];
    const exemptions = buildDateExemptions([], [], { pickedDates: {}, rules: [], ruleExceptions: {} }, 0, false, [], outing);
    const data = input(room({ mode: "everyone" }), { exemptions });
    expect(reportTo(computeReminders(data))).toEqual([]); // ของเดิม: ไม่มีรายชื่อ ไม่มีใครถูกเตือน
    expect(reportTo(computeServerReminders(data, directory))).toEqual(["u1", "u2"]);
  });

  it("รอบแบบกลุ่มใช้กลุ่มที่ส่งเข้ามา", () => {
    vi.useFakeTimers();
    vi.setSystemTime(now);
    const data = input(room({ mode: "groups", groupIds: ["g"] }), { groups: [{ id: "g", name: "g", userIds: ["u2"] }] });
    expect(reportTo(computeServerReminders(data, directory))).toEqual(["u2"]);
  });

  it("แจ้งเตือนงานเหมือนเดิมทุกข้อความและผู้รับ", () => {
    vi.useFakeTimers();
    vi.setSystemTime(now);
    const data = input(room({ mode: "everyone" }));
    const tasksOnly = (r: ReturnType<typeof computeReminders>) => r.notifications.filter((n) => n.message.startsWith("งาน "));
    expect(tasksOnly(computeReminders(data)).length).toBeGreaterThan(0);
    expect(tasksOnly(computeServerReminders(data, directory))).toEqual(tasksOnly(computeReminders(data)));
  });
});
