import { beforeEach, describe, expect, it, vi } from "vitest";

/** ด่านของคนสร้างลิงก์ (TOR แถว 17) และการปลด LINE ตอนพ้นสภาพ */
const state = vi.hoisted(() => ({
  perms: [] as string[],
  target: { id: "u1", orgId: "o1" as string | null, email: "a@b.co", lineUserId: "L1" },
  higher: false,
  releaseFails: false,
  create: vi.fn(async () => ({ ok: true, token: "t", expiresAt: new Date() })),
  unlink: vi.fn(async () => true),
  wf: vi.fn(async () => ({})),
  updateMany: vi.fn(async (args: { data: Record<string, unknown> }) => {
    if (state.releaseFails && args.data.lineUserId === null) throw new Error("db");
    return { count: 1 };
  }),
}));

vi.mock("@smartboss/auth", () => ({
  requireOrg: async () => ({ userId: "hr1", orgId: "o1", roles: [], permissions: state.perms }),
  hasPermission: (s: { permissions: string[] }, p: string) => s.permissions.includes(p),
  isSuperAdmin: () => false,
  audit: async () => undefined,
  loadAuthUser: async () => null,
}));
vi.mock("@smartboss/database", () => ({
  prisma: {
    user: {
      findFirst: async ({ where }: { where: { id: string; orgId?: string } }) =>
        where.id === state.target.id && (!where.orgId || where.orgId === state.target.orgId) ? state.target : null,
      updateMany: state.updateMany,
      findUnique: async () => null,
    },
    userRole: { count: async () => (state.higher ? 1 : 0) },
    refreshToken: { updateMany: async () => ({ count: 0 }) },
    lineInvite: { updateMany: async () => ({ count: 0 }) },
  },
}));
vi.mock("@smartboss/database/cross-org", () => ({ crossOrg: (_why: string, run: () => unknown) => run() }));
vi.mock("@/lib/audit-actor", () => ({ withActor: (write: unknown) => write }));
vi.mock("@/lib/workforce-provisioning", () => ({ setWorkforcePrincipalStatus: vi.fn(), syncWorkforcePrincipal: vi.fn() }));
vi.mock("@/modules/salary/lib/access", () => ({ userCanEditSalary: async () => false }));
vi.mock("@/modules/daily_worker/lib/worker-account", () => ({ findWorker: async () => null, closeWorkerLogin: vi.fn(), deleteFingersOfUser: vi.fn() }));
vi.mock("@/modules/report_task/lib/db/workforce-calendar", () => ({
  withWorkforceTenant: async (_o: string, run: (tx: unknown) => unknown) => run({ $queryRawUnsafe: async () => [{ id: "p1", phone: null }] }),
}));
vi.mock("@/lib/line", () => ({ lineLoginConfigured: () => true }));
vi.mock("@/modules/hr/lib/api", () => ({ wfFetch: state.wf, WorkforceError: class extends Error {}, WorkforceUnavailableError: class extends Error {} }));

const actions = await import("@/app/(shell)/admin/line-link-actions");
const lib = await import("@/lib/line-invite");
const spyCreate = vi.spyOn(lib, "createLineInvite");

const MANAGE = "core.user.manage";
const HR = "hr.employee.manage";
const target = { userId: "u1" };

async function allRefused() {
  for (const result of [
    await actions.lineLinkStatusAction(target),
    await actions.createLineInviteAction(target),
    await actions.unlinkLineAction(target),
    await actions.saveEmployeePhoneAction(target, "0812345678"),
  ]) {
    expect(result.ok).toBe(false);
  }
  expect(state.updateMany).not.toHaveBeenCalled();
  expect(state.wf).not.toHaveBeenCalled();
  expect(spyCreate).not.toHaveBeenCalled();
}

beforeEach(() => {
  state.perms = [MANAGE, HR];
  state.target = { id: "u1", orgId: "o1", email: "a@b.co", lineUserId: "L1" };
  state.higher = false;
  state.releaseFails = false;
  state.updateMany.mockClear();
  state.wf.mockClear();
  spyCreate.mockClear();
});

describe("ด่านของคนสร้างลิงก์", () => {
  it("ไม่มีสิทธิ์จัดการผู้ใช้ = ทำอะไรไม่ได้เลย", async () => {
    state.perms = [HR];
    await allRefused();
  });

  it("หัวหน้าที่จัดการได้แค่พนักงาน แตะบัญชีบทบาทสูงกว่าไม่ได้", async () => {
    state.higher = true;
    await allRefused();
  });

  it("บัญชีต่างบริษัท / บัญชีแพลตฟอร์ม", async () => {
    state.target.orgId = "o2";
    await allRefused();
    state.target.orgId = null;
    await allRefused();
  });

  it("แก้เบอร์ต้องมีสิทธิ์ทะเบียนพนักงาน", async () => {
    state.perms = [MANAGE];
    expect((await actions.saveEmployeePhoneAction(target, "0812345678")).ok).toBe(false);
    expect(state.wf).not.toHaveBeenCalled();
    state.perms = [MANAGE, HR];
    expect((await actions.saveEmployeePhoneAction(target, "12")).ok).toBe(false);
    expect((await actions.saveEmployeePhoneAction(target, "081-234-5678")).ok).toBe(true);
    expect(state.wf).toHaveBeenCalledWith("/people/p1", { method: "PATCH", body: { phone: "081-234-5678" } });
  });
});

describe("พ้นสภาพ", () => {
  it("ปิดบัญชีแล้วปลด LINE ด้วย", async () => {
    const { disableAccountNow } = await import("@/lib/offboarding");
    await disableAccountNow("o1", "u1", "hr1", {});
    expect(state.updateMany.mock.calls.map((c) => c[0].data)).toContainEqual({ lineUserId: null });
  });

  it("ปลด LINE พลาด การปิดบัญชียังสำเร็จ", async () => {
    const { disableAccountNow } = await import("@/lib/offboarding");
    state.releaseFails = true;
    await expect(disableAccountNow("o1", "u1", null, {})).resolves.toBeUndefined();
  });
});
