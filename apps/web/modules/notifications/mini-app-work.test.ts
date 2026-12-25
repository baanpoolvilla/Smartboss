// TOR แถว 37/67/40: เดินงาน ส่งรายงาน ยื่นคำขอเงิน จาก Mini App — ใช้ store และ route บันทึกตัวจริงของเว็บ จำลองแค่ชั้นฐานข้อมูล
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  session: null as any,
  perms: new Set<string>(),
  worker: false,
  orgs: {} as Record<string, { tasks: any[]; version: number; store: Record<string, { data: any; version: number }> }>,
  conflicts: 0,
  calls: [] as any[],
  actionResult: null as any,
}));

const org = (id: string) => (h.orgs[id] ??= { tasks: [], version: 1, store: {} });
const read = (orgId: string, key: string) => ({ data: structuredClone(org(orgId).store[key]?.data ?? null), version: org(orgId).store[key]?.version ?? 0 });

vi.mock("server-only", () => ({}));
vi.mock("@smartboss/auth", () => ({
  getSession: async () => h.session,
  requireOrg: async () => h.session,
  hasPermission: (_s: unknown, p: string) => h.perms.has(p),
  isSuperAdmin: () => false,
  audit: async () => {},
}));
vi.mock("@/lib/worker-role", () => ({ isWorkerUser: async () => h.worker }));
vi.mock("@/modules/report_task/lib/db/employee-directory", () => ({
  listDirectory: async () => [
    { id: "me", name: "ฉัน", role: "member", departmentId: "d" },
    { id: "boss", name: "หัวหน้า", role: "member", departmentId: "d" },
    { id: "x", name: "คนอื่น", role: "member", departmentId: "d" },
  ],
  saveDirectoryProfiles: async () => {},
  isDirectoryOwner: async () => false,
}));
vi.mock("@/modules/report_task/lib/db/departments", () => ({ listDepartmentsWithOverlay: async () => [], saveDepartmentOverlay: async () => {} }));
vi.mock("@/modules/report_task/lib/db/task-repo", () => ({
  readTasks: async (o: string) => ({ tasks: structuredClone(org(o).tasks), version: org(o).version }),
  writeTasks: async (o: string, tasks: any[], expected: number) => {
    if (h.conflicts > 0) (h.conflicts--, org(o).version++);
    if (expected !== org(o).version) return { ok: false, currentVersion: org(o).version };
    org(o).tasks = structuredClone(tasks);
    return { ok: true, version: ++org(o).version, codes: {} };
  },
  clearTasks: async () => {},
}));
vi.mock("@/modules/report_task/lib/db/task-cache", () => ({ readTasksJson: async () => ({}) }));
vi.mock("@/modules/report_task/lib/db/org-store", () => {
  const write = (o: string, key: string, data: unknown, expected: number | null) => {
    if (h.conflicts > 0 && key === "report-feed") (h.conflicts--, org(o).store[key]!.version++);
    const current = org(o).store[key]?.version ?? 0;
    if (expected !== null && expected !== current) return { ok: false, currentVersion: current };
    org(o).store[key] = { data: structuredClone(data), version: current + 1 };
    return { ok: true, version: current + 1 };
  };
  return {
    isValidStoreKey: () => true,
    readStore: async (o: string, key: string) => read(o, key),
    readStoreVersion: async (o: string, key: string) => read(o, key).version,
    writeStore: async (o: string, key: string, data: unknown, expected: number | null) => write(o, key, data, expected),
    writeOwnNotifications: async (o: string, _u: string, items: any[]) => write(o, "notifications", [...items, ...(read(o, "notifications").data ?? [])], null),
    removeNotificationsFor: async () => {},
  };
});
vi.mock("@/modules/report_task/lib/db/store-read", () => ({
  DEPARTMENTS_KEY: "departments",
  DIRECTORY_KEY: "directory",
  LEAVE_TYPE_CATALOG_KEY: "leave-type-catalog",
  NOTIFICATIONS_KEY: "notifications",
  WORKFORCE_KEYS: new Set(["leaves", "holidays", "overtime"]),
  isFixedVersionKey: () => false,
  readStorePayload: async (_o: string, _u: string, key: string) => ({ payload: key === "holidays" ? { holidays: [] } : [], version: 1 }),
}));
vi.mock("@/modules/chat/data/task-cards", () => ({ removeMeetingCards: async () => {}, syncMeetingCards: async () => {} }));
vi.mock("@/modules/chat/data/project-room", () => ({ forgetProjectRooms: () => {} }));
vi.mock("@/modules/report_task/lib/server/meeting-reminder-reset", () => ({ resetRemindersForMovedMeetings: async () => {} }));
vi.mock("@/modules/report_task/lib/db/report-feed-performance", () => ({ recordReportStickerEvents: async () => {}, refundDeletedReportRoundEvents: async () => {} }));
vi.mock("@/modules/report_task/lib/boss-brief/instant-review", () => ({ reviewNewReports: async () => {} }));
vi.mock("@/lib/data-api/read", () => ({ readData: async () => h.actionResult }));
vi.mock("@/modules/requests/actions", () => ({
  createRequestAction: async (input: any) => (h.calls.push(input), h.actionResult),
  previewRequestAction: async (input: any) => (h.calls.push(input), h.actionResult),
  uploadFilesAction: async (form: FormData) => (h.calls.push(form.getAll("file").length), h.actionResult),
}));

import { runInStores } from "@/app/api/m/_lib/stores";
import * as access from "@/app/api/m/access/route";
import * as reports from "@/app/api/m/reports/route";
import * as files from "@/app/api/m/requests/files/route";
import * as money from "@/app/api/m/requests/new/route";
import * as act from "@/app/api/m/tasks/act/route";
import { REPORT_TASK_PERMS } from "@/modules/report_task/permissions";
import { useNotificationStore } from "@/modules/report_task/store/notification-store";
import { useReportFeedStore } from "@/modules/report_task/store/report-feed-store";
import { useTaskStore } from "@/modules/report_task/store/task-store";
import { REQ_PERMS } from "@/modules/requests/permissions";

const post = (body: unknown) => new Request("http://x/", { method: "POST", body: JSON.stringify(body) });
const out = async (res: Response) => [res.status, await res.json()] as const;
const task = (id: string, o: object = {}) => ({
  id, title: id, description: "", status: "todo", priority: "medium", tags: [], assigneeIds: ["me"], assignedById: "boss",
  dueDate: "2027-01-01T00:00:00.000Z", createdAt: "2026-12-01T00:00:00.000Z", updatedAt: "2026-12-01T00:00:00.000Z",
  checklist: [], comments: [], attachments: [], taskMode: "individual", departmentIds: [], startDate: "2026-12-01T00:00:00.000Z", originalDueDate: "2027-01-01T00:00:00.000Z", revisions: [], reactions: [], showChecklistOnCard: false, ...o,
});
const item = (id: string, o: object = {}) => ({ id, text: id, done: false, ...o });
const saved = (id: string, o = "org-1") => org(o).tasks.find((t) => t.id === id);
const notes = () => (org("org-1").store.notifications?.data ?? []) as any[];
const stores = () => [useTaskStore.getState(), useReportFeedStore.getState(), useNotificationStore.getState()];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 24, 12, 0));
  h.session = { userId: "me", orgId: "org-1", roles: [], permissions: [] };
  h.perms = new Set([REPORT_TASK_PERMS.taskView, REPORT_TASK_PERMS.reportView]);
  h.worker = false;
  h.orgs = {};
  h.conflicts = 0;
  h.calls.length = 0;
  h.actionResult = null;
});
afterEach(() => vi.useRealTimers());

it("ไม่มีเซสชัน = 401 ทุกเส้นใหม่ ไม่เรียก action และไม่เขียนอะไร", async () => {
  h.session = null;
  const all = await Promise.all([
    act.POST(post({ taskId: "a", action: "done" })), reports.GET(), reports.POST(post({ title: "a" })),
    money.GET(), money.POST(post({ kind: "expense" })), files.POST(post({})), access.GET(),
  ]);
  expect(all.map((r) => r.status)).toEqual([401, 401, 401, 401, 401, 401, 401]);
  expect([h.calls, h.orgs]).toEqual([[], {}]);
});

describe("เดินงานของฉัน", () => {
  it("เริ่มทำ → ติ๊กครบ → เสร็จ ด้วยกติกาของ store · แจ้งผู้มอบงาน · store กลับเป็นค่าเดิม", async () => {
    org("org-1").tasks = [task("a", { checklist: [item("1", { ownerId: "me" }), item("2", { ownerId: "me" })] })];
    const before = stores();
    expect(await out(await act.POST(post({ taskId: "a", action: "start" })))).toEqual([200, { ok: true, status: "in_progress" }]);
    await act.POST(post({ taskId: "a", action: "tick", itemId: "1" }));
    expect((await out(await act.POST(post({ taskId: "a", action: "done" }))))[0]).toBe(422); // ยังไม่ครบ
    expect(saved("a").status).not.toBe("done");
    await act.POST(post({ taskId: "a", action: "tick", itemId: "2" }));
    await act.POST(post({ taskId: "a", action: "tick", itemId: "2" })); // กดซ้ำไม่ย้อน
    expect(saved("a").checklist.map((c: any) => c.done)).toEqual([true, true]);
    if (saved("a").status !== "done") await act.POST(post({ taskId: "a", action: "done" }));
    expect(saved("a").status).toBe("done");
    expect(notes().some((n) => n.userId === "boss" && n.taskId === "a")).toBe(true);
    expect(org("org-1").store["activity-log"]!.data.length).toBeGreaterThan(0);
    stores().forEach((s, i) => expect(s).toEqual(before[i]));
  });

  it("งานคนอื่น ข้อของคนอื่น บริษัทอื่น และงานส่วนตัวคนอื่น = ปฏิเสธ ไม่เปลี่ยนอะไร", async () => {
    org("org-1").tasks = [task("theirs", { assigneeIds: ["x"] }), task("private", { assigneeIds: ["x"], assignedById: "x" }), task("group", { taskMode: "group", assigneeIds: ["me", "x"], checklist: [item("his", { ownerId: "x" }), item("mine", { ownerId: "me" })] })];
    org("org-2").tasks = [task("elsewhere")];
    const snapshot = structuredClone(h.orgs);
    expect((await act.POST(post({ taskId: "theirs", action: "done", userId: "x" }))).status).toBe(403);
    expect((await act.POST(post({ taskId: "elsewhere", action: "done", orgId: "org-2" }))).status).toBe(404);
    expect((await act.POST(post({ taskId: "group", action: "tick", itemId: "his" }))).status).toBe(403);
    expect((await act.POST(post({ taskId: "group", action: "done" }))).status).toBe(422);
    expect((await act.POST(post({ taskId: "private", action: "done" }))).status).toBe(404);
    h.perms.clear();
    expect((await act.POST(post({ taskId: "group", action: "start" }))).status).toBe(403);
    expect(h.orgs).toEqual(snapshot);
  });

  it("action โยน error กลางทาง = store คืนค่าเดิม และไม่มีข้อมูลบริษัทก่อนหน้าค้าง", async () => {
    const before = stores();
    const dir = { users: [], departments: [], sessionOwnerId: null };
    expect(() =>
      runInStores(dir, "me", [[useTaskStore, { tasks: [task("secret-org-1")] }]], () => {
        throw new Error("boom");
      }),
    ).toThrow("boom");
    stores().forEach((s, i) => expect(s).toEqual(before[i]));
    expect(useTaskStore.getState().tasks.some((t) => t.id === "secret-org-1")).toBe(false);
  });

  it("งานกลุ่ม: ส่วนของฉันเสร็จ บันทึกเฉพาะของฉัน", async () => {
    org("org-1").tasks = [task("g", { taskMode: "group", assigneeIds: ["me", "x"], checklist: [item("his", { ownerId: "x" })] })];
    expect((await act.POST(post({ taskId: "g", action: "part" }))).status).toBe(200);
    expect(saved("g").completedAssigneeIds).toEqual(["me"]);
  });

  it("มีคนบันทึกแทรก = อ่านใหม่แล้วทำใหม่ แจ้งเตือนไม่ซ้ำ · ชนตลอด = 409 และไม่แจ้ง", async () => {
    org("org-1").tasks = [task("a")];
    h.conflicts = 1;
    expect((await act.POST(post({ taskId: "a", action: "done" }))).status).toBe(200);
    expect(notes().filter((n) => n.userId === "boss")).toHaveLength(1);
    org("org-1").tasks = [task("b")];
    org("org-1").store = {};
    h.conflicts = 99;
    expect((await act.POST(post({ taskId: "b", action: "done" }))).status).toBe(409);
    expect([saved("b").status, notes()]).toEqual(["todo", []]);
  });
});

describe("ส่งรายงาน", () => {
  let feedVersion = 0; // เลขเวอร์ชันของจริงไม่ย้อน — route จำ snapshot ตามเลขนี้
  const round = (o: object = {}) => ({ id: "r1", label: "รายวัน", time: "18:00", days: [0, 1, 2, 3, 4, 5, 6], frequency: "daily", submitters: { mode: "everyone" }, ...o });
  const topic = (id: string, o: object = {}, r: object = {}) => ({ id, name: id, createdAt: "2026-01-01T00:00:00.000Z", submissionRounds: [round(r)], ...o });
  const feed = (...topics: object[]) => {
    org("org-1").store["report-feed"] = { data: { topics, posts: [], submitterGroups: [], keep: "me" }, version: ++feedVersion };
  };
  const posts = () => org("org-1").store["report-feed"]!.data.posts as any[];
  const send = (o: object = {}) => reports.POST(post({ topicId: "room", roundId: "r1", title: "สรุปวันนี้", text: "ทำแล้ว", images: [], ...o }));

  it("เห็นรอบที่ต้องส่ง ส่งแล้วเป็นโพสต์ของฉันผูกกับรอบ แล้วรอบหายไป · ห้องที่ไม่เห็นส่งไม่ได้", async () => {
    feed(topic("room"), topic("hidden", { visibility: { userIds: ["x"] } }));
    const before = stores();
    expect((await (await reports.GET()).json()).items.map((r: any) => [r.topicId, r.late, r.locked])).toEqual([["room", false, false]]);
    expect((await send({ topicId: "hidden" })).status).toBe(409);
    h.conflicts = 1;
    expect(await out(await send({ authorId: "x" }))).toEqual([200, { ok: true, late: false }]);
    expect(posts()).toHaveLength(1);
    expect(posts()[0]).toMatchObject({ topicId: "room", authorId: "me", roundId: "r1", title: "สรุปวันนี้" });
    expect(org("org-1").store["report-feed"]!.data.keep).toBe("me");
    expect((await (await reports.GET()).json()).items).toEqual([]);
    expect((await send()).status).toBe(409);
    stores().forEach((s, i) => expect(s).toEqual(before[i]));
  });

  it("หัวข้อ/สีที่บังคับไม่ครบ และรูปจากที่อื่น = ไม่โพสต์", async () => {
    feed(topic("room", {}, { requiredTopics: ["งานวันนี้"], requireStatusColor: true }));
    expect((await send()).status).toBe(422);
    expect(posts()).toEqual([]);
    feed(topic("room", {}, { minImages: 1 }));
    for (const url of ["https://evil.example/a.jpg", "/api/files/org-2/report-task/a.jpg", "/api/files/org-1/report-task/../../x.jpg"]) {
      expect((await send({ images: [{ url }] })).status).toBe(422);
      expect((await send({ images: [{ url }, { url: "/api/files/org-1/report-task/a.jpg" }] })).status).toBe(422);
    }
    expect((await send({ images: [{ url: "/api/files/org-1/report-task/a.jpg", name: "a.jpg" }] })).status).toBe(200);
    expect(posts()[0].images).toHaveLength(1);
  });

  it("เลยเวลาปิดรับ = ล็อก ส่งไม่ได้", async () => {
    feed(topic("room", { hardCutoffTime: "11:00" }, { time: "10:00" }));
    expect((await (await reports.GET()).json()).items[0]).toMatchObject({ locked: true, late: true });
    expect((await send()).status).toBe(422);
    expect(posts()).toEqual([]);
  });

  it("ไม่มีสิทธิ์ห้องรายงาน", async () => {
    h.perms.clear();
    feed(topic("room"));
    expect((await (await reports.GET()).json())).toEqual({ canView: false, items: [] });
    expect((await send()).status).toBe(403);
  });
});

describe("ยื่นคำขอเงิน", () => {
  it("เบิกค่าใช้จ่ายเป็นของตัวเองเสมอ · OT เลือกคนได้ (action ตรวจสิทธิ์) · เหตุผลของ action ส่งกลับตรง ๆ", async () => {
    h.actionResult = { ok: true, id: "1", code: "EX-1" };
    const res = await money.POST(post({ kind: "expense", title: " ค่าของ ", amount: "50", beneficiaryUserId: "x" }));
    expect(await out(res)).toEqual([200, { ok: true, id: "1", code: "EX-1" }]);
    expect(h.calls[0]).toMatchObject({ beneficiaryUserId: "me", title: "ค่าของ", amount: 50, lines: [{ item: "ค่าของ", amount: 50 }] });
    await money.POST(post({ kind: "ot", beneficiaryUserId: "x", amount: 999999, otStart: "18:00", otEnd: "20:00", otRateId: "r" }));
    expect([h.calls[1].beneficiaryUserId, h.calls[1].amount]).toEqual(["x", undefined]);
    h.actionResult = { ok: false, error: "เกินวงเงิน" };
    expect(await out(await money.POST(post({ kind: "advance", amount: 1 })))).toEqual([422, { error: "เกินวงเงิน" }]);
    expect((await money.POST(post({ kind: "contractor" }))).status).toBe(400);
  });

  it("ตัวเลือกฟอร์ม: เฉพาะประเภทที่ฟอร์มย่อรองรับ ไม่มีตัวเองในรายชื่อ · ไม่มีสิทธิ์ = 403", async () => {
    h.actionResult = { kinds: ["expense", "contractor", "ot"], people: [{ userId: "me", name: "ฉัน" }, { userId: "x", name: "เขา", salary: 1 }], settings: { otRates: [] }, today: "2026-12-24" };
    const data = await (await money.GET()).json();
    expect([data.kinds, data.people]).toEqual([["expense", "ot"], [{ userId: "x", name: "เขา" }]]);
    h.actionResult = { redirect: "/" };
    expect((await money.GET()).status).toBe(403);
  });

  it("แนบไฟล์ผ่าน action เดิม", async () => {
    const form = new FormData();
    form.append("file", new File(["a"], "a.jpg", { type: "image/jpeg" }));
    h.actionResult = { ok: false, error: "ไฟล์ใหญ่เกินไป" };
    expect(await out(await files.POST(new Request("http://x/", { method: "POST", body: form })))).toEqual([422, { error: "ไฟล์ใหญ่เกินไป" }]);
    expect(h.calls).toEqual([1]);
  });
});

it("ซ่อนแท็บตามสิทธิ์: คนงานที่ไม่มีสิทธิ์อะไร = ไม่มีทั้งสองแท็บ", async () => {
  h.worker = true;
  h.perms.clear();
  expect(await (await access.GET()).json()).toEqual({ work: false, requests: false });
  h.perms = new Set([REPORT_TASK_PERMS.reportView, REQ_PERMS.access]);
  expect(await (await access.GET()).json()).toEqual({ work: true, requests: true });
});
