import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  perms: new Set<string>(),
  moduleOn: 1,
  people: [] as { id: string; isWorker?: boolean; departmentId?: string }[],
  accessible: new Set<string>(),
  feed: {} as Record<string, unknown>,
  cap: 100,
  used: 0,
  hits: [] as { id: string; score: number }[],
  semantic: vi.fn(),
  files: vi.fn(),
  addUsage: vi.fn(),
  delay: 0,
  settings: {} as { assistantEnabled?: boolean },
}));

vi.mock("server-only", () => ({}));
vi.mock("@smartboss/auth", () => ({ hasPermission: (_s: unknown, p: string) => h.perms.has(p) }));
vi.mock("@smartboss/database", () => ({
  prisma: {
    orgModule: { count: async () => h.moduleOn },
    user: { findMany: async () => [{ id: "author", name: "คนเขียน" }] },
  },
}));
vi.mock("@/modules/report_task/permissions", () => ({ REPORT_TASK_PERMS: { reportView: "report.view" } }));
vi.mock("@/modules/report_task/lib/boss-brief/company-file-search", () => ({
  canSearchCompanyFiles: async () => h.perms.has("files"),
  searchCompanyFiles: h.files,
}));
vi.mock("@/modules/report_task/lib/boss-brief/semantic", () => ({
  EMBEDDING_PRICE: { input: 0.02, output: 0 },
  embeddingCostUsd: () => 0.001,
  toDoc: (id: string, text: string) => ({ id, text, hash: id }),
  semanticSearch: h.semantic,
}));
vi.mock("@/modules/report_task/lib/boss-brief/server", () => ({
  readBriefSettings: async () => h.settings,
  effectiveCap: async () => ({ cap: h.cap, planMax: h.cap }),
  readUsage: async () => ({ thb: h.used }),
  addUsage: h.addUsage,
}));
vi.mock("@/modules/report_task/lib/db/employee-directory", () => ({ listDirectory: async () => h.people }));
vi.mock("@/modules/report_task/lib/db/store-cached-read", () => ({ readStoreCached: async (orgId: string) => ({ data: h.feed[orgId] }) }));
vi.mock("@/modules/report_task/lib/room-access-server", () => ({ listAccessibleTopicIds: async () => h.accessible }));

const { meaningSearch } = await import("./meaning-search");

const session = { orgId: "org1", userId: "me" } as never;
const post = (id: string, topicId: string, text: string) => ({ id, topicId, authorId: "author", createdAt: "2026-12-01T00:00:00Z", title: text, sections: [] });

beforeEach(() => {
  vi.stubEnv("SEMANTIC_SEARCH", "1");
  vi.stubEnv("VECTOR_BACKEND", "pgvector");
  h.perms = new Set(["report.view", "files"]);
  h.moduleOn = 1;
  h.people = [{ id: "me" }];
  h.accessible = new Set(["open"]);
  h.cap = 100;
  h.used = 0;
  h.settings = {};
  h.feed = {
    org1: { topics: [{ id: "open", name: "ห้องรวม" }, { id: "secret", name: "ห้องลับ" }], posts: [post("p-open", "open", "แอร์เสีย"), post("p-secret", "secret", "เงินเดือน")] },
    org2: { topics: [{ id: "open", name: "อีกบริษัท" }], posts: [post("p-other", "open", "ของบริษัทอื่น")] },
  };
  // ดัชนีตอบรหัสเกินสิทธิ์มาด้วย — ต้องถูกทิ้ง
  h.hits = ["p-other", "p-secret", "p-open"].map((id) => ({ id, score: 1 }));
  h.semantic.mockReset().mockImplementation(async () => {
    await new Promise((r) => setTimeout(r, h.delay));
    return { hits: h.hits, tokens: 10, pending: 0 };
  });
  h.files.mockReset().mockResolvedValue({ rows: [{ file: "คู่มือ.pdf", link: "/company-files/file/f1", excerpt: "x" }], note: "", costThb: 0.02 });
  h.addUsage.mockReset();
  h.delay = 0;
});

const links = async () => (await meaningSearch(session, "เครื่องปรับอากาศ")).reports.map((r) => new URL(r.link, "http://x").searchParams.get("post"));

describe("meaningSearch", () => {
  it("คืนเฉพาะโพสต์ในห้องที่เห็นได้ของบริษัทตัวเอง และส่งไปทำเวกเตอร์เฉพาะชุดนั้น", async () => {
    expect(await links()).toEqual(["p-open"]);
    expect(h.semantic.mock.calls[0]![2].map((d: { id: string }) => d.id)).toEqual(["p-open"]);
  });

  it("คนงานรายวันไม่เห็นห้องที่เปิดให้ทุกคน", async () => {
    h.people = [{ id: "me", isWorker: true }];
    expect(await links()).toEqual([]);
  });

  it("ไม่มีสิทธิ์ดูรายงาน หรือบริษัทปิดโมดูล = ไม่มีรายงาน", async () => {
    h.perms = new Set(["files"]);
    expect(await links()).toEqual([]);
    h.perms = new Set(["report.view"]);
    h.moduleOn = 0;
    expect(await links()).toEqual([]);
    expect(h.semantic).not.toHaveBeenCalled();
  });

  it("ปิดสวิตช์ = ไม่เรียกอะไรเลย", async () => {
    vi.stubEnv("VECTOR_BACKEND", "");
    expect(await meaningSearch(session, "แอร์")).toEqual({ files: [], reports: [] });
    expect(h.semantic).not.toHaveBeenCalled();
    expect(h.files).not.toHaveBeenCalled();
  });

  it("เกินเพดานเงิน AI = ไม่เรียก", async () => {
    h.used = 100;
    expect(await meaningSearch(session, "แอร์")).toEqual({ files: [], reports: [] });
    expect(h.semantic).not.toHaveBeenCalled();
    expect(h.files).not.toHaveBeenCalled();
  });

  it("บริษัทปิดผู้ช่วย AI = ไม่ส่งอะไรออกไป", async () => {
    h.settings = { assistantEnabled: false };
    expect(await meaningSearch(session, "แอร์")).toEqual({ files: [], reports: [] });
    expect(h.semantic).not.toHaveBeenCalled();
    expect(h.files).not.toHaveBeenCalled();
  });

  it("จดยอดเงินที่ใช้", async () => {
    await meaningSearch(session, "แอร์");
    expect(h.addUsage).toHaveBeenCalledWith("org1", expect.any(String), expect.any(Number), "ask", "text-embedding-3-small");
  });

  it("ล้มหรือช้าเกินไป = ว่าง ไม่โยน error", async () => {
    h.semantic.mockRejectedValue(new Error("OPENAI_API_KEY ยังไม่ได้ตั้งค่า"));
    h.files.mockRejectedValue(new Error("x"));
    expect(await meaningSearch(session, "แอร์")).toEqual({ files: [], reports: [] });
    h.delay = 50;
    h.semantic.mockImplementation(() => new Promise((r) => setTimeout(() => r({ hits: [], tokens: 0, pending: 0 }), 50)));
    expect(await meaningSearch(session, "แอร์", 5)).toEqual({ files: [], reports: [] });
    await new Promise((r) => setTimeout(r, 80));
  });
});
