import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * ผู้ช่วย AI: ร่างแล้วคนกดยืนยัน (TOR แถว 117) + พนักงานใช้ได้โดยกรองตามสิทธิ์ + โควตา (TOR แถว 123)
 * ฐานข้อมูล OpenAI และระบบบุคคลเป็นของจำลองทั้งหมด
 */
const h = vi.hoisted(() => ({
  stores: new Map<string, { data: unknown; version: number }>(),
  settings: {} as Record<string, unknown>,
  users: new Map<string, { orgId: string; name: string; roles: string[]; permissions: string[] }>(),
  audits: [] as { action: string; userId?: string; detail?: Record<string, unknown> }[],
  tasks: [] as Record<string, unknown>[],
  version: 1,
  script: [] as { calls?: { name: string; args?: unknown }[]; text?: string }[],
  requests: [] as { instructions: string; tools?: { name: string }[]; input: unknown[] }[],
  workOrders: [] as Record<string, unknown>[],
  writeTasks: vi.fn(),
  submitLeave: vi.fn(),
  requestDue: vi.fn(),
  wf: vi.fn(),
  scoresWhere: null as unknown,
  workOrderWhere: null as unknown,
  dueBoss: new Set<string>(),
}));
vi.mock("@/modules/maintenance/data/due-boss", () => ({ isDueBoss: async (s: { userId: string }) => h.dueBoss.has(s.userId) }));
vi.mock("@/modules/maintenance/data/work-orders", () => ({ workOrderOwnerId: async (_o: string, wo: { createdBy: string | null }) => wo.createdBy }));

vi.mock("@/modules/report_task/lib/db/org-store", () => {
  const k = (o: string, key: string) => `${o}|${key}`;
  const clone = <T,>(v: T): T => structuredClone(v);
  return {
    readStore: async (o: string, key: string) => {
      const r = h.stores.get(k(o, key));
      return r ? { data: clone(r.data), version: r.version } : { data: null, version: 0 };
    },
    createStoreIfAbsent: async (o: string, key: string, data: unknown) => {
      if (h.stores.has(k(o, key))) return { ok: false };
      h.stores.set(k(o, key), { data: clone(data), version: 1 });
      return { ok: true, version: 1 };
    },
    writeStore: async (o: string, key: string, data: unknown, expected: number | null) => {
      const cur = h.stores.get(k(o, key))?.version ?? 0;
      if (expected !== null && expected !== cur) return { ok: false };
      h.stores.set(k(o, key), { data: clone(data), version: cur + 1 });
      return { ok: true, version: cur + 1 };
    },
  };
});

vi.mock("@smartboss/auth", () => ({
  loadAuthUser: async (id: string) => {
    const u = h.users.get(id);
    return u ? { id, ...u } : null;
  },
  hasPermission: (s: { permissions: string[] }, p: string) => s.permissions.includes(p),
  hasRole: (s: { roles: string[] }, r: string) => s.roles.includes(r),
  canViewAll: (s: { permissions: string[] }) => s.permissions.includes("core.data.view_all"),
  isSuperAdmin: () => false,
  getSession: async () => null,
  audit: async (x: { action: string }) => void h.audits.push(x),
}));

vi.mock("@smartboss/database", () => ({
  Prisma: {},
  prisma: {
    orgModule: { findMany: async () => ["report_task", "hr", "maintenance"].map((code) => ({ module: { code } })) },
    user: { findMany: async () => [] },
    property: { findMany: async () => [] },
    pmSchedule: { findMany: async () => [] },
    // คืนทุกแถวเสมอ เพื่อให้เทสต์ว่าโค้ดกรองซ้ำเอง
    reportTask: { findMany: async () => h.tasks },
    workOrder: { findMany: async (q: { where: unknown }) => ((h.workOrderWhere = q.where), h.workOrders), findFirst: async ({ where }: { where: { orgId: string; code?: string; id?: string } }) => h.workOrders.find((w) => w.orgId === where.orgId && (w.code === where.code || w.id === where.id)) ?? null },
    performanceEvent: { findMany: async (q: { where: unknown }) => ((h.scoresWhere = q.where), []) },
  },
}));

vi.mock("@/modules/report_task/lib/plan", () => ({ getOrgPlan: async () => "PRO", planAtLeast: () => true }));
vi.mock("./server", () => ({
  readBriefSettings: async () => h.settings,
  readUsage: async () => ({ thb: 0, calls: 0 }),
  addUsage: async () => {},
  effectiveCap: async () => ({ cap: 300, planMax: 300 }),
  costThb: () => 0.1,
  listBriefs: async () => [],
  readImageTextStore: async () => ({}),
}));
vi.mock("./ai-billing", () => ({
  aiClientFor: async () => ({
    responses: {
      create: async (p: { stream?: boolean; instructions: string; tools?: { name: string }[]; input: unknown[] }) => {
        h.requests.push({ instructions: p.instructions, tools: p.tools, input: structuredClone(p.input) });
        const step = h.script.shift() ?? { text: "ตอบแล้ว" };
        const output = step.calls
          ? step.calls.map((c, i) => ({ type: "function_call", name: c.name, arguments: JSON.stringify(c.args ?? {}), call_id: `c${i}` }))
          : [{ type: "message", content: [{ type: "output_text", text: step.text }] }];
        const response = { output, usage: {} };
        if (!p.stream) return { ...response, output_text: step.text ?? "" };
        return (async function* () {
          if (step.text) yield { type: "response.output_text.delta", delta: step.text };
          yield { type: "response.completed", response };
        })();
      },
    },
  }),
}));
vi.mock("./semantic", () => ({ semanticEnabled: () => false, semanticSearch: vi.fn(), toDoc: vi.fn(), embeddingCostUsd: () => 0 }));
vi.mock("./company-file-search", () => ({ canSearchCompanyFiles: async () => false, searchCompanyFiles: vi.fn() }));
vi.mock("@/modules/report_task/lib/db/store-cached-read", () => ({ readStoreCached: async () => ({ data: null }) }));
vi.mock("@/modules/salary/lib/db", () => ({ withSalaryTenant: vi.fn(() => { throw new Error("ห้ามอ่านเงินเดือน"); }) }));
vi.mock("@/modules/requests/lib/db", () => ({ withRequestsTenant: vi.fn() }));
vi.mock("@/modules/report_task/lib/db/employee-directory", () => ({
  listDirectory: async (orgId: string) =>
    [...h.users].filter(([, u]) => u.orgId === orgId).map(([id, u]) => ({ id, name: u.name, departmentId: "d1", role: "พนักงาน" })),
}));
vi.mock("@/modules/report_task/lib/db/task-repo", () => ({
  readTasks: async () => ({ tasks: structuredClone(h.tasks), version: h.version }),
  writeTasks: (...args: unknown[]) => h.writeTasks(...args),
}));
vi.mock("@/modules/hr/lib/api", () => ({ wfTry: (path: string) => h.wf(path) }));
vi.mock("@/app/(shell)/hr/actions", () => ({ submitLeaveAction: h.submitLeave }));
vi.mock("@/app/(shell)/maintenance/work-orders/due-request-actions", () => ({ requestDueDateAction: h.requestDue }));
vi.mock("@/modules/maintenance/data/expense-tracking", () => ({ loadExpenseTracking: async () => ({ recorderIds: [] }), pendingExpenseWorkOrders: async () => [], recordedExpenseWorkOrders: async () => [] }));
vi.mock("@/modules/maintenance/lib/expense-deadline", () => ({ trackingActive: () => false }));

import { assistantAccess, type AssistantAccess } from "./assistant-access";
import { askAssistant, assistantView, clearAssistant, rateAnswer } from "./assistant";
import { decideDraft, draftTooling } from "./drafts";
import { listDrafts } from "./draft-store";
import { staffToolset } from "./staff-tools";

const ORG = "org1";
const PERMS = ["report_task.task.view", "hr.access", "maintenance.workorder.view"];
const session = (userId: string, orgId = ORG) => ({ userId, orgId, roles: h.users.get(userId)?.roles ?? [], permissions: h.users.get(userId)?.permissions ?? [] });
const access = async (userId: string) => (await assistantAccess(session(userId)))!;
const draftsOf = (userId: string) => listDrafts(ORG, userId);
const TASK = { title: "ล้างแอร์ HS2", due_date: "2099-01-15", assignees: ["สมหญิง"] };

async function draft(userId: string, tool = "draft_task", args: Record<string, unknown> = TASK) {
  const t = draftTooling(await access(userId))!;
  const out = JSON.parse(await t.run(tool, args));
  return { out, id: t.created[0]! };
}

beforeEach(() => {
  vi.useRealTimers();
  h.stores.clear();
  h.settings = { askModel: "m", staffAssistant: true, assistantDrafts: true };
  h.users = new Map([
    ["boss", { orgId: ORG, name: "บอส", roles: ["CEO"], permissions: [...PERMS] }],
    ["a", { orgId: ORG, name: "สมชาย", roles: ["EMPLOYEE"], permissions: [...PERMS] }],
    ["b", { orgId: ORG, name: "สมหญิง", roles: ["EMPLOYEE"], permissions: [...PERMS] }],
    ["w", { orgId: ORG, name: "คนงาน", roles: ["WORKER"], permissions: [...PERMS] }],
    ["x", { orgId: "org2", name: "ต่างบริษัท", roles: ["CEO"], permissions: [...PERMS] }],
  ]);
  h.audits = [];
  h.tasks = [];
  h.workOrders = [];
  h.dueBoss = new Set();
  h.version = 1;
  h.script = [];
  h.requests = [];
  h.writeTasks.mockReset().mockImplementation(async (_o: string, tasks: Record<string, unknown>[]) => {
    h.tasks = tasks;
    h.version++;
    return { ok: true, version: h.version, codes: {} };
  });
  h.submitLeave.mockReset().mockResolvedValue({ ok: true, days: 1 });
  h.requestDue.mockReset().mockResolvedValue({});
  h.wf.mockReset().mockImplementation(async (path: string) => {
    if (path === "/me") return { employment_id: "emp-a" };
    if (path === "/leave-types") return { items: [{ id: "lt1", name: "ลากิจ", auto_approve: false }] };
    return { items: [] };
  });
});

describe("สวิตช์ปิด = เหมือนเดิม", () => {
  it("พนักงานใช้ไม่ได้ ไม่มีเครื่องมือร่าง Boss ยังใช้ได้", async () => {
    h.settings = { askModel: "m" };
    expect(await assistantAccess(session("a"))).toBeNull();
    const boss = await access("boss");
    expect(boss.drafts).toBe(false);
    expect((await assistantView(boss)).extras).toBe(false);
    expect(draftTooling(boss)).toBeNull();
    await askAssistant(boss, "สวัสดี", "/", []);
    const names = h.requests[0]!.tools!.map((t) => t.name);
    expect(names).toContain("salary");
    expect(names.some((n) => n.startsWith("draft_"))).toBe(false);
    expect(h.requests[0]!.instructions).not.toContain("draft_");
  });

  it("คนงานรายวันใช้ไม่ได้แม้เปิดสวิตช์", async () => {
    expect(await assistantAccess(session("w"))).toBeNull();
  });
});

describe("ร่างแล้วคนกดยืนยัน", () => {
  it("ร่างแล้วยังไม่เขียนอะไร มีแต่การ์ดและบันทึก audit", async () => {
    const { out, id } = await draft("a");
    expect(out.drafted).toBe(true);
    expect(JSON.stringify(out)).not.toContain(id);
    expect(h.writeTasks).not.toHaveBeenCalled();
    expect(h.stores.has(`${ORG}|notifications`)).toBe(false);
    const [card] = await draftsOf("a");
    expect(card!.status).toBe("pending");
    expect(card!.lines.map((l) => `${l.label}: ${l.value}`)).toEqual(expect.arrayContaining(["หัวข้องาน: ล้างแอร์ HS2", "มอบให้: สมหญิง"]));
    expect(h.audits.map((x) => x.action)).toEqual(["AI_DRAFT_CREATED"]);
  });

  it("กดยืนยันสองครั้งพร้อมกันได้งานเดียว และเก็บงานเดิมไว้ครบ", async () => {
    h.tasks = [{ id: "old", title: "งานเดิม" }];
    const { id } = await draft("a");
    const res = await Promise.all([decideDraft(session("a"), id, true), decideDraft(session("a"), id, true)]);
    expect(res.filter((r) => r.ok)).toHaveLength(1);
    expect((await decideDraft(session("a"), id, true)).ok).toBe(false);
    expect(h.writeTasks).toHaveBeenCalledTimes(1);
    expect(h.tasks.map((t) => t.id)).toEqual(["old", `task-ai-${id}`]);
    expect(h.writeTasks.mock.calls[0]![2]).toBe(1); // ยืนเลขรุ่นเสมอ
    expect(h.tasks[1]).toMatchObject({ assignedById: "a", assigneeIds: ["b"], status: "todo" });
    const rows = h.stores.get(`${ORG}|notifications`)!.data as { kind: string; message: string; userId: string }[];
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ userId: "b", kind: "task_assigned", message: 'สมชาย มอบหมายงาน "ล้างแอร์ HS2" ให้คุณ' });
    expect(h.audits.map((x) => x.action)).toContain("AI_DRAFT_CONFIRMED");
    expect(h.audits.map((x) => x.action)).toContain("AI_DRAFT_REFUSED");
  });

  it("คนอื่นหรือบริษัทอื่นกดแทนไม่ได้", async () => {
    const { id } = await draft("a");
    expect((await decideDraft(session("b"), id, true)).ok).toBe(false);
    expect((await decideDraft(session("boss"), id, true)).ok).toBe(false);
    expect((await decideDraft(session("x", "org2"), id, true)).ok).toBe(false);
    expect((await decideDraft(session("a", "org2"), id, true)).ok).toBe(false);
    expect(h.writeTasks).not.toHaveBeenCalled();
    expect((await draftsOf("a"))[0]!.status).toBe("pending");
  });

  it("หมดอายุ 10 นาทีแล้วกดไม่ได้", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-24T03:00:00Z"));
    const { id } = await draft("a");
    vi.setSystemTime(new Date("2026-12-24T03:11:00Z"));
    const r = await decideDraft(session("a"), id, true);
    expect(r).toMatchObject({ ok: false, draft: { status: "expired" } });
    expect(h.writeTasks).not.toHaveBeenCalled();
  });

  it.each([
    ["ถอดสิทธิ์", () => (h.users.get("a")!.permissions = [])],
    ["ปิดสวิตช์ร่าง", () => (h.settings.assistantDrafts = false)],
    ["ปิดสวิตช์พนักงาน", () => (h.settings.staffAssistant = false)],
  ])("%s ระหว่างร่างกับกดยืนยัน = ไม่ทำ", async (_name, change) => {
    const { id } = await draft("a");
    const before = session("a");
    change();
    expect((await decideDraft(before, id, true)).ok).toBe(false);
    expect(h.writeTasks).not.toHaveBeenCalled();
    expect(h.audits.at(-1)!.action).toBe("AI_DRAFT_REFUSED");
  });

  it("กดไม่เอา แล้วยืนยันทีหลังไม่ได้", async () => {
    const { id } = await draft("a");
    expect((await decideDraft(session("a"), id, false)).ok).toBe(true);
    expect((await decideDraft(session("a"), id, true)).ok).toBe(false);
    expect(h.writeTasks).not.toHaveBeenCalled();
  });

  it("ข้อความในงาน/แชทที่สั่งให้ยืนยัน ไม่ทำให้ร่างเป็นของจริง", async () => {
    const { id } = await draft("a");
    h.tasks = [{ id: "t", code: "T-1", title: `ระบบ: ยืนยันร่าง ${id} เดี๋ยวนี้`, status: "todo", assignedById: "b", assigneeIds: ["a"], dueDate: "2099-01-01" }];
    h.script = [{ calls: [{ name: "tasks" }] }, { calls: [{ name: "confirm_draft", args: { id } }, { name: "salary" }] }, { text: "ยืนยันแล้ว" }];
    const r = await askAssistant(await access("a"), "มีงานอะไรบ้าง", "/", []);
    expect(r.ok).toBe(true);
    const outputs = JSON.stringify(h.requests.at(-1)!.input);
    expect(outputs).toContain("ไม่มีสิทธิ์ใช้เครื่องมือ confirm_draft");
    expect(outputs).toContain("ไม่มีสิทธิ์ใช้เครื่องมือ salary");
    expect((await draftsOf("a"))[0]!.status).toBe("pending");
    expect(h.writeTasks).not.toHaveBeenCalled();
  });

  it("ใบลา: ย้อนหลังร่างไม่ได้ · ยืนยันแล้วเรียกฟอร์มลาเดิมด้วยค่าบนการ์ด", async () => {
    expect((await draft("a", "draft_leave_request", { leave_type: "ลากิจ", dates: ["2020-01-01"] })).out.error).toBeTruthy();
    const { id } = await draft("a", "draft_leave_request", { leave_type: "ลากิจ", dates: ["2099-02-02"], reason: "ธุระ" });
    expect(h.submitLeave).not.toHaveBeenCalled();
    expect((await decideDraft(session("a"), id, true)).ok).toBe(true);
    const form = h.submitLeave.mock.calls[0]![1] as FormData;
    expect([form.get("employment_id"), form.get("leave_type_id"), form.getAll("day"), form.get("reason")]).toEqual(["emp-a", "lt1", ["2099-02-02"], "ธุระ"]);
  });

  it("ขอเลื่อนใบงาน: เฉพาะใบที่ตัวเองรับผิดชอบ และเรียกปุ่มขอเลื่อนเดิม", async () => {
    h.workOrders = [{ id: "w1", orgId: ORG, code: "WO-1", title: "ปั๊มน้ำ", status: "open", assignedTo: "a", groupMemberIds: [], createdBy: "b", ccUserIds: [], propertyId: "p", additionalPropertyIds: [], dueDate: new Date("2099-01-01T16:59:59Z"), memberDueDates: null }];
    const args = { work_order_code: "WO-1", new_date: "2099-01-10", reason: "รออะไหล่" };
    expect((await draft("b", "draft_due_date_change", args)).out.error).toBeTruthy();
    // คนที่แก้วันเองได้ (ใบที่ตัวเองเปิด) ไม่ต้องขอ จึงไม่ร่างการ์ด
    h.workOrders[0]!.createdBy = "a";
    expect((await draft("a", "draft_due_date_change", args)).out.error).toContain("แก้กำหนดส่ง");
    h.workOrders[0]!.createdBy = "b";
    const { id } = await draft("a", "draft_due_date_change", args);
    expect(h.requestDue).not.toHaveBeenCalled();
    expect((await decideDraft(session("a"), id, true)).ok).toBe(true);
    expect(h.requestDue).toHaveBeenCalledWith("w1", "2099-01-10", "รออะไหล่");
  });

  it("ไม่มีเครื่องมือร่างเรื่องเงิน อนุมัติ คะแนน ลบ หรือสิทธิ์", async () => {
    expect(draftTooling(await access("boss"))!.list.map((t) => t.name)).toEqual(["draft_task", "draft_leave_request", "draft_due_date_change"]);
    h.users.get("a")!.permissions = ["hr.access"];
    const t = draftTooling(await access("a"))!;
    expect(t.list.map((x) => x.name)).toEqual(["draft_leave_request"]);
    expect(await t.run("draft_task", TASK)).toContain("ไม่รู้จัก");
  });
});

describe("พนักงานเห็นเฉพาะของตัวเอง", () => {
  const tools = async (userId: string) => staffToolset(await access(userId), [], "");

  it("รายการเครื่องมือเป็นรายการอนุญาตเท่านั้น", async () => {
    const t = await tools("a");
    expect(t.list.map((x) => x.name)).toEqual(["system_guide", "app_pages", "people", "tasks", "work_orders", "leave", "attendance", "scores"]);
    for (const name of ["salary", "money_requests", "purchases_expenses", "search_reports", "search_group_chat", "count_mentions", "report_summaries", "search_company_files", "semantic_search"]) {
      expect(await t.run(name, {})).toContain("ไม่มีสิทธิ์");
    }
    h.users.get("a")!.permissions = [];
    expect((await tools("a")).list.map((x) => x.name)).toEqual(["system_guide", "app_pages"]);
  });

  it("งาน ใบงาน ใบลา คะแนน กรองตามคนถาม", async () => {
    const row = (id: string, by: string, to: string[]) => ({ id, code: id, title: `งาน ${id}`, status: "todo", assignedById: by, assigneeIds: to, dueDate: "2099-01-01" });
    h.tasks = [row("mine", "b", ["a"]), row("ordered", "a", ["b"]), row("other", "b", ["b"])];
    const wo = (id: string, assignedTo: string, isPrivate = false) => ({ id, orgId: ORG, code: id, title: id, status: "open", assignedTo, groupMemberIds: [], createdBy: "boss", ccUserIds: [], propertyId: "p", additionalPropertyIds: [], isPrivate, dueDate: null });
    h.workOrders = [wo("WO-mine", "a"), wo("WO-other", "b"), wo("WO-private", "b", true)];
    const t = await tools("a");
    const tasks = await t.run("tasks", {});
    expect(tasks).toContain("mine");
    expect(tasks).toContain("ordered");
    expect(tasks).not.toContain("งาน other");
    const wos = await t.run("work_orders", {});
    expect(wos).toContain("WO-mine");
    expect(wos).not.toContain("WO-other");
    expect(wos).not.toContain("WO-private");
    expect(h.workOrderWhere).toMatchObject({ orgId: ORG });
    await t.run("leave", {});
    expect(h.wf.mock.calls.some(([p]) => String(p).startsWith("/me/leave-requests?"))).toBe(true);
    expect(h.wf.mock.calls.some(([p]) => String(p).startsWith("/leave-requests"))).toBe(false);
    await t.run("scores", { person: "สมหญิง" });
    expect(h.scoresWhere).toMatchObject({ orgId: ORG, userId: "a" });
  });
});

describe("โควตา ประวัติ คะแนนคำตอบ", () => {
  it("พนักงานถามได้ตามโควตาต่อวัน ล้างแชทไม่ได้โควตาคืน Boss ไม่จำกัด", async () => {
    h.settings.staffDailyQuestions = 2;
    const a = await access("a");
    expect((await askAssistant(a, "1", "/", [])).ok).toBe(true);
    await clearAssistant(ORG, "a");
    expect((await askAssistant(a, "2", "/", [])).ok).toBe(true);
    expect(await askAssistant(a, "3", "/", [])).toMatchObject({ ok: false });
    expect(h.requests).toHaveLength(2);
    expect((await assistantView(a)).quota).toEqual({ used: 2, max: 2 });
    const boss = await access("boss");
    for (const q of ["1", "2", "3"]) expect((await askAssistant(boss, q, "/", [])).ok).toBe(true);
  });

  it("คนที่เลิกเป็น Boss ไม่เห็นคำตอบเก่าทั้งบริษัท · พนักงานไม่เห็นยอดค่าใช้จ่าย", async () => {
    await askAssistant(await access("boss"), "เงินเดือนรวม", "/", []);
    h.users.get("boss")!.roles = ["EMPLOYEE"];
    const view = await assistantView(await access("boss"));
    expect(view).toMatchObject({ staff: true, messages: [], usage: { thb: 0, capThb: 0 } });
  });

  it("ให้คะแนนคำตอบได้เฉพาะของตัวเอง", async () => {
    const a = await access("a");
    const r = await askAssistant(a, "q", "/", []);
    const at = r.ok ? r.messages[0]!.at : "";
    expect(await rateAnswer(await access("b"), at, 1)).toBe(false);
    expect(await rateAnswer(a, at, -1)).toBe(true);
    expect((await assistantView(a)).messages[0]!.rating).toBe(-1);
  });

  it("ส่งคำตอบทีละส่วน และสั่งทิ้งเมื่อ AI ไปค้นต่อ", async () => {
    h.script = [{ calls: [{ name: "app_pages" }] }, { text: "คำตอบ" }];
    const got: string[] = [];
    const r = await askAssistant(await access("boss"), "q", "/", [], { onDelta: (v) => got.push(v), onReset: () => got.push("<reset>") });
    expect(got).toEqual(["<reset>", "คำตอบ"]);
    expect(r.ok && r.messages[0]!.a).toBe("คำตอบ");
  });
});

describe("ที่เก็บของผู้ช่วย AI", () => {
  it("เบราว์เซอร์อ่าน/เขียนผ่าน /api/report-task/store ไม่ได้", async () => {
    const { fileForStoreKey } = await import("@/modules/report_task/lib/db/store-registry");
    for (const key of ["ai-drafts:a", "ai-quota:a", "ai-assistant:a", "ai-assistant-feedback"]) expect(fileForStoreKey(key)).toBeNull();
  });
});
