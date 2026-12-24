// TOR แถว 118: เกรดที่ AI เสนอ — เก็บทุกฉบับที่ตรวจ เห็นเฉพาะคนที่ให้คะแนนได้ และไม่แตะคะแนนจริง (ฐานข้อมูล/OpenAI เป็นของปลอม)
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  settings: {} as any,
  usedThb: 0,
  reply: "",
  asked: [] as string[],
  usage: [] as string[],
  stores: new Map<string, any>(),
  notified: [] as any[],
}));

// มีเฉพาะตารางที่ควรใช้ — ถ้าโค้ดเขียนตารางคะแนน (performance…) เทสต์จะล้มเพราะไม่มีตารางนั้น
vi.mock("@smartboss/database", () => ({
  prisma: {
    reportTaskStore: {
      upsert: async ({ where: { orgId_key: k }, create }: any) => void h.stores.set(`${k.orgId}|${k.key}`, create),
      deleteMany: async ({ where }: any) => where.key.in.forEach((key: string) => h.stores.delete(`${where.orgId}|${key}`)),
      findMany: async ({ where }: any) => where.key.in.map((key: string) => h.stores.get(`${where.orgId}|${key}`)).filter(Boolean),
    },
    user: { findMany: async () => [{ id: "boss" }], findFirst: async () => null, findUnique: async () => null },
  },
}));
vi.mock("@/modules/report_task/lib/db/employee-directory", () => ({ directoryOwnerIds: async () => new Set(["boss"]) }));
vi.mock("@/modules/report_task/lib/server/retro-notify", () => ({ writeOwnNotificationsForUsers: async (...a: any[]) => void h.notified.push(a) }));
vi.mock("./server", () => ({
  readBriefSettings: async () => h.settings,
  effectiveCap: async () => ({ cap: 100 }),
  readUsage: async () => ({ thb: h.usedThb }),
  costThb: () => 0.5,
  addUsage: async (_o: string, _m: string, _t: number, kind: string) => void h.usage.push(kind),
}));
vi.mock("./ai-budget", async (orig) => ({ ...(await orig<object>()), withAiLock: (_o: string, fn: () => unknown) => fn() }));
vi.mock("./ai-billing", () => ({
  aiClientFor: async () => ({
    chat: { completions: { create: async ({ messages }: any) => (h.asked.push(messages[0].content), { usage: {}, choices: [{ message: { content: h.reply } }] }) } },
  }),
}));

import { aiGradesFor } from "./instant-grades";
import { reviewNewReports } from "./instant-review";

const post = (id: string) => ({ id, topicId: "t1", authorId: "u1", title: "รายงานประจำวัน", sections: [{ heading: "งานที่ทำ", bullets: ["ทำความสะอาดบ้านเสร็จแล้ว"] }], createdAt: "2026-12-24T02:00:00Z", attachments: [], replies: [] }) as any;
const feed = (...ids: string[]) => ({ topics: [{ id: "t1", name: "ห้องรายงาน" }] as any, posts: ids.map(post) });

beforeEach(() => {
  h.settings = { enabled: true, instantReview: true, topicIds: ["t1"], summaryModel: "gpt-6-sol" };
  h.usedThb = 0;
  h.reply = '{"attention":false,"grade":"B","reason":"ครบ"}';
  h.asked.length = h.usage.length = h.notified.length = 0;
  h.stores.clear();
});

describe("เกรดที่ AI เสนอ", () => {
  it("เก็บเกรดแม้ไม่มีเรื่องต้องดู และไม่แจ้งใคร", async () => {
    await reviewNewReports("o1", feed("a"), feed("a", "b"));
    expect(h.notified).toEqual([]);
    expect((await aiGradesFor("o1", "boss", ["a", "b"])).grades).toEqual({ b: { grade: "B", reason: "ครบ", at: expect.any(String) } });
    expect(h.usage).toEqual(["instant"]);
  });

  it("เกรดต่ำยังแจ้งหัวหน้าเหมือนเดิม", async () => {
    h.reply = '{"attention":false,"grade":"D","reason":"ไม่ครบ"}';
    await reviewNewReports("o1", feed(), feed("b"));
    expect(h.notified).toHaveLength(1);
  });

  it("คนที่ให้คะแนนไม่ได้ และบริษัทอื่น ไม่เห็น", async () => {
    await reviewNewReports("o1", feed(), feed("b"));
    expect(await aiGradesFor("o1", "u1", ["b"])).toEqual({ on: false, grades: {} });
    expect((await aiGradesFor("o2", "boss", ["b"])).grades).toEqual({});
  });

  it("ปิดสวิตช์ หรือเงินเต็มเพดาน = ไม่เรียก AI ไม่เก็บเกรด", async () => {
    h.usedThb = 100;
    await reviewNewReports("o1", feed(), feed("b"));
    h.usedThb = 0;
    h.settings.instantReview = false;
    h.settings.instantRequestReview = true; // เปิดแค่ตรวจคำขอ ไม่ทำให้รายงานถูกส่ง
    await reviewNewReports("o1", feed(), feed("c"));
    expect(h.asked).toEqual([]);
    expect(h.stores.size).toBe(0);
    expect((await aiGradesFor("o1", "boss", ["b"])).on).toBe(false);
  });

  it("ลบรายงาน = ลบเกรดที่เสนอ", async () => {
    await reviewNewReports("o1", feed(), feed("b"));
    await reviewNewReports("o1", feed("b"), feed());
    expect(h.stores.size).toBe(0);
  });
});
