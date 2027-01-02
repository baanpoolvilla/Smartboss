import { errorCause } from "@/lib/error-scrub";
import { beforeEach, describe, expect, it, vi } from "vitest";

// report_task.stores จำลองในหน่วยความจำ — เทียบ version เหมือนของจริง
const rows = new Map<string, { data: unknown; version: number }>();
const tick = () => new Promise((r) => setTimeout(r, 0));
vi.mock("server-only", () => ({}));
const ai = vi.hoisted(() => ({ reply: {} as unknown, sent: [] as string[] }));
vi.mock("@/modules/report_task/lib/boss-brief/ai-billing", () => ({
  aiClientFor: async () => ({ chat: { completions: { create: async (req: { messages: { content: string }[] }) => (ai.sent.push(req.messages[1]!.content), { choices: [{ message: { content: JSON.stringify(ai.reply) } }] }) } } }),
}));
vi.mock("@/modules/report_task/lib/plan", () => ({ getOrgPlan: async () => "PRO", planAtLeast: () => true }));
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
import { askAi } from "./data/ai";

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

describe("สาเหตุ: ไฟล์ใหญ่เกิน", () => {
  it("เป็นเรื่องไฟล์ (ผู้ใช้แก้เองได้) ไม่ใช่ยังบอกไม่ได้", () => {
    expect(errorCause("Error", "Request Entity Too Large (413) while uploading attachment")).toBe("file");
    expect(errorCause("Error", "Body exceeded 1 MB limit")).toBe("file");
    expect(errorCause("WorkforceUnavailableError", "Payload Too Large")).toBe("hr");
    expect(errorCause("Error", "ใบงานเลขที่ 413 บันทึกไม่ได้")).toBe("other");
  });
});

describe("AI ถามกลับก่อนส่งเรื่อง", () => {
  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_SELF_HELP", "1");
    vi.stubEnv("SELF_HELP_AI", "1");
    ai.sent.length = 0;
    ai.reply = { fixable: "ask", cause: "x", questions: ["หน้าไหน", "ขึ้นว่าอะไร", "", "ข้อสี่", "ข้อห้า"] };
  });
  it("รอบแรกถามกลับได้ไม่เกิน 3 ข้อ", async () => {
    const r = await askAi("o", "u", { question: "ใช้ไม่ได้" });
    expect(r).toMatchObject({ ok: true, fixable: "ask", questions: ["หน้าไหน", "ขึ้นว่าอะไร", "ข้อสี่"] });
  });
  it("ตอบกลับไปแล้ว AI จะถามซ้ำอีกไม่ได้ และคำตอบถูกตัดข้อมูลก่อนส่ง", async () => {
    const r = await askAi("o", "u", { question: "ใช้ไม่ได้", followUp: [{ q: "หน้าไหน", a: "หน้าใบลา อีเมล a@b.com" }] });
    expect(r).toMatchObject({ ok: true, fixable: "unsure" });
    expect(ai.sent[0]).toContain("หน้าใบลา");
    expect(ai.sent[0]).not.toContain("a@b.com");
  });
});
