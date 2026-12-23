import { afterEach, describe, expect, it, vi } from "vitest";

import { computeReminders } from "@/modules/report_task/lib/reminder-sweep";
import { nextReminderAt } from "@/modules/report_task/lib/reminder-next";
import { withDirectory } from "@/modules/report_task/lib/directory";
import { defaultReminderSettings } from "@/modules/report_task/store/reminder-settings-store";

/** เดินเวลาทีละนาที 6 วัน: ตรวจทุกนาที ต้องส่งเหมือนกับตรวจเฉพาะตอนถึง nextAt ทุกข้อความและนาทีเดียวกัน */
const start = new Date("2026-12-01T06:00:00").getTime();
const day = (n: number) => `2026-12-0${n}`;

const task = (id: string, due: number, extra: Record<string, unknown> = {}) =>
  ({
    id, title: id, status: "todo", dueDate: day(due), createdAt: "2026-11-01T00:00:00", assigneeIds: ["u1"], assignedById: "u2",
    taskMode: "single", ...extra,
  }) as never;

const input = {
  tasks: [task("plain", 5), task("timed", 3, { dueTime: "14:20" }), task("group", 2, { taskMode: "group", assigneeIds: ["u1", "u3"], assigneeDueDates: { u3: day(6) }, dueTime: "09:05" })],
  meetings: [
    { id: "m5", title: "m5", start: `${day(2)}T10:07:00`, attendeeIds: ["u1"], createdById: "u2", reminderMinutes: 5, remindDayBefore: true },
    { id: "old", title: "old", start: `${day(3)}T16:00:00`, attendeeIds: ["u1"] },
  ] as never[],
  todos: [{ id: "td", title: "td", userId: "u1", date: day(4), time: "11:11", reminderMinutes: 7, done: false }] as never[],
  topics: [
    { id: "r", name: "r", createdAt: "2026-11-01T00:00:00", visibility: { departmentIds: [] }, submissionRounds: [
      { id: "am", label: "am", time: "09:30", submitters: { mode: "everyone", removeUserIds: [] } },
    ] },
  ] as never[],
  settings: { ...defaultReminderSettings, meeting: { ...defaultReminderSettings.meeting, enabled: true, notifyAttendees: true } },
};

const directory = {
  users: [{ id: "u1", name: "u1", role: "r", departmentId: "d" }, { id: "u3", name: "u3", role: "r", departmentId: "d" }] as never[],
  departments: [],
  sessionOwnerId: null,
};
const simulate = (onlyWhenDue: boolean, data = input) => withDirectory(directory, () => walk(onlyWhenDue, data));

function walk(onlyWhenDue: boolean, data: typeof input) {
  const sent = new Set<string>();
  const log: string[] = [];
  let nextAt = 0;
  let runs = 0;
  for (let ms = start; ms < start + 6 * 86_400_000; ms += 60_000) {
    if (onlyWhenDue && ms < nextAt) continue;
    vi.setSystemTime(ms);
    runs++;
    const result = computeReminders({ ...data, posts: [], alreadySent: sent });
    for (const key of result.newSentKeys) sent.add(key);
    for (const n of result.notifications) log.push(`${new Date(ms).toISOString()} ${n.recipients.join(",")} ${n.message}`);
    nextAt = nextReminderAt({ ...data, nowMs: ms });
  }
  return { log, runs };
}

afterEach(() => vi.useRealTimers());

describe("nextReminderAt", () => {
  it("ตรวจเฉพาะตอนถึงเวลา ส่งเหมือนตรวจทุกนาที", () => {
    vi.useFakeTimers();
    const every = simulate(false);
    const planned = simulate(true);
    expect(every.log.length).toBeGreaterThan(8);
    expect(every.log.some((line) => line.includes("รีพอต"))).toBe(true);
    expect(planned.log).toEqual(every.log);
    expect(planned.runs).toBeLessThan(every.runs / 20);
  });

  it("รีพอตรายสัปดาห์ที่ส่งล่วงหน้าได้ เตือนตรงเวลาเช้าที่ตั้งไว้", () => {
    vi.useFakeTimers();
    const weekly = {
      ...input,
      tasks: [],
      meetings: [] as never[],
      todos: [] as never[],
      topics: [
        { id: "w", name: "w", createdAt: "2026-11-01T00:00:00", visibility: { departmentIds: [] }, submissionRounds: [
          { id: "wk", label: "wk", time: "17:00", weekdays: [new Date(`${day(4)}T00:00:00`).getDay()], submitters: { mode: "everyone", removeUserIds: [] } },
        ] },
      ] as never[],
      settings: { ...input.settings, task: { ...input.settings.task, morningTime: "08:37" } },
    };
    const every = simulate(false, weekly);
    expect(every.log.some((line) => line.includes("รีพอต"))).toBe(true);
    expect(simulate(true, weekly).log).toEqual(every.log);
  });
});
