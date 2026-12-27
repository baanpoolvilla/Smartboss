import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ store: {} as Record<string, unknown>, writes: 0 }));

vi.mock("server-only", () => ({}));
vi.mock("@smartboss/database", () => ({ prisma: { performanceEvent: { findMany: async () => [] } } }));
vi.mock("@/modules/report_task/lib/db/org-store", () => ({
  readStore: async (_o: string, key: string) => ({ data: h.store[key] ?? null, version: 1 }),
  writeStore: async (_o: string, key: string, data: unknown) => {
    h.store[key] = data;
    h.writes += 1;
    return { ok: true };
  },
}));
vi.mock("./employee-directory", () => ({ listDirectory: async () => [] }));
vi.mock("@/lib/score-period-config", () => ({ loadScorePeriodConfig: async () => (await import("@/lib/score-period")).DEFAULT_SCORE_PERIOD }));

const { closeExpiredPenaltyRequests } = await import("./report-penalty-requests");

const req = (id: string, day: string, status = "pending") => ({ id, day, status, category: "report_missed", refId: `${day}:t:r:u`, points: -2 });
const list = () => h.store["report-penalty-requests"] as { id: string; status: string; closedReason?: string; decidedBy?: string }[];
const th = (iso: string) => new Date(`${iso}+07:00`);

beforeEach(() => {
  h.writes = 0;
  h.store = { "report-penalty-requests": [req("old", "2026-12-18"), req("new", "2026-12-26"), req("done", "2026-12-18", "approved"), req("no", "2026-12-18", "rejected")] };
});

describe("closeExpiredPenaltyRequests", () => {
  it("ยังไม่ถึง 00:00 หลังวันตัดรอบ ไม่ปิดอะไร", async () => {
    expect(await closeExpiredPenaltyRequests("org", th("2026-12-25T23:58:00"))).toBe(0);
    expect(h.writes).toBe(0);
  });

  it("เลยวันตัดรอบ ปิดเฉพาะใบที่ค้างของรอบนั้น และไม่ปิดซ้ำ", async () => {
    expect(await closeExpiredPenaltyRequests("org", th("2026-12-27T09:00:00"))).toBe(1);
    expect(list().map((r) => r.status)).toEqual(["closed", "pending", "approved", "rejected"]);
    expect(list()[0]!.closedReason).toContain("เลยวันตัดรอบ");
    expect(list()[0]!.decidedBy).toBeUndefined();
    expect(await closeExpiredPenaltyRequests("org", th("2026-12-27T10:00:00"))).toBe(0);
    expect(h.writes).toBe(1);
  });
});
