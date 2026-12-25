/** isDirectoryOwner (คนเดียว) ต้องตอบตรงกับ isOwner ใน listDirectory — ใช้ตัดสินว่าใครเห็นงานส่วนตัวของคนอื่น */
import { describe, expect, it, vi } from "vitest";

const user = (id: string, roles: string[], extra: object = {}) => ({
  id, orgId: "o1", name: id, email: `${id}@x`, avatarUrl: null, departmentId: null, createdAt: new Date(0), isActive: true, scanOnly: false,
  roles: roles.map((code) => ({ role: { code, name: code } })), ...extra,
});
const users = [
  user("ceo", ["CEO"]),
  user("admin", ["ADMIN"]),
  user("super", ["SUPER_ADMIN"]),
  user("staff", ["STAFF"]),
  user("promoted", ["STAFF"]),
  user("demoted", ["ADMIN"]),
  user("gone", ["CEO"], { isActive: false }),
  user("scanner", ["CEO"], { scanOnly: true }),
  user("outsider", ["CEO"], { orgId: "o2" }),
];
/** เงื่อนไขเดียวกับที่ทั้งสองคำถามส่งให้ฐานข้อมูล (CAN_SIGN_IN = ไม่ใช่คนงานสแกนอย่างเดียว) */
const match = (where: any) =>
  users.filter(
    (u) =>
      (where.id === undefined || u.id === where.id) &&
      u.orgId === where.orgId &&
      (where.isActive === undefined || u.isActive === where.isActive) &&
      !(where.NOT?.workerAccess && u.scanOnly),
  );

vi.mock("server-only", () => ({}));
vi.mock("@smartboss/database", () => ({
  prisma: { user: { findMany: async ({ where }: any) => match(where), findFirst: async ({ where }: any) => match(where)[0] ?? null } },
}));
vi.mock("./org-store", () => ({
  readStore: async () => ({ data: { promoted: { isOwnerOverride: true }, demoted: { isOwnerOverride: false } }, version: 1 }),
  writeStore: vi.fn(),
}));
vi.mock("./workforce-calendar", () => ({ withWorkforceTenant: async () => [] }));

const { isDirectoryOwner, listDirectory } = await import("./employee-directory");

describe("isDirectoryOwner", () => {
  it("ตรงกับรายชื่อเต็มทุกกรณี", async () => {
    const list = await listDirectory("o1");
    const got: Record<string, boolean> = {};
    for (const u of users) {
      got[u.id] = await isDirectoryOwner("o1", u.id);
      expect(got[u.id], u.id).toBe(list.some((x) => x.id === u.id && x.isOwner === true));
    }
    expect(Object.keys(got).filter((id) => got[id])).toEqual(["ceo", "admin", "super", "promoted"]);
  });
});
