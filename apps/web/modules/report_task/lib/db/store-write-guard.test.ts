import { beforeEach, describe, expect, it, vi } from "vitest";

/** พนักงานทั่วไปยิง PUT ตรงเพื่อตั้งตัวเองเป็นเจ้าของ/หัวหน้า/แก้การตั้งค่าบริษัทไม่ได้ (TOR แถว 31) */
const stores = new Map<string, { data: unknown; version: number }>();
const saveDirectoryProfiles = vi.fn();
const saveDepartmentOverlay = vi.fn();
const writeStore = vi.fn(async (_o: string, _k: string, _d: unknown) => ({ ok: true, version: 9 }));
const session = { orgId: "o1", userId: "staff", roles: [] as string[] };

vi.mock("@smartboss/auth", () => ({
  requireOrg: async () => session,
  isSuperAdmin: (s: { roles: string[] }) => s.roles.includes("SUPER_ADMIN"),
}));
vi.mock("./employee-directory", () => ({ directoryOwnerIds: async () => new Set(["ceo"]), saveDirectoryProfiles, listDirectory: async () => [] }));
vi.mock("./departments", () => ({
  listDepartmentsWithOverlay: async () => [{ id: "d1", name: "ก", color: "#000", headId: "head" }],
  saveDepartmentOverlay,
}));
vi.mock("./org-store", async () => {
  const { fileForStoreKey } = await import("./store-registry");
  return {
    isValidStoreKey: (k: string) => fileForStoreKey(k) !== null,
    readStore: async (_o: string, k: string) => stores.get(k) ?? { data: null, version: 0 },
    readStoreVersion: async () => 0,
    removeNotificationsFor: vi.fn(),
    writeOwnNotifications: vi.fn(),
    writeStore,
  };
});
vi.mock("./store-read", () => ({
  DEPARTMENTS_KEY: "departments",
  DIRECTORY_KEY: "employees",
  LEAVE_TYPE_CATALOG_KEY: "leave-type-catalog",
  NOTIFICATIONS_KEY: "notifications",
  WORKFORCE_KEYS: new Set(),
  isFixedVersionKey: () => false,
  readStorePayload: vi.fn(),
}));
vi.mock("./report-feed-performance", () => ({ recordReportStickerEvents: vi.fn(), refundDeletedReportRoundEvents: vi.fn() }));
vi.mock("@/modules/report_task/lib/boss-brief/instant-review", () => ({ reviewNewReports: vi.fn() }));
vi.mock("@/modules/chat/data/task-cards", () => ({ removeMeetingCards: vi.fn(), syncMeetingCards: vi.fn() }));
vi.mock("@/modules/chat/data/project-room", () => ({ forgetProjectRooms: vi.fn() }));
vi.mock("@/modules/report_task/lib/server/meeting-reminder-reset", () => ({ resetRemindersForMovedMeetings: vi.fn() }));

const { PUT } = await import("@/app/api/report-task/store/[key]/route");
async function put(userId: string, key: string, data: unknown, roles: string[] = []) {
  Object.assign(session, { userId, roles });
  const res = await PUT(new Request("http://x", { method: "PUT", body: JSON.stringify({ data, expectedVersion: null }) }) as never, {
    params: Promise.resolve({ key }),
  });
  return { status: res.status, body: (await res.json()) as { code?: string; version?: number } };
}

beforeEach(() => {
  stores.clear();
  stores.set("settings-access", { data: { granted: ["stickers"] }, version: 3 });
  vi.clearAllMocks();
});

describe("สิทธิ์เขียนค่าตั้งของบริษัท", () => {
  it("พนักงานตั้งตัวเองเป็นเจ้าของบริษัทไม่ได้", async () => {
    const r = await put("staff", "employees", [{ id: "staff", isOwner: true }]);
    expect(r).toMatchObject({ status: 403, body: { code: "store_forbidden" } });
    expect(saveDirectoryProfiles).not.toHaveBeenCalled();
  });

  it("ถอดเจ้าของออกจากตำแหน่งก็ไม่ได้", async () => {
    expect((await put("staff", "employees", [{ id: "ceo" }])).status).toBe(403);
  });

  it("หน้าจอส่งรายชื่อเดิมกลับมาเอง = สำเร็จแต่ไม่เขียน", async () => {
    expect((await put("staff", "employees", [{ id: "ceo", isOwner: true }, { id: "staff" }])).status).toBe(200);
    expect((await put("staff", "departments", [{ id: "d1", headId: "head" }])).status).toBe(200);
    expect(saveDirectoryProfiles).not.toHaveBeenCalled();
    expect(saveDepartmentOverlay).not.toHaveBeenCalled();
  });

  it("ตั้งตัวเองเป็นหัวหน้าแผนกไม่ได้", async () => {
    expect((await put("staff", "departments", [{ id: "d1", headId: "staff" }])).status).toBe(403);
  });

  it("มอบสิทธิ์ตั้งค่าให้ตัวเอง/ปิดการหักคะแนนไม่ได้ · แม้ได้รับมอบหัวข้ออื่นอยู่", async () => {
    expect((await put("granted", "settings-access", { granted: ["issueDesk"] })).status).toBe(403);
    expect((await put("granted", "report-penalty-settings", { enabled: false })).status).toBe(403);
    expect((await put("granted", "task-review-settings", {})).status).toBe(403);
  });

  it("คีย์ที่เซิร์ฟเวอร์เขียนเอง ไม่รับแม้จากเจ้าของ", async () => {
    expect((await put("ceo", "employee-profiles", { staff: { isOwnerOverride: true } })).status).toBe(403);
  });

  it("เจ้าของ · ผู้ดูแลสูงสุด · คนที่ได้รับมอบ · หัวหน้าแผนก (ไฟล์แนบ) เขียนได้ตามเดิม", async () => {
    expect((await put("ceo", "employees", [{ id: "staff", isOwner: true }])).status).toBe(200);
    expect(saveDirectoryProfiles).toHaveBeenCalledTimes(1);
    expect((await put("root", "settings-access", {}, ["SUPER_ADMIN"])).status).toBe(200);
    expect((await put("granted", "stickers", [])).status).toBe(200);
    expect((await put("granted", "penalty-settings", 2)).status).toBe(200);
    expect((await put("head", "attachment-settings", {})).status).toBe(200);
  });

  it("คีย์ที่ทุกคนใช้ร่วมกัน พนักงานเขียนได้ตามเดิม", async () => {
    for (const key of ["routine-dayoff", "report-tags", "project-topics", "people-groups", "todos", "ai-insight-settings"]) {
      expect((await put("staff", key, [])).status, key).toBe(200);
    }
  });
});
