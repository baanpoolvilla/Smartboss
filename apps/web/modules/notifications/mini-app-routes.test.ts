// TOR แถว 37/67: เส้น /api/m ใหม่ของ LINE Mini App — ต้องมีเซสชัน เห็นเฉพาะของตัวเอง ใช้กติกาเดิมของเว็บ
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  session: null as any,
  perms: new Set<string>(),
  worker: false,
  employment: "emp-me" as string | null,
  leave: [] as Record<string, unknown>[],
  leaveResult: { ok: true, days: 2 } as any,
  tasks: [] as any[],
  orders: [] as any[],
  rows: [] as any[],
  core: [] as any[],
  requests: [] as any[],
  viewer: null as any,
  orgs: [] as string[],
  coreRead: [] as string[],
  written: [] as any[],
}));

vi.mock("server-only", () => ({}));
vi.mock("@smartboss/auth", () => ({
  getSession: async () => h.session,
  requireOrg: async () => h.session,
  hasPermission: (_s: unknown, p: string) => h.perms.has(p),
}));
vi.mock("@/lib/worker-role", () => ({ isWorkerUser: async () => h.worker }));
vi.mock("@/lib/ceo-title", () => ({ ceoTitle: async () => "Boss" }));
vi.mock("@/lib/notification-prefs", async () => {
  const { DEFAULT_PREFS } = await import("@/modules/notifications/prefs");
  return { getNotificationPrefs: async () => DEFAULT_PREFS };
});
vi.mock("@/app/(shell)/hr/actions", () => ({
  submitLeaveAction: async (_p: unknown, f: FormData) => {
    h.leave.push({ emp: f.get("employment_id"), type: f.get("leave_type_id"), days: f.getAll("day"), reason: f.get("reason") });
    return h.leaveResult;
  },
}));
vi.mock("@/modules/hr/lib/api", () => ({
  wfFetch: async () => ({ employment_id: h.employment }),
  WorkforceError: class extends Error {},
  WorkforceUnavailableError: class extends Error {},
}));
vi.mock("@/modules/report_task/lib/db/employee-directory", () => ({ listDirectory: async () => [{ id: "boss", name: "สมชาย" }] }));
vi.mock("@/modules/report_task/lib/db/maintenance-board", () => ({ listMaintenanceBoardItems: async () => h.orders }));
vi.mock("@/modules/report_task/lib/db/task-cache", () => ({ readTasksCached: async (org: string) => (h.orgs.push(org), { tasks: h.tasks, version: 1 }) }));
vi.mock("@/modules/report_task/lib/db/store-read", () => ({ readStorePayload: async (org: string) => (h.orgs.push(org), { payload: h.rows, version: 1 }) }));
vi.mock("@/modules/report_task/lib/db/org-store", () => ({
  writeOwnNotifications: async (org: string, user: string, items: any[], version: unknown) => (h.written.push({ org, user, items, version }), { ok: true, version: 2 }),
}));
vi.mock("@/modules/maintenance/data/notify", () => ({
  listNotifications: async () => h.core,
  markAllRead: async (u: string) => void h.coreRead.push(`${u}:all`),
  markRead: async (u: string, id: string) => void h.coreRead.push(`${u}:${id}`),
}));
vi.mock("@/modules/requests/lib/data", () => ({ listVisibleRequests: async (org: string, viewer: any) => (h.orgs.push(org), (h.viewer = viewer), h.requests) }));
vi.mock("@/modules/requests/lib/holders", () => ({ isPettyHolder: async () => true }));
vi.mock("@/modules/salary/lib/access", () => ({ salaryAccess: async () => ({ canEdit: false }) }));

import * as leave from "@/app/api/m/leave/route";
import * as notices from "@/app/api/m/notifications/route";
import * as requests from "@/app/api/m/requests/route";
import * as tasks from "@/app/api/m/tasks/route";
import { REPORT_TASK_PERMS } from "@/modules/report_task/permissions";
import { REQ_PERMS } from "@/modules/requests/permissions";

const post = (body: unknown) => new Request("http://x/", { method: "POST", body: JSON.stringify(body) });
const today = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
const now = new Date().toISOString();

beforeEach(() => {
  h.session = { userId: "me", orgId: "org-1", roles: [], permissions: [] };
  h.perms = new Set([REPORT_TASK_PERMS.taskView, ...Object.values(REQ_PERMS)]);
  h.worker = false;
  h.employment = "emp-me";
  h.leaveResult = { ok: true, days: 2 };
  for (const list of [h.leave, h.tasks, h.orders, h.rows, h.core, h.requests, h.orgs, h.coreRead, h.written]) list.length = 0;
});

it("ไม่มีเซสชัน หรือไม่สังกัดบริษัท = 401 ทุกเส้น และไม่แตะข้อมูล", async () => {
  for (const session of [null, { userId: "me", orgId: null, roles: [] }]) {
    h.session = session;
    const all = await Promise.all([tasks.GET(), requests.GET(), notices.GET(), notices.POST(post({ all: true })), leave.POST(post({ leaveTypeId: "t", days: [today] }))]);
    expect(all.map((r) => r.status)).toEqual([401, 401, 401, 401, 401]);
  }
  expect([...h.orgs, ...h.coreRead, ...h.leave, ...h.written]).toEqual([]);
});

describe("งานของฉัน", () => {
  const task = (id: string, o: object = {}) => ({ id, title: id, description: "", status: "todo", assigneeIds: ["me"], assignedById: "boss", dueDate: `${today}T00:00:00.000Z`, checklist: [], ...o });

  it("เฉพาะของฉันที่ยังไม่เสร็จ ใช้กำหนดส่งของฉันเอง ไม่ส่งเช็คลิสต์ของคนอื่น", async () => {
    h.tasks.push(
      task("today"),
      task("others", { assigneeIds: ["x"] }),
      task("done", { status: "done" }),
      task("group", { assigneeIds: ["me", "x"], assigneeDueDates: { me: "2020-01-01T00:00:00.000Z" }, checklist: [{ id: "1", text: "ฉัน", done: false, ownerId: "me" }, { id: "2", text: "เขา", done: false, ownerId: "x" }, { id: "3", text: "ร่วม", done: true, shared: true }] }),
      task("part", { assigneeIds: ["me", "x"], completedAssigneeIds: ["me"], dueDate: "2020-01-01T00:00:00.000Z" }),
    );
    const { items } = await (await tasks.GET()).json();
    expect(items.map((t: any) => [t.id, t.overdue])).toEqual([["group", true], ["today", false], ["part", false]]);
    expect(items[0].checklist.map((c: any) => c.text)).toEqual(["ฉัน", "ร่วม"]);
    expect(items[1]).toMatchObject({ from: "สมชาย", due: today, link: "/report-task/tasks?task=today" });
    expect(h.orgs).toEqual(["org-1"]);
  });

  it("ใบงานซ่อม: ที่ฉันทำ อยู่ในทีม หรือฉันต้องบันทึกค่าใช้จ่าย — ไม่รวมใบที่แค่เห็น", async () => {
    const wo = (id: string, o: object) => ({ kind: "wo", id, code: id, title: id, column: "todo", statusLabel: "รอ", dueDate: null, overdue: false, assigneeId: "x", responsibleId: "x", place: "บ้าน", href: `/w/${id}`, ...o });
    h.orders.push(wo("mine", { assigneeId: "me" }), wo("team", { groupMemberIds: ["me"] }), wo("seen", { involvedIds: ["me"] }), wo("closed", { assigneeId: "me", column: "done" }), wo("cost", { column: "done", expensePending: true, responsibleId: "me" }), wo("po", { kind: "po", assigneeId: "me" }));
    const { items } = await (await tasks.GET()).json();
    expect(items.map((t: any) => t.id)).toEqual(["mine", "team", "cost"]);
  });

  it("ไม่มีสิทธิ์ดูงาน = ไม่อ่านข้อมูลเลย", async () => {
    h.perms.clear();
    h.tasks.push(task("a"));
    expect(await (await tasks.GET()).json()).toEqual({ canView: false, items: [] });
    expect(h.orgs).toEqual([]);
  });
});

describe("ลงวันหยุด", () => {
  it("ใช้เลขพนักงานของตัวเองเสมอ ไม่เชื่อที่ส่งมาจากเครื่อง · วันซ้ำนับครั้งเดียว", async () => {
    const res = await leave.POST(post({ leaveTypeId: "t", days: ["2027-01-05", "2027-01-04", "2027-01-05"], reason: " ธุระ ", employment_id: "emp-other", employmentId: "emp-other" }));
    expect(h.leave).toEqual([{ emp: "emp-me", type: "t", days: ["2027-01-04", "2027-01-05"], reason: "ธุระ" }]);
    expect(await res.json()).toEqual({ ok: true, requested: 2, submitted: 2, lateNoticeDates: [] });
  });

  it("คนงาน / ยังไม่ผูกทะเบียน / วันที่ไม่มีจริง / กติกาไม่ผ่าน = ไม่ลง และบอกเหตุผล", async () => {
    h.worker = true;
    expect((await leave.POST(post({ leaveTypeId: "t", days: [today] }))).status).toBe(403);
    h.worker = false;
    h.employment = null;
    expect((await leave.POST(post({ leaveTypeId: "t", days: [today] }))).status).toBe(409);
    h.employment = "emp-me";
    for (const days of [["2027-02-30"], [], ["x"]]) expect((await leave.POST(post({ leaveTypeId: "t", days }))).status).toBe(400);
    expect(h.leave).toEqual([]);
    h.leaveResult = { error: "สิทธิ์หมดแล้ว" };
    const res = await leave.POST(post({ leaveTypeId: "t", days: [today] }));
    expect([res.status, await res.json()]).toEqual([422, { error: "สิทธิ์หมดแล้ว" }]);
  });
});

describe("คำขอเงินของฉัน", () => {
  const row = (id: string, o: object = {}) => ({ id, code: id, kind: "expense", status: "pending", title: id, detail: "", beneficiaryUserId: "me", beneficiaryKind: "staff", createdBy: "me", createdAt: now, workDate: today, amount: 100, netAmount: 100, paidTotal: 0, payments: [], lines: [], approverLevel: "hr", needCeo: false, firstDecidedAt: null, clearStatus: null, deductAmount: 0, deductedAt: null, decisionNote: null, firstDecisionNote: null, ...o });

  it("ผู้อนุมัติก็เห็นเฉพาะของตัวเองที่นี่ · OT ที่ลงให้คนอื่นไม่เห็นยอด", async () => {
    h.requests.push(row("a"), row("ot", { kind: "ot", beneficiaryUserId: "x", createdAt: "2020-01-01T00:00:00Z" }));
    const data = await (await requests.GET()).json();
    expect(h.viewer).toMatchObject({ userId: "me", canApprove: false, canApproveCeo: false, canPay: false, isPettyHolder: false, canViewAll: false });
    expect(data.items.map((r: any) => [r.id, r.amount])).toEqual([["a", 100], ["ot", null]]);
    expect(data.items[0].status).toContain("รอ");
    expect(h.orgs).toEqual(["org-1"]);
  });

  it("ไม่มีสิทธิ์เบิกจ่าย / เป็นคนงาน", async () => {
    h.perms.clear();
    h.worker = true;
    expect(await (await requests.GET()).json()).toEqual({ canLeave: false, canMoney: false, items: [] });
    expect(h.orgs).toEqual([]);
  });
});

describe("แจ้งเตือน", () => {
  const n = (id: string, o: object = {}) => ({ id, userId: "me", byUserId: "x", message: `มอบหมายงาน ${id}`, createdAt: now, read: false, ...o });

  it("รวมสองที่เก็บ ตัดงานที่ถูกลบ/โพสต์ห้อง/ของคนอื่น · ยังไม่อ่านขึ้นก่อน", async () => {
    h.tasks.push({ id: "t1", dueDateRequests: [] });
    h.rows.push(n("a", { taskId: "t1", link: "/report-task/tasks?task=t1" }), n("gone", { taskId: "deleted" }), n("room", { kind: "room_post" }), n("other", { userId: "x" }), n("old", { read: true }));
    h.core.push({ id: "c1", type: "work_order", title: "ใบงานใหม่", body: null, referenceId: "wo1", createdAt: new Date("2020-01-01"), readAt: null });
    const data = await (await notices.GET()).json();
    expect(data.items.map((x: any) => x.id)).toEqual(["rt:a", "mt:c1", "rt:old"]);
    expect(data.unread).toBe(2);
    expect(data.items[1].link).toContain("wo1");
  });

  it("ลิงก์นอกเว็บหรือสคริปต์ที่คนอื่นใส่มา = ไม่มีลิงก์", async () => {
    for (const [i, link] of ["javascript:alert(1)", "//evil.com", "/\\evil.com", "https://evil.com", "/chat"].entries()) h.rows.push(n(`l${i}`, { link }));
    const { items } = await (await notices.GET()).json();
    expect(items.map((x: any) => x.link)).toEqual([null, null, null, null, "/chat"]);
  });

  it("อ่านแล้ว: เขียนจากแถวที่เก็บอยู่ของตัวเองเท่านั้น · id ของคนอื่นไม่มีผล", async () => {
    h.rows.push(n("a"), n("b"), n("other", { userId: "x" }));
    await notices.POST(post({ id: "rt:other" }));
    expect(h.written).toEqual([]);
    await notices.POST(post({ id: "rt:a", message: "ปลอม" }));
    expect(h.written).toEqual([{ org: "org-1", user: "me", items: [{ ...n("a"), read: true }], version: null }]);
    await notices.POST(post({ id: "mt:c1" }));
    await notices.POST(post({ all: true }));
    expect(h.coreRead).toEqual(["me:c1", "me:all"]);
    expect(h.written[1].items.map((x: any) => x.id)).toEqual(["a", "b"]);
    expect(h.rows[0].read).toBe(false); // ก้อนที่จำร่วมกันทั้งบริษัท ห้ามแก้ตรง ๆ
    expect((await notices.POST(post({}))).status).toBe(400);
  });
});
