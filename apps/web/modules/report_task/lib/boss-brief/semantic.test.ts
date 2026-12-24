// TOR แถว 50, 51, 111, 112: ที่เก็บเวกเตอร์ภายนอก — ไม่โหลดเวกเตอร์ทั้งหมดก่อน และไม่เก็บเวกเตอร์เก่าใต้ hash ใหม่
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite/vector";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

type Row = { orgId: string; sourceId: string; textHash: string; embedding: number[] };
const h = vi.hoisted(() => ({ rows: new Map<string, any>(), loaded: 0, embedded: [] as string[], sql: null as null | ((t: string, p: unknown[]) => Promise<unknown>) }));

vi.mock("@smartboss/database", () => ({
  prisma: {
    searchVector: {
      findMany: async ({ where, select }: any) => {
        if (!where.orgId) throw new Error("ไม่มี orgId");
        const found = [...h.rows.values()].filter((r: Row) => r.orgId === where.orgId && where.sourceId.in.includes(r.sourceId));
        if (select.embedding) h.loaded += found.length;
        return found;
      },
      upsert: async ({ where, create, update }: any) => {
        const id = `${where.orgId_sourceId.orgId}|${where.orgId_sourceId.sourceId}`;
        h.rows.set(id, { ...(h.rows.get(id) ?? create), ...update });
      },
    },
  },
}));
vi.mock("./vector-sql", () => ({ prismaSql: (t: string, p: unknown[]) => h.sql!(t, p) }));
const axis = (i: number) => Array.from({ length: 512 }, (_, k) => (k === i ? 1 : 0.001));
/** "หัวข้อ N" → เวกเตอร์แกน N */
vi.mock("./ai-billing", () => ({
  aiClientFor: async () => ({
    embeddings: {
      create: async ({ input }: { input: string[] }) => {
        h.embedded.push(...input);
        return { data: input.map((t) => ({ embedding: axis(Number(/\d+/.exec(t)![0])) })), usage: { total_tokens: input.length } };
      },
    },
  }),
}));

import { semanticSearch, toDoc } from "./semantic";
import { pgvectorBackend } from "./vector-store";

const limit = (index: number) => ({ index, perRequest: 100 });
let db: PGlite;
beforeAll(async () => {
  db = new PGlite({ extensions: { vector } });
  await db.exec("CREATE SCHEMA core");
  const script = readFileSync(new URL("../../../../../../deploy/enable-pgvector.sql", import.meta.url), "utf8");
  await db.exec(script);
  await db.exec(script); // รันซ้ำได้
}, 60_000);
afterAll(() => db.close());
beforeEach(async () => {
  h.rows.clear();
  h.loaded = 0;
  h.embedded = [];
  h.sql = async (t, p) => (await db.query(t, p)).rows;
  await db.exec("DELETE FROM core.search_vectors_pg");
  vi.stubEnv("VECTOR_BACKEND", "pgvector");
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
const pgHash = async (id: string) => (await db.query<{ text_hash: string }>("SELECT text_hash FROM core.search_vectors_pg WHERE source_id = $1", [id])).rows[0]?.text_hash;

describe("ค้นที่ที่เก็บภายนอก", () => {
  it("รอบถัดไปไม่โหลดเวกเตอร์จากแอปเลย", async () => {
    const docs = [toDoc("a", "หัวข้อ 1"), toDoc("b", "หัวข้อ 2")];
    expect((await semanticSearch("o1", "ถาม 2", docs)).hits[0]!.id).toBe("b");
    expect((await semanticSearch("o1", "ถาม 1", docs)).hits[0]!.id).toBe("a");
    expect(h.loaded).toBe(0);
    expect(h.embedded).toHaveLength(4); // ฉบับละครั้ง + คำถาม 2
  });

  it("เพิ่งเปิดใช้: ย้ายเฉพาะที่ยังไม่มี โดยไม่ทำเวกเตอร์ใหม่", async () => {
    const docs = [toDoc("a", "หัวข้อ 1"), toDoc("b", "หัวข้อ 2")];
    vi.stubEnv("VECTOR_BACKEND", "");
    await semanticSearch("o1", "ถาม 1", docs);
    vi.stubEnv("VECTOR_BACKEND", "pgvector");
    h.loaded = 0;
    h.embedded = [];
    expect((await semanticSearch("o1", "ถาม 2", docs)).hits[0]!.id).toBe("b");
    expect(h.loaded).toBe(2);
    expect(h.embedded).toEqual(["ถาม 2"]);
  });

  it("ฉบับที่ถูกแก้แต่เกินเพดานต่อครั้ง ไม่ถูกเก็บใต้ hash ใหม่ และได้ทำใหม่ในรอบถัดไป", async () => {
    const old = toDoc("a", "หัวข้อ 1");
    await semanticSearch("o1", "ถาม 1", [old]);
    const edited = toDoc("a", "หัวข้อ 5");
    const r = await semanticSearch("o1", "ถาม 1", [edited], 5, limit(0));
    expect(r.pending).toBe(1);
    expect(await pgHash("a")).toBe(old.hash);
    const next = await semanticSearch("o1", "ถาม 5", [edited]);
    expect(next.pending).toBe(0);
    expect(await pgHash("a")).toBe(edited.hash);
    expect(next.hits[0]!.score).toBeGreaterThan(0.99);
  });

  it("แถวที่เสียจากบั๊กเดิม (เวกเตอร์เก่าใต้ hash ใหม่) ถูกซ่อมเมื่อทำเวกเตอร์ใหม่", async () => {
    await semanticSearch("o1", "ถาม 1", [toDoc("a", "หัวข้อ 1")]);
    const edited = toDoc("a", "หัวข้อ 5");
    await db.query("UPDATE core.search_vectors_pg SET text_hash = $1", [edited.hash]);
    expect((await semanticSearch("o1", "ถาม 5", [edited])).hits[0]!.score).toBeGreaterThan(0.99);
  });

  it("ที่เก็บภายนอกล้ม = คำนวณในแอป ไม่ทำเวกเตอร์ซ้ำ", async () => {
    const docs = [toDoc("a", "หัวข้อ 1"), toDoc("b", "หัวข้อ 2")];
    await semanticSearch("o1", "ถาม 1", docs);
    h.sql = async () => Promise.reject(new Error("down"));
    h.embedded = [];
    expect((await semanticSearch("o1", "ถาม 2", docs)).hits[0]!.id).toBe("b");
    expect(h.embedded).toEqual(["ถาม 2"]);
  });

  it("มีดัชนี HNSW และเวกเตอร์ใกล้กว่าของบริษัทอื่นไม่เบียดผลของเราหาย", async () => {
    const backend = pgvectorBackend(h.sql!);
    await backend.upsert("other", Array.from({ length: 400 }, (_, i) => ({ id: `x${i}`, hash: "h", embedding: axis(1) })));
    await backend.upsert("o1", [{ id: "a", hash: "h", embedding: axis(7) }, { id: "b", hash: "h", embedding: axis(8) }]);
    const index = await db.query("SELECT 1 FROM pg_indexes WHERE indexname = 'search_vectors_pg_embedding_hnsw'");
    expect(index.rows).toHaveLength(1);
    await db.exec("SET enable_seqscan = off");
    const hits = await backend.search("o1", ["a", "b"], axis(1), 5);
    await db.exec("RESET enable_seqscan");
    expect(hits.map((x) => x.id).sort()).toEqual(["a", "b"]);
  });
});
