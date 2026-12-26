/** route รอบตรวจตอบก่อนแล้วค่อยตรวจ — การจองต้องถูกปล่อยเสมอ (แม้พัง) และห้ามรันซ้อน */
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ tasks: [] as (() => Promise<void>)[], run: vi.fn(), org: "o" }));

vi.mock("server-only", () => ({}));
vi.mock("next/server", () => ({ after: (task: () => Promise<void>) => void h.tasks.push(task) }));
vi.mock("@smartboss/auth", () => ({ requireOrg: async () => ({ orgId: h.org, userId: "u" }) }));
vi.mock("@/modules/report_task/lib/server/reminder-sweep-run", () => ({ runReminderSweep: h.run }));
vi.mock("@/modules/hr/lib/hr-notify", () => ({ maybeNotifyPendingOvertime: vi.fn() }));

const { POST } = await import("@/app/api/report-task/reminders/sweep/route");
const { claimSweep } = await import("./sweep-throttle");

beforeEach(() => {
  h.tasks.length = 0;
  h.run.mockReset();
  vi.useFakeTimers();
});

describe("การจองข้ามชุดโค้ดของเส้นทาง (แท็บ กับ cron)", () => {
  it("เตือน: จองร่วมกัน · หักคะแนน: แท็บจองแล้วไม่บล็อก cron", async () => {
    vi.resetModules();
    const tab = await import("./sweep-throttle");
    vi.resetModules();
    const cron = await import("./sweep-throttle");
    expect(tab.claimSweep("reminders", "o-x")).toBe(true);
    expect(cron.claimSweep("reminders", "o-x")).toBe(false);
    for (const name of ["tasks", "reports"]) {
      expect(tab.claimSweep(name, "o-x")).toBe(true);
      expect(cron.claimSweep(name, "o-x")).toBe(true);
    }
  });
});

describe("POST reminders/sweep", () => {
  it("ตอบก่อนตรวจ · ระหว่างตรวจคนอื่น (cron) จองไม่ได้ · พังแล้วก็ปล่อยการจอง", async () => {
    h.org = "o-throw";
    h.run.mockRejectedValue(new Error("db"));
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await (await POST()).json()).toEqual({ ok: true, queued: true });
    expect(h.run).not.toHaveBeenCalled();
    vi.advanceTimersByTime(31_000);
    expect(claimSweep("reminders", h.org)).toBe(false); // ยังรันไม่จบ
    await h.tasks[0]!();
    expect(h.run).toHaveBeenCalledWith(h.org, "u");
    expect(log).toHaveBeenCalled();
    expect(claimSweep("reminders", h.org)).toBe(true);
  });
  it("เพิ่งรันไป = ข้าม ไม่ตั้งงานเพิ่ม", async () => {
    h.org = "o-twice";
    h.run.mockResolvedValue({ ok: true, sent: 0 });
    await POST();
    await h.tasks[0]!();
    expect(await (await POST()).json()).toMatchObject({ throttled: true });
    expect(h.tasks).toHaveLength(1);
  });
});
