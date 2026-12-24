import { beforeEach, describe, expect, it, vi } from "vitest";

/** ไฟล์ซ่อมบำรุงรุ่นเก่า (key ไม่มีรหัสบริษัท) — บริษัทอื่นที่ได้ลิงก์ไปต้องเปิดไม่ได้ */
const h = vi.hoisted(() => ({ refs: [] as { orgId: string; key: string }[], links: [] as { orgId: string; token: string }[] }));

vi.mock("@smartboss/database/cross-org", () => ({ crossOrg: (_why: string, run: () => unknown) => run() }));
vi.mock("@smartboss/auth", () => ({ isSuperAdmin: (s: { roles: string[] }) => s.roles.includes("SUPER_ADMIN") }));
vi.mock("@smartboss/database", () => {
  const empty = { findFirst: async () => null };
  const purchaseOrder = {
    findFirst: async ({ where }: { where: { orgId?: string } }) => {
      const wanted = JSON.stringify(where);
      return h.refs.find((r) => (!where.orgId || r.orgId === where.orgId) && wanted.includes(`"/api/files/${r.key}"`)) ?? null;
    },
  };
  return {
    prisma: {
      workOrder: empty, workOrderComment: empty, workOrderExternalPhoto: empty, expense: empty,
      purchaseOrderComment: empty, equipmentReturn: empty, asset: empty, purchaseOrder,
      workOrderUploadLink: { findUnique: async ({ where }: { where: { token: string } }) => h.links.find((l) => l.token === where.token) ?? null },
    },
  };
});

import type { Session } from "@smartboss/auth";
import { canServeLegacyMaintenanceKey, isPlainFileKey } from "@/lib/legacy-file-owner";

const as = (orgId: string, roles: string[] = []) => ({ orgId, userId: "u", roles }) as unknown as Session;
let n = 0;
let key = "";

beforeEach(() => {
  key = `maintenance/purchase-orders/${++n}-abc.pdf`; // key ใหม่ทุกข้อ ไม่ชนผลที่จำไว้
  h.refs = [];
  h.links = [];
});

describe("ไฟล์ซ่อมบำรุงรุ่นเก่า", () => {
  it("บริษัทเจ้าของเปิดได้ บริษัทอื่นเปิดไม่ได้ ทั้งไฟล์และรูปที่สร้างจากไฟล์", async () => {
    h.refs = [{ orgId: "A", key }];
    expect(await canServeLegacyMaintenanceKey(as("A"), key)).toBe(true);
    for (const suffix of ["", ".thumb.png", ".preview.pdf", ".p1.png"]) {
      expect(await canServeLegacyMaintenanceKey(as("B"), key + suffix)).toBe(false);
    }
  });

  it("อ้างถึงทั้งสองบริษัท = เปิดได้ทั้งคู่ · ไม่มีใครอ้างถึง = เหมือนเดิม · ทีมแพลตฟอร์มเปิดได้", async () => {
    h.refs = [{ orgId: "B", key }, { orgId: "A", key }];
    expect(await canServeLegacyMaintenanceKey(as("A"), key)).toBe(true);
    expect(await canServeLegacyMaintenanceKey(as("B"), key)).toBe(true);
    expect(await canServeLegacyMaintenanceKey(as("C"), key)).toBe(false);
    expect(await canServeLegacyMaintenanceKey(as("C", ["SUPER_ADMIN"]), key)).toBe(true);
    expect(await canServeLegacyMaintenanceKey(as("C"), "maintenance/assets/nobody.jpg")).toBe(true);
  });

  it("รูปจากลิงก์ช่างภายนอก ดูบริษัทจาก token", async () => {
    h.links = [{ orgId: "A", token: "tok" }];
    expect(await canServeLegacyMaintenanceKey(as("A"), "maintenance/external/tok/1.jpg")).toBe(true);
    expect(await canServeLegacyMaintenanceKey(as("B"), "maintenance/external/tok/1.jpg")).toBe(false);
  });

  it("ชื่ออื่นของไฟล์เดียวกันไม่รับ", () => {
    for (const bad of ["", "maintenance//x.jpg", "maintenance/./x.jpg", "maintenance/../x", "maintenance\\x", "maintenance/%2Fx", "maintenance/x/"]) {
      expect(isPlainFileKey(bad)).toBe(false);
    }
    expect(isPlainFileKey("org1/maintenance/work-orders/1-ab.webp")).toBe(true);
  });
});
