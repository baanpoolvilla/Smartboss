/** จอแรกที่เซิร์ฟเวอร์วาด (FEED_FIRST_SCREEN) — ห้ามมีโพสต์ของห้องที่คนนี้ไม่เห็น หรือของบริษัทอื่น (ตรวจจาก HTML ที่ออกจริง) */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  session: { orgId: "org-a", userId: "staff", roles: [] as string[] },
  superAdmin: false,
  feeds: {} as Record<string, unknown>,
  asked: [] as string[],
}));

// ชั้น API กลาง: เรียกฟังก์ชันเดียวกับ calls.ts › reportFirstScreen ด้วย session ของคนที่ล็อกอิน
vi.mock("@/lib/data-api/call", () => ({
  callData: async (_name: string, topicId: string, bare: boolean) => (await import("@/modules/report_task/lib/server/first-screen-load")).loadFirstScreen(h.session, topicId, bare),
}));
vi.mock("@smartboss/database", () => ({ prisma: { user: { findUniqueOrThrow: async () => ({ roles: h.superAdmin ? [{ role: { code: "SUPER_ADMIN" } }] : [] }) } } }));
vi.mock("@/modules/report_task/lib/db/feed-current", () => ({
  currentReportFeed: async (orgId: string) => {
    h.asked.push(orgId);
    return { data: h.feeds[orgId] ?? null, version: 1 };
  },
}));
vi.mock("@/modules/report_task/lib/db/employee-directory", () => ({
  listDirectory: async () => [
    { id: "staff", name: "Staff", avatar: "ST", departmentId: "d-b" },
    { id: "headA", name: "Head A", avatar: "HA", departmentId: "d-a" },
    { id: "worker", name: "Worker", avatar: "WK", departmentId: "d-b", isWorker: true },
    { id: "boss", name: "Boss", avatar: "BS", departmentId: "", isOwner: true },
  ],
}));
vi.mock("@/modules/report_task/lib/db/departments", () => ({
  listDepartmentsWithOverlay: async () => [
    { id: "d-a", name: "A", headId: "headA" },
    { id: "d-b", name: "B", headId: "nobody" },
  ],
}));
vi.mock("@/modules/report_task/lib/db/org-store", () => ({ readStore: async () => ({ data: {}, version: 1 }) }));

import { firstScreenFor } from "@/modules/report_task/lib/server/first-screen";
import { FirstScreenView } from "@/modules/report_task/components/report-feed/first-screen";

const room = (id: string, extra: object = {}) => ({ id, name: id, color: "#000", createdAt: "2020-01-01T00:00:00Z", minImages: 0, cutoffs: [], feedViewMode: "threads", ...extra });
const post = (topicId: string, secret: string, extra: object = {}) => ({
  id: `p-${secret}`, topicId, authorId: "boss", createdAt: "2026-01-01T00:00:00Z", title: secret,
  sections: [], images: [], replies: [], unreadFor: [], savedBy: [], reactions: {}, stickerReactions: [], tagIds: [], ...extra,
});
const daily = { submissionRounds: [{ id: "r1", label: "", time: "09:00" }] };
const topics = [
  room("open"),
  room("dept", { visibility: { departmentIds: ["d-a"] } }),
  room("managers", { visibility: { managerOnly: true } }),
  room("named", { visibility: { userIds: ["headA"] } }),
  room("old", { archived: true }),
  room("cat", { isCategory: true }),
  room("merged", { name: "daily-report", ...daily }),
  room("hidden-daily", { visibility: { departmentIds: ["d-a"] }, ...daily }),
  room("shown-daily", daily),
];
const posts = topics.map((t) => post(t.id, `SECRET-${t.id}`));
const feedA = { topics, posts };
const feedB = { topics: [room("b-room")], posts: [post("b-room", "SECRET-other-company")] };

/** HTML ที่ออกจริง + ข้อมูลที่ถูกส่งไปกับหน้า (prop ของ client component) */
async function html(params: Record<string, string>, cookie?: string): Promise<string> {
  const screen = await firstScreenFor(params, cookie);
  if (!screen) return "";
  return JSON.stringify(screen) + renderToStaticMarkup(createElement(NextIntlClientProvider, { locale: "th", messages: {}, timeZone: "Asia/Bangkok", children: createElement(FirstScreenView, { screen }) }));
}
const secrets = (s: string) => [...new Set(s.match(/SECRET-[a-z-]+/g) ?? [])].sort();

beforeEach(() => {
  process.env.FEED_FIRST_SCREEN = "1";
  h.session = { orgId: "org-a", userId: "staff", roles: [] };
  h.feeds = { "org-a": feedA, "org-b": feedB };
  h.asked = [];
  h.superAdmin = false;
});
afterEach(() => void delete process.env.FEED_FIRST_SCREEN);

describe("จอแรกของหน้ารายงาน", () => {
  it("ปิดสวิตช์ = ไม่อ่านฟีดเลย", async () => {
    delete process.env.FEED_FIRST_SCREEN;
    expect(await firstScreenFor({ topic: "open" })).toBeNull();
    expect(h.asked).toEqual([]);
  });

  it("ห้องที่เห็น = มีโพสต์ของห้องนั้นเท่านั้น", async () => {
    expect(secrets(await html({ topic: "open" }))).toEqual(["SECRET-open"]);
  });

  it.each(["dept", "managers", "named", "old", "cat", "hidden-daily", "b-room", "nope"])("ห้องที่ไม่เห็น (%s) = ไม่มีอะไรออกมา", async (topic) => {
    expect(await html({ topic })).toBe("");
    expect(h.asked.every((org) => org === "org-a")).toBe(true);
  });

  it.each([{ topic: "open", post: "p-SECRET-dept" }, { topic: "open", reply: "x" }, { topic: "open", tab: "files" }, { post: "p-SECRET-dept" }])(
    "ลิงก์แบบอื่นใช้โครงรอเดิม %o",
    async (params) => expect(await firstScreenFor(params as unknown as Record<string, string>)).toBeNull()
  );

  it.each(["dept", "managers", "named", "old", "b-room", "nope", ""])("ลิงก์เปล่า + คุกกี้ปลอม (%s) = ได้แค่ห้องที่เห็น", async (cookie) => {
    const out = await html({}, cookie);
    expect(secrets(out)).toEqual(["SECRET-open"]);
    const screen = await firstScreenFor({}, cookie);
    expect(screen?.rooms).toEqual(["open", "daily-report", "shown-daily"]);
  });

  it("ลิงก์เปล่า: จำห้องล่าสุดได้ · มุมมองรวม = โครงรอเดิม", async () => {
    expect(secrets(await html({}, "shown-daily"))).toEqual(["SECRET-shown-daily"]);
    expect(await html({}, "-")).toBe("");
  });

  it("มีไฟล์แนบที่วาดล่วงหน้าไม่ได้ = โครงรอเดิม", async () => {
    h.feeds = { "org-a": { topics: [room("open")], posts: [post("open", "a", { images: [{ id: "i", name: "a.pdf", mime: "application/pdf", url: "/x.pdf" }] })] } };
    expect(await html({ topic: "open" })).toBe("");
  });

  it("ห้องรวม = เอาเฉพาะห้องต้นทางที่คนนี้เห็น", async () => {
    expect(secrets(await html({ topic: "merged" }))).toEqual(["SECRET-merged", "SECRET-shown-daily"]);
  });

  it("คนงานรายวันไม่เห็นห้องที่เปิดให้ทุกคน", async () => {
    h.session = { orgId: "org-a", userId: "worker", roles: [] };
    expect(await html({ topic: "open" })).toBe("");
  });

  it.each([
    ["headA", "dept"],
    ["headA", "managers"],
    ["headA", "named"],
    ["boss", "dept"],
    ["boss", "old"],
  ])("คนมีสิทธิ์ (%s) เห็นห้อง %s", async (userId, topic) => {
    h.session = { orgId: "org-a", userId, roles: [] };
    expect(secrets(await html({ topic }))).toContain(`SECRET-${topic}`);
  });

  it("ผู้ดูแลระบบสูงสุดเห็นทุกห้องเหมือนหน้าจอ", async () => {
    h.superAdmin = true;
    expect(secrets(await html({ topic: "named" }))).toEqual(["SECRET-named"]);
  });

  it("บริษัทมาจาก session — อีกบริษัทเห็นแต่ของตัวเอง", async () => {
    h.session = { orgId: "org-b", userId: "staff", roles: [] };
    expect(await html({ topic: "open" })).toBe("");
    expect(secrets(await html({ topic: "b-room" }))).toEqual(["SECRET-other-company"]);
    expect(h.asked).toEqual(["org-b", "org-b"]);
  });

  it("ยังไม่อ่าน: โพสต์ก่อนเส้น NEW กับตั้งแต่เส้น NEW แยกกัน", async () => {
    const at = (n: number) => `2026-01-0${n}T00:00:00Z`;
    h.feeds = { "org-a": { topics: [room("open")], posts: [post("open", "a", { createdAt: at(1) }), post("open", "b", { createdAt: at(2), unreadFor: ["staff"] }), post("open", "c", { createdAt: at(3), unreadFor: ["staff"] })] } };
    const screen = await firstScreenFor({ topic: "open" });
    expect(screen?.before.map((p) => p.title)).toEqual(["a"]);
    expect(screen?.after.map((p) => p.title)).toEqual(["b", "c"]);
  });
});
