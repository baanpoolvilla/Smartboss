import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ jobs: [] as Promise<unknown>[], sent: [] as { from: string; to: string; employment_id: string }[] }));
vi.mock("server-only", () => ({}));
vi.mock("next/server", () => ({ after: (fn: () => Promise<unknown>) => void h.jobs.push(fn()) }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => ({ value: "t" }) }) }));
vi.mock("@smartboss/auth", () => ({ getSession: async () => ({ orgId: "org1" }) }));
vi.mock("./api", () => ({
  wfTry: async () => ({ items: [{ id: "a", terminated_on: null }, { id: "b", terminated_on: null }, { id: "gone", terminated_on: "2026-01-01" }] }),
  wfFetch: async (_path: string, o: { body: (typeof h.sent)[number] }) => void h.sent.push(o.body),
}));

import { autoRecalculateAttendance, invalidateAttendanceThrottle } from "./auto-recalculate";

/** เปิดหน้า 1 ครั้ง แล้วคืนคำสั่งคำนวณที่ถูกส่งออกไป */
async function open(minutesLater: number) {
  vi.setSystemTime(new Date("2026-12-27T01:00:00Z").getTime() + minutesLater * 60_000);
  h.sent.length = 0;
  h.jobs.length = 0;
  await autoRecalculateAttendance("2026-11-27", "2026-12-27");
  await Promise.all(h.jobs);
  return h.sent.map((s) => `${s.employment_id} ${s.from}..${s.to}`);
}

describe("autoRecalculateAttendance", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    invalidateAttendanceThrottle("org1");
  });
  it("เต็มช่วง → ข้าม → 2 วัน → ครบชั่วโมงเต็มช่วง · คนพ้นสภาพไม่ถูกคำนวณ", async () => {
    expect(await open(0)).toEqual(["a 2026-11-27..2026-12-27", "b 2026-11-27..2026-12-27"]);
    expect(await open(3)).toEqual([]);
    expect(await open(6)).toEqual(["a 2026-12-26..2026-12-27", "b 2026-12-26..2026-12-27"]);
    expect(await open(61)).toEqual(["a 2026-11-27..2026-12-27", "b 2026-11-27..2026-12-27"]);
  });
  it("แก้ข้อมูลแล้วล้างคิว = รอบถัดไปเต็มช่วงทันที", async () => {
    await open(0);
    invalidateAttendanceThrottle("org1");
    expect((await open(1))[0]).toBe("a 2026-11-27..2026-12-27");
  });
});
