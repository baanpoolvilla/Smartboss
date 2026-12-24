import { beforeEach, describe, expect, it, vi } from "vitest";

/** ฐานจำลองกรอง orgId จริง — คิวรีที่ลืมใส่บริษัทจะได้ของบริษัทอื่นมาและเทสต์ล้ม */
const h = vi.hoisted(() => {
  const db: Record<string, Record<string, unknown>[]> = {};
  const match = (row: Record<string, unknown>, where: Record<string, unknown> = {}): boolean =>
    Object.entries(where).every(([k, v]) =>
      v === undefined || k === "NOT" ? true : v && typeof v === "object" && "in" in v ? (v as { in: unknown[] }).in.includes(row[k]) : row[k] === v,
    );
  const table = (name: string) => ({
    findMany: async ({ where }: { where?: Record<string, unknown> } = {}) => (db[name] ?? []).filter((r) => match(r, where)),
    findFirst: async ({ where }: { where?: Record<string, unknown> } = {}) => (db[name] ?? []).find((r) => match(r, where)) ?? null,
  });
  return {
    db,
    table,
    perms: new Set<string>(),
    roles: new Set<string>(),
    requests: [] as Record<string, unknown>[],
    wf: vi.fn(),
    leaves: [] as Record<string, unknown>[],
    tasks: [] as Record<string, unknown>[],
    hidePay: false,
    modules: ["hr", "maintenance", "report_task"],
  };
});

vi.mock("server-only", () => ({}));
vi.mock("@smartboss/auth", () => ({
  hasPermission: (_s: unknown, p: string) => h.perms.has(p),
  hasRole: (_s: unknown, r: string) => h.roles.has(r),
  isSuperAdmin: () => false,
  canViewAll: () => false,
}));
vi.mock("@smartboss/database", () => ({
  prisma: {
    orgModule: { findMany: async () => h.modules.map((code) => ({ module: { code } })) },
    user: h.table("user"),
    workOrder: h.table("workOrder"),
    workOrderDueRequest: h.table("due"),
    purchaseOrder: h.table("po"),
    reportTask: h.table("task"),
  },
}));
vi.mock("@/modules/report_task/lib/db/workforce-calendar", () => ({ withWorkforceTenant: async (orgId: string) => h.leaves.filter((r) => r.orgId === orgId) }));
vi.mock("@/modules/report_task/lib/db/departments", () => ({ listDepartmentsWithOverlay: async () => [] }));
vi.mock("@/modules/ads/data/bot", () => ({ approverIds: async () => [] }));
vi.mock("@/modules/ads/data/agent-settings", () => ({ loadAgentSettings: async () => ({ selfApprove: false }) }));
vi.mock("@/modules/ads/data/proposal-view", () => ({ effectiveStatus: () => "pending" }));
vi.mock("@/modules/hr/data/checkin-review", () => ({ assessmentsFromDb: async () => ({ items: [] }) }));
vi.mock("@/modules/maintenance/data/pm-rounds", () => ({ listPileups: async () => [] }));
vi.mock("@/modules/requests/lib/pay-privacy", () => ({ payPrivacy: async () => ({}), maskRequest: (_p: unknown, r: object) => ({ ...r, payHidden: h.hidePay }) }));
vi.mock("@/lib/score-request-views", () => ({ buildScoreQueue: async () => ({ pending: [] }) }));
vi.mock("@/modules/hr/lib/api", () => ({ wfFetch: h.wf }));
vi.mock("@/modules/hr/lib/leave-scope", () => ({ leaveScope: async () => ({ all: false, employmentIds: ["e-team", "e-me"] }), inLeaveScope: (s: { employmentIds: string[] }, id: string) => s.employmentIds.includes(id) }));
vi.mock("@/modules/hr/permissions", () => ({ HR_PERMS: { leaveApprove: "leave", employeeManage: "emp" } }));
vi.mock("@/modules/maintenance/permissions", () => ({ MAINT_PERMS: { poApprove: "po" } }));
vi.mock("@/modules/requests/permissions", () => ({ REQ_PERMS: { access: "req", approve: "req.ok", approveCeo: "req.ceo", pettyTopup: "topup" } }));
vi.mock("@/modules/maintenance/data/due-boss", () => ({ isDueBoss: async () => false }));
vi.mock("@/modules/maintenance/data/work-order-access", () => ({ workOrderAccess: async () => ({}), canSeeWorkOrder: () => true }));
vi.mock("@/modules/maintenance/data/work-order-review", () => ({ pmReviewCtx: async () => undefined }));
vi.mock("@/modules/maintenance/data/work-orders", () => ({ workOrderOwnerId: async (_o: string, wo: { createdBy: string }) => wo.createdBy }));
vi.mock("@/modules/report_task/lib/db/report-penalty-requests", () => ({ listPenaltyRequests: async () => [] }));
vi.mock("@/modules/report_task/lib/db/employee-directory", () => ({ directoryOwnerIds: async () => new Set() }));
vi.mock("@/modules/report_task/lib/db/org-store", () => ({ readStore: async () => ({ data: [] }) }));
vi.mock("@/modules/report_task/lib/db/task-cache", () => ({ readTasksCached: async () => ({ tasks: h.tasks }) }));
vi.mock("@/modules/report_task/lib/personal-task", () => ({ isAwaitingReview: (t: { status: string }) => t.status === "done", isOthersPersonalTask: (t: { selfWork?: boolean }) => !!t.selfWork }));
vi.mock("@/modules/report_task/lib/po-board", () => ({ poDueRequestOf: () => null, poResponsibleId: () => null }));
vi.mock("@/modules/requests/lib/data", () => ({
  needsOtAmount: () => false,
  canDecide: (r: { createdBy: string; beneficiaryUserId: string }, v: { userId: string; canApprove: boolean }) => v.canApprove && r.createdBy !== v.userId && r.beneficiaryUserId !== v.userId,
}));
vi.mock("@/modules/requests/lib/db", () => ({
  withRequestsTenant: async (_o: string, fn: (tx: unknown) => unknown) => fn({ moneyPettyTopup: h.table("topup"), moneyPettyCashEntry: h.table("petty") }),
  loadRequests: async (_tx: unknown, orgId: string) => h.requests.filter((r) => r.orgId === orgId),
}));
vi.mock("@/modules/requests/lib/types", () => ({ kindMeta: () => ({ short: "เบิก" }) }));
vi.mock("@/modules/salary/lib/access", () => ({ salaryAccess: async () => ({ canApprove: false }) }));
vi.mock("@/modules/salary/lib/db", () => ({ withSalaryTenant: async () => [] }));

const { listPendingApprovals } = await import("./pending");

const session = { orgId: "org1", userId: "me", roles: [] } as never;
const ids = async () => (await listPendingApprovals(session)).flatMap((g) => g.items.map((i) => i.id));
const req = (id: string, orgId: string, createdBy: string, createdAt = "2026-12-02T00:00:00Z") => ({ id, orgId, createdBy, beneficiaryUserId: createdBy, beneficiaryName: "ก", createdByName: "ก", kind: "expense", code: id, title: "ค่าของ", netAmount: 100, createdAt, updatedAt: createdAt, approverLevel: "hr" });

beforeEach(() => {
  for (const k of Object.keys(h.db)) delete h.db[k];
  h.perms = new Set();
  h.roles = new Set();
  h.requests = [req("new", "org1", "staff"), req("old", "org1", "staff", "2026-12-01T00:00:00Z"), req("mine", "org1", "me"), req("other-org", "org2", "staff")];
  h.db.po = [
    { id: "po1", orgId: "org1", status: "pending", code: "PO1", title: "x", totalPrice: 5, createdAt: new Date(), createdBy: "staff" },
    { id: "po2", orgId: "org2", status: "pending", code: "PO2", title: "x", totalPrice: 5, createdAt: new Date(), createdBy: "staff" },
  ];
  const order = { status: "completed", reviewState: "pending", title: "ซ่อม", assignedTo: null, groupMemberIds: [], createdAt: new Date() };
  h.db.workOrder = [
    { ...order, id: "wo-mine", orgId: "org1", createdBy: "me" },
    { ...order, id: "wo-other", orgId: "org1", createdBy: "someone" },
    { ...order, id: "wo-org2", orgId: "org2", createdBy: "me" },
  ];
  const leave = (orgId: string, e: string, subject: string) => ({ orgId, id: `leave-${orgId}-${e}`, employment_id: e, subject, starts_on: "2026-12-25", ends_on: "2026-12-25", type_name: "ลา", full_name: "ก", sent_at: new Date("2026-12-03") });
  h.leaves = [leave("org1", "e-team", "staff"), leave("org1", "e-me", "me"), leave("org1", "e-outside", "x"), leave("org2", "e-team", "staff")];
  h.tasks = [];
  h.hidePay = false;
  h.wf.mockReset().mockImplementation(async (path: string) => (path === "/me" ? { principal_id: "p-me", display_name: "ฉัน" } : { items: [] }));
});

describe("listPendingApprovals", () => {
  it("คนไม่มีสิทธิ์อนุมัติ เห็นเฉพาะเรื่องที่ตัวเองเป็นเจ้าของเรื่อง", async () => {
    expect(await ids()).toEqual(["wo-mine"]);
  });

  it("คนมีสิทธิ์เห็นของบริษัทตัวเอง ไม่เห็นใบตัวเอง ไม่เห็นคนนอกแผนก เรียงเก่าสุดก่อน", async () => {
    h.perms = new Set(["req", "req.ok", "po", "leave"]);
    expect(await ids()).toEqual(["old", "new", "leave-org1-e-team", "po1", "wo-mine"]);
  });

  it("โมดูลปิด = ไม่มีหัวข้อนั้น", async () => {
    h.perms = new Set(["po"]);
    h.modules = ["hr"];
    expect(await ids()).toEqual([]);
    h.modules = ["hr", "maintenance", "report_task"];
  });

  it("หัวข้อที่โหลดพลาดถูกบอกว่าพลาด หัวข้ออื่นยังขึ้น", async () => {
    h.perms = new Set(["leave", "po"]);
    h.wf.mockRejectedValue(new Error("workforce ล่ม"));
    h.perms.add("emp");
    const groups = await listPendingApprovals(session);
    expect(groups.find((g) => g.key === "correction")).toMatchObject({ failed: true, items: [] });
    expect(groups.find((g) => g.key === "purchase")?.items).toHaveLength(1);
  });

  it("ฝั่งบุคคลตอบ 403 = ไม่ใช่เรื่องของคนนี้ ไม่ขึ้นว่าโหลดพลาด", async () => {
    h.perms = new Set(["emp"]);
    h.wf.mockRejectedValue(Object.assign(new Error("forbidden"), { status: 403 }));
    expect((await listPendingApprovals(session)).filter((g) => g.failed)).toEqual([]);
  });

  it("ยอดเงินที่หน้าเบิกจ่ายซ่อนจากคนนี้ ไม่ขึ้นที่หน้านี้", async () => {
    h.perms = new Set(["req", "req.ok"]);
    h.hidePay = true;
    const g = (await listPendingApprovals(session)).find((x) => x.key === "requests")!;
    expect(g.items.map((i) => i.amount)).toEqual([undefined, undefined]);
  });

  it("ตรวจงาน: เฉพาะงานที่มีสิทธิ์ตรวจ", async () => {
    const task = { status: "done", departmentIds: [], createdAt: "2026-12-01T00:00:00Z", title: "t" };
    h.tasks = [{ ...task, id: "t-mine", assignedById: "me", assigneeIds: ["staff"] }, { ...task, id: "t-other", assignedById: "boss", assigneeIds: ["staff"] }];
    expect(await ids()).toContain("t-mine");
    expect(await ids()).not.toContain("t-other");
  });

  it("ใบขอซื้อไม่มีปุ่มอนุมัติ (ต้องเลือกคนซื้อที่หน้าใบ)", async () => {
    h.perms = new Set(["po"]);
    const po = (await listPendingApprovals(session)).find((g) => g.key === "purchase")!;
    expect(po.items[0]!.action).toBeUndefined();
  });
});
