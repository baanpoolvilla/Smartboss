import { beforeEach, describe, expect, it, vi } from "vitest";

// report_task.stores จำลองในหน่วยความจำ — เทียบ version เหมือนของจริง
const rows = new Map<string, { data: unknown; version: number }>();
const tick = () => new Promise((r) => setTimeout(r, 0));
vi.mock("server-only", () => ({}));
vi.mock("@smartboss/database", () => ({
  prisma: {
    reportTaskStore: {
      findUnique: async ({ where: { orgId_key: k } }: { where: { orgId_key: { orgId: string; key: string } } }) => {
        const row = rows.get(`${k.orgId}:${k.key}`);
        await tick();
        return row ? structuredClone(row) : null;
      },
      updateMany: async ({ where, data }: { where: { orgId: string; key: string; version: number }; data: { data: unknown; version: number } }) => {
        const id = `${where.orgId}:${where.key}`;
        if (rows.get(id)?.version !== where.version) return { count: 0 };
        rows.set(id, data);
        return { count: 1 };
      },
      createMany: async ({ data: [d] }: { data: [{ orgId: string; key: string; data: unknown }] }) => {
        const id = `${d.orgId}:${d.key}`;
        if (rows.has(id)) return { count: 0 };
        rows.set(id, { data: d.data, version: 1 });
        return { count: 1 };
      },
    },
  },
}));

import { AI_ORG_MONTHLY, AI_USER_DAILY } from "./config";
import { reserveAsk } from "./data/usage";
import { reachedStep } from "./status-strip";

beforeEach(() => rows.clear());

describe("เพดานถาม AI", () => {
  it("ถามพร้อมกันหลายคำขอ ได้ไม่เกินเพดานต่อคน", async () => {
    const got = await Promise.all(Array.from({ length: AI_USER_DAILY + 3 }, () => reserveAsk("o", "u")));
    expect(got.filter((g) => g === "ok")).toHaveLength(AI_USER_DAILY);
  });
  it("เพดานบริษัทต่อเดือน และขึ้นเดือนใหม่นับใหม่", async () => {
    const now = new Date("2026-12-15T03:00:00Z");
    for (let i = 0; i < AI_ORG_MONTHLY; i++) expect(await reserveAsk("o", `u${i}`, now)).toBe("ok");
    expect(await reserveAsk("o", "x", now)).toBe("org");
    expect(await reserveAsk("other", "x", now)).toBe("ok");
    expect(await reserveAsk("o", "x", new Date("2027-01-01T03:00:00Z"))).toBe("ok");
  });
});

it("แถบสถานะของผู้แจ้ง", () => {
  expect(["new", "triaged", "in_progress", "pending_verify", "rejected"].map((s) => reachedStep(s as never))).toEqual([0, 1, 2, 3, null]);
});
