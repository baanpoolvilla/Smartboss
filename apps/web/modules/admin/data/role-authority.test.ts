import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

/** บทบาทที่แต่ละบัญชีถืออยู่ */
const HELD: Record<string, string[]> = { boss: ["CEO"], manager: ["MANAGER"], staff: ["STAFF"], tech: ["TECHNICIAN"], custom: ["หัวหน้าสาขา"] };
const ROLE_IDS: Record<string, string> = { "r-ceo": "CEO", "r-admin": "ADMIN", "r-hr": "HR_OFFICER", "r-staff": "STAFF", "r-tech": "TECHNICIAN" };

vi.mock("@smartboss/database", () => ({
  prisma: {
    userRole: {
      count: async ({ where }: { where: { userId: string; role: { code: { notIn: string[] } } } }) =>
        (HELD[where.userId] ?? []).filter((c) => !where.role.code.notIn.includes(c)).length,
    },
    role: {
      count: async ({ where }: { where: { id: { in: string[] }; code: { notIn: string[] } } }) =>
        where.id.in.filter((id) => !where.code.notIn.includes(ROLE_IDS[id]!)).length,
    },
  },
}));

vi.mock("@smartboss/auth", () => ({
  isSuperAdmin: (s: { roles: string[] }) => s.roles.includes("SUPER_ADMIN"),
  hasPermission: (s: { permissions: string[] }, p: string) => s.permissions.includes(p),
}));
vi.mock("@/modules/admin/permissions", () => ({ ADMIN_PERMS: { roleManage: "core.role.manage" } }));
vi.mock("@/modules/admin/data/invites", () => ({ STAFF_LEVEL_ROLES: ["STAFF", "TECHNICIAN", "CARETAKER"] }));

import { assertCanAssignRoles, assertCanManage, manageBlockReason } from "./role-authority";

type S = Parameters<typeof assertCanManage>[0];
const session = (userId: string, permissions: string[] = ["core.user.manage"], roles: string[] = []) => ({ userId, permissions, roles, orgId: "o1" }) as unknown as S;

describe("ใครแตะบัญชีไหนได้", () => {
  let manager: S;
  beforeEach(() => {
    manager = session("manager");
  });

  it("หัวหน้าจัดการพนักงานและช่างได้", async () => {
    await expect(assertCanManage(manager, "staff")).resolves.toBeUndefined();
    await expect(assertCanManage(manager, "tech")).resolves.toBeUndefined();
  });

  it("หัวหน้าแตะบัญชี Boss หรือบทบาทที่บริษัทสร้างเองไม่ได้", async () => {
    await expect(assertCanManage(manager, "boss")).rejects.toThrow("สูงกว่าพนักงาน");
    await expect(assertCanManage(manager, "custom")).rejects.toThrow("สูงกว่าพนักงาน");
  });

  it("หัวหน้ายกตัวเองเป็น Boss ไม่ได้ และมอบบทบาทสูงให้ใครไม่ได้", async () => {
    await expect(assertCanAssignRoles(manager, "manager", ["r-ceo"])).rejects.toThrow("ของตัวเอง");
    for (const role of ["r-ceo", "r-admin", "r-hr"]) {
      await expect(assertCanAssignRoles(manager, "staff", [role])).rejects.toThrow("เฉพาะบทบาทพนักงาน");
      await expect(assertCanAssignRoles(manager, null, [role])).rejects.toThrow("เฉพาะบทบาทพนักงาน");
    }
    await expect(assertCanAssignRoles(manager, "staff", ["r-tech"])).resolves.toBeUndefined();
  });

  it("หัวหน้าถอดบทบาทของ Boss ไม่ได้ แม้ส่งรายการว่าง", async () => {
    await expect(assertCanAssignRoles(manager, "boss", [])).rejects.toThrow("สูงกว่าพนักงาน");
  });

  it("คนที่จัดการบทบาทได้ และผู้ดูแลระบบสูงสุด ทำได้ทุกคนตามเดิม", async () => {
    for (const s of [session("admin", ["core.user.manage", "core.role.manage"]), session("root", [], ["SUPER_ADMIN"])]) {
      await expect(assertCanManage(s, "boss")).resolves.toBeUndefined();
      await expect(assertCanAssignRoles(s, "boss", ["r-admin"])).resolves.toBeUndefined();
    }
  });

  it("เปิดหน้าของตัวเองไม่ถูกล็อก", async () => {
    await expect(manageBlockReason(manager, "manager")).resolves.toBeNull();
  });
});
