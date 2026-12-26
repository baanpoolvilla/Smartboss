import { beforeEach, describe, expect, it, vi } from "vitest";

import type { PendingGroup } from "./types";

const h = vi.hoisted(() => ({ users: vi.fn(), employments: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@smartboss/database", () => ({ prisma: { user: { findMany: h.users } } }));
vi.mock("@/modules/report_task/lib/db/workforce-calendar", () => ({ withWorkforceTenant: h.employments }));

const { attachPeople } = await import("./people");
const session = { orgId: "org1" } as never;
const groups = (): PendingGroup[] => [{ key: "leave", label: "ใบลา", items: [{ id: "a", title: "a", who: "ก", at: "", href: "/", employmentId: "e1" }] }];

beforeEach(() => {
  h.employments.mockReset().mockResolvedValue([{ id: "e1", subject: "u1" }]);
  h.users.mockReset().mockResolvedValue([{ id: "u1", name: "ข", departmentId: "d1", department: { name: "ช่าง" } }]);
});

describe("attachPeople", () => {
  it("ทะเบียนพนักงาน → บัญชี → แผนก (ถามเฉพาะบริษัทตัวเอง)", async () => {
    const [g] = await attachPeople(session, groups());
    expect(g!.items[0]).toMatchObject({ personId: "u1", personName: "ข", departmentId: "d1", department: "ช่าง" });
    expect(h.users.mock.calls[0]![0].where.orgId).toBe("org1");
  });
  it("อ่านรายชื่อไม่ได้ รายการยังอยู่ครบ", async () => {
    h.users.mockRejectedValue(new Error("db"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const [g] = await attachPeople(session, groups());
    expect(g!.items).toHaveLength(1);
    expect(g!.items[0]!.department).toBeUndefined();
  });
});
