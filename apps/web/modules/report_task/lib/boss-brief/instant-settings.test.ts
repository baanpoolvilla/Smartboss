// สวิตช์ตรวจคำขอเงิน/OT แยกจากสวิตช์ตรวจรายงาน — ใช้ตัวอ่าน/บันทึกตั้งค่าจริงและ API จริง ที่เก็บเป็นของปลอม
import { beforeEach, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ data: null as any, version: 0, roles: ["CEO"] }));
vi.mock("@smartboss/database", () => ({ prisma: {} }));
vi.mock("@smartboss/auth", () => ({ requireOrg: async () => ({ orgId: "o1", roles: h.roles }), isSuperAdmin: () => false }));
vi.mock("@/modules/report_task/lib/db/org-store", () => {
  const save = async (_o: string, _k: string, data: any) => ((h.data = JSON.parse(JSON.stringify(data))), h.version++, { ok: true });
  return { readStore: async () => ({ data: h.data, version: h.version }), createStoreIfAbsent: save, writeStore: save };
});
vi.mock("@/modules/report_task/lib/plan", () => ({ getOrgPlan: async () => "PRO", planAtLeast: () => true }));
vi.mock("@/modules/report_task/lib/server/retro-notify", () => ({ writeOwnNotificationsForUsers: vi.fn() }));
vi.mock("@/modules/report_task/lib/server/sweep-throttle", () => ({ claimSweep: vi.fn(), releaseSweep: vi.fn() }));
vi.mock("@/lib/cron-orgs", () => ({ forEachOrg: vi.fn() }));
vi.mock("@/lib/storage", () => ({ readStoredBytes: vi.fn() }));
vi.mock("./company-ai", () => ({ askCompany: vi.fn() }));
vi.mock("./ai-billing", () => ({}));
vi.mock("./ai-settings", () => ({ aiSettingsView: async () => ({}) }));

import { POST } from "@/app/api/ai-settings/route";
import { readBriefSettings } from "./server";

const post = (body: object) => POST(new Request("http://x/api/ai-settings", { method: "POST", body: JSON.stringify({ action: "settings", ...body }) }));

beforeEach(() => Object.assign(h, { data: null, version: 0, roles: ["CEO"] }));

it("เปิดตรวจรายงาน ไม่เปิดตรวจคำขอ · แต่ละสวิตช์จำค่าของตัวเอง", async () => {
  expect((await readBriefSettings("o1")).instantRequestReview).toBeUndefined();
  await post({ instantReview: true });
  expect(await readBriefSettings("o1")).toMatchObject({ instantReview: true });
  expect((await readBriefSettings("o1")).instantRequestReview).toBeUndefined();
  await post({ instantRequestReview: true });
  await post({ instantReview: false });
  expect(await readBriefSettings("o1")).toMatchObject({ instantReview: false, instantRequestReview: true });
});

it("คนที่ไม่ใช่ CEO เปิดไม่ได้", async () => {
  h.roles = ["HR"];
  expect((await post({ instantRequestReview: true })).status).toBe(403);
  expect(h.data).toBeNull();
});
