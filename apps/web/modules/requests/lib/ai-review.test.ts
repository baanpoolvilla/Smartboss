// TOR แถว 57: คำขอเงิน/OT ใหม่ผ่าน AI ตรวจทันที — ใช้ askInstant/instantOn ตัวจริง ฐานข้อมูล/OpenAI เป็นของปลอม
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ settings: {} as any, usedThb: 0, reply: "", asked: [] as string[], usage: [] as string[], status: "pending", notified: [] as any[], excluded: [] as string[], fail: false }));

vi.mock("@smartboss/database", () => ({ prisma: {} }));
vi.mock("@/modules/maintenance/data/notify", () => ({ notifyUsers: async (orgId: string, ids: string[], n: any) => void h.notified.push({ orgId, ids, ...n }) }));
vi.mock("./notify", () => ({ approverRecipients: async (_o: string, _l: string, ex: string[]) => ((h.excluded = ex), ["hr1"]) }));
vi.mock("./db", () => ({
  withRequestsTenant: async (_o: string, fn: any) =>
    fn({ moneyRequest: { findFirst: async ({ where }: any) => { if (!where.orgId) throw new Error("ไม่มี orgId"); return { status: h.status }; } } }),
}));
vi.mock("@/modules/report_task/lib/db/employee-directory", () => ({ directoryOwnerIds: async () => new Set() }));
vi.mock("@/modules/report_task/lib/boss-brief/server", () => ({
  readBriefSettings: async () => h.settings,
  effectiveCap: async () => ({ cap: 100 }),
  readUsage: async () => ({ thb: h.usedThb }),
  costThb: () => 0.5,
  addUsage: async (_o: string, _m: string, _t: number, kind: string) => void h.usage.push(kind),
}));
vi.mock("@/modules/report_task/lib/boss-brief/ai-budget", async (orig) => ({ ...(await orig<object>()), withAiLock: (_o: string, fn: () => unknown) => fn() }));
vi.mock("@/modules/report_task/lib/boss-brief/ai-billing", () => ({
  aiClientFor: async () => ({
    chat: { completions: { create: async ({ messages }: any) => {
      if (h.fail) throw new Error("OpenAI ล้ม");
      h.asked.push(messages[0].content);
      return { usage: {}, choices: [{ message: { content: h.reply } }] };
    } } },
  }),
}));

import { reviewNewRequest, type ReviewFields } from "./ai-review";

// ช่องเกินมา (ชื่อ ฐานเงิน อัตรา) เหมือนที่ actions.ts ส่งมาจริง — ต้องไม่หลุดไปถึง AI
const fields = (over: object = {}) =>
  ({
    title: "ซื้อปั๊มน้ำ", detail: "โอนเข้าบัญชี 123-4-56789-0", beneficiaryUserId: "u2", beneficiaryName: "สมชาย ใจดี", otStart: null, otEnd: null, otMinutes: null,
    otBase: 87654, otPercent: 150, otRateLabel: "×1.5", amount: 4321, netAmount: 4321, lines: [{ item: "ปั๊ม", amount: 4321 }], attachments: [{}], category: null, propertyName: null, noReceipt: null, approverLevel: "hr", ...over,
  }) as ReviewFields;
const one = [{ id: "r1", code: "EX-1" }];

beforeEach(() => {
  Object.assign(h, { settings: { enabled: false, instantRequestReview: true, topicIds: [], summaryModel: "gpt-6-sol" }, usedThb: 0, reply: '{"attention":true,"reason":"ยอดสูงผิดปกติ"}', status: "pending", fail: false, excluded: [] });
  h.asked.length = h.usage.length = h.notified.length = 0;
});

describe("AI ตรวจคำขอใหม่", () => {
  it("มีเรื่องต้องดู = แจ้งผู้อนุมัติ ไม่แจ้งคนยื่น/คนได้เงิน · ปิดเลขบัญชีและชื่อก่อนส่ง", async () => {
    await reviewNewRequest("o1", one, "expense", "2026-12-24", fields(), "u1");
    expect(h.notified).toEqual([expect.objectContaining({ orgId: "o1", ids: ["hr1"], type: "req_pending", referenceId: "r1", body: "ยอดสูงผิดปกติ" })]);
    expect(h.excluded).toEqual(["u1", "u2"]);
    expect(h.usage).toEqual(["instant"]);
    expect(h.asked[0]).toContain("4321");
    expect(h.asked[0]).not.toMatch(/56789|สมชาย/);
  });

  it("OT ไม่ส่งยอด ฐาน หรืออัตรา", async () => {
    await reviewNewRequest("o1", one, "ot", "2026-12-24", fields({ otStart: "18:00", otEnd: "20:00", otMinutes: 120 }), "u1");
    expect(h.asked[0]).toContain("120 นาที");
    expect(h.asked[0]).not.toMatch(/4321|87654|1\.5|บาท/);
  });

  it("ลงหลายคน = ถาม AI ครั้งเดียว แจ้งครั้งเดียว", async () => {
    await reviewNewRequest("o1", [...one, { id: "r2", code: "OT-2" }, { id: "r3", code: "OT-3" }], "ot", "2026-12-24", fields(), "u1");
    expect(h.asked).toHaveLength(1);
    expect(h.asked[0]).toContain("3 คน");
    expect(h.notified).toHaveLength(1);
    expect(h.notified[0].title).toContain("และอีก 2 ใบ");
  });

  it("ปิดสวิตช์ / เงินเต็มเพดาน = ไม่เรียก AI", async () => {
    h.settings.instantRequestReview = false;
    await reviewNewRequest("o1", one, "expense", "2026-12-24", fields(), "u1");
    h.settings.instantRequestReview = true;
    h.usedThb = 100;
    await reviewNewRequest("o1", one, "expense", "2026-12-24", fields(), "u1");
    expect(h.asked).toEqual([]);
    expect(h.notified).toEqual([]);
  });

  it("เปิดตรวจรายงานไว้ แต่ยังไม่เคยตั้งตรวจคำขอ = ไม่ส่งอะไรให้ AI", async () => {
    h.settings = { enabled: true, instantReview: true, topicIds: ["t1"], summaryModel: "gpt-6-sol" };
    await reviewNewRequest("o1", one, "expense", "2026-12-24", fields(), "u1");
    await reviewNewRequest("o1", one, "ot", "2026-12-24", fields(), "u1");
    expect(h.asked).toEqual([]);
    expect(h.usage).toEqual([]);
    expect(h.notified).toEqual([]);
  });

  it("ไม่มีเรื่อง หรือตัดสินไปแล้ว = ไม่แจ้ง · อนุมัติเองอัตโนมัติ = แจ้งแบบรอจ่าย", async () => {
    h.status = "rejected";
    await reviewNewRequest("o1", one, "expense", "2026-12-24", fields(), "u1");
    expect(h.notified).toEqual([]);
    h.status = "approved";
    await reviewNewRequest("o1", one, "expense", "2026-12-24", fields(), "u1");
    expect(h.notified.map((n) => n.type)).toEqual(["req_to_pay"]);
    h.reply = '{"attention":false,"reason":"ปกติ"}';
    await reviewNewRequest("o1", one, "expense", "2026-12-24", fields(), "u1");
    expect(h.notified).toHaveLength(1);
  });

  it("AI ล้ม = เงียบ ไม่กระทบการยื่น", async () => {
    h.fail = true;
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(reviewNewRequest("o1", one, "expense", "2026-12-24", fields(), "u1")).resolves.toBeUndefined();
    log.mockRestore();
  });
});
