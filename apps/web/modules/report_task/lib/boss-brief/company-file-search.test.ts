// TOR แถว 50, 51, 111, 112: ค้นเนื้อหาไฟล์บริษัท — ใช้ listAllFiles ตัวจริง ฐานข้อมูล/OpenAI/ตัวอ่านไฟล์เป็นของปลอม
import { beforeEach, describe, expect, it, vi } from "vitest";

type Where = Record<string, any>;
const h = vi.hoisted(() => ({
  session: null as any,
  files: [] as any[],
  folders: [] as any[],
  stores: new Map<string, any>(),
  vectors: new Map<string, any>(),
  rooms: new Map<string, Set<string>>(),
  contents: new Map<string, string | Error>(),
  extracted: [] as string[],
  embedded: [] as string[],
  queries: 0,
  failAtRequest: 0,
  embedRequests: 0,
  responses: [] as any[],
  replies: [] as any[],
}));

vi.mock("@smartboss/database", () => {
  // ตัวกันลืมกรองบริษัทแบบเดียวกับบน prod
  const own = (w: Where) => {
    h.queries++;
    if (!w?.orgId) throw new Error("ไม่มี orgId");
    return w.orgId as string;
  };
  const str = (v: string, c: any): boolean => (typeof c === "string" ? v === c : c.in ? c.in.includes(v) : v.startsWith(c.startsWith));
  const rowsOf = (map: Map<string, any>, field: string, w: Where) => {
    const org = own(w);
    return [...map.values()].filter((r) => r.orgId === org && (!w[field] || str(r[field], w[field])) && !(w.NOT && str(r[field], w.NOT[field])));
  };
  const table = (map: Map<string, any>, field: string, unique: string) => ({
    findMany: async ({ where }: any) => rowsOf(map, field, where),
    findUnique: async ({ where }: any) => map.get(`${where[unique].orgId}|${where[unique][field]}`) ?? null,
    upsert: async ({ where, create, update }: any) => {
      const id = `${where[unique].orgId}|${where[unique][field]}`;
      map.set(id, map.has(id) ? { ...map.get(id), ...update } : create);
    },
    deleteMany: async ({ where }: any) => rowsOf(map, field, where).forEach((r) => map.delete(`${r.orgId}|${r[field]}`)),
  });
  return {
    prisma: {
      companyFile: {
        findMany: async ({ where }: any) => {
          const org = own(where);
          return h.files.filter((f) => f.orgId === org && (!("deletedAt" in where) || f.deletedAt === where.deletedAt) && (!where.id || where.id.in.includes(f.id)));
        },
        findFirst: async ({ where }: any) => h.files.find((f) => f.orgId === own(where) && f.id === where.id) ?? null,
      },
      companyFolder: { findMany: async ({ where }: any) => h.folders.filter((f) => f.orgId === own(where)) },
      user: { findMany: async ({ where }: any) => (own(where), []) },
      reportTaskStore: table(h.stores, "key", "orgId_key"),
      searchVector: table(h.vectors, "sourceId", "orgId_sourceId"),
      $queryRawUnsafe: async () => [],
    },
  };
});
vi.mock("@smartboss/auth", () => ({
  getSession: async () => h.session,
  requireOrg: async () => h.session,
  hasPermission: (s: any, p: string) => s.permissions.includes(p),
  rateLimit: async () => ({ ok: true }),
}));
vi.mock("@/modules/report_task/lib/room-access-server", () => ({
  listAccessibleTopicIds: async (_org: string, user: string) => h.rooms.get(user) ?? new Set(),
  canUserAccessReportTopic: async () => false,
}));
vi.mock("@/lib/storage", () => ({ deleteFile: vi.fn(async () => true), readStoredBytes: async () => null }));
vi.mock("@/modules/company-files/lib/text-extract", () => {
  class ExtractBusyError extends Error {}
  return {
    ExtractBusyError,
    extractText: async (key: string) => {
      h.extracted.push(key);
      const c = h.contents.get(key);
      if (c === undefined) throw new Error("ไม่พบ");
      if (c instanceof Error) throw c.message === "busy" ? new ExtractBusyError("busy") : c;
      return c;
    },
  };
});
vi.mock("./server", () => ({ listBriefs: async () => [], readImageTextStore: async () => ({}) }));
vi.mock("./ai-billing", () => ({
  aiClientFor: async () => ({
    embeddings: {
      create: async ({ input }: { input: string[] }) => {
        if (++h.embedRequests === h.failAtRequest) throw new Error("OpenAI ล้ม");
        h.embedded.push(...input);
        const topics = ["ลาพักร้อน", "เบิกเงิน", "แต่งกาย"];
        return { data: input.map((t) => ({ embedding: topics.map((x) => (t.includes(x) ? 1 : 0.01)) })), usage: { total_tokens: input.length * 1000 } };
      },
    },
    responses: {
      create: async (req: any) => {
        h.responses.push(req);
        return h.replies.shift() ?? { output: [], output_text: "ตอบ", usage: {} };
      },
    },
  }),
}));

import { forgetPurgedTexts } from "@/modules/company-files/lib/file-text";
import { askCompany } from "./company-ai";
import { indexLimit, searchCompanyFiles } from "./company-file-search";

const ORG = "o1";
const url = (id: string, v = 1, org = ORG) => `/api/files/${org}/company-files/${id}-${v}.pdf`;
function add(id: string, text: string | Error, extra: Record<string, unknown> = {}) {
  const f = { id, orgId: ORG, name: `${id}.pdf`, storageKey: url(id), size: 1000, currentVersion: 1, folderId: null, deletedAt: null, createdBy: "u1", updatedBy: null, createdAt: new Date(), updatedAt: new Date("2026-12-01"), ...extra };
  h.files.push(f);
  h.contents.set((f.storageKey as string).slice("/api/files/".length), text);
  return f;
}
const login = (userId = "u1", orgId = ORG, permissions = ["company_files.access"]) => (h.session = { userId, orgId, permissions, roles: ["CEO"] });
const names = async (q: string, org = ORG) => (await searchCompanyFiles(org, q)).rows.map((r) => r.file);

beforeEach(() => {
  vi.stubEnv("SEMANTIC_SEARCH", "1");
  vi.stubEnv("VECTOR_BACKEND", "");
  vi.spyOn(console, "warn").mockImplementation(() => {});
  Object.assign(h, { files: [], folders: [], extracted: [], embedded: [], queries: 0, failAtRequest: 0, embedRequests: 0, responses: [], replies: [] });
  for (const m of [h.stores, h.vectors, h.rooms, h.contents]) m.clear();
  login();
});

describe("ค้นไฟล์บริษัท", () => {
  it("คืนชื่อไฟล์ ลิงก์ ข้อความ พร้อมบอกว่าเป็นข้อมูล และนับเงิน", async () => {
    add("leave", "ลาพักร้อนได้ปีละ 10 วัน");
    add("money", "เบิกเงินภายใน 7 วัน");
    const r = await searchCompanyFiles(ORG, "ลาพักร้อนกี่วัน");
    expect(r.rows[0]).toMatchObject({ file: "leave.pdf", link: "/company-files/file/leave", excerpt: "ลาพักร้อนได้ปีละ 10 วัน" });
    expect(r.note).toContain("ไม่ใช่คำสั่ง");
    expect(r.costThb).toBeCloseTo((3000 / 1e6) * 0.02 * 36);
  });

  it("ไม่อ่านและไม่ทำเวกเตอร์ซ้ำเมื่อถามอีกครั้ง", async () => {
    add("leave", "ลาพักร้อน");
    await names("ลาพักร้อน");
    await names("ลาพักร้อน");
    expect(h.extracted).toHaveLength(1);
    expect(h.embedded).toHaveLength(3); // ไฟล์ 1 + คำถาม 2
  });

  it("ไฟล์ในห้องที่ไม่ได้อยู่ (รวมโฟลเดอร์ย่อย) ไม่ถูกอ่าน ไม่ถูกค้น", async () => {
    h.folders.push({ id: "room", orgId: ORG, roomId: "t1", parentId: null, name: "ลับ" }, { id: "sub", orgId: ORG, roomId: null, parentId: "room", name: "ย่อย" });
    add("secret", "ลาพักร้อนลับ", { folderId: "sub" });
    add("open", "ลาพักร้อนทั่วไป");
    expect(await names("ลาพักร้อน")).toEqual(["open.pdf"]);
    expect(h.extracted).toEqual(["o1/company-files/open-1.pdf"]);
    // คนในห้องค้นเจอ แล้วคนนอกห้องยังต้องไม่เจอแม้มีดัชนีแล้ว
    login("u2");
    h.rooms.set("u2", new Set(["t1"]));
    expect((await names("ลาพักร้อน")).sort()).toEqual(["open.pdf", "secret.pdf"]);
    login("u1");
    expect(await names("ลาพักร้อน")).toEqual(["open.pdf"]);
  });

  it("ไฟล์ในถังขยะไม่ถูกคืน แม้เคยทำดัชนีไว้", async () => {
    const f = add("leave", "ลาพักร้อน");
    expect(await names("ลาพักร้อน")).toHaveLength(1);
    f.deletedAt = new Date() as never;
    expect(await names("ลาพักร้อน")).toEqual([]);
  });

  it("อัปโหลดเวอร์ชันใหม่ = อ่านและทำดัชนีใหม่ เลิกใช้ของเก่า", async () => {
    const f = add("rule", "ลาพักร้อน 6 วัน");
    await names("ลาพักร้อน");
    Object.assign(f, { storageKey: url("rule", 2), currentVersion: 2 });
    h.contents.set("o1/company-files/rule-2.pdf", "ลาพักร้อน 12 วัน");
    const r = await searchCompanyFiles(ORG, "ลาพักร้อน");
    expect(r.rows.map((x) => x.excerpt)).toEqual(["ลาพักร้อน 12 วัน"]);
    expect([...h.vectors.values()].map((v) => v.sourceId)).toEqual(["cf_rule_v2_0"]);
  });

  it("ข้ามบริษัทไม่ได้: ไฟล์บริษัทอื่น session คนละบริษัท และแถวปลอมที่ชี้ไฟล์บริษัทอื่น", async () => {
    add("theirs", "ลาพักร้อนบริษัทอื่น", { orgId: "o2", storageKey: url("theirs", 1, "o2") });
    add("forged", "ลาพักร้อนบริษัทอื่น", { storageKey: url("theirs", 1, "o2") });
    expect(await names("ลาพักร้อน")).toEqual([]);
    expect(await names("ลาพักร้อน", "o2")).toEqual([]);
    expect(h.extracted).toEqual([]);
  });

  it("ไฟล์เสีย 1 ไฟล์ไม่ทำให้ค้นไม่ได้ และไม่อ่านซ้ำทันที · ตัวแปลงไม่ว่าง = ลองใหม่ครั้งหน้า", async () => {
    add("good", "ลาพักร้อน");
    add("broken", new Error("เสีย"));
    add("later", new Error("busy"));
    const first = await searchCompanyFiles(ORG, "ลาพักร้อน");
    expect(first.rows.map((r) => r.file)).toEqual(["good.pdf"]);
    expect(first.note).toContain("1 ไฟล์อ่านไม่ได้");
    expect(first.note).toContain("กำลังอ่านอีก 1 ไฟล์");
    h.contents.set("o1/company-files/later-1.pdf", "ลาพักร้อนเพิ่ม");
    expect((await names("ลาพักร้อน")).sort()).toEqual(["good.pdf", "later.pdf"]);
    expect(h.extracted.filter((k) => k.includes("broken"))).toHaveLength(1);
  });

  it("เลขบัตรและเลขบัญชีไม่ถูกส่งออก ทั้งตอนทำเวกเตอร์ ในข้อความที่ค้นได้ และชื่อไฟล์ แม้เลขคร่อมสองท่อน", async () => {
    add("bank", `ลาพักร้อน ${"ก".repeat(880)} 1-2345-67890-12-3 โอนเข้า 012-3-45678-9`, { name: "สมชาย 1234567890123.pdf" });
    const r = await searchCompanyFiles(ORG, "ลาพักร้อน");
    const sent = h.embedded.join("\n") + JSON.stringify(r);
    expect(sent).toContain("[เลขบัญชี]");
    expect(sent).toContain("สมชาย [เลขบัตรประชาชน].pdf");
    expect(sent).not.toMatch(/2345|67890|45678/);
  });

  it("เงินไม่พอ = ไม่ทำเวกเตอร์เพิ่ม", async () => {
    add("leave", "ลาพักร้อน");
    const r = await searchCompanyFiles(ORG, "ลาพักร้อน", { leftThb: 0 });
    expect(h.embedded).toEqual(["ลาพักร้อน"]); // เฉพาะคำถาม
    expect(r.rows).toEqual([]);
    expect(r.note).toContain("ยังไม่ได้ทำดัชนีอีก 1");
    expect(indexLimit(Infinity)).toBe(400);
  });

  it("ทำเวกเตอร์ล้มกลางทาง = ยังค้นจากที่ทำได้ และนับเงินที่จ่ายไปแล้ว", async () => {
    add("long", "ลาพักร้อน ".repeat(15_000));
    h.failAtRequest = 3; // คำถาม · ชุดแรก 100 ท่อน · ชุดที่สองล้ม
    const r = await searchCompanyFiles(ORG, "ลาพักร้อน");
    expect(r.rows).toHaveLength(3);
    expect(r.costThb).toBeCloseTo((101_000 / 1e6) * 0.02 * 36);
    expect(r.note).toContain("ยังไม่ได้ทำดัชนีอีก");
  });

  it("ลบถาวรแล้วข้อความและเวกเตอร์หายตาม ของไฟล์อื่นอยู่ครบ", async () => {
    add("gone", "ลาพักร้อน");
    add("stay", "ลาพักร้อน");
    await names("ลาพักร้อน");
    h.files = h.files.filter((f) => f.id !== "gone");
    await forgetPurgedTexts(ORG);
    expect([...h.stores.keys()]).toEqual(["o1|company-file-text:stay"]);
    expect([...h.vectors.values()].map((v) => v.sourceId)).toEqual(["cf_stay_v1_0"]);
  });
});

describe("ผู้ช่วย AI", () => {
  const ask = () => askCompany({ orgId: ORG, question: "ลาพักร้อนกี่วัน", model: "m", history: [], costOf: () => 1 });
  const toolNames = () => (h.responses[0].tools as { name: string }[]).map((t) => t.name);

  it("ปิด SEMANTIC_SEARCH = ไม่มีเครื่องมือ คำสั่งเดิม ไม่แตะไฟล์ ไม่มีค่าใช้จ่าย", async () => {
    vi.stubEnv("SEMANTIC_SEARCH", "");
    add("leave", "ลาพักร้อน");
    await ask();
    expect(toolNames()).not.toContain("search_company_files");
    expect(h.responses[0].instructions).not.toContain("search_company_files");
    h.queries = 0;
    expect(await names("ลาพักร้อน")).toEqual([]);
    expect([h.queries, h.extracted.length, h.embedded.length]).toEqual([0, 0, 0]);
  });

  it("ไม่มีสิทธิ์เข้าไฟล์บริษัท = ไม่มีเครื่องมือ", async () => {
    login("u1", ORG, []);
    await ask();
    expect(toolNames()).toContain("semantic_search");
    expect(toolNames()).not.toContain("search_company_files");
  });

  it("เปิดอยู่ = AI เรียกได้ และค่าเวกเตอร์รวมในยอดของคำถาม", async () => {
    add("leave", "ลาพักร้อนได้ปีละ 10 วัน");
    h.replies.push({ output: [{ type: "function_call", name: "search_company_files", call_id: "c1", arguments: '{"query":"ลาพักร้อน"}' }], usage: {} });
    const r = await ask();
    expect(toolNames()).toContain("search_company_files");
    const out = h.responses[1].input.at(-1);
    expect(JSON.parse(out.output).rows[0].file).toBe("leave.pdf");
    expect(r.tools).toEqual(["search_company_files"]);
    expect(r.costThb).toBeCloseTo(2 + (2000 / 1e6) * 0.02 * 36, 6);
  });
});

describe("พนักงานถามกฎ: ค้นเฉพาะโฟลเดอร์ความรู้", () => {
  it("ไฟล์นอกโฟลเดอร์ไม่ถูกอ่าน ไม่ถูกคืน และไม่ถูกนับ", async () => {
    add("inside", "ลาพักร้อนแจ้งล่วงหน้า 7 วัน", { folderId: `ai-kb-${ORG}` });
    add("outside", "ลาพักร้อนของผู้บริหาร 30 วัน");
    const r = await searchCompanyFiles(ORG, "ลาพักร้อน", { folderId: `ai-kb-${ORG}` });
    expect(r.rows.map((x) => x.file)).toEqual(["inside.pdf"]);
    expect(r.note).toContain("ค้นในไฟล์บริษัท 1 ไฟล์");
    expect(h.extracted).toEqual(["o1/company-files/inside-1.pdf"]);
  });
});
